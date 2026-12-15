// Pizza dos gastos por categoria (pela data da compra), usada no Início e no Planejamento.
import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { spendingByCategory } from "../domain/balances.ts";
import { monthName, monthOf, shiftMonth } from "../domain/dates.ts";
import { Pie, type PieSlice } from "./charts.tsx";
import { CatDot } from "./kit.tsx";

export type PiePeriod = "mes" | "passado" | "tudo";
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export function SpendingPie({ initial = "mes" }: { initial?: PiePeriod }) {
  const s = useStore();
  const now = monthOf(s.today);
  const [period, setPeriod] = useState<PiePeriod>(initial);
  const pie = useMemo(() => {
    const m = period === "passado" ? shiftMonth(now, -1) : now;
    const { total, slices } = period === "tudo" ? spendingByCategory(s.txs) : spendingByCategory(s.txs, `${m}-01`, `${m}-31`);
    const MAX = 6; // mais que isso vira "Outras"
    const top = slices.length > MAX + 1 ? slices.slice(0, MAX) : slices;
    const rest = slices.slice(top.length).reduce((a, x) => a + x.amount, 0);
    const out: PieSlice[] = top.map((x) => {
      const c = x.categoryId ? s.catById.get(x.categoryId) : undefined;
      return { key: x.categoryId ?? "none", label: c?.name ?? "Sem categoria", value: x.amount, color: c?.color ?? "cinza", icon: c ? <CatDot cat={c} size={20} /> : undefined };
    });
    if (rest > 0) out.push({ key: "outros", label: `Outras (${slices.length - top.length})`, value: rest, color: "areia" });
    return { total, slices: out };
  }, [period, now, s.txs, s.catById]);
  return (
    <>
      <div className="chips" style={{ marginBottom: 12 }}>
        {([["mes", cap(monthName(now))], ["passado", cap(monthName(shiftMonth(now, -1)))], ["tudo", "Tudo"]] as const).map(([k, label]) => (
          <button key={k} className={`chip ${period === k ? "on" : ""}`} onClick={() => setPeriod(k)}>{label}</button>
        ))}
      </div>
      {pie.total > 0 ? <Pie slices={pie.slices} total={pie.total} centerLabel="Gasto" /> : <p className="muted small">Nenhum gasto neste período.</p>}
      <p className="muted tiny" style={{ marginBottom: 0 }}>Pela data da compra, como em Lançamentos. Transferências e o que você guarda não entram.</p>
    </>
  );
}
