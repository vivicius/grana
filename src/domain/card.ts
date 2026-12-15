import { dayOf, makeDate, monthRange, shiftMonth, today as todayFn } from "./dates.ts";
import type { Account, Tx } from "./types.ts";

export interface InvoiceRef {
  month: string; // mês de vencimento: é nele que os gastos contam
  closing: string;
  due: string;
}

/**
 * Em qual fatura cai uma compra. Compra no dia do fechamento (ou depois) já vai para a próxima.
 * Se o vencimento é antes do dia de fechamento, ele cai no mês seguinte ao fechamento.
 */
export function invoiceOf(date: string, closingDay: number, dueDay: number): InvoiceRef {
  const [y, m] = date.split("-").map(Number);
  const closeMonth = dayOf(date) < closingDay ? m : m + 1;
  const closing = makeDate(y, closeMonth, closingDay);
  const [cy, cm] = closing.split("-").map(Number);
  const due = makeDate(cy, dueDay >= closingDay ? cm : cm + 1, dueDay);
  return { month: due.slice(0, 7), closing, due };
}

export type InvoiceState = "futura" | "aberta" | "fechada" | "paga";

export interface Invoice extends InvoiceRef {
  items: Tx[]; // compras, estornos e parcelas (sem os pagamentos)
  paymentsTx: Tx[];
  purchases: number; // centavos positivos (estornos já descontados)
  payments: number;
  carried: number; // saldo não pago da fatura anterior
  total: number; // purchases + carried
  remaining: number; // total - payments
  state: InvoiceState;
}

const isPayment = (t: Tx) => t.kind === "transferencia" && t.amount > 0;

/** Fatura de uma compra: a marcada no lançamento (parcela importada), senão pela data. */
export const itemInvoiceMonth = (t: Tx, closingDay: number, dueDay: number) =>
  t.invoiceMonth ?? invoiceOf(t.date, closingDay, dueDay).month;

/** Pagamento sem fatura marcada vai para a última fatura já fechada na data do pagamento. */
export function paymentInvoiceMonth(t: Tx, closingDay: number, dueDay: number): string {
  return t.invoiceMonth ?? shiftMonth(invoiceOf(t.date, closingDay, dueDay).month, -1);
}

/**
 * Pagamento de uma fatura de antes do app (ex.: a fatura que vencia quando o app começou).
 * A dívida dela nunca foi lançada aqui, então o pagamento também não conta: nem crédito, nem saldo.
 */
export function isPreAppPayment(t: Tx, card: Account): boolean {
  if (!isPayment(t) || card.type !== "cartao") return false;
  const cd = card.closingDay ?? 7, dd = card.dueDay ?? 14;
  return paymentInvoiceMonth(t, cd, dd) < invoiceOf(card.initialDate, cd, dd).month;
}

/** Compra de uma fatura de antes do app: ela já estava na fatura que você pagou antes de começar aqui. */
export function isPreAppItem(t: Tx, card: Account): boolean {
  if (isPayment(t) || card.type !== "cartao") return false;
  const cd = card.closingDay ?? 7, dd = card.dueDay ?? 14;
  return itemInvoiceMonth(t, cd, dd) < invoiceOf(card.initialDate, cd, dd).month;
}

export function buildInvoices(card: Account, txs: Tx[], today = todayFn()): Invoice[] {
  const cd = card.closingDay ?? 7;
  const dd = card.dueDay ?? 14;
  const own = txs.filter((t) => t.accountId === card.id);
  const openMonth = invoiceOf(today, cd, dd).month;

  const items = new Map<string, Tx[]>();
  const pays = new Map<string, Tx[]>();
  const push = (map: Map<string, Tx[]>, k: string, t: Tx) => map.set(k, [...(map.get(k) ?? []), t]);
  for (const t of own) {
    if (isPreAppPayment(t, card) || isPreAppItem(t, card)) continue;
    if (isPayment(t)) push(pays, paymentInvoiceMonth(t, cd, dd), t);
    else push(items, itemInvoiceMonth(t, cd, dd), t);
  }
  // saldo inicial negativo = dívida que já existia: entra como item da fatura da data inicial
  if (card.initial) {
    const k = invoiceOf(card.initialDate, cd, dd).month;
    push(items, k, {
      id: `inicial_${card.id}`, date: card.initialDate, amount: card.initial, accountId: card.id, kind: "ajuste",
      categoryId: null, description: "Saldo inicial do cartão", name: "Saldo inicial", status: "ok", source: "inicial", createdAt: 0,
    });
  }

  const months = [...new Set([...items.keys(), ...pays.keys(), openMonth])].sort();
  if (!months.length) return [];
  const out: Invoice[] = [];
  let carried = 0;
  for (const month of monthRange(months[0], months[months.length - 1])) {
    const its = (items.get(month) ?? []).sort((a, b) => a.date.localeCompare(b.date));
    const ps = pays.get(month) ?? [];
    const purchases = -its.reduce((s, t) => s + t.amount, 0);
    const payments = ps.reduce((s, t) => s + t.amount, 0);
    const total = purchases + carried;
    const remaining = total - payments;
    const state: InvoiceState =
      month > openMonth ? "futura" : month === openMonth ? "aberta" : remaining <= 0 ? "paga" : "fechada";
    const due = makeDate(Number(month.slice(0, 4)), Number(month.slice(5, 7)), dd);
    const closing = dd >= cd ? makeDate(Number(month.slice(0, 4)), Number(month.slice(5, 7)), cd)
      : makeDate(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, cd);
    out.push({ month, closing, due, items: its, paymentsTx: ps, purchases, payments, carried, total, remaining, state });
    // fatura que já fechou: o que ficou devendo (ou o que foi pago a mais, como crédito) vai para a próxima
    carried = month < openMonth ? remaining : 0;
  }
  return out;
}
