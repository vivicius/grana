import { makeDate } from "./dates.ts";
import type { Bill, BillInstance, Tx } from "./types.ts";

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
