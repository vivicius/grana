// Notificações do Nubank que o celular manda (MacroDroid) viram lançamentos.
// Os formatos variam; o leitor é tolerante e, na dúvida, deixa para você revisar em vez de lançar errado.
import { billForCharge } from "./bills.ts";
import { boletoNotice, boletoPaid, placeBoleto } from "./boletos.ts";
import { cleanName } from "./importer.ts";
import { today } from "./dates.ts";
import { categoryForName } from "./memory.ts";
import { brl, parseBRL } from "./money.ts";
import { guessBill } from "./payees.ts";
import { matchRule } from "./rules.ts";
import { normalize } from "./text.ts";
import type { Account, Bill, BillInstance, Category, InboxItem, Rule, Tx } from "./types.ts";

export interface NotifParse { kind: "despesa" | "receita"; on: "cartao" | "conta"; amount: number; party: string }

const MONEY = /R\$\s*(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})/;
// mexe em dinheiro, mas não é um gasto/entrada: não lança
const IGNORE = /RENDEU|RENDIMENTO|LIMITE|RECUSAD|NEGAD|NAO (FOI )?APROVAD|NAO AUTORIZAD|NAO CONCLUID|CODIGO|SENHA|CASHBACK/;
// mexe em dinheiro de um jeito que eu não lanço sozinho (fatura, caixinha, investimento, estorno, boleto): você revisa
const REVIEW = /FATURA|ESTORN|AGENDAD|BOLETO|CAIXINHA|GUARDO|GUARDAD|RESGAT|APLICAC|INVESTI|CRIPTO|BITCOIN|BDR|DEVOLV/;
// aviso de cotação (alerta de preço do Nubank Cripto, dólar, ações): fala de um ativo que subiu/caiu/atingiu um valor,
// sem nenhuma ação sua (compra, venda, Pix...). Só informa: não lança nem pede revisão.
const ASSET = /CRIPTO|BITCOIN|\bBTC\b|ETHEREUM|\bETH\b|SOLANA|\bUSDC\b|\bXRP\b|LITECOIN|CARDANO|DOGECOIN|\bDOLAR\b|\bACOES\b|COTAC|ALERTA DE PRECO|PRECO D[OA]\b/;
const MOVE = /SUBIU|SUBIRAM|SUBINDO|CAIU|CAIRAM|CAINDO|VALORIZ|DESVALORIZ|\bALTA\b|\bQUEDA\b|COTAD|COTAC|ATINGIU|CHEGOU A|VARIA|VALENDO|\bVALE\b|\d\s?%|ALERTA/;
const ACTION = /\bCOMPRAS?\b|COMPROU|COMPRAD|\bVENDAS?\b|VENDEU|VENDID|APLIC|RESGAT|INVESTIU|\bPIX\b|TRANSFER|RECEB|PAGAMENTO|PAGOU|DEBITAD|CONCLUID|REALIZAD|EFETUAD/;
const END =/\s*(?:[.!;]|,|\s(?:PARA O CARTAO|NO CARTAO|COM O CARTAO|COM SEU CARTAO|NO CREDITO|NO DEBITO|VIA|FOI|ESTA|ESTÁ|EM\s+\d)\b|$)/;

function after(n: string, from: number, word: RegExp): string {
  const m = word.exec(n.slice(from));
  if (!m) return "";
  const rest = n.slice(from + m.index + m[0].length);
  const end = END.exec(rest);
  return rest.slice(0, end ? end.index : undefined).trim();
}

/** Lê uma notificação. "ignorar" = não é movimento; null = movimento que não sei lançar sozinho. */
export function parseNubank(title: string, text: string): NotifParse | "ignorar" | null {
  const n = normalize(`${title}. ${text}`);
  const m = MONEY.exec(n);
  if (!m) return "ignorar";
  if (IGNORE.test(n)) return "ignorar";
  if (ASSET.test(n) && MOVE.test(n) && !ACTION.test(n)) return "ignorar";
  if (REVIEW.test(n)) return null;
  const amount = parseBRL(m[1]);
  if (!amount || amount <= 0) return null;
  const pos = m.index + m[0].length;
  const pix = /\bPIX\b|TRANSFER/.test(n);
  if (pix && /RECEB/.test(n)) return { kind: "receita", on: "conta", amount, party: after(n, pos, /\bDE\s+/) };
  if (/PIX NO CREDITO|PIX (NO|COM O) CARTAO/.test(n)) return { kind: "despesa", on: "cartao", amount, party: after(n, pos, /\bPARA\s+/) };
  if (pix && /ENVI|REALIZ|FEZ|PAGOU|PAGAMENTO/.test(n)) return { kind: "despesa", on: "conta", amount, party: after(n, pos, /\bPARA\s+/) };
  if (/COMPRA|APROVAD|NUPAY/.test(n)) {
    return { kind: "despesa", on: /DEBITO/.test(n) ? "conta" : "cartao", amount, party: after(n, pos, /\b(?:APROVAD[AO]\s+)?(?:EM|NO ESTABELECIMENTO|NA LOJA)\s+(?!\d+\s*X\b)/) }; // "em 1x" é parcela, não a loja
  }
  return null;
}

/** Rascunho de lançamento para uma notificação que ficou para revisar (abre a tela de lançar já preenchida).
 *  Categoria: a da regra, ou a do mesmo nome da última vez, e na falta delas Alimentação (gasto). */
export function notificationPreset(item: InboxItem, ctx: NotifCtx): {
  kind: "despesa" | "receita"; amount: number | null; accountId?: string; name: string; date: string; categoryId: string | null;
} {
  const n = normalize(`${item.title ?? ""}. ${item.text ?? ""}`);
  const p = parseNubank(item.title ?? "", item.text ?? "");
  const m = MONEY.exec(n);
  const kind = p && p !== "ignorar" ? p.kind : /RECEB|ESTORN|DEVOLV|RESGAT/.test(n) ? "receita" : "despesa";
  const amount = p && p !== "ignorar" ? p.amount : m ? parseBRL(m[1]) : null;
  const on = p && p !== "ignorar" ? p.on : kind === "receita" ? "conta" : /CARTAO|CREDITO|FATURA/.test(n) ? "cartao" : "conta";
  const accountId = ctx.accounts.find((a) => a.type === on && !a.archived)?.id;
  const party = p && p !== "ignorar" ? p.party : "";
  const rule = party ? matchRule(ctx.rules, party, kind === "despesa" ? -(amount ?? 0) : amount ?? 0) : null;
  const name = rule?.name || (party ? cleanName(party) : "");
  const usable = (id: string | null | undefined) => id && ctx.categories.some((c) => c.id === id && c.kind === kind) ? id : null;
  const food = ctx.categories.find((c) => c.kind === "despesa" && (c.id === "alimentacao" || normalize(c.name).startsWith("ALIMENT")))?.id ?? null;
  const categoryId = usable(rule?.categoryId) ?? (name ? categoryForName(name, ctx.txs, ctx.categories, kind) : null) ?? (kind === "despesa" ? food : null);
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  return { kind, amount: amount && amount > 0 ? amount : null, accountId, name, date: today(new Date(when || Date.now())), categoryId };
}

/** Texto do aviso "lançado" (o celular avisa sem som). */
export function launchNote(tx: Tx, accName: string, catName: string | null, billPaid = false): { title: string; body: string } {
  const v = brl(Math.abs(tx.amount));
  return {
    title: tx.kind === "receita" ? `Entrou: ${tx.name} ${v}` : `Lançado: ${tx.name} ${v}`,
    body: tx.kind === "transferencia" ? `Saiu de ${accName} para a fatura do cartão`
      : `${accName} · ${catName ?? "sem categoria (toque para escolher)"}${billPaid ? " · conta do mês paga" : ""}`,
  };
}

/** Texto do aviso "chegou o boleto de uma conta fixa". */
export function boletoNote(inst: BillInstance, name: string): { title: string; body: string } {
  const [, m, d] = (inst.dueDate ?? "").split("-");
  return { title: `Boleto: ${name} ${brl(inst.amount ?? 0)}`, body: `Já está nas contas a pagar${d ? ` · vence ${inst.dueReal ? "" : "por volta de "}${d}/${m}` : ""}` };
}

/** Contas fixas são opcionais: com elas, a cobrança de uma conta paga a conta em vez de virar outro gasto. */
export interface NotifCtx { accounts: Account[]; rules: Rule[]; categories: Category[]; txs: Tx[]; bills?: Bill[]; billInstances?: BillInstance[] }
export type NotifResult =
  | { status: "lancar"; tx: Tx; parsed?: NotifParse; billPaid?: BillInstance; peer?: Tx } // billPaid: a conta do mês, já marcada como paga (gravar junto); peer: a outra ponta (pagamento da fatura)
  | { status: "boleto"; inst: BillInstance; name: string; repeated: boolean; tx?: undefined; parsed?: undefined; billPaid?: undefined; peer?: undefined } // conta a pagar: preenche a do mês, sem gasto
  | { status: "repetida" | "revisar" | "ignorar"; tx?: undefined; parsed?: NotifParse; billPaid?: undefined; peer?: undefined };

const WINDOW = 10 * 60_000; // 10 min: a mesma compra avisada de novo, ou lançada à mão na hora

// "Recebemos seu pagamento no valor de R$ 450,00" = você pagou a fatura: sai da conta, entra no cartão
const INVOICE_PAID = /RECEBEMOS (O )?SEU PAGAMENTO|PAGAMENTO (DA FATURA |DE FATURA )?(FOI )?(RECEBIDO|CONFIRMADO|REALIZADO|EFETUADO)|FATURA (FOI )?PAGA\b/;

/** Pagamento da fatura avisado pelo Nubank: valor em centavos, ou null se não é isso. */
export function invoicePayment(title: string, text: string): number | null {
  const n = normalize(`${title}. ${text}`);
  if (!INVOICE_PAID.test(n) || /\bPIX\b|BOLETO|ESTORN|AGENDAD/.test(n)) return null;
  // "pagamento realizado" sozinho pode ser qualquer conta: só vale com "fatura" ou o "recebemos seu pagamento" do cartão
  if (!/FATURA|RECEBEMOS (O )?SEU PAGAMENTO/.test(n)) return null;
  const m = MONEY.exec(n);
  const v = m ? parseBRL(m[1]) ?? 0 : 0;
  return v > 0 ? v : null;
}

const DAY = 86_400_000;

function invoiceTx(item: InboxItem, ctx: NotifCtx, amount: number): NotifResult {
  const from = ctx.accounts.find((a) => a.type === "conta" && !a.archived);
  const to = ctx.accounts.find((a) => a.type === "cartao" && !a.archived);
  if (!from || !to) return { status: "revisar" };
  const id = item.id.startsWith("ntf_") ? item.id : `ntf_${item.id}`;
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  const date = today(new Date(when));
  // já lançado (à mão, pelo extrato ou pela fatura): mesmo valor da conta para o cartão, até 3 dias de distância
  const twin = ctx.txs.find((t) => t.id === id || (t.kind === "transferencia" && t.status === "ok" && Math.abs(t.amount) === amount
    && ((t.accountId === from.id && t.peerAccountId === to.id) || (t.accountId === to.id && t.peerAccountId === from.id))
    && Math.abs(Date.parse(t.date) - Date.parse(date)) <= 3 * DAY));
  if (twin) return { status: "repetida" };
  const name = "Pagamento da fatura";
  const common = { date, kind: "transferencia" as const, categoryId: null, name, description: `${item.title ?? ""} · ${item.text ?? ""}`.trim(), status: "ok" as const, source: "notificacao" as const, transferId: id, createdAt: when };
  const tx: Tx = { ...common, id, accountId: from.id, peerAccountId: to.id, amount: -amount };
  const peer: Tx = { ...common, id: `${id}_e`, accountId: to.id, peerAccountId: from.id, amount };
  return { status: "lancar", tx, peer };
}

export function notificationTx(item: InboxItem, ctx: NotifCtx): NotifResult {
  const paid = invoicePayment(item.title ?? "", item.text ?? "");
  if (paid) return invoiceTx(item, ctx, paid);
  const at = today(new Date(item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt));
  const boleto = boletoNotice(item.title ?? "", item.text ?? "");
  if (boleto) {
    const bill = guessBill(boleto.payee, ctx.bills ?? [], ctx.categories);
    const put = bill && placeBoleto({ amount: boleto.amount, date: at, source: "celular" }, bill, ctx.billInstances ?? []);
    return put ? { status: "boleto", inst: put.inst, name: bill.name, repeated: put.repeated } : { status: "revisar" };
  }
  // boleto pago: só lanço sozinho quando é o de uma conta da lista
  const paidSlip = boletoPaid(item.title ?? "", item.text ?? "");
  const slipBill = paidSlip && ctx.bills?.length
    ? billForCharge({ amount: paidSlip, date: at, accType: "conta", text: `${item.title ?? ""} ${item.text ?? ""}` }, ctx.bills, ctx.billInstances ?? [], ctx.accounts) : null;
  const p: NotifParse | "ignorar" | null = paidSlip && slipBill ? { kind: "despesa", on: "conta", amount: paidSlip, party: slipBill.name } : parseNubank(item.title ?? "", item.text ?? "");
  if (p === "ignorar") return { status: "ignorar" };
  if (!p) return { status: "revisar" };
  const acc = ctx.accounts.find((a) => a.type === p.on && !a.archived);
  if (!acc) return { status: "revisar", parsed: p };
  const id = item.id.startsWith("ntf_") ? item.id : `ntf_${item.id}`;
  const amount = p.kind === "despesa" ? -p.amount : p.amount;
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  const twin = ctx.txs.find((t) => t.id === id || (t.accountId === acc.id && t.amount === amount && t.status === "ok"
    && ["notificacao", "manual", "atalho"].includes(t.source) && Math.abs(t.createdAt - when) <= WINDOW));
  if (twin) return { status: "repetida", parsed: p };
  const date = today(new Date(when));
  // é a cobrança de uma conta fixa? já paga na lista = a mesma coisa (não lança); ainda aberta = este é o pagamento dela
  const hit = p.kind === "despesa" && ctx.bills?.length
    ? billForCharge({ amount: p.amount, date, accType: acc.type, text: `${item.title ?? ""} ${item.text ?? ""}` }, ctx.bills, ctx.billInstances ?? [], ctx.accounts)
    : null;
  if (hit?.inst.paid) return { status: "repetida", parsed: p };
  const rule = matchRule(ctx.rules, p.party, amount);
  const fallback = p.kind === "receita" ? "Pix recebido" : p.on === "conta" ? "Pix enviado" : "Compra no cartão";
  const name = hit?.name || rule?.name || (p.party ? cleanName(p.party) : fallback);
  const description = `${item.title ?? ""} · ${item.text ?? ""}`.trim();
  const tx: Tx = {
    id, date, amount, accountId: acc.id, kind: p.kind,
    categoryId: (hit ? hit.inst.categoryId ?? hit.bill?.categoryId : null) ?? rule?.categoryId ?? categoryForName(name, ctx.txs, ctx.categories, p.kind),
    name, description, status: "ok", source: "notificacao", createdAt: when,
    ...(hit ? { billInstanceId: hit.inst.id } : {}),
  };
  if (hit) return { status: "lancar", tx, parsed: p, billPaid: { ...hit.inst, paid: true, txId: id, autoDebitFailed: false } };
  return { status: "lancar", tx, parsed: p };
}

// ── Aprender com as suas correções ────────────────────────────────────────────────────────────────────────

/** A loja/pessoa de um lançamento que veio de notificação, lida de novo do texto guardado ("título · texto"). */
export function notificationParty(description: string): string {
  const i = description.indexOf(" · ");
  const p = i >= 0 ? parseNubank(description.slice(0, i), description.slice(i + 3)) : parseNubank("", description);
  return p && p !== "ignorar" ? p.party : "";
}

/** O trecho que a regra guarda para reconhecer a mesma loja/pessoa: sem números (filial, pedido), sem sobras nas pontas. */
export function partyPattern(party: string): string {
  return normalize(party).replace(/\d+/g, " ").replace(/\s+/g, " ").replace(/^[^A-Z]+|[^A-Z]+$/g, "").slice(0, 40);
}

/**
 * Você trocou o nome ou a categoria de um lançamento que veio de notificação: devolve a regra para as próximas
 * da mesma loja/pessoa (atualiza a que já existir) e os outros lançamentos dela que ainda estão como estava este.
 * null = não tem o que aprender (não veio de notificação, não achou a loja, ou nada mudou).
 */
export function learnFromNotification(tx: Tx, next: { name: string; categoryId: string | null }, rules: Rule[], txs: Tx[], makeId: () => string): { rule: Rule; also: Tx[] } | null {
  if (tx.source !== "notificacao" || (tx.kind !== "despesa" && tx.kind !== "receita")) return null;
  const name = next.name.trim();
  if (!name || (name === tx.name && next.categoryId === tx.categoryId)) return null;
  const pattern = partyPattern(notificationParty(tx.description));
  if (pattern.length < 2) return null;
  const old = rules.find((r) => r.amount === null && normalize(r.pattern) === pattern);
  const rule: Rule = { id: old?.id ?? makeId(), pattern, amount: null, name, categoryId: next.categoryId };
  const also = txs
    .filter((t) => t.id !== tx.id && t.source === "notificacao" && t.kind === tx.kind && t.name === tx.name && t.categoryId === tx.categoryId
      && partyPattern(notificationParty(t.description)) === pattern)
    .map((t) => ({ ...t, name, categoryId: next.categoryId }));
  return { rule, also };
}
