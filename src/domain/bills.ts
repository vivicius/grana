import { addDays, daysBetween, makeDate, monthOf } from "./dates.ts";
import { normalize } from "./text.ts";
import type { Account, AccountType, Bill, BillInstance, Tx } from "./types.ts";

export const instanceId = (billId: string, month: string) => `${billId}_${month}`;
export const billTxId = (instId: string) => `bill_${instId}`;

export function dueDateOf(month: string, day: number): string {
  return makeDate(Number(month.slice(0, 4)), Number(month.slice(5, 7)), day);
}

/**
 * Lista do mês: uma instância por conta fixa ativa (virtual até ser salva) + as que já existem no mês
 * (pagas, com valor definido, avulsas achadas no Gmail…). Ordenada por vencimento.
 */
export function instancesFor(month: string, bills: Bill[], existing: BillInstance[]): BillInstance[] {
  const mine = existing.filter((i) => i.month === month);
  const byId = new Map(mine.map((i) => [i.id, i]));
  const billById = new Map(bills.map((b) => [b.id, b]));
  const out: BillInstance[] = [];
  for (const b of bills) {
    if (!b.active && !byId.has(instanceId(b.id, month))) continue;
    const id = instanceId(b.id, month);
    out.push({ id, billId: b.id, month, dueDate: dueDateOf(month, b.dueDay), ...byId.get(id) });
    byId.delete(id);
  }
  for (const i of byId.values()) {
    if (i.billId && !billById.has(i.billId)) continue; // conta fixa apagada
    out.push({ ...i, dueDate: i.dueDate ?? month + "-28" });
  }
  return out.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || a.id.localeCompare(b.id));
}

export const amountOf = (inst: BillInstance, bill?: Bill) => inst.amount ?? bill?.amount ?? null;

export type BillState = "paga" | "a-definir" | "aberta" | "hoje" | "atrasada";

export function billStatus(inst: BillInstance, bill: Bill | undefined, today: string): BillState {
  if (inst.paid) return "paga";
  if (amountOf(inst, bill) == null) return "a-definir";
  const due = inst.dueDate ?? "";
  return today < due ? "aberta" : today === due ? "hoje" : "atrasada";
}

/** O lançamento de pagar uma conta. Id fixo por instância: pagar em dois aparelhos não duplica. */
export function payBillTx(inst: BillInstance, bill: Bill | undefined, date: string, createdAt: number): Tx {
  const amount = amountOf(inst, bill) ?? 0;
  const name = inst.name ?? bill?.name ?? "Conta";
  return {
    id: billTxId(inst.id), date, amount: -Math.abs(amount), accountId: inst.accountId ?? bill?.accountId ?? "",
    kind: "despesa", categoryId: inst.categoryId ?? bill?.categoryId ?? null, description: name, name,
    status: "ok", source: "conta", billInstanceId: inst.id, createdAt,
  };
}

/** Débito automático: só a partir do vencimento, com valor definido, se o saldo cobre e se ainda não falhou. */
export function shouldAutoDebit(inst: BillInstance, bill: Bill | undefined, balance: number, today: string): boolean {
  if (!bill?.autoDebit || inst.paid || inst.autoDebitFailed) return false;
  const amount = amountOf(inst, bill);
  if (amount == null || !inst.dueDate || today < inst.dueDate) return false;
  return balance >= amount;
}

// ── Cobrança ↔ conta fixa ───────────────────────────────────────────────────────────────────────────────
// A mesma conta não pode entrar duas vezes (marcada na lista E avisada pelo banco). Uma cobrança é o pagamento
// de uma conta quando tem o mesmo valor e cai perto do vencimento:
//   no dia (±1): vale sempre ("R$ 110 no dia do Claude é o Claude");
//   até 3 dias: se sai do mesmo jeito (cartão/conta) ou o nome da conta está no texto;
//   até 7 dias: só com o nome da conta no texto.

/** Só letras e números, separados por um espaço: "CLAUDE.AI*SUB" -> "CLAUDE AI SUB". */
const loose = (s: string) => normalize(s).replace(/[^A-Z0-9]+/g, " ").trim();

/** O nome aparece no texto como palavra inteira ("Claude" em "CLAUDE.AI SUBSCRIPTION"; "Luz" não pega "LUZIA"). */
function nameIn(name: string, text: string): boolean {
  const n = loose(name);
  return n.length >= 3 && ` ${loose(text)} `.includes(` ${n} `);
}

function closeEnough(gap: number, sameWay: boolean, named: boolean): boolean {
  return gap <= 1 || (gap <= 3 && (sameWay || named)) || (gap <= 7 && named);
}

export interface Charge {
  amount: number; // centavos, positivo
  date: string;
  accType?: AccountType; // de onde saiu (cartão ou conta)
  text: string; // o que o banco escreveu (para achar o nome da conta)
}

/** A conta do mês que esta cobrança paga (paga ou não), ou null. */
export function billForCharge(c: Charge, bills: Bill[], existing: BillInstance[], accounts: Account[]): { inst: BillInstance; bill?: Bill; name: string } | null {
  const billById = new Map(bills.map((b) => [b.id, b]));
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const months = [...new Set([monthOf(addDays(c.date, -7)), monthOf(c.date), monthOf(addDays(c.date, 7))])];
  let best: { inst: BillInstance; bill?: Bill; name: string } | null = null;
  let bestScore = -Infinity;
  for (const inst of months.flatMap((m) => instancesFor(m, bills, existing))) {
    const bill = inst.billId ? billById.get(inst.billId) : undefined;
    if (inst.billId && !bill?.active && !inst.paid) continue; // conta fixa desligada
    if (amountOf(inst, bill) !== c.amount || !inst.dueDate) continue;
    const name = inst.name ?? bill?.name ?? "";
    const gap = Math.abs(daysBetween(inst.dueDate, c.date));
    const type = accById.get(inst.accountId ?? bill?.accountId ?? "")?.type;
    const sameWay = !c.accType || !type || type === c.accType;
    const named = nameIn(name, c.text);
    if (!closeEnough(gap, sameWay, named)) continue;
    const score = (named ? 100 : 0) + (sameWay ? 10 : 0) - gap;
    if (score > bestScore) { best = { inst, bill, name: name || "Conta" }; bestScore = score; }
  }
  return best;
}

/** O lançamento que já pagou esta conta (ex.: veio da notificação do banco), para usar em vez de lançar outro. */
export function chargeForBill(inst: BillInstance, bill: Bill | undefined, txs: Tx[], accounts: Account[]): Tx | null {
  const amount = amountOf(inst, bill);
  if (amount == null || !inst.dueDate) return null;
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const name = inst.name ?? bill?.name ?? "";
  const want = accById.get(inst.accountId ?? bill?.accountId ?? "")?.type;
  let best: Tx | null = null;
  let bestScore = -Infinity;
  for (const t of txs) {
    if (t.kind !== "despesa" || t.status !== "ok" || t.billInstanceId || t.amount !== -Math.abs(amount)) continue;
    const gap = Math.abs(daysBetween(inst.dueDate, t.date));
    const type = accById.get(t.accountId)?.type;
    const sameWay = !want || !type || type === want;
    const named = nameIn(name, `${t.name} ${t.description}`);
    if (!closeEnough(gap, sameWay, named)) continue;
    const score = (named ? 100 : 0) + (sameWay ? 10 : 0) + (t.source === "notificacao" ? 5 : 0) - gap;
    if (score > bestScore) { best = t; bestScore = score; }
  }
  return best;
}

/**
 * O que ainda vai sair destas contas (ex.: a conta corrente) neste mês: contas não pagas com valor.
 * `unknown` conta as que ainda estão sem valor (ex.: luz que não chegou).
 */
export function pendingFrom(insts: BillInstance[], bills: Bill[], accountIds: Set<string>): { total: number; unknown: number; count: number } {
  const byId = new Map(bills.map((b) => [b.id, b]));
  let total = 0, unknown = 0, count = 0;
  for (const i of insts) {
    if (i.paid) continue;
    const bill = i.billId ? byId.get(i.billId) : undefined;
    if (!accountIds.has(i.accountId ?? bill?.accountId ?? "")) continue;
    const amount = amountOf(i, bill);
    count++;
    if (amount == null) unknown++;
    else total += amount;
  }
  return { total, unknown, count };
}
