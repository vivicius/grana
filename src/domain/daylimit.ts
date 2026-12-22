// Limite do dia: quanto ele pode gastar num dia (sair, por exemplo), de qualquer categoria e conta, já tirando o que voltou.
import { brl } from "./money.ts";
import { normalize } from "./text.ts";
import type { Category, DayLimit, Tx } from "./types.ts";

export const DAY_LIMIT_TAG = "limite-dia"; // a notificação do limite é uma só e vai sendo trocada

/** Limite guardado de um dia. Os antigos eram só o número (valiam para o dia todo). */
export function dayLimitOf(limits: Record<string, number | DayLimit> | undefined, date: string): DayLimit | null {
  const v = limits?.[date];
  if (v == null) return null;
  const l = typeof v === "number" ? { cents: v, from: null } : v;
  return l.cents > 0 ? l : null;
}

/** O lançamento mexe no limite do dia? Gasto conta; entrada também (os amigos devolvendo a parte deles).
 *  Ficam de fora: transferência, conta paga, débito automático, rendimento e dinheiro fixo (salário, mesada).
 *  Com `from` (hora em que o limite foi ligado), só o que aconteceu dali em diante. */
export function countsForDay(t: Tx, date: string, from: number | null, categories: Category[]): boolean {
  if (t.date !== date || t.status !== "ok" || (t.kind !== "despesa" && t.kind !== "receita")) return false;
  if (from != null && t.createdAt < from) return false;
  if (t.source === "robo" || t.source === "conta") return false;
  if (t.kind === "despesa") return true;
  const cat = categories.find((c) => c.id === t.categoryId)?.name ?? "";
  return !FIXED_INCOME.test(normalize(`${cat} ${t.name}`));
}
const FIXED_INCOME = /\b(SALARIO|MESADA|BOLSA|ESTAGIO|DECIMO TERCEIRO|FERIAS)\b/;

export interface DayBalance { out: number; back: number; spent: number } // gastou, recebeu de volta, o que vale para o limite

/** Balanço do dia (centavos): gastou 80 e voltaram 40 = 40. Nunca fica abaixo de zero. */
export function dayBalance(txs: Tx[], date: string, from: number | null, categories: Category[]): DayBalance {
  let out = 0, back = 0;
  for (const t of txs) {
    if (!countsForDay(t, date, from, categories)) continue;
    if (t.kind === "despesa") out -= t.amount;
    else back += t.amount;
  }
  return { out, back, spent: Math.max(0, out - back) };
}

/** "▰▰▰▰▰▰▱▱▱▱" */
export function progressBar(pct: number, size = 10): string {
  const full = Math.max(0, Math.min(size, Math.round((pct / 100) * size)));
  return "▰".repeat(full) + "▱".repeat(size - full);
}

export type DayState = "ok" | "perto" | "passou";

export function dayLimitInfo(spent: number, limit: number): { pct: number; state: DayState; left: number } {
  const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
  return { pct, state: spent > limit ? "passou" : pct >= 80 ? "perto" : "ok", left: limit - spent };
}

/** Texto da notificação com a barra. */
export function dayLimitNote(spent: number, limit: number): { title: string; body: string } {
  const { pct, state, left } = dayLimitInfo(spent, limit);
  const title = state === "passou" ? "Passou do limite de hoje" : state === "perto" ? "Perto do limite de hoje" : "Limite de hoje";
  const tail = left >= 0 ? `sobra ${brl(left)}` : `passou ${brl(-left)}`;
  return { title, body: `${progressBar(pct)} ${pct}%\n${brl(spent)} de ${brl(limit)} · ${tail}` };
}

/** Guarda o limite de um dia (ou tira, com null) e esquece os de mais de 30 dias.
 *  `from`: hora (ms) a partir da qual conta; null = o dia todo. */
export function setDayLimit(
  prev: Record<string, number | DayLimit> | undefined, date: string, cents: number | null, today: string, from: number | null = null,
): Record<string, DayLimit> {
  const cut = new Date(Date.parse(`${today}T12:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const out: Record<string, DayLimit> = {};
  for (const d of Object.keys(prev ?? {})) {
    const l = dayLimitOf(prev, d);
    if (l && d >= cut && d !== date) out[d] = l;
  }
  if (cents && cents > 0) out[date] = { cents, from };
  return out;
}
