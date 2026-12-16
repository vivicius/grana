// Limite do dia: quanto ele pode gastar num dia (sair, por exemplo), somando tudo, de qualquer categoria e conta.
import { brl } from "./money.ts";
import type { Tx } from "./types.ts";

export const DAY_LIMIT_TAG = "limite-dia"; // a notificação do limite é uma só e vai sendo trocada

/** Quanto saiu no dia (centavos, positivo). Não conta transferência, conta paga, débito automático e rendimento. */
export function daySpent(txs: Tx[], date: string): number {
  let sum = 0;
  for (const t of txs) {
    if (t.date !== date || t.kind !== "despesa" || t.status !== "ok") continue;
    if (t.source === "robo" || t.source === "conta") continue;
    sum -= t.amount;
  }
  return Math.max(0, sum);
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

/** Guarda o limite de um dia (ou tira, com null) e esquece os de mais de 30 dias. */
export function setDayLimit(prev: Record<string, number> | undefined, date: string, cents: number | null, today: string): Record<string, number> {
  const cut = new Date(Date.parse(`${today}T12:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const out: Record<string, number> = {};
  for (const [d, v] of Object.entries(prev ?? {})) if (d >= cut && d !== date) out[d] = v;
  if (cents && cents > 0) out[date] = cents;
  return out;
}
