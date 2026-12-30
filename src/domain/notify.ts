// Notificações dos bancos que o celular manda (MacroDroid) viram lançamentos, na conta do banco que avisou.
// Os formatos variam; o leitor é tolerante e, na dúvida, deixa para você revisar em vez de lançar errado.
import { accountForBank, bankOf } from "./banks.ts";
import { billForCharge } from "./bills.ts";
import { boletoNotice, boletoPaid, placeBoleto } from "./boletos.ts";
import { cleanName } from "./importer.ts";
import { addMonths, today } from "./dates.ts";
import { categoryForName } from "./memory.ts";
import { brl, parseBRL, splitCents } from "./money.ts";
import { guessBill, loose } from "./payees.ts";
import { matchRule } from "./rules.ts";
import { normalize } from "./text.ts";
import type { Account, Bill, BillInstance, Category, InboxItem, Rule, Tx } from "./types.ts";

export interface NotifParse { kind: "despesa" | "receita"; on: "cartao" | "conta"; amount: number; party: string; installments?: number } // installments: "em 3x" (amount é o total)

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

/**
 * Compra parcelada: "R$ 300,00 em 3x" -> 3. null = à vista; "duvida" = fala de parcelas de um jeito que não dá para
 * saber o valor de cada uma ("3x de R$ 100,00", com juros): fica para revisar.
 */
function timesOf(n: string, pos: number): number | "duvida" | null {
  const t = n.replace(/\bEM ATE \d{1,2} ?(?:X\b|VEZES|PARCELAS)/g, " "); // "parcele em até 12x" é propaganda
  const many = [...t.matchAll(/\bEM (\d{1,2}) ?X\b|\b(\d{1,2}) ?X (?:DE|SEM|COM|NO)\b|\b(\d{1,2}) (?:VEZES|PARCELAS)\b/g)].some((m) => Number(m[1] ?? m[2] ?? m[3]) > 1);
  if (!many && !/PARCELAD/.test(t)) return null;
  const k = Number(/^ EM (\d{1,2}) ?(?:X\b|VEZES|PARCELAS)/.exec(n.slice(pos))?.[1] ?? 0);
  return k > 1 && k <= 24 && !/COM JUROS|ACRESCIMO/.test(n) ? k : k === 1 && !many ? null : "duvida";
}

/** Põe as parcelas na compra lida. null = fica para revisar. */
function withTimes(p: NotifParse, n: string, pos: number): NotifParse | null {
  const k = timesOf(n, pos);
  if (k === null) return p;
  return k === "duvida" || p.on !== "cartao" ? null : { ...p, installments: k };
}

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
  if (/PIX NO CREDITO|PIX (NO|COM O) CARTAO/.test(n)) return withTimes({ kind: "despesa", on: "cartao", amount, party: after(n, pos, /\bPARA\s+/) }, n, pos);
  if (pix && /ENVI|REALIZ|FEZ|PAGOU|PAGAMENTO/.test(n)) return { kind: "despesa", on: "conta", amount, party: after(n, pos, /\bPARA\s+/) };
  if (/COMPRA|APROVAD|NUPAY/.test(n)) {
    return withTimes({ kind: "despesa", on: /DEBITO/.test(n) ? "conta" : "cartao", amount, party: after(n, pos, /\b(?:APROVAD[AO]\s+)?(?:EM|NO ESTABELECIMENTO|NA LOJA)\s+(?!\d+\s*(?:X\b|VEZES|PARCELAS))/) }, n, pos); // "em 1x" é parcela, não a loja
  }
  return null;
}

// ── Outros bancos ───────────────────────────────────────────────────────────────────────────────────────
// Cada banco escreve de um jeito e muda sem avisar. A leitura é pelo sentido (recebeu, comprou, enviou), e o que
// sobrar de dúvida fica para revisar, em vez de virar lançamento errado.
const LEFTOVER = /\b(?:SEU |SUA )?(?:LIMITE|SALDO)[^R$]{0,40}R\$\s*[\d.,]+/g; // "Limite disponível R$ 1.234,00" no fim do aviso
const IGNORE_ANY = /RECUSAD|NEGAD|NAO (FOI )?(APROVAD|AUTORIZAD|REALIZAD|CONCLUID|EFETUAD)|CANCELAD|CODIGO|SENHA|\bTOKEN\b|CASHBACK|RENDEU|RENDIMENTO|LIMITE|PRE-? ?APROVAD|EMPRESTIMO|CREDITO PESSOAL|CONTRATE|SIMULE|GANHE|CONCORRA|SORTEIO|DESCONTO|OFERTA|APROVEITE/;
const REVIEW_ANY = /FATURA|ESTORN|AGENDAD|BOLETO|RESGAT|APLICAC|INVESTI|DEVOLV|CRIPTO|BITCOIN|\bBDR\b|\bVENCE/;
const NOT_NAME = /^(?:EM|NO|NA|DE|DO|DA|PARA|FOI|COM|VIA|AS|A|O|NAO|APROVAD[AO]|REALIZAD[AO]|EFETUAD[AO]|CARTAO|FINAL|\d.*)$/;
const clean = (s: string) => s.replace(/\s+(?:FOI )?(?:REALIZAD|APROVAD|EFETUAD|CONCLUID|CONFIRMAD|ENVIAD)[OA](?: COM SUCESSO)?[\s.!]*$/, "").replace(/^[\s\-–—:,.*|]+/, "").replace(/[\s\-–—:,.*|]+$/, "").trim();
const named = (s: string) => { const c = clean(s); return c.length > 1 && !NOT_NAME.test(c.split(" ")[0]) && !NOT_NAME.test(c) ? c : ""; };

function buyer(n: string, start: number, pos: number): string {
  const rest = n.slice(pos);
  // "R$ 45,90 em PADARIA", "..., em 10/12/26, às 14:32, em PADARIA, aprovada"
  const inShop = after(n, pos, /\b(?:EM|NO ESTABELECIMENTO|NA LOJA|ESTABELECIMENTO:?|LOCAL:?)\s+(?!\d)/);
  if (named(inShop)) return named(inShop);
  // "VALOR DE R$ 45,90 PADARIA CIDADE."
  const right = named((/^\s+[^.,;]+/.exec(rest)?.[0] ?? "").replace(/\s+(?:EM\s+)?\d{1,2}\/\d.*$/, ""));
  if (right) return right;
  // "COMPRA APROVADA NO SEU CARTAO FINAL 1234 - PADARIA VALOR R$ 45,90" e "COMPRA APROVADA PADARIA R$ 45,90"
  const before = clean(n.slice(0, start).replace(/\s*(?:NO VALOR DE|VALOR DE|VALOR:?|DE)\s*$/, ""));
  const dash = named(before.split(/\s[-–—]\s/).slice(1).pop() ?? "");
  if (dash && !/CARTAO|FINAL \d/.test(dash)) return dash;
  const tail = named(/(?:APROVADA|REALIZADA|EFETUADA)[:.]?\s+([^.]*)$/.exec(before)?.[1] ?? "");
  return tail && !/CARTAO|FINAL|DEBITO|CREDITO/.test(tail) ? tail : "";
}

/** Aviso de um banco que não é o Nubank. Mesmas respostas do parseNubank. */
export function parseBank(title: string, text: string): NotifParse | "ignorar" | null {
  const n = normalize(`${title}. ${text}`).replace(LEFTOVER, " ").replace(/\s+/g, " ");
  const m = MONEY.exec(n);
  if (!m || IGNORE_ANY.test(n)) return "ignorar";
  if (ASSET.test(n) && MOVE.test(n) && !ACTION.test(n)) return "ignorar";
  if (REVIEW_ANY.test(n)) return null;
  const amount = parseBRL(m[1]);
  if (!amount || amount <= 0) return null;
  const pos = m.index + m[0].length;
  const person = (word: RegExp, whole: RegExp) => named(after(n, pos, word)) || named((whole.exec(n)?.[1] ?? "").replace(/\s+(?:NO VALOR|VALOR|DE R\$|R\$).*$/, ""));
  if (/RECEB(EU|EMOS|ID)|CREDITAD|DEPOSITO|CREDITO EM CONTA|CAIU NA (SUA )?CONTA|\bSALARIO\b/.test(n)) {
    return { kind: "receita", on: "conta", amount, party: person(/\bDE\s+(?!R\$)/, /(?:RECEBID[OA]|PIX|TRANSFERENCIA|TED)\s+DE\s+(?!R\$)([^.,;]+)/) };
  }
  if (/\bPIX\b|TRANSFER|\bTED\b|\bDOC\b/.test(n) && /ENVI|REALIZ|EFETU|FEZ|PAGOU|PAGAMENTO|CONCLUID|DEBITAD/.test(n)) {
    return { kind: "despesa", on: "conta", amount, party: person(/\bPARA\s+(?!R\$)/, /\bPARA\s+(?!R\$)([^.,;]+)/) };
  }
  if (/\bSAQUE\b/.test(n)) return { kind: "despesa", on: "conta", amount, party: "SAQUE" };
  if (/COMPRA|TRANSACAO/.test(n)) {
    return withTimes({ kind: "despesa", on: /DEBITO/.test(n) && !/CREDITO/.test(n) ? "conta" : "cartao", amount, party: buyer(n, m.index, pos) }, n, pos);
  }
  if (/DEBITO AUTOMATICO|DEBITAD|PAGAMENTO (REALIZAD|EFETUAD|CONFIRMAD|CONCLUID|APROVAD)|VOCE PAGOU|TARIFA/.test(n)) {
    return { kind: "despesa", on: "conta", amount, party: person(/\b(?:PARA|DE|A|EM)\s+(?!R\$|\d)/, /(?:DEBITO AUTOMATICO|PAGAMENTO(?: [A-Z]+ID[OA]| [A-Z]+AD[OA])?)\s*(?:DE|PARA|:|-)\s+(?!R\$)([^.,;]+)/) };
  }
  return null;
}

/** Lê o aviso com o leitor do banco que mandou (sem saber o banco: Nubank, como sempre foi). */
export const parseNotice = (title: string, text: string, bank: string | null) => (!bank || bank === "nubank" ? parseNubank(title, text) : parseBank(title, text));

/** De que banco é o aviso: pelo aplicativo que o MacroDroid informou, ou pelo título. */
export const bankOfItem = (it: Pick<InboxItem, "app" | "title">): string | null => (bankOf(it.app) ?? (it.app ? null : bankOf(it.title)))?.id ?? null;

/** Rascunho de lançamento para uma notificação que ficou para revisar (abre a tela de lançar já preenchida).
 *  Categoria: a da regra, ou a do mesmo nome da última vez, e na falta delas Alimentação (gasto). */
export function notificationPreset(item: InboxItem, ctx: NotifCtx): {
  kind: "despesa" | "receita"; amount: number | null; accountId?: string; name: string; date: string; categoryId: string | null; installments?: number;
} {
  const n = normalize(`${item.title ?? ""}. ${item.text ?? ""}`);
  const bank = bankOfItem(item);
  const p = parseNotice(item.title ?? "", item.text ?? "", bank);
  const m = MONEY.exec(n);
  const kind = p && p !== "ignorar" ? p.kind : /RECEB|ESTORN|DEVOLV|RESGAT/.test(n) ? "receita" : "despesa";
  const amount = p && p !== "ignorar" ? p.amount : m ? parseBRL(m[1]) : null;
  const on = p && p !== "ignorar" ? p.on : kind === "receita" ? "conta" : /CARTAO|CREDITO|FATURA/.test(n) ? "cartao" : "conta";
  const accountId = (accountForBank(ctx.accounts, on, bank) ?? ctx.accounts.find((a) => a.type === on && !a.archived))?.id;
  const party = p && p !== "ignorar" ? p.party : "";
  const rule = party ? matchRule(ctx.rules, party, kind === "despesa" ? -(amount ?? 0) : amount ?? 0) : null;
  const name = rule?.name || (party ? cleanName(party) : "");
  const usable = (id: string | null | undefined) => id && ctx.categories.some((c) => c.id === id && c.kind === kind) ? id : null;
  const food = ctx.categories.find((c) => c.kind === "despesa" && (c.id === "alimentacao" || normalize(c.name).startsWith("ALIMENT")))?.id ?? null;
  const categoryId = usable(rule?.categoryId) ?? (name ? categoryForName(name, ctx.txs, ctx.categories, kind) : null) ?? (kind === "despesa" ? food : null);
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  return { kind, amount: amount && amount > 0 ? amount : null, accountId, name, date: today(new Date(when || Date.now())), categoryId, ...(p && p !== "ignorar" && p.installments ? { installments: p.installments } : {}) };
}

/** Texto do aviso "lançado" (o celular avisa sem som). */
export function launchNote(tx: Tx, accName: string, catName: string | null, billPaid = false): { title: string; body: string } {
  const v = `${tx.installment ? `${tx.installment.total}× de ` : ""}${brl(Math.abs(tx.amount))}`;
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
  | { status: "lancar"; tx: Tx; parsed?: NotifParse; billPaid?: BillInstance; peer?: Tx; more?: Tx[] } // more: as próximas parcelas, previstas; billPaid: a conta do mês, já marcada como paga (gravar junto); peer: a outra ponta (pagamento da fatura)
  | { status: "boleto"; inst: BillInstance; name: string; repeated: boolean; tx?: undefined; parsed?: undefined; billPaid?: undefined; peer?: undefined } // conta a pagar: preenche a do mês, sem gasto
  | { status: "repetida" | "revisar" | "ignorar"; tx?: undefined; parsed?: NotifParse; billPaid?: undefined; peer?: undefined };

const WINDOW = 10 * 60_000; // 10 min: a mesma compra avisada de novo, ou lançada à mão na hora (se o nome também for o mesmo)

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

function invoiceTx(item: InboxItem, ctx: NotifCtx, amount: number, bank: string | null): NotifResult {
  const to = accountForBank(ctx.accounts, "cartao", bank);
  const contas = ctx.accounts.filter((a) => a.type === "conta" && !a.archived);
  const from = accountForBank(ctx.accounts, "conta", bank) ?? (contas.length === 1 ? contas[0] : null);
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

const words = (s: string) => new Set(normalize(s).split(/[^A-Z]+/).filter((w) => w.length > 2));

/**
 * Pix de um banco seu para outro seu: os dois bancos avisam, e não é gasto nem entrada.
 * Só junta quando é o mesmo valor, em até 10 minutos, em contas diferentes, e os dois avisos falam da mesma pessoa (você).
 */
function ownTransfer(p: NotifParse, acc: Account, when: number, ctx: NotifCtx): Tx | null {
  if (p.on !== "conta" || !p.party) return null;
  const mine = words(p.party);
  const want = p.kind === "despesa" ? p.amount : -p.amount;
  return ctx.txs.find((t) => {
    if (t.source !== "notificacao" || t.status !== "ok" || t.transferId || t.billInstanceId || t.accountId === acc.id || t.amount !== want) return false;
    if (Math.abs(t.createdAt - when) > WINDOW || ctx.accounts.find((a) => a.id === t.accountId)?.type !== "conta") return false;
    const theirs = words(notificationParty(t.description));
    return [...mine].filter((w) => theirs.has(w)).length >= Math.min(2, mine.size, theirs.size || 9);
  }) ?? null;
}

type Same = "sim" | "nao" | "talvez";

/**
 * Este lançamento, de mesmo valor e na mesma hora, é a mesma coisa que o aviso? Só "sim" quando o nome é o mesmo.
 * Dois avisos com nomes diferentes são duas compras; no resto (nome parecido, sem nome, lançado à mão com outro nome), "talvez".
 */
function sameCharge(t: Tx, party: string, ruleName: string | undefined, bank: string | null): Same {
  if (t.source === "notificacao" && party) {
    const i = t.description.indexOf(" · ");
    const was = i >= 0 ? parseNotice(t.description.slice(0, i), t.description.slice(i + 3), bank) : null;
    const theirs = was && was !== "ignorar" ? loose(was.party) : "";
    if (theirs) {
      const mine = loose(party);
      if (mine === theirs) return "sim";
      const bare = (s: string) => s.replace(/\d+/g, " ").replace(/\s+/g, " ").trim();
      const [a, b] = [bare(mine), bare(theirs)];
      return !a || !b || `${a} `.startsWith(`${b} `) || `${b} `.startsWith(`${a} `) ? "talvez" : "nao"; // nome cortado, filial
    }
  }
  const names = [party, party && cleanName(party), ruleName].filter((x): x is string => !!x).map(loose);
  return names.includes(loose(t.name)) ? "sim" : "talvez";
}

export function notificationTx(item: InboxItem, ctx: NotifCtx): NotifResult {
  const bank = bankOfItem(item);
  const paid = invoicePayment(item.title ?? "", item.text ?? "");
  if (paid) return invoiceTx(item, ctx, paid, bank);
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
  const p: NotifParse | "ignorar" | null = paidSlip && slipBill ? { kind: "despesa", on: "conta", amount: paidSlip, party: slipBill.name } : parseNotice(item.title ?? "", item.text ?? "", bank);
  if (p === "ignorar") return { status: "ignorar" };
  if (!p) return { status: "revisar" };
  const acc = accountForBank(ctx.accounts, p.on, bank);
  if (!acc) return { status: "revisar", parsed: p }; // não sei de qual conta é: você escolhe
  const id = item.id.startsWith("ntf_") ? item.id : `ntf_${item.id}`;
  const full = p.kind === "despesa" ? -p.amount : p.amount;
  const parts = splitCents(full, p.installments ?? 1); // parcelada: hoje entra só a 1ª parcela
  const amount = parts[0];
  const when = item.createdAt < 1e12 ? item.createdAt * 1000 : item.createdAt;
  if (ctx.txs.some((t) => t.id === id)) return { status: "repetida", parsed: p };
  const rule = matchRule(ctx.rules, p.party, amount);
  const twins = ctx.txs.filter((t) => t.accountId === acc.id && (t.amount === amount || t.amount === full) && t.status === "ok"
    && ["notificacao", "manual", "atalho"].includes(t.source) && Math.abs(t.createdAt - when) <= WINDOW)
    .map((t) => { // compra parcelada que já está lançada à vista (ou o contrário): você decide
      const same = sameCharge(t, p.party, rule?.name, bank);
      return same === "sim" && (t.installment?.total ?? 1) !== parts.length ? "talvez" : same;
    });
  if (twins.includes("sim")) return { status: "repetida", parsed: p };
  if (twins.includes("talvez")) return { status: "revisar", parsed: p }; // pode ser outra: você decide, em vez de sumir
  const date = today(new Date(when));
  const own = ownTransfer(p, acc, when, ctx);
  if (own) {
    const link = { kind: "transferencia" as const, categoryId: null, transferId: id };
    const text = `${item.title ?? ""} · ${item.text ?? ""}`.trim();
    return {
      status: "lancar", parsed: p,
      tx: { ...link, id, date, amount, accountId: acc.id, peerAccountId: own.accountId, name: "Entre minhas contas", description: text, status: "ok", source: "notificacao", createdAt: when },
      peer: { ...own, ...link, peerAccountId: acc.id, name: "Entre minhas contas" },
    };
  }
  // é a cobrança de uma conta fixa? já paga na lista = a mesma coisa (não lança); ainda aberta = este é o pagamento dela
  const hit = p.kind === "despesa" && parts.length === 1 && ctx.bills?.length
    ? billForCharge({ amount: p.amount, date, accType: acc.type, text: `${item.title ?? ""} ${item.text ?? ""}` }, ctx.bills, ctx.billInstances ?? [], ctx.accounts)
    : null;
  if (hit?.inst.paid) return { status: "repetida", parsed: p };
  const fallback = p.kind === "receita" ? "Pix recebido" : p.on === "conta" ? "Pix enviado" : "Compra no cartão";
  const name = hit?.name || rule?.name || (p.party ? cleanName(p.party) : fallback);
  const description = `${item.title ?? ""} · ${item.text ?? ""}`.trim();
  const tx: Tx = {
    id, date, amount, accountId: acc.id, kind: p.kind,
    categoryId: (hit ? hit.inst.categoryId ?? hit.bill?.categoryId : null) ?? rule?.categoryId ?? categoryForName(name, ctx.txs, ctx.categories, p.kind),
    name, description, status: "ok", source: "notificacao", createdAt: when,
    ...(hit ? { billInstanceId: hit.inst.id } : {}),
  };
  if (parts.length > 1) {
    const total = parts.length;
    tx.installment = { group: id, n: 1, total };
    const more = parts.slice(1).map((cents, i): Tx => ({
      ...tx, id: `${id}_p${i + 2}`, date: addMonths(date, i + 1), amount: cents, status: "previsto",
      description: `${name} - Parcela ${i + 2}/${total}`, installment: { group: id, n: i + 2, total },
    }));
    return { status: "lancar", tx, parsed: p, more };
  }
  if (hit) return { status: "lancar", tx, parsed: p, billPaid: { ...hit.inst, paid: true, txId: id, autoDebitFailed: false } };
  return { status: "lancar", tx, parsed: p };
}

// ── Aprender com as suas correções ────────────────────────────────────────────────────────────────────────

/** A loja/pessoa de um lançamento que veio de notificação, lida de novo do texto guardado ("título · texto"). */
export function notificationParty(description: string): string {
  const i = description.indexOf(" · ");
  const [title, text] = i >= 0 ? [description.slice(0, i), description.slice(i + 3)] : ["", description];
  for (const read of [parseNubank, parseBank]) {
    const p = read(title, text);
    if (p && p !== "ignorar" && p.party) return p.party;
  }
  return "";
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
