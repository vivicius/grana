import type { Tx } from "./types.ts";

/** Lançamentos importados de extrato num mês (pela data), com a outra ponta das transferências. Lançado à mão fica. */
export function importedInMonth(txs: Tx[], month: string): string[] {
  const hit = txs.filter((t) => t.source === "importacao" && t.date.startsWith(month));
  const ids = new Set(hit.map((t) => t.id));
  const tids = new Set(hit.map((t) => t.transferId).filter(Boolean));
  for (const t of txs) if (t.transferId && tids.has(t.transferId)) ids.add(t.id);
  return [...ids];
}

/** Meses que têm algo importado, do mais novo ao mais velho, com a contagem. */
export function importedMonths(txs: Tx[]): { month: string; count: number }[] {
  const m = new Map<string, number>();
  for (const t of txs) if (t.source === "importacao") m.set(t.date.slice(0, 7), (m.get(t.date.slice(0, 7)) ?? 0) + 1);
  return [...m].map(([month, count]) => ({ month, count })).sort((a, b) => b.month.localeCompare(a.month));
}
