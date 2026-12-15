import { addDays, makeDate } from "./dates.ts";

/**
 * Rendimento de um dia útil: saldo × taxa CDI do dia (em % ao dia, como o Banco Central publica) × % do CDI.
 * 100000 centavos, CDI 0,055131%/dia, 110% do CDI -> 61 centavos.
 */
export function dailyYield(balance: number, cdiDailyPct: number, pctOfCdi: number): number {
  if (balance <= 0) return 0;
  return Math.round((balance * (cdiDailyPct / 100) * pctOfCdi) / 100);
}

export const yieldId = (accountId: string, date: string) => `yield_${accountId}_${date}`;

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return makeDate(y, month, day);
}

const holidayCache = new Map<number, Set<string>>();
function holidays(y: number): Set<string> {
  let s = holidayCache.get(y);
  if (s) return s;
  const e = easter(y);
  s = new Set([
    ...["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((d) => `${y}-${d}`),
    addDays(e, -48), addDays(e, -47), addDays(e, -2), addDays(e, 60), // carnaval, sexta-feira santa, Corpus Christi
  ]);
  holidayCache.set(y, s);
  return s;
}

/** Dia útil bancário (fim de semana e feriados nacionais não rendem). */
export function isBusinessDay(d: string): boolean {
  const [y, m, day] = d.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return w !== 0 && w !== 6 && !holidays(y).has(d);
}

/** Dias úteis depois de `after` até `upTo` (inclusive): os dias de rendimento que faltam lançar. */
export function businessDaysBetween(after: string, upTo: string): string[] {
  const out: string[] = [];
  for (let d = addDays(after, 1); d <= upTo; d = addDays(d, 1)) if (isBusinessDay(d)) out.push(d);
  return out;
}
