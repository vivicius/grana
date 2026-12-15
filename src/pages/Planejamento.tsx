import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { monthSummary, spendingByCategory } from "../domain/balances.ts";
import { amountOf, instancesFor } from "../domain/bills.ts";
import { buildInvoices } from "../domain/card.ts";
import { monthLabel, monthName, monthOf, monthShort, shiftMonth } from "../domain/dates.ts";
import { limitStatus } from "../domain/limits.ts";
import { brl } from "../domain/money.ts";
import type { Category } from "../domain/types.ts";
import { Columns, Pie, type PieSlice } from "../ui/charts.tsx";
import { Icon } from "../ui/icons.tsx";
import { Bar, CatDot, centsOf, centsToInput, MoneyInput, Sheet } from "../ui/kit.tsx";

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export default function Planejamento() {
  const s = useStore();
  const now = monthOf(s.today);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => shiftMonth(now, i - 8)), [now]); // 8 para trás, 3 para frente
  const sums = useMemo(() => months.map((m) => monthSummary(m, s.accounts, s.txs)), [months, s.accounts, s.txs]);
  const [sel, setSel] = useState(8);
  const cur = sums[sel];
  const [limitCat, setLimitCat] = useState<Category | null>(null);

  const card = s.accounts.find((a) => a.type === "cartao" && !a.archived);
  const invoices = useMemo(() => (card ? buildInvoices(card, s.txs, s.today) : []), [card, s.txs, s.today]);
  const invRows = months.map((m) => ({ label: monthShort(m), values: [invoices.find((i) => i.month === m)?.total ?? 0], key: m }));

  // o que já está previsto para o mês que vem
  const next = shiftMonth(now, 1);
  const nextBills = instancesFor(next, s.bills, s.billInstances).filter((i) => s.accById.get(i.accountId ?? s.billById.get(i.billId ?? "")?.accountId ?? "")?.type !== "cartao");
  const nextBillsSum = nextBills.reduce((a, i) => a + (amountOf(i, s.billById.get(i.billId ?? "")) ?? 0), 0);
  const nextInv = invoices.find((i) => i.month === next);
  const nextInstallments = nextInv?.items.filter((t) => t.status === "previsto").reduce((a, t) => a - t.amount, 0) ?? 0;

  const expenseCats = s.categories.filter((c) => c.kind === "despesa");
  const rows = expenseCats.map((c) => ({ c, spent: cur.byCategory.find((x) => x.categoryId === c.id)?.amount ?? 0 }))
    .filter((r) => r.spent > 0 || r.c.limit).sort((a, b) => b.spent - a.spent);
  const noCat = cur.byCategory.find((x) => x.categoryId === null)?.amount ?? 0;
  const limitsTotal = expenseCats.reduce((a, c) => a + (c.limit ?? 0), 0);

  // pizza: pela data da compra, como em Lançamentos
  const [period, setPeriod] = useState<"mes" | "passado" | "tudo">("tudo");
  const pie = useMemo(() => {
    const m = period === "passado" ? shiftMonth(now, -1) : now;
    const { total, slices } = period === "tudo" ? spendingByCategory(s.txs) : spendingByCategory(s.txs, `${m}-01`, `${m}-31`);
    const MAX = 6; // mais que isso vira "Outros"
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
    <div className="stack">
      <h1 className="desk-only">Planejamento</h1>
      <div className="dash">
        <section className="card s8">
          <div className="card-head"><h2>Entradas × saídas</h2><span className="muted small">toque num mês</span></div>
          <Columns
            rows={sums.map((m, i) => ({ label: i > 8 ? `${monthShort(m.month)}*` : monthShort(m.month), values: [m.income, m.expense], key: m.month }))}
            series={[{ key: "in", label: "Entrou", color: "menta" }, { key: "out", label: "Saiu", color: "salmao" }]}
            active={sel} onPick={setSel} height={220}
            extra={(i) => <div className="between" style={{ borderTop: "1.5px dashed var(--hair-c)", marginTop: 4, paddingTop: 4 }}><span>Sobrou</span><b className={sums[i].net >= 0 ? "pos" : "neg"}>{brl(sums[i].net)}</b></div>}
          />
          <p className="muted tiny" style={{ margin: "6px 0 0" }}>* meses que vêm: só o que já está lançado (parcelas, faturas). Cartão conta no mês do vencimento.</p>
        </section>

        <section className="card block c-amarelo s4">
          <p className="kicker">{monthLabel(cur.month)}</p>
          <div className="split" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <div>Entrou<b>{brl(cur.income)}</b></div>
            <div>Saiu<b>{brl(cur.expense)}</b></div>
            <div>Sobrou<b>{brl(cur.net)}</b></div>
            <div>No cartão<b>{brl(cur.cardSpend)}</b></div>
          </div>
          {limitsTotal > 0 && <div className="small" style={{ marginTop: 10 }}>Limites somados: <b>{brl(limitsTotal)}</b> · usado {Math.round((cur.expense / limitsTotal) * 100)}%</div>}
        </section>

        <section className="card s7" aria-label="Gastos por categoria">
          <div className="card-head"><h2>Para onde foi o dinheiro</h2></div>
          <div className="chips" style={{ marginBottom: 12 }}>
            {([["mes", cap(monthName(now))], ["passado", cap(monthName(shiftMonth(now, -1)))], ["tudo", "Tudo"]] as const).map(([k, label]) => (
              <button key={k} className={`chip ${period === k ? "on" : ""}`} onClick={() => setPeriod(k)}>{label}</button>
            ))}
          </div>
          {pie.total > 0 ? <Pie slices={pie.slices} total={pie.total} centerLabel="Gasto" /> : <p className="muted small">Nenhum gasto neste período.</p>}
          <p className="muted tiny" style={{ marginBottom: 0 }}>Pela data da compra, como em Lançamentos. Transferências e o que você guarda não entram.</p>
        </section>

        <section className="card s5">
          <div className="card-head"><h2>Faturas do cartão</h2></div>
          <Columns rows={invRows} series={[{ key: "f", label: "Fatura", color: "azul" }]} height={160} />
        </section>

        <section className="card s7">
          <div className="card-head"><h2>Categorias e limites</h2><span className="muted small">{monthLabel(cur.month)}</span></div>
          <div className="stack-sm">
            {rows.map(({ c, spent }) => {
              const st = limitStatus(spent, c.limit);
              return (
                <button key={c.id} onClick={() => setLimitCat(c)} style={{ background: "none", border: 0, padding: 0, textAlign: "left" }}>
                  <div className="between small">
                    <span className="row" style={{ gap: 7 }}><CatDot cat={c} size={24} /><b>{c.name}</b>{st !== "ok" && <span className={`tag ${st === "estourou" ? "bad" : "warn"}`}>{st === "estourou" ? "passou do limite" : "perto do limite"}</span>}</span>
                    <span><b>{brl(spent)}</b>{c.limit ? <span className="muted"> / {brl(c.limit)}</span> : <span className="muted"> · sem limite</span>}</span>
                  </div>
                  <div style={{ marginTop: 4 }}><Bar value={spent} max={c.limit ?? Math.max(spent, rows[0]?.spent ?? 1)} state={st} color={c.color} /></div>
                </button>
              );
            })}
            {noCat > 0 && <a className="banner c-amarelo small" href="#/lancamentos/sem-categoria"><Icon name="Warning" size={17} /> {brl(noCat)} sem categoria neste mês</a>}
            {rows.length === 0 && <p className="muted small">Nada gasto neste mês.</p>}
          </div>
          <p className="muted tiny" style={{ marginBottom: 0 }}>Toque numa categoria para definir o limite do mês. Você recebe aviso em 80% e em 100%.</p>
        </section>

        <section className="card s5">
          <div className="card-head"><h2>Já comprometido em {monthShort(next)}</h2></div>
          <ul className="list small">
            <li className="item"><span className="name"><b>Fatura que vence em {monthShort(next)}</b><span>{nextInv ? `${nextInv.items.length} compras até agora` : "nenhuma"}</span></span><b>{brl(nextInv?.total ?? 0)}</b></li>
            {nextInstallments > 0 && <li className="item"><span className="name"><b>…dela, parcelas</b><span>compras parceladas</span></span><b>{brl(nextInstallments)}</b></li>}
            <li className="item"><span className="name"><b>Contas fixas na conta</b><span>{nextBills.length} contas{nextBills.some((i) => amountOf(i, s.billById.get(i.billId ?? "")) == null) ? " (algumas sem valor)" : ""}</span></span><b>{brl(nextBillsSum)}</b></li>
          </ul>
          <div className="between" style={{ marginTop: 8 }}><b>Total</b><b className="big" style={{ fontSize: 22 }}>{brl((nextInv?.total ?? 0) + nextBillsSum)}</b></div>
        </section>
      </div>
      {limitCat && <LimitSheet cat={limitCat} onClose={() => setLimitCat(null)} />}
    </div>
  );
}

function LimitSheet({ cat, onClose }: { cat: Category; onClose: () => void }) {
  const s = useStore();
  const [v, setV] = useState(centsToInput(cat.limit));
  return (
    <Sheet title={`Limite: ${cat.name}`} onClose={onClose}>
      <div className="stack">
        <MoneyInput value={v} onChange={setV} autoFocus label="Limite por mês" />
        <div className="row">
          {cat.limit && <button className="btn" onClick={() => { s.patch("categories", cat.id, { limit: null }); onClose(); }}>Tirar limite</button>}
          <button className="btn primary grow" disabled={!centsOf(v)} onClick={() => { s.patch("categories", cat.id, { limit: centsOf(v) }); onClose(); }}>Salvar</button>
        </div>
      </div>
    </Sheet>
  );
}
