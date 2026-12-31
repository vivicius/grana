// Despesas por categoria para exportar: a mesma conta de Lançamentos ("Saiu"), nas contas e nos meses escolhidos.
import { budgetMonth } from "./balances.ts";
import { accountLabel } from "./banks.ts";
import { monthName } from "./dates.ts";
import { brl } from "./money.ts";
import { homeKind, nameIn } from "./payees.ts";
import type { Account, Category, Tx } from "./types.ts";

export interface SpendItem {
  date: string;
  month: string; // em que mês conta (cartão: o do vencimento da fatura)
  name: string;
  account: string;
  amount: number; // centavos, positivo = gastou; estorno fica negativo
  installment: string; // "2/5" ou ""
  planned: boolean; // parcela que ainda não veio na fatura
  note: string;
}
export interface SpendGroup { id: string | null; name: string; color: string; amount: number; pct: number | null; items: SpendItem[]; parts: SpendPart[] }
export interface SpendPart { name: string; amount: number; count: number } // Moradia: condomínio, luz e o resto
export interface SpendReport { from: string; to: string; accounts: string[]; hasCard: boolean; total: number; count: number; groups: SpendGroup[] }

export interface SpendQuery {
  txs: Tx[]; accounts: Account[]; categories: Category[];
  accountIds: string[]; // vazio = todas
  from: string; to: string; // meses, inclusive
}

/** Contas de onde pode ter saído gasto: as do dia a dia e qualquer outra que já tenha despesa (mesmo arquivada). */
export function spendAccounts(accounts: Account[], txs: Tx[]): Account[] {
  const used = new Set(txs.filter((t) => t.kind === "despesa").map((t) => t.accountId));
  return accounts.filter((a) => used.has(a.id) || (!a.archived && ["conta", "cartao", "carteira"].includes(a.type)));
}

/** Primeiro e último mês com despesa. Parcela futura não estica o fim. */
export function spendMonths(txs: Tx[], accounts: Account[], now: string): { first: string; last: string } {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  let first = now, last = now;
  for (const t of txs) {
    if (t.kind !== "despesa" || t.status !== "ok") continue;
    const m = budgetMonth(t, byId.get(t.accountId));
    if (m < first) first = m;
    if (m > last) last = m;
  }
  return { first, last };
}

const REST = "Outros";
const PARTS = ["Condomínio", "Luz", REST];
function addPart(g: SpendGroup, name: string, amount: number) {
  let p = g.parts.find((x) => x.name === name);
  if (!p) g.parts.push(p = { name, amount: 0, count: 0 });
  p.amount += amount;
  p.count++;
}

export function spendReport(q: SpendQuery): SpendReport {
  const byId = new Map(q.accounts.map((a) => [a.id, a]));
  const cats = new Map(q.categories.map((c) => [c.id, c]));
  const pick = new Set(q.accountIds);
  const chosen = spendAccounts(q.accounts, q.txs).filter((a) => !pick.size || pick.has(a.id));
  const groups = new Map<string | null, SpendGroup>();
  let total = 0, count = 0;
  for (const t of q.txs) {
    if (t.kind !== "despesa" || (pick.size && !pick.has(t.accountId))) continue;
    const acc = byId.get(t.accountId);
    const month = budgetMonth(t, acc);
    if (month < q.from || month > q.to) continue;
    const cat = cats.get(t.categoryId ?? "");
    const id = cat?.id ?? null; // categoria apagada conta como sem categoria
    let g = groups.get(id);
    if (!g) groups.set(id, g = { id, name: cat?.name ?? "Sem categoria", color: cat?.color ?? "cinza", amount: 0, pct: null, items: [], parts: [] });
    if (nameIn("Moradia", g.name) || nameIn("Casa", g.name)) addPart(g, homeKind(t.name, t.description) ?? REST, -t.amount);
    g.items.push({
      date: t.date, month, name: t.name || t.description || "Sem nome", account: acc ? accountLabel(acc) : "Conta apagada", amount: -t.amount,
      installment: t.installment ? `${t.installment.n}/${t.installment.total}` : "", planned: t.status === "previsto", note: t.note ?? "",
    });
    g.amount -= t.amount;
    total -= t.amount;
    count++;
  }
  const list = [...groups.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  for (const g of list) {
    g.items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    if (g.parts.every((p) => p.name === REST)) g.parts = []; // nada para separar
    g.parts.sort((a, b) => PARTS.indexOf(a.name) - PARTS.indexOf(b.name));
    if (total > 0 && g.amount > 0) g.pct = g.amount / total;
  }
  return { from: q.from, to: q.to, accounts: chosen.map(accountLabel), hasCard: chosen.some((a) => a.type === "cartao"), total, count, groups: list };
}

/** "dezembro de 2026", "outubro a dezembro de 2026" ou "dezembro de 2026 a janeiro de 2027" */
export function periodLabel(from: string, to: string): string {
  const y = (m: string) => m.slice(0, 4);
  if (from === to) return `${monthName(from)} de ${y(from)}`;
  return y(from) === y(to) ? `${monthName(from)} a ${monthName(to)} de ${y(to)}` : `${monthName(from)} de ${y(from)} a ${monthName(to)} de ${y(to)}`;
}

export const pctLabel = (p: number | null) => (p == null ? "" : p < 0.01 ? "menos de 1%" : `${Math.round(p * 100)}%`);
export const itemName = (i: SpendItem) => `${i.name}${i.installment ? ` (parcela ${i.installment}${i.planned ? ", prevista" : ""})` : i.planned ? " (previsto)" : ""}`;
export const spends = (n: number) => `${n} ${n === 1 ? "gasto" : "gastos"}`;

const joinWith = (xs: string[], sep: string) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(sep)}${sep === "; " ? ";" : ""} e ${xs[xs.length - 1]}`);

/** Para mandar numa conversa ou colar num documento. Cada gasto: texto corrido, um parágrafo por categoria. Só os totais: uma lista. */
export function spendText(r: SpendReport, details: boolean): string {
  const when = periodLabel(r.from, r.to);
  const where = r.accounts.length ? ` (${joinWith(r.accounts, ", ")})` : "";
  if (!r.count) return `Nenhuma despesa ${r.from === r.to ? "em" : "de"} ${when}${where}.`;
  const years = new Set(r.groups.flatMap((g) => g.items.map((i) => i.date.slice(0, 4))));
  const day = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}${years.size > 1 ? `/${d.slice(0, 4)}` : ""}`;
  const share = (g: SpendGroup) => (g.pct == null ? "" : ` (${pctLabel(g.pct)})`);
  if (!details) {
    return [
      `Despesas de ${when}`, r.accounts.join(", "), "",
      ...r.groups.flatMap((g) => [`• ${g.name}: ${brl(g.amount)}${share(g)}`, ...g.parts.map((p) => `   - ${p.name}: ${brl(p.amount)}`)]),
      "", `Total: ${brl(r.total)} em ${spends(r.count)}`,
    ].join("\n");
  }
  const intro = `${r.from === r.to ? "Em" : "De"} ${when}, as despesas somaram ${brl(r.total)} em ${spends(r.count)}${where}.`;
  const item = (i: SpendItem) => (i.amount < 0 ? `estorno de ${itemName(i)}, ${brl(-i.amount)} em ${day(i.date)}` : `${itemName(i)}, ${brl(i.amount)} em ${day(i.date)}`);
  return [intro, ...r.groups.map((g) => `${g.name} somou ${brl(g.amount)}${share(g)} em ${spends(g.items.length)}: ${joinWith(g.items.map(item), "; ")}.`)].join("\n\n");
}

/** Nome do arquivo: despesas-2026-12.pdf ou despesas-2026-10-a-2026-12.pdf */
export const reportFile = (r: Pick<SpendReport, "from" | "to">, ext: string) => `despesas-${r.from}${r.to === r.from ? "" : `-a-${r.to}`}.${ext}`;
