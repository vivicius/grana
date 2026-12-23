// Modo avançado: tudo que a pessoa tem em cripto, ações e fundos, e cada compra e venda, em tabela.
// No celular cada linha vira um cartãozinho (as colunas ganham nome pelo data-l).
import { useMemo, useState } from "react";
import { newId, useStore } from "../data/store.tsx";
import { cnpjFmt, priceOf, tickerLabel, unitOf } from "../domain/assets.ts";
import { bankName } from "../domain/banks.ts";
import { brl } from "../domain/money.ts";
import { withOpening } from "../domain/tradeplan.ts";
import { position, priceFmt, qtyFmt, tracked, tradeGain, withTrades } from "../domain/trades.ts";
import { parsePasted, planPaste, tradesCsv } from "../domain/tradesheet.ts";
import type { Account, Trade } from "../domain/types.ts";
import { AccountSheet } from "./AccountSheet.tsx";
import { Icon } from "./icons.tsx";
import { AccDot, Sheet, useToast } from "./kit.tsx";
import { TRADE_VERB, tradePrice } from "./TradeSheet.tsx";
import { useUi } from "./Shell.tsx";

const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "—" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d).replace(".", ",")}%`);
const signed = (c: number) => `${c > 0 ? "+" : c < 0 ? "−" : ""}${brl(Math.abs(c))}`;
const tone = (n: number | null | undefined) => (!n ? "" : n > 0 ? "pos" : "neg");
const day = (d: string) => d.split("-").reverse().join("/");

export function PositionsTable({ accs, onOpen }: { accs: Account[]; onOpen: (a: Account) => void }) {
  const s = useStore();
  const rows = accs.map((a) => {
    const p = position(withOpening(a, s));
    const value = s.value(a.id);
    const price = priceOf(a, s.prices);
    return { a, p, value, price, gain: value - p.cost };
  }).sort((x, y) => y.value - x.value);
  const total = rows.reduce((t, r) => t + r.value, 0);
  const cost = rows.reduce((t, r) => t + r.p.cost, 0);
  const extra = rows.reduce((t, r) => t + r.p.realized + r.p.income, 0);
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead><tr><th>Ativo</th><th>Quantidade</th><th>Preço médio</th><th>Preço agora</th><th>Investido</th><th>Vale hoje</th><th>Lucro</th><th title="Lucro das vendas já feitas, mais dividendos e rendimentos">Já no bolso</th><th>Parte do total</th></tr></thead>
        <tbody>
          {rows.map(({ a, p, value, price, gain }) => (
            <tr key={a.id} onClick={() => onOpen(a)}>
              <td className="lead"><button type="button" className="cell-btn" onClick={(e) => { e.stopPropagation(); onOpen(a); }}><AccDot acc={a} size={26} /><span><b>{a.name}</b><small>{[a.type === "fundo" ? cnpjFmt(a.ticker ?? "") : tickerLabel(a), bankName(a.bank)].filter(Boolean).join(" · ")}</small></span></button></td>
              <td data-l="Quantidade">{a.qty ? qtyFmt(a.qty) : tracked(a) ? "vendeu tudo" : "?"}</td>
              <td data-l="Preço médio">{p.qty ? priceFmt(p.avg) : "—"}</td>
              <td data-l="Preço agora">{price ? priceFmt(price.brl) : <span className="muted">aguardando</span>}{price?.ch24 != null && <small className={`sub ${tone(price.ch24)}`}>{pct(price.ch24)} no dia</small>}{price?.date && <small className="sub muted">em {day(price.date).slice(0, 5)}</small>}</td>
              <td data-l="Investido">{brl(p.cost)}</td>
              <td data-l="Vale hoje"><b>{brl(value)}</b></td>
              <td data-l="Lucro" className={tone(gain)}><b>{signed(gain)}</b>{p.cost ? <small className="sub">{pct((gain / p.cost) * 100)}</small> : null}</td>
              <td data-l="Já no bolso" className={p.realized + p.income ? tone(p.realized + p.income) : "none"}>{p.realized + p.income ? signed(p.realized + p.income) : "—"}</td>
              <td data-l="Parte do total">{total ? pct((value / total) * 100, 0).replace("+", "") : "—"}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td className="lead">Total</td><td className="gap" /><td className="gap" /><td className="gap" />
          <td data-l="Investido">{brl(cost)}</td><td data-l="Vale hoje"><b>{brl(total)}</b></td><td data-l="Lucro" className={tone(total - cost)}><b>{signed(total - cost)}</b>{cost ? <small className="sub">{pct(((total - cost) / cost) * 100)}</small> : null}</td>
          <td data-l="Já no bolso" className={tone(extra)}>{extra ? signed(extra) : "—"}</td><td className="gap" /></tr></tfoot>
      </table>
    </div>
  );
}

export function TradesTable({ accs, hideAsset }: { accs: Account[]; hideAsset?: boolean }) {
  const s = useStore();
  const { openTrade } = useUi();
  const [only, setOnly] = useState("");
  const [max, setMax] = useState(60);
  const rows = useMemo(() => accs.flatMap((a) => position(a.trades).rows.map((r) => ({ a, ...r }))).reverse()
    .map((r, i) => ({ ...r, i })).sort((x, y) => y.trade.date.localeCompare(x.trade.date) || x.i - y.i), [accs]);
  const list = rows.filter((r) => !only || r.a.id === only);
  const fees = rows.some((r) => r.trade.fee), notes = rows.some((r) => r.trade.note), places = !hideAsset && accs.some((a) => a.bank);
  const withRows = accs.filter((a) => tracked(a));
  if (!rows.length) return <p className="muted small" style={{ margin: 0 }}>Nenhuma compra lançada ainda.</p>;
  return (
    <>
      {!hideAsset && withRows.length > 1 && (
        <div className="chips scroll" role="group" aria-label="Mostrar só um ativo" style={{ marginBottom: 10 }}>
          <button className={`chip ${!only ? "on" : ""}`} onClick={() => setOnly("")}>Todos</button>
          {withRows.map((a) => <button key={a.id} className={`chip c-${a.color} ${only === a.id ? "on" : ""}`} onClick={() => setOnly(only === a.id ? "" : a.id)}>{a.name}{places && a.bank ? ` · ${bankName(a.bank)}` : ""}</button>)}
        </div>
      )}
      <div className="tbl-wrap">
        <table className="tbl trades">
          <thead><tr><th>Data</th>{!hideAsset && <th className="l">Ativo</th>}<th className="l">Operação</th><th>Quantidade</th><th>Preço de 1</th><th>Total</th>{fees && <th>Taxa</th>}<th>Resultado</th><th>Ficou com</th><th>Preço médio</th>{notes && <th className="l">Observação</th>}</tr></thead>
          <tbody>
            {list.slice(0, max).map(({ a, trade: t, qtyAfter, avgAfter, profit }) => {
              const price = priceOf(a, s.prices);
              const g = profit ?? (t.side === "compra" && price ? tradeGain(t, price.brl) : null);
              const edit = () => openTrade({ acc: a, trade: t });
              return (
                <tr key={a.id + t.id} onClick={edit}>
                  <td className="lead"><button type="button" className="cell-btn" title="Mudar ou apagar" onClick={(e) => { e.stopPropagation(); edit(); }}><b>{day(t.date)}</b><span className="phone-only"><b>{hideAsset ? "" : a.type === "fundo" ? a.name : tickerLabel(a)}</b>{!hideAsset && a.bank ? ` · ${bankName(a.bank)}` : ""}</span><span className={`tag phone-only ${t.side === "venda" ? "bad" : t.side === "compra" ? "ok" : "warn"}`}>{TRADE_VERB[t.side]}</span></button></td>
                  {!hideAsset && <td data-l="Ativo" className="l none"><b>{a.type === "fundo" ? a.name : tickerLabel(a)}</b>{a.bank && <small className="sub muted">{bankName(a.bank)}</small>}</td>}
                  <td data-l="Operação" className="l none"><span className={`tag ${t.side === "venda" ? "bad" : t.side === "compra" ? "ok" : "warn"}`}>{TRADE_VERB[t.side]}</span></td>
                  <td data-l="Quantidade">{t.qty ? qtyFmt(t.qty) : "—"}</td>
                  <td data-l="Preço de 1">{tradePrice(t) || "—"}</td>
                  <td data-l="Total"><b>{t.total ? brl(t.total) : "—"}</b>{t.usd ? <small className="sub muted">dólar {t.rate?.toFixed(2).replace(".", ",")}</small> : null}</td>
                  {fees && <td data-l="Taxa" className={t.fee ? "" : "none"}>{t.fee ? brl(t.fee) : "—"}</td>}
                  <td data-l={profit != null ? "Lucro da venda" : "Resultado até hoje"} className={g == null ? "none" : tone(g)}>{g == null ? "—" : <>{signed(g)}{t.side === "compra" && t.total ? <small className="sub">{pct((g / t.total) * 100)}</small> : null}</>}</td>
                  <td data-l="Ficou com">{qtyFmt(qtyAfter)}</td>
                  <td data-l="Preço médio">{avgAfter ? priceFmt(avgAfter) : "—"}</td>
                  {notes && <td data-l="Observação" className="note">{t.note ?? ""}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {list.length > max && <button className="btn sm" style={{ marginTop: 10 }} onClick={() => setMax(max + 200)}>Mostrar mais {Math.min(200, list.length - max)}</button>}
    </>
  );
}

/** Um ativo de perto: números, compras e o que dá para fazer. */
export function AssetSheet({ acc: a0, onClose, onValue }: { acc: Account; onClose: () => void; onValue: (a: Account) => void }) {
  const s = useStore();
  const { openTrade } = useUi();
  const [edit, setEdit] = useState(false);
  const acc = s.accById.get(a0.id);
  if (!acc) return null;
  const p = position(withOpening(acc, s));
  const value = s.value(acc.id), price = priceOf(acc, s.prices), gain = value - p.cost;
  if (edit) return <AccountSheet acc={acc} onClose={() => setEdit(false)} />;
  return (
    <Sheet title={acc.name} onClose={onClose} wide>
      <div className="stack">
        <div className="facts">
          <div>Vale hoje<b>{brl(value)}</b></div>
          <div>Lucro<b className={tone(gain)}>{signed(gain)}{p.cost ? <small> {pct((gain / p.cost) * 100)}</small> : null}</b></div>
          <div>Você tem<b>{acc.qty ? qtyFmt(acc.qty) : "0"} <small>{unitOf(acc)}</small></b></div>
          <div>Investido<b>{brl(p.cost)}</b></div>
          <div>Preço médio<b>{p.qty ? priceFmt(p.avg) : "—"}</b></div>
          <div>Preço agora<b>{price ? priceFmt(price.brl) : "aguardando"}{price?.ch24 != null && <small className={tone(price.ch24)}> {pct(price.ch24)}</small>}</b></div>
          {p.realized !== 0 && <div>Lucro das vendas<b className={tone(p.realized)}>{signed(p.realized)}</b></div>}
          {p.income !== 0 && <div>Dividendos<b className="pos">{signed(p.income)}</b></div>}
          {acc.bank && <div>Onde<b>{bankName(acc.bank)}</b></div>}
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn primary" onClick={() => openTrade({ acc, side: "compra" })}><Icon name="Plus" size={16} /> Comprei</button>
          {!!acc.qty && <button className="btn" onClick={() => openTrade({ acc, side: "venda" })}><Icon name="ArrowUpRight" size={16} /> Vendi</button>}
          {acc.type !== "cripto" && <button className="btn" onClick={() => openTrade({ acc, side: "rendimento" })}><Icon name="Coins" size={16} /> Recebi dividendo</button>}
        </div>
        {tracked(acc) ? <TradesTable accs={[acc]} hideAsset /> : <p className="muted small" style={{ margin: 0 }}>Ainda sem compras lançadas uma a uma. O que você já tem vira a primeira linha quando lançar a próxima.</p>}
        <div className="row wrap" style={{ gap: 8 }}>
          {!tracked(acc) && <button className="btn sm" onClick={() => onValue(acc)}><Icon name="PencilSimple" size={14} /> Acertar quantidade e lucro</button>}
          <button className="btn sm ghost" onClick={() => setEdit(true)}><Icon name="Gear" size={14} /> Nome, lugar e cor</button>
        </div>
      </div>
    </Sheet>
  );
}

export function downloadText(name: string, text: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function CsvButton({ accs }: { accs: Account[] }) {
  const s = useStore();
  if (!accs.some(tracked)) return null;
  return <button className="btn sm" onClick={() => downloadText(`compras-e-vendas-${s.today}.csv`, tradesCsv(accs), "text/csv;charset=utf-8")}><Icon name="DownloadSimple" size={15} /> Baixar planilha</button>;
}

/** Colar a planilha que a pessoa já tinha: confere linha por linha antes de gravar. */
export function PasteSheet({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const [text, setText] = useState("");
  const rows = useMemo(() => parsePasted(text, s.today), [text, s.today]);
  const plan = useMemo(() => planPaste(rows, s.accounts,
    (g, name, bank, date, i): Account => ({ id: newId(), name: name || g.name, type: g.type, ticker: g.ticker, bank, icon: g.ticker === "BTC" ? "CurrencyBtc" : { cripto: "Coins", acao: "ChartLineUp", fundo: "PiggyBank" }[g.type], color: ["laranja", "lilas", "azul", "menta", "rosa", "amarelo", "roxo", "verde"][i % 8], initial: 0, initialDate: date, order: s.accounts.length + i }),
    (a): Trade[] => [...withOpening(a, s)], (a, ts) => ({ ...a, ...withTrades(a, ts) }), newId), [rows, s]);
  const bad = rows.filter((r) => r.error);
  const save = () => {
    const before = plan.accounts.map((a) => s.accById.get(a.id));
    for (const a of plan.accounts) s.upsert("accounts", a);
    toast(`${plan.added} lançamentos trazidos da planilha`, () => plan.accounts.forEach((a, i) => (before[i] ? s.upsert("accounts", before[i]!) : s.remove("accounts", a.id))));
    onClose();
  };
  return (
    <Sheet title="Trazer da planilha" onClose={onClose} wide>
      <div className="stack">
        <p className="small" style={{ margin: 0 }}>No Excel, selecione as linhas (com o título das colunas, se tiver), copie com <b>Ctrl+C</b> e cole aqui com <b>Ctrl+V</b>. Preciso de: data, o que comprou, quantidade e preço ou total. Se tiver, também leio operação, taxa, corretora e observação.</p>
        <textarea className="input" rows={6} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={"Data\tMoeda\tQuantidade\tTotal\tCorretora\n05/03/2024\tBTC\t0,01\t3.400,00\tBinance"} style={{ fontFamily: "monospace", fontSize: 13, whiteSpace: "pre" }} />
        {rows.length > 0 && (
          <>
            <p className="small" style={{ margin: 0 }}>Entendi <b>{rows.length - bad.length}</b> de {rows.length} linhas{plan.repeated ? ` · ${plan.repeated} já estavam lançadas` : ""}{bad.length ? `. ${bad.length === 1 ? "1 fica" : `${bad.length} ficam`} de fora:` : "."}</p>
            {bad.length > 0 && <ul className="list small">{bad.slice(0, 8).map((r, i) => <li key={i} className="item"><span className="name"><b>{r.error}</b><span>{r.line}</span></span></li>)}</ul>}
            <div className="tbl-wrap short"><table className="tbl"><thead><tr><th>Data</th><th>Operação</th><th>Ativo</th><th>Quantidade</th><th>Total</th><th>Onde</th></tr></thead>
              <tbody>{rows.filter((r) => r.trade).slice(0, 100).map((r, i) => <tr key={i}><td className="lead"><b>{day(r.trade!.date)}</b></td><td data-l="Operação">{TRADE_VERB[r.trade!.side]}</td><td data-l="Ativo">{r.guess!.name}{r.guess!.sure ? "" : " (cripto?)"}</td><td data-l="Quantidade">{r.trade!.qty ? qtyFmt(r.trade!.qty) : "—"}</td><td data-l="Total">{brl(r.trade!.total)}</td><td data-l="Onde">{bankName(r.bank) || "—"}</td></tr>)}</tbody></table></div>
          </>
        )}
        <div className="row sheet-foot"><button className="btn primary grow" disabled={!plan.added} onClick={save}>{plan.added ? `Trazer ${plan.added} lançamento${plan.added > 1 ? "s" : ""}` : "Trazer"}</button></div>
      </div>
    </Sheet>
  );
}
