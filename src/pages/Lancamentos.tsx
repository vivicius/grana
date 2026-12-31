import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { accountLabel } from "../domain/banks.ts";
import { budgetMonth } from "../domain/balances.ts";
import { longDay, monthName, monthOf } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import { normalize } from "../domain/text.ts";
import { ExportSheet } from "../ui/ExportSheet.tsx";
import { Icon } from "../ui/icons.tsx";
import { Empty, MonthNav } from "../ui/kit.tsx";
import { TxRow } from "../ui/parts.tsx";
import { byDay, TX_ORDERS, TX_SORTS, type TxOrder } from "../ui/txSort.tsx";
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
  const [exporting, setExporting] = useState(false);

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
  const cardAccs = s.accounts.filter((a) => a.type === "cartao" && !a.archived);
  const cardAcc = s.accById.get(card[0]?.accountId ?? "") ?? cardAccs[0];
  const manyCards = new Set(card.map((t) => t.accountId)).size > 1;
  const dueLabel = `${String(cardAcc?.dueDay ?? 14).padStart(2, "0")}/${month.slice(5, 7)}`;

  const inSum = base.filter((t) => t.kind === "receita").reduce((a, t) => a + t.amount, 0);
  const outSum = -base.filter((t) => t.kind === "despesa").reduce((a, t) => a + t.amount, 0) + 0; // + 0: sem "-R$ 0,00"
  const closeSearch = () => { setQ(""); setSearching(false); };

  const cardSum = -card.filter((t) => t.kind === "despesa").reduce((a, t) => a + t.amount, 0);
  const accs = s.accounts.filter((a) => !a.archived && ["conta", "cartao", "carteira"].includes(a.type));
  const flowTile = (f: "in" | "out", label: string, icon: string, color: string, sum: number) => (
    <button className={`flow-tile c-${color} ${flow === f ? "on" : flow ? "off" : ""}`} aria-pressed={flow === f} onClick={() => setFlow(flow === f ? null : f)}>
      <span className="flow-label"><Icon name={icon} size={15} weight="bold" /> {label}{flow === f && <Icon name="Check" size={14} weight="bold" className="flow-check" />}</span>
      <b className="money">{brl(sum)}</b>
    </button>
  );

  return (
    <div className="stack lanc">
      {exporting && <ExportSheet month={month} accountId={acc} onClose={() => setExporting(false)} />}
      <h1 className="desk-only">Lançamentos</h1>
      <div className="lanc-top">
        {!q && !noCat ? <MonthNav month={month} onChange={setMonth} /> : <b>{noCat ? "Sem categoria" : "Busca em todos os meses"}</b>}
        <div className="row" style={{ gap: 8 }}>
          <button className={`icon-btn sm ${searching ? "on" : ""}`} aria-label="Buscar em todos os meses" title="Buscar" onClick={() => (searching ? closeSearch() : setSearching(true))}>
            <Icon name={searching ? "X" : "MagnifyingGlass"} size={17} />
          </button>
          <a className="icon-btn sm" href="#/importar" aria-label="Importar extrato" title="Importar extrato"><Icon name="UploadSimple" size={17} /></a>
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
        <button className={`banner slim ${noCat ? "c-menta" : "c-amarelo"}`} onClick={() => setNoCat(!noCat)}>
          <Icon name={noCat ? "Check" : "Warning"} size={17} />
          <span className="grow">{noCat ? "Mostrando só os sem categoria" : `${uncategorized} lançamento${uncategorized > 1 ? "s" : ""} sem categoria`}</span>
          <b className="row" style={{ gap: 2 }}>{noCat ? "Voltar" : "Resolver"}<Icon name="CaretRight" size={14} /></b>
        </button>
      )}

      <div className="flow-tiles">
        {flowTile("in", "Entrou", "ArrowDownLeft", "menta", inSum)}
        {flowTile("out", "Saiu", "ArrowUpRight", "salmao", outSum)}
      </div>

      <div className="lanc-filters">
        <div className="chips scroll" role="group" aria-label="Conta">
          <button className={`chip ${!acc ? "on" : ""}`} onClick={() => setAcc(null)}>Todas</button>
          {accs.map((a) => (
            <button key={a.id} className={`chip c-${a.color} ${acc === a.id ? "on" : ""}`} onClick={() => setAcc(acc === a.id ? null : a.id)}><Icon name={a.icon} size={15} />{accountLabel(a)}</button>
          ))}
        </div>
        <div className="row" style={{ gap: 8 }}>
          <label className={`chip-select ${cat ? "picked" : ""}`}>
            <Icon name="Tag" size={15} />
            <select value={cat ?? ""} onChange={(e) => setCat(e.target.value || null)} aria-label="Categoria">
              <option value="">Todas as categorias</option>
              {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Icon name="CaretDown" size={13} weight="bold" />
          </label>
          <label className="chip-select">
            <Icon name="ArrowsDownUp" size={15} />
            <select value={order} onChange={(e) => setOrder(e.target.value as TxOrder)} aria-label="Ordenar por">
              {TX_ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <Icon name="CaretDown" size={13} weight="bold" />
          </label>
        </div>
      </div>

      <div className="lanc-count small muted">
        <span>{list.length} lançamento{list.length === 1 ? "" : "s"}{flow ? ` · só ${flow === "in" ? "entradas" : "saídas"}` : ""}</span>
        <span className="row" style={{ gap: 14 }}>
          {flow && <button className="card-link" onClick={() => setFlow(null)}>Ver tudo</button>}
          <button className="card-link" title="Exportar despesas por categoria" onClick={() => setExporting(true)}><Icon name="DownloadSimple" size={15} /> Exportar</button>
        </span>
      </div>

      {card.length > 0 && (
        <section className="card">
          <button className="fold-head lanc-fold" aria-expanded={cardOpen} onClick={() => setCardOpen(!cardOpen)}>
            <span className="cat-dot c-lilas"><Icon name="CreditCard" size={17} /></span>
            <span className="grow">
              <b>{manyCards ? "Faturas dos cartões" : cardAccs.length > 1 && cardAcc ? `Fatura: ${accountLabel(cardAcc)}` : "Fatura do cartão"}</b>
              <span className="muted small">{manyCards ? "" : `vence ${dueLabel} · `}{card.length} compra{card.length === 1 ? "" : "s"}</span>
            </span>
            <b className="money">{brl(cardSum)}</b>
            <Icon name="CaretDown" size={18} className={`fold-caret ${cardOpen ? "open" : ""}`} />
          </button>
          {cardOpen && (
            <>
              <p className="muted tiny lanc-note">Compras feitas antes, que você paga em {monthName(month)}. O que você comprar no cartão agora aparece no mês da próxima fatura.</p>
              <ul className="list">{card.map((t) => <TxRow key={t.id} tx={t} showDate showAccount={manyCards} />)}</ul>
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
              <ul className="list">{txs.map((t) => <TxRow key={t.id} tx={t} showDate={!!q || noCat} showAccount={!acc} />)}</ul>
            </div>
          );
        }) : <ul className="list">{rest.map((t) => <TxRow key={t.id} tx={t} showDate showAccount={!acc} />)}</ul>}
      </section>
    </div>
  );
}
