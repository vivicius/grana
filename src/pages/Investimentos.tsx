import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { balanceOf } from "../domain/balances.ts";
import { addDays, dayLabel, monthOf } from "../domain/dates.ts";
import { brl, usd } from "../domain/money.ts";
import type { Account } from "../domain/types.ts";
import { LineChart } from "../ui/charts.tsx";
import { Icon } from "../ui/icons.tsx";
import { MoveSheet } from "../ui/MoveSheet.tsx";
import { AccDot, Bar, centsOf, centsToInput, Money, MoneyInput, Sheet, useToast } from "../ui/kit.tsx";

const INVEST = ["caixinha", "tesouro", "acao", "cripto"];
const GROUPS: [string, string][] = [["caixinha", "Caixinhas"], ["tesouro", "Tesouro Direto"], ["acao", "Ações e BDRs"], ["cripto", "Cripto"]];

export default function Investimentos() {
  const s = useStore();
  const [act, setAct] = useState<{ acc: Account; mode: "guardar" | "resgatar" | "valor" } | null>(null);
  const accs = s.accounts.filter((a) => INVEST.includes(a.type) && !a.archived);
  const total = accs.reduce((t, a) => t + s.value(a.id), 0);
  const cdiYear = s.market?.cdi?.annualPct;
  const month = monthOf(s.today);
  const yieldMonth = s.txs.filter((t) => t.kind === "rendimento" && monthOf(t.date) === month && accs.some((a) => a.id === t.accountId)).reduce((a, t) => a + t.amount, 0);

  // patrimônio dia a dia desde o começo (até 120 dias)
  const history = useMemo(() => {
    const all = s.accounts.filter((a) => !a.archived && a.type !== "cartao");
    const start = all.reduce((m, a) => (a.initialDate < m ? a.initialDate : m), s.today);
    const pts: { label: string; value: number }[] = [];
    let d = start;
    const from = addDays(s.today, -120);
    if (d < from) d = from;
    for (; d <= s.today; d = addDays(d, 1)) {
      pts.push({ label: dayLabel(d), value: all.reduce((t, a) => t + (a.initialDate <= d ? balanceOf(a, s.txs, d) : 0), 0) });
    }
    if (pts.length) pts[pts.length - 1].value = all.reduce((t, a) => t + s.value(a.id), 0); // hoje com cotação ao vivo
    return pts;
  }, [s.accounts, s.txs, s.today, s.value]);

  return (
    <div className="stack">
      <h1 className="desk-only">Investimentos</h1>
      <div className="dash">
        <section className="card block c-menta s5">
          <p className="kicker">Investido</p>
          <div className="huge"><Money cents={total} /></div>
          <div className="small" style={{ marginTop: 6 }}>
            Rendeu este mês: <b><Money cents={yieldMonth} /></b>
            {cdiYear ? <> · CDI {cdiYear.toFixed(2).replace(".", ",")}% ao ano</> : null}
          </div>
        </section>
        <section className="card s7">
          <div className="card-head"><h2>Patrimônio</h2><span className="muted small">conta + investimentos</span></div>
          <LineChart points={history} color="menta" />
        </section>

        {GROUPS.map(([type, label]) => {
          const list = accs.filter((a) => a.type === type);
          if (!list.length) return null;
          return (
            <section key={type} className="card s6">
              <div className="card-head"><h2>{label}</h2><b className="small"><Money cents={list.reduce((t, a) => t + s.value(a.id), 0)} /></b></div>
              <ul className="list">{list.map((a) => <AssetRow key={a.id} acc={a} onAct={(mode) => setAct({ acc: a, mode })} />)}</ul>
            </section>
          );
        })}
      </div>
      <p className="muted tiny">Caixinhas: o rendimento é uma estimativa (saldo × CDI do dia × % do CDI, em dias úteis), lançada todo dia pelo robô. O valor exato está no app do banco: se divergir, use “Atualizar valor”.</p>
      {act && (act.mode === "valor" ? <ValueSheet acc={act.acc} onClose={() => setAct(null)} /> : <MoveSheet mode={act.mode === "guardar" ? "guardar" : "pegar"} pocketId={act.acc.id} onClose={() => setAct(null)} />)}
    </div>
  );
}

function AssetRow({ acc, onAct }: { acc: Account; onAct: (m: "guardar" | "resgatar" | "valor") => void }) {
  const s = useStore();
  const value = s.value(acc.id);
  const cdi = s.market?.cdi?.annualPct;
  const monthly = acc.type === "caixinha" && cdi && acc.cdiPct ? Math.round(value * (Math.pow(1 + cdi / 100, 1 / 12) - 1) * (acc.cdiPct / 100)) : null;
  const gain = value - acc.initial;
  const detail = acc.type === "caixinha" ? `${acc.cdiPct ?? 100}% do CDI${monthly ? ` · ~${brl(monthly)}/mês` : ""}`
    : acc.type === "cripto" ? (acc.qty ? `${acc.qty.toLocaleString("pt-BR", { maximumFractionDigits: 8 })} BTC${s.btc ? ` · ${usd((acc.qty) * s.btc.usd)}` : ""}` : "quantidade a definir")
    : acc.type === "acao" ? (acc.qty ? `${acc.qty.toLocaleString("pt-BR", { maximumFractionDigits: 4 })} cotas${acc.ticker && s.market?.quotes?.[acc.ticker] ? ` · ${brl(Math.round(s.market.quotes[acc.ticker].price * 100))} cada` : ""}` : acc.ticker ?? "")
    : "atualize pelo valor do app do banco";
  return (
    <li>
      <div className="item" style={{ flexWrap: "wrap" }}>
        <AccDot acc={acc} />
        <span className="name"><b>{acc.name}</b><span>{detail}</span></span>
        <span className="amt"><Money cents={value} />{gain !== 0 && <small className={gain > 0 ? "pos" : "neg"}>{gain > 0 ? "+" : "−"}{brl(Math.abs(gain))} desde o início</small>}</span>
        {acc.goal ? <div style={{ flexBasis: "100%", paddingLeft: 41 }}><Bar value={value} max={acc.goal} color={acc.color} /><span className="muted tiny">meta {brl(acc.goal)} · {Math.round((value / acc.goal) * 100)}%</span></div> : null}
        <div className="row" style={{ flexBasis: "100%", paddingLeft: 41, gap: 6 }}>
          <button className="btn sm" onClick={() => onAct("guardar")}><Icon name="ArrowUpRight" size={14} /> Guardar</button>
          <button className="btn sm" onClick={() => onAct("resgatar")}><Icon name="ArrowDownLeft" size={14} /> Pegar</button>
          <button className="btn sm ghost" onClick={() => onAct("valor")}><Icon name="PencilSimple" size={14} /> Atualizar</button>
        </div>
      </div>
    </li>
  );
}

function ValueSheet({ acc, onClose }: { acc: Account; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const now = s.value(acc.id);
  const [v, setV] = useState(centsToInput(now));
  const [qty, setQty] = useState(acc.qty != null ? String(acc.qty).replace(".", ",") : "");
  const priced = acc.type === "cripto" || (acc.type === "acao" && !!acc.ticker && !!s.market?.quotes?.[acc.ticker]);
  const cents = centsOf(v);
  return (
    <Sheet title={`Atualizar ${acc.name}`} onClose={onClose}>
      <div className="stack">
        {priced ? (
          <>
            <label className="field"><span>Quantidade ({acc.type === "cripto" ? "BTC" : "cotas"})</span>
              <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d,.]/g, ""))} />
            </label>
            <p className="muted small" style={{ margin: 0 }}>O valor segue a cotação automaticamente. Veja a quantidade exata no app do banco.</p>
            <button className="btn primary" onClick={() => { s.patch("accounts", acc.id, { qty: Number(qty.replace(",", ".")) || null }); toast("Quantidade salva"); onClose(); }}>Salvar</button>
          </>
        ) : (
          <>
            <p className="small" style={{ margin: 0 }}>Quanto vale hoje, segundo o app do banco? A diferença vira {"“"}valorização{"”"} ou {"“"}desvalorização{"”"} e aparece no histórico.</p>
            <MoneyInput value={v} onChange={setV} autoFocus />
            {cents != null && cents !== now && <p className="small" style={{ margin: 0 }}>Diferença: <b className={cents > now ? "pos" : "neg"}>{cents > now ? "+" : "−"}{brl(Math.abs(cents - now))}</b></p>}
            <button className="btn primary" disabled={cents == null} onClick={() => { s.updateValue(acc, cents!); toast("Valor atualizado"); onClose(); }}>Salvar</button>
          </>
        )}
      </div>
    </Sheet>
  );
}
