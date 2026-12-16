import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { budgetMonth } from "../domain/balances.ts";
import { longDay, monthName, monthOf } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import { normalize } from "../domain/text.ts";
import { Icon } from "../ui/icons.tsx";
import { Empty, MonthNav } from "../ui/kit.tsx";
import { TxRow } from "../ui/parts.tsx";
import { useUi } from "../ui/Shell.tsx";

export default function Lancamentos() {
  const s = useStore();
  const { openTx, arg } = useUi();
  const [month, setMonth] = useState(monthOf(s.today));
  const [q, setQ] = useState("");
  const [acc, setAcc] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [noCat, setNoCat] = useState(arg === "sem-categoria");

  const isCatless = (t: (typeof s.txs)[number]) => (t.kind === "despesa" || t.kind === "receita") && !t.categoryId && t.status === "ok";
  const uncategorized = useMemo(() => s.txs.filter(isCatless).length, [s.txs]);

  const list = useMemo(() => {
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

  // No mês, as compras do cartão ficam num bloco só: é a fatura que vence nesse mês.
  const isCard = (t: (typeof s.txs)[number]) => s.accById.get(t.accountId)?.type === "cartao";
  const splitCard = !q && !noCat;
  // mais recente primeiro: dia mais novo no topo e, no mesmo dia, o último lançado em cima
  const newest = (a: (typeof s.txs)[number], b: (typeof s.txs)[number]) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0);
  const card = splitCard ? list.filter(isCard).sort(newest) : [];
  const [cardOpen, setCardOpen] = useState(false);
  const days = useMemo(() => {
    const m = new Map<string, typeof list>();
    for (const t of [...list].sort(newest)) if (!(splitCard && isCard(t))) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m];
  }, [list, splitCard, s.accById]);
  const cardAcc = s.accounts.find((a) => a.type === "cartao");
  const dueLabel = `${String(cardAcc?.dueDay ?? 14).padStart(2, "0")}/${month.slice(5, 7)}`;

  const inSum = list.filter((t) => t.kind === "receita").reduce((a, t) => a + t.amount, 0);
  const outSum = -list.filter((t) => t.kind === "despesa").reduce((a, t) => a + t.amount, 0);

  return (
    <div className="stack">
      <div className="between wrap">
        <h1 className="desk-only">Lançamentos</h1>
        {!q && !noCat && <MonthNav month={month} onChange={setMonth} />}
        <div className="row">
          <a className="btn sm" href="#/importar"><Icon name="UploadSimple" size={16} /> Importar</a>
          <button className="btn sm primary desk-only" onClick={() => openTx()}><Icon name="Plus" size={16} /> Lançar</button>
        </div>
      </div>

      {uncategorized > 0 && (
        <button className={`banner ${noCat ? "c-menta" : "c-amarelo"}`} onClick={() => setNoCat(!noCat)} style={{ textAlign: "left" }}>
          <Icon name={noCat ? "X" : "Warning"} /> <span className="grow">{noCat ? "Mostrando só os sem categoria. Toque para voltar." : `${uncategorized} lançamento${uncategorized > 1 ? "s" : ""} sem categoria. Toque para resolver.`}</span>
        </button>
      )}

      <div className="card flat stack-sm">
        <label className="row" style={{ gap: 8 }}>
          <Icon name="MagnifyingGlass" size={18} />
          <input className="input" style={{ border: 0, minHeight: 36, padding: 0 }} placeholder="Buscar em todos os meses" value={q} onChange={(e) => setQ(e.target.value)} />
          {q && <button className="icon-btn sm plain" onClick={() => setQ("")} aria-label="Limpar busca"><Icon name="X" size={16} /></button>}
        </label>
        <div className="scroller">
          <button className={`chip ${!acc ? "on" : ""}`} onClick={() => setAcc(null)}>Todas as contas</button>
          {s.accounts.filter((a) => !a.archived && ["conta", "cartao", "carteira"].includes(a.type)).map((a) => (
            <button key={a.id} className={`chip c-${a.color} ${acc === a.id ? "on" : ""}`} onClick={() => setAcc(acc === a.id ? null : a.id)}><Icon name={a.icon} size={15} />{a.name}</button>
          ))}
          <select className="chip" value={cat ?? ""} onChange={(e) => setCat(e.target.value || null)} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      <div className="row small wrap">
        <span className="pill block c-menta">Entrou {brl(inSum)}</span>
        <span className="pill block c-salmao">Saiu {brl(outSum)}</span>
        <span className="muted">{list.length} lançamento{list.length === 1 ? "" : "s"} · cartão entra no mês em que a fatura vence</span>
      </div>

      {card.length > 0 && (
        <section className="card">
          <button className="card-head fold-head" aria-expanded={cardOpen} onClick={() => setCardOpen(!cardOpen)}>
            <h2><Icon name="CreditCard" /> Fatura do cartão que vence em {dueLabel}</h2>
            <span className="row" style={{ gap: 8 }}>
              <span className="muted small">{card.length} compra{card.length === 1 ? "" : "s"}</span>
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
        {days.length === 0 ? <Empty icon="Receipt">Nada por aqui{q ? " com essa busca" : " neste mês"}.</Empty> : days.map(([d, txs]) => {
          const tot = txs.filter((t) => t.kind === "despesa" || t.kind === "receita").reduce((a, t) => a + t.amount, 0);
          return (
            <div key={d}>
              <div className="day-head"><span>{longDay(d)}</span><span>{tot ? brl(tot) : ""}</span></div>
              <ul className="list">{txs.map((t) => <TxRow key={t.id} tx={t} showDate={!!q || noCat} />)}</ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
