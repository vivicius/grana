// Memória de nomes: "Uber" escolhe a categoria Uber; "cafezinho" volta com a categoria da última vez.
import { normalize } from "./text.ts";
import type { Category, Tx } from "./types.ts";

type Kind = "despesa" | "receita";

/** Categoria para um nome digitado: a categoria de mesmo nome, ou a do lançamento mais recente com esse nome. */
export function categoryForName(name: string, txs: Tx[], categories: Category[], kind: Kind): string | null {
  const n = normalize(name);
  if (!n) return null;
  const same = categories.find((c) => c.kind === kind && normalize(c.name) === n);
  if (same) return same.id;
  let best: Tx | null = null;
  for (const t of txs) {
    if (t.kind !== kind || !t.categoryId || normalize(t.name) !== n) continue;
    if (!best || t.date > best.date || (t.date === best.date && t.createdAt > best.createdAt)) best = t;
  }
  return best && categories.some((c) => c.id === best!.categoryId && c.kind === kind) ? best.categoryId : null;
}

/** Nomes que você já usou (para sugerir enquanto digita), mais usados primeiro. Guarda a grafia mais recente. */
export function knownNames(txs: Tx[], kind: Kind, limit = 200): string[] {
  const m = new Map<string, { name: string; n: number; date: string }>();
  for (const t of txs) {
    if (t.kind !== kind || !t.name?.trim()) continue;
    const k = normalize(t.name);
    const cur = m.get(k);
    if (!cur) m.set(k, { name: t.name.trim(), n: 1, date: t.date });
    else { cur.n++; if (t.date >= cur.date) { cur.name = t.name.trim(); cur.date = t.date; } }
  }
  return [...m.values()].sort((a, b) => b.n - a.n || b.date.localeCompare(a.date)).slice(0, limit).map((x) => x.name);
}
