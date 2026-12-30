// Boleto que chegou (aviso do Nubank no celular ou e-mail) = conta A PAGAR: preenche a conta do mês, não lança gasto.
// O mesmo boleto chega por dois caminhos; aqui ele é reconhecido e só completa o que faltava (vencimento, código, Pix).
import { dueDateOf, instanceId, instancesFor } from "./bills.ts";
import { addDays, daysBetween, monthOf, shiftMonth } from "./dates.ts";
import { parseBRL } from "./money.ts";
import { loose } from "./payees.ts";
import { normalize } from "./text.ts";
import type { Bill, BillInstance } from "./types.ts";

const MONEY = /R\$\s*(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})/;

/** "Você tem um novo boleto" / "COPEL-DIS - R$ 123,45" -> quem cobra e quanto. null = não é aviso de boleto novo. */
export function boletoNotice(title: string, text: string): { payee: string; amount: number } | null {
  const n = normalize(`${title}. ${text}`);
  if (!/NOVO BOLETO|BOLETO (FOI )?(EMITIDO|ENCONTRADO|GERADO)/.test(n) || /AGENDAD|\bPAGO\b|PAGAMENTO|ESTORN/.test(n)) return null;
  const m = MONEY.exec(text) ?? MONEY.exec(title);
  const amount = m ? parseBRL(m[1]) ?? 0 : 0;
  if (amount <= 0) return null;
  const by = /emitido por\s+(.+?)(?:\s*[-–—:,]?\s*(?:no valor|de R\$|R\$)|[.!]|$)/i.exec(text)?.[1];
  const before = text.slice(0, MONEY.exec(text)?.index ?? 0).replace(/\s+(no valor )?de\s*$/i, "").replace(/[\s\-–—:·|,]+$/, "").trim();
  return { payee: (by ?? before) || "Boleto", amount };
}

export interface Boleto {
  amount: number | null;
  date: string; // quando chegou
  dueDate?: string | null;
  barcode?: string | null;
  pix?: string | null;
  from?: string | null; // e-mail de quem mandou
  source: "claude" | "celular";
}

/**
 * remove: a conta do mês errado, que volta a ficar vazia.
 * clash: o que já está na conta e é diferente deste boleto (código ou valor). Pode ser golpe: NUNCA grave `inst` sem a
 * pessoa ver os dois e escolher. Com clash, `inst` é como a conta fica se ela escolher o novo.
 */
export interface Placed { inst: BillInstance; repeated: boolean; remove?: string; clash?: BillInstance }

const digits = (s: string) => s.replace(/\D/g, "");

/** O código de pagamento do boleto é outro? Um código a mais só passa se vier junto de um que já estava lá. */
export function codesDiffer(i: Pick<BillInstance, "barcode" | "pix">, b: Pick<Boleto, "barcode" | "pix">): boolean {
  if (!(i.barcode || i.pix) || !(b.barcode || b.pix)) return false;
  const bar = i.barcode && b.barcode ? digits(i.barcode) === digits(b.barcode) : null;
  const pix = i.pix && b.pix ? i.pix.trim() === b.pix.trim() : null;
  return bar === false || pix === false || (bar === null && pix === null);
}

/** Quem mandou o boleto. O endereço vem na frente do assunto (o banco só aceita do carteiro os campos que já conhece). */
export function senderOf(emailSubject: string | undefined): { from: string | null; subject: string } {
  const m = /^([^\s@]+@[^\s@]+) · ?(.*)$/.exec(emailSubject ?? "");
  return m ? { from: m[1], subject: m[2] } : { from: null, subject: emailSubject ?? "" };
}

/** Onde este boleto entra na conta fixa. null = o mês dele já está pago com outro valor (você decide). */
export function placeBoleto(b: Boleto, bill: Bill, existing: BillInstance[]): Placed | null {
  const m0 = monthOf(b.date);
  const near = [-1, 0, 1, 2].map((k) => shiftMonth(m0, k));
  const mine = (m: string) => instancesFor(m, [{ ...bill, active: true }], existing).find((i) => i.billId === bill.id)!;
  const coded = !!(b.barcode || b.pix);
  const extra = { ...(b.barcode ? { barcode: b.barcode } : {}), ...(b.pix ? { pix: b.pix } : {}), ...(coded && b.from ? { codeFrom: b.from } : {}) };
  // os códigos do outro boleto não podem sobrar misturados com os deste
  const only = { barcode: b.barcode ?? undefined, pix: b.pix ?? undefined, codeFrom: (coded && b.from) || undefined };
  const real = b.dueDate ? { dueDate: b.dueDate, dueReal: true } : {};

  const same = existing.find((i) => i.billId === bill.id && near.includes(i.month) && (b.amount == null ? i.boletoAt != null : i.amount === b.amount)
    && (b.dueDate && i.dueReal ? Math.abs(daysBetween(i.dueDate!, b.dueDate)) <= 5
      : i.boletoAt ? Math.abs(daysBetween(i.boletoAt, b.date)) <= 20
      : b.dueDate ? i.month === monthOf(b.dueDate)
      : (i.dueDate ?? dueDateOf(i.month, bill.dueDay)) >= b.date));
  if (same) {
    if (codesDiffer(same, b)) return { inst: { ...same, ...only, ...real }, repeated: true, clash: same };
    const month = b.dueDate ? monthOf(b.dueDate) : same.month;
    if (same.paid || month === same.month) return { inst: { ...same, ...extra, ...real }, repeated: true };
    const right = mine(month); // o aviso não dizia o vencimento e eu chutei o mês; o e-mail diz
    if (right.paid || right.amount != null || right.barcode || right.pix) return { inst: { ...same, ...extra, ...real }, repeated: true };
    return { inst: { ...same, id: instanceId(bill.id, month), month, ...extra, ...real }, repeated: true, remove: same.id };
  }

  const fill = (i: BillInstance): Placed => {
    const other = codesDiffer(i, b) || (!!(i.boletoAt || i.barcode || i.pix) && i.amount != null && b.amount != null && i.amount !== b.amount);
    return { inst: { ...i, amount: b.amount ?? i.amount ?? null, boletoAt: b.date, source: b.source, ...(other ? only : extra), ...real }, repeated: false, ...(other ? { clash: i } : {}) };
  };
  if (b.dueDate) {
    const i = mine(monthOf(b.dueDate));
    return i.paid ? null : fill(i);
  }
  // sem vencimento: o primeiro mês em aberto, ainda sem valor, que vence daqui pra frente
  for (const m of near.slice(1)) {
    const i = mine(m);
    if (!i.paid && i.amount == null && (i.dueDate ?? "") >= b.date) return fill(i);
  }
  return null;
}

/** Boleto que não é de nenhuma conta fixa: entra como conta avulsa. */
export function looseBoleto(id: string, payee: string, b: Boleto, accountId?: string): BillInstance {
  const due = b.dueDate ?? addDays(b.date, 10);
  return {
    id: `avulsa_${id}`, billId: null, month: monthOf(due), name: payee, amount: b.amount, dueDate: due, ...(b.dueDate ? { dueReal: true } : {}),
    ...(accountId ? { accountId } : {}), categoryId: null, boletoAt: b.date, source: b.source,
    ...(b.barcode ? { barcode: b.barcode } : {}), ...(b.pix ? { pix: b.pix } : {}), ...((b.barcode || b.pix) && b.from ? { codeFrom: b.from } : {}),
  };
}

/** "Pagamento de boleto realizado": quanto. null = não é (agendado, não pago, lembrete...). */
export function boletoPaid(title: string, text: string): number | null {
  const n = loose(`${title}. ${text}`);
  if (!/\bBOLETO\b/.test(n) || /AGENDAD|ESTORN|\bNAO\b|\bVENCE|NOVO BOLETO|FATURA/.test(n)) return null;
  if (!/PAGAMENTO.*(REALIZAD|EFETUAD|CONFIRMAD|CONCLUID|APROVAD)|BOLETO.*\bPAGO\b|VOCE PAGOU/.test(n)) return null;
  const m = MONEY.exec(`${title} ${text}`);
  return m ? parseBRL(m[1]) || null : null;
}
