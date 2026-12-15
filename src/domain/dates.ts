// Datas como texto "AAAA-MM-DD" no fuso de São Paulo. Sem objetos Date guardados em lugar nenhum.

const TZ = "America/Sao_Paulo";
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const today = (now = new Date()) => ymd.format(now);
export const monthOf = (d: string) => d.slice(0, 7);
export const dayOf = (d: string) => Number(d.slice(8, 10));

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12

export function makeDate(y: number, m: number, d: number): string {
  // normaliza mês fora de 1..12 e prende o dia no fim do mês
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((((m - 1) % 12) + 12) % 12) + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(d, daysIn(yy, mm)))}`;
}

export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  return makeDate(y, m + n, day);
}

export function addDays(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, day + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function shiftMonth(month: string, n: number): string {
  return addMonths(`${month}-01`, n).slice(0, 7);
}

/** Lista de meses de `from` até `to` (inclusive). */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = shiftMonth(m, 1)) out.push(m);
  return out;
}

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export const monthName = (month: string) => MESES[Number(month.slice(5, 7)) - 1];
export const monthShort = (month: string) => CURTOS[Number(month.slice(5, 7)) - 1];
/** "2026-12" -> "Dezembro de 2026" */
export const monthLabel = (month: string) => {
  const n = monthName(month);
  return `${n[0].toUpperCase()}${n.slice(1)} de ${month.slice(0, 4)}`;
};
/** "2026-12-14" -> "14/12" */
export const dayLabel = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** "2026-12-14" -> "segunda, 14 de dezembro" */
export function longDay(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  return `${SEMANA[w]}, ${day} de ${MESES[m - 1]}`;
}

export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}
