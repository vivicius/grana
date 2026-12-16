import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { budgetMonth } from "../domain/balances.ts";
import { longDay, monthName, monthOf } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import { normalize } from "../domain/text.ts";
import { Icon } from "../ui/icons.tsx";
import { Empty, MonthNav } from "../ui/kit.tsx";
import { TxRow } from "../ui/parts.tsx";
import { byDay, OrderSelect, TX_SORTS, type TxOrder } from "../ui/txSort.tsx";
import { useUi } from "../ui/Shell.tsx";

export default function Lancamentos() {
  const s = useStore();
  const { openTx, arg } = useUi();
  const [month, setMonth] = useState(monthOf(s.today));
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [acc, setAcc] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [noCat, setNoCat] = useState(arg === "sem-categoria");
  const [flow, setFlow] = useState<"in" | "out" | null>(null); // tocar em Entrou/Saiu mostra só isso; tocar de novo, tudo
  const [order, setOrder] = useState<TxOrder>("data");
  const [cardOpen, setCardOpen] = useState(false);

  type T = (typeof s.txs)[number];
  const isCatless = (t: T) => (t.kind === "despesa" || t.kind === "receita") && !t.categoryId && t.status === "ok";
  const uncategorized = useMemo(() => s.txs.filter(isCatless).length, [s.txs]);

  // tudo que passa nos filtros, menos Entrou/Saiu (os totais usam esta lista)
  const base = useMemo(() => {
    const nq = normalize(q);
    return s.txs.filter((t) => {
      if (noCat) return isCatless(t);
      if (!nq && budgetMonth(t, s.accById.get(t.accountId)) !== month) return false; // cartão: no mês da fatura
      if (acc && t.accountId !== acc) return false;
      if (cat && t.categoryId !== cat) return false;
      if (nq && !normalize(`${t.name} ${t.description} ${t.note ?? ""}`).includes(nq)) return false;
      return true;
    });
  }, [s.txs, s.accById, month, q, acc, cat, noCat]);
  const list = useMemo(() => {
    const l = flow ? base.filter((t) => t.kind === (flow === "in" ? "receita" : "despesa")) : base;
    return [...l].sort(TX_SORTS[order]);
  }, [base, flow, order]);

  // No mês, as compras do cartão ficam num bloco só: é a fatura que vence nesse mês.
  const isCard = (t: T) => s.accById.get(t.accountId)?.type === "cartao";
  const splitCard = !q && !noCat;
  const card = splitCard ? list.filter(isCard) : [];
  const rest = splitCard ? list.filter((t) => !isCard(t)) : list;
  const grouped = byDay(order);
  const days = useMemo(() => {
    const m = new Map<string, T[]>();
    for (const t of rest) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m];
  }, [rest]);
  const cardAcc = s.accounts.find((a) => a.type === "cartao");
  const dueLabel = `${String(cardAcc?.dueDay ?? 14).padStart(2, "0")}/${month.slice(5, 7)}`;

  const inSum = base.filter((t) => t.kind === "receita").reduce((a, t) => a + t.amount, 0);
  const outSum = -base.filter((t) => t.kind === "despesa").reduce((a, t) => a + t.amount, 0);
  const closeSearch = () => { setQ(""); setSearching(false); };

  return (
    <div className="stack">
      <div className="between wrap">
        <h1 className="desk-only">Lançamentos</h1>
        {!q && !noCat && <MonthNav month={month} onChange={setMonth} />}
        <div className="row">
          <button className={`icon-btn sm ${searching ? "on" : ""}`} aria-label="Buscar em todos os meses" onClick={() => (searching ? closeSearch() : setSearching(true))}>
            <Icon name={searching ? "X" : "MagnifyingGlass"} size={17} />
          </button>
          <a className="btn sm" href="#/importar"><Icon name="UploadSimple" size={16} /> Importar</a>
          <button className="btn sm primary desk-only" onClick={() => openTx()}><Icon name="Plus" size={16} /> Lançar</button>
        </div>
      </div>

      {searching && (
        <label className="row search-line">
          <Icon name="MagnifyingGlass" size={16} />
          <input className="input" autoFocus placeholder="Buscar em todos os meses" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      )}

      {uncategorized > 0 && (
        <button className={`banner ${noCat ? "c-menta" : "c-amarelo"}`} onClick={() => setNoCat(!noCat)} style={{ textAlign: "left" }}>
          <Icon name={noCat ? "X" : "Warning"} /> <span className="grow">{noCat ? "Mostrando só os sem categoria. Toque para voltar." : `${uncategorized} lançamento${uncategorized > 1 ? "s" : ""} sem categoria. Toque para resolver.`}</span>
        </button>
      )}

      <div className="card flat stack-sm">
        <div className="chips wrap">
          <button className={`chip ${!acc ? "on" : ""}`} onClick={() => setAcc(null)}>Todas as contas</button>
          {s.accounts.filter((a) => !a.archived && ["conta", "cartao", "carteira"].includes(a.type)).map((a) => (
            <button key={a.id} className={`chip c-${a.color} ${acc === a.id ? "on" : ""}`} onClick={() => setAcc(acc === a.id ? null : a.id)}><Icon name={a.icon} size={15} />{a.name}</button>
          ))}
        </div>
        <div className="row wrap filter-row">
          <label className="row small" style={{ gap: 8 }}>
            <span className="muted">Categoria</span>
            <select className={`select sm ${cat ? "picked" : ""}`} value={cat ?? ""} onChange={(e) => setCat(e.target.value || null)} aria-label="Categoria">
              <option value="">Todas</option>
              {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <OrderSelect value={order} onChange={setOrder} />
        </div>
      </div>

      <div className="row small wrap">
        <button className={`pill block c-menta flow-pill ${flow === "in" ? "on" : flow ? "off" : ""}`} aria-pressed={flow === "in"} onClick={() => setFlow(flow === "in" ? null : "in")}>Entrou {brl(inSum)}</button>
        <button className={`pill block c-salmao flow-pill ${flow === "out" ? "on" : flow ? "off" : ""}`} aria-pressed={flow === "out"} onClick={() => setFlow(flow === "out" ? null : "out")}>Saiu {brl(outSum)}</button>
        <span className="muted">{list.length} lançamento{list.length === 1 ? "" : "s"}{flow ? ` · só ${flow === "in" ? "entradas" : "saídas"} (toque de novo para ver tudo)` : " · cartão entra no mês em que a fatura vence"}</span>
      </div>

      {card.length > 0 && (
        <section className="card">
          <button className="card-head fold-head" aria-expanded={cardOpen} onClick={() => setCardOpen(!cardOpen)}>
            <h2><Icon name="CreditCard" /> Fatura do cartão que vence em {dueLabel}</h2>
            <span className="row" style={{ gap: 8 }}>
              <span className="muted small fold-count">{card.length} compra{card.length === 1 ? "" : "s"}</span>
              <b className="small">{brl(-card.filter((t) => t.kind === "despesa").reduce((a, t) => a + t.amount, 0))}</b>
              <Icon name="CaretDown" size={18} className={`fold-caret ${cardOpen ? "open" : ""}`} />
            </span>
          </button>
          {cardOpen && (
            <>
              <p className="muted tiny" style={{ marginTop: 0 }}>Compras feitas antes, que você paga em {monthName(month)}. O que você comprar no cartão agora aparece no mês da próxima fatura.</p>
              <ul className="list">{card.map((t) => <TxRow key={t.id} tx={t} showDate />)}</ul>
            </>
          )}
        </section>
      )}

      <section className="card">
        {rest.length === 0 ? <Empty icon="Receipt">Nada por aqui{q ? " com essa busca" : " neste mês"}.</Empty> : grouped ? days.map(([d, txs]) => {
          const tot = txs.filter((t) => t.kind === "despesa" || t.kind === "receita").reduce((a, t) => a + t.amount, 0);
          return (
            <div key={d}>
              <div className="day-head"><span>{longDay(d)}</span><span>{tot ? brl(tot) : ""}</span></div>
              <ul className="list">{txs.map((t) => <TxRow key={t.id} tx={t} showDate={!!q || noCat} />)}</ul>
            </div>
          );
        }) : <ul className="list">{rest.map((t) => <TxRow key={t.id} tx={t} showDate />)}</ul>}
      </section>
    </div>
  );
}
