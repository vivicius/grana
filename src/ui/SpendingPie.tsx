// Pizza dos gastos por categoria (cartão no mês da fatura), usada no Início e no Planejamento. Tocar numa fatia lista os gastos dela.
import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { isSpendIn, spendingByCategory } from "../domain/balances.ts";
import { monthName, monthOf, shiftMonth } from "../domain/dates.ts";
import { Pie, type PieSlice } from "./charts.tsx";
import { CatDot, Money } from "./kit.tsx";
import { TxRow } from "./parts.tsx";

export type PiePeriod = "mes" | "passado" | "tudo";
type Order = "data" | "antiga" | "maior" | "menor" | "nome";
const ORDER_LABELS: [Order, string][] = [["data", "Mais recente"], ["antiga", "Mais antiga"], ["maior", "Maior valor"], ["menor", "Menor valor"], ["nome", "Nome (A–Z)"]];
type T = { date: string; amount: number; name: string };
const SORTS: Record<Order, (a: T, b: T) => number> = {
  data: (a, b) => b.date.localeCompare(a.date) || a.amount - b.amount,
  antiga: (a, b) => a.date.localeCompare(b.date) || a.amount - b.amount,
  maior: (a, b) => a.amount - b.amount || b.date.localeCompare(a.date), // gasto é negativo: mais negativo = maior
  menor: (a, b) => b.amount - a.amount || b.date.localeCompare(a.date),
  nome: (a, b) => a.name.localeCompare(b.name, "pt-BR") || b.date.localeCompare(a.date),
};
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export function SpendingPie({ initial = "mes" }: { initial?: PiePeriod }) {
  const s = useStore();
  const now = monthOf(s.today);
  const [period, setPeriod] = useState<PiePeriod>(initial);
  const [picked, setPicked] = useState<string | null>(null);
  const [order, setOrder] = useState<Order>("data");
  const month = period === "tudo" ? undefined : period === "passado" ? shiftMonth(now, -1) : now;
  const pie = useMemo(() => {
    const { total, slices } = spendingByCategory(s.txs, s.accById, month);
    const MAX = 6; // mais que isso vira "Outras"
    const top = slices.length > MAX + 1 ? slices.slice(0, MAX) : slices;
    const rest = slices.slice(top.length).reduce((a, x) => a + x.amount, 0);
    const out: PieSlice[] = top.map((x) => {
      const c = x.categoryId ? s.catById.get(x.categoryId) : undefined;
      return { key: x.categoryId ?? "none", label: c?.name ?? "Sem categoria", value: x.amount, color: c?.color ?? "cinza", icon: c ? <CatDot cat={c} size={20} /> : undefined };
    });
    if (rest > 0) out.push({ key: "outros", label: `Outras (${slices.length - top.length})`, value: rest, color: "areia" });
    const restIds = new Set(slices.slice(top.length).map((x) => x.categoryId ?? "none"));
    return { total, slices: out, restIds };
  }, [month, s.txs, s.catById, s.accById]);
  const sel = pie.slices.find((x) => x.key === picked);
  const list = useMemo(() => {
    if (!sel) return [];
    const has = (k: string) => sel.key === "outros" ? pie.restIds.has(k) : k === sel.key;
    return s.txs.filter((t) => isSpendIn(t, month, s.accById) && has(t.categoryId ?? "none")).sort(SORTS[order]);
  }, [sel, pie.restIds, s.txs, s.accById, month, order]);
  return (
    <>
      <div className="chips" style={{ marginBottom: 12 }}>
        {([["mes", cap(monthName(now))], ["passado", cap(monthName(shiftMonth(now, -1)))], ["tudo", "Tudo"]] as const).map(([k, label]) => (
          <button key={k} className={`chip ${period === k ? "on" : ""}`} onClick={() => { setPeriod(k); setPicked(null); }}>{label}</button>
        ))}
      </div>
      {pie.total > 0 ? <Pie slices={pie.slices} total={pie.total} centerLabel="Gasto" picked={picked} onPick={setPicked} /> : <p className="muted small">Nenhum gasto neste período.</p>}
      {sel && (
        <div className="pie-detail" aria-live="polite">
          <div className="card-head"><h3>{sel.label} · {list.length} {list.length === 1 ? "gasto" : "gastos"}</h3><b className="small"><Money cents={sel.value} /></b></div>
          <label className="row small" style={{ gap: 8 }}>
            <span className="muted">Ordenar por</span>
            <select className="select sm" value={order} onChange={(e) => setOrder(e.target.value as Order)} aria-label="Ordenar por">
              {ORDER_LABELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <ul className="list">{list.map((t) => <TxRow key={t.id} tx={t} showDate />)}</ul>
          <button className="btn sm ghost" onClick={() => setPicked(null)}>Fechar lista</button>
        </div>
      )}
      <p className="muted tiny" style={{ marginBottom: 0 }}>{sel ? "" : "Toque numa categoria para ver os gastos dela. "}Cartão entra no mês em que a fatura vence; transferências e o que você guarda não entram.</p>
    </>
  );
}
