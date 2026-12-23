// Mercado: só informação (preço, variação, humor do mercado, notícias). Nada de "compre" ou "venda".
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { isAsset, priceOf, tickerOf } from "../domain/assets.ts";
import { assetPerf } from "../domain/invest.ts";
import { priceFmt } from "../domain/trades.ts";
import { brl, usd } from "../domain/money.ts";
import { LineChart } from "../ui/charts.tsx";
import { Icon } from "../ui/icons.tsx";
import { Empty, Money } from "../ui/kit.tsx";

interface Kline { t: number; close: number }

function useBtcHistory() {
  const [days, setDays] = useState<Kline[] | null>(null);
  useEffect(() => {
    fetch("https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1d&limit=91")
      .then((r) => r.json())
      .then((rows: [number, string, string, string, string][]) => setDays(rows.map((r) => ({ t: r[0], close: +r[4] }))))
      .catch(() => setDays([]));
  }, []);
  return days;
}

function useFng() {
  const s = useStore();
  const [v, setV] = useState(s.market?.fng ?? null);
  useEffect(() => {
    if (s.market?.fng) return;
    fetch("https://api.alternative.me/fng/?limit=1").then((r) => r.json())
      .then((j) => setV({ value: +j.data[0].value, label: j.data[0].value_classification }))
      .catch(() => {});
  }, [s.market?.fng]);
  return s.market?.fng ?? v;
}

const FNG_PT = (v: number) => v <= 24 ? ["Medo extremo", "c-salmao"] : v <= 44 ? ["Medo", "c-laranja"] : v <= 55 ? ["Neutro", "c-amarelo"] : v <= 74 ? ["Ganância", "c-menta"] : ["Ganância extrema", "c-verde"];
const pct = (v: number | undefined | null) => v == null ? "—" : `${v >= 0 ? "▲" : "▼"} ${Math.abs(v).toFixed(1).replace(".", ",")}%`;
const pctCls = (v: number | undefined | null) => v == null ? "muted" : v >= 0 ? "pos strong" : "neg strong";

export default function Mercado() {
  const s = useStore();
  const hist = useBtcHistory();
  const fng = useFng();
  const [range, setRange] = useState(30);
  const [topic, setTopic] = useState<"todas" | "cripto" | "mercado">("todas");
  const mine = s.accounts.filter((a) => isAsset(a) && !a.archived);
  const btcs = mine.filter((a) => a.type === "cripto" && tickerOf(a) === "BTC");
  const value = btcs.reduce((t, a) => t + s.value(a.id), 0);
  const gain = btcs.reduce((t, a) => t + assetPerf(a, s.txs, s.value(a.id), s.today).gain, 0);
  const since = btcs.some((a) => assetPerf(a, s.txs, s.value(a.id), s.today).sinceStart);

  const changes = useMemo(() => {
    if (!hist?.length || !s.btc) return { d7: s.market?.btc?.ch7d, d30: s.market?.btc?.ch30d };
    const at = (n: number) => hist[Math.max(0, hist.length - 1 - n)]?.close;
    return { d7: (s.btc.usd / at(7) - 1) * 100, d30: (s.btc.usd / at(30) - 1) * 100 };
  }, [hist, s.btc, s.market]);

  const points = useMemo(() => (hist ?? []).slice(-range).map((k) => {
    const d = new Date(k.t);
    return { label: `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`, value: Math.round(k.close * 100) };
  }), [hist, range]);

  const news = (s.market?.news ?? []).filter((n) => topic === "todas" || n.topic === topic);
  // cada ativo seu com a cotação de agora (o mesmo em dois lugares aparece uma vez)
  const quotes = [...new Map(mine.filter((a) => tickerOf(a) !== "BTC").map((a) => [`${a.type}${tickerOf(a)}`, a])).values()].flatMap((a) => { const p = priceOf(a, s.prices); return p ? [{ a, p }] : []; });

  return (
    <div className="stack">
      <h1 className="desk-only">Mercado</h1>
      <div className="banner c-lilas"><Icon name="Info" /> <span>Aqui é só informação para você acompanhar. Não é recomendação de compra ou venda: ninguém sabe para onde o preço vai.</span></div>

      <div className="dash">
        <section className="card block c-laranja s7">
          <div className="between"><p className="kicker">Bitcoin agora</p><span className="pill soft">{s.btc ? "ao vivo" : "carregando"}</span></div>
          <div className="huge">{s.btc ? usd(s.btc.usd) : "—"}</div>
          <div className="small">{s.btc?.brl ? brl(Math.round(s.btc.brl * 100)) : ""}</div>
          <div className="split">
            <div>24 horas<b className={pctCls(s.btc?.ch24)}>{pct(s.btc?.ch24)}</b></div>
            <div>7 dias<b className={pctCls(changes.d7)}>{pct(changes.d7)}</b></div>
            <div>30 dias<b className={pctCls(changes.d30)}>{pct(changes.d30)}</b></div>
            {btcs.length > 0 && <div>O seu<b><Money cents={value} /></b></div>}
          </div>
          {btcs.length > 0 && (
            <div className="small" style={{ marginTop: 10 }}>
              {since ? "Desde que você começou a acompanhar aqui" : gain >= 0 ? "Seu lucro até agora" : "Seu prejuízo até agora"}: <b>{gain >= 0 ? "+" : "−"}{brl(Math.abs(gain))}</b>
            </div>
          )}
        </section>

        <section className="card s5">
          <div className="card-head"><h2>Humor do mercado</h2><span className="muted tiny">Medo e Ganância (cripto)</span></div>
          {fng ? (
            <>
              <div className="row">
                <span className={`cat-dot lg ${FNG_PT(fng.value)[1]}`} style={{ width: 56, height: 56, fontFamily: "var(--head)", fontSize: 22 }}>{fng.value}</span>
                <div><div className="big" style={{ fontSize: 22 }}>{FNG_PT(fng.value)[0]}</div><div className="muted small">de 0 (medo extremo) a 100 (ganância extrema)</div></div>
              </div>
              <div className="bar" style={{ marginTop: 12, background: "linear-gradient(90deg, var(--salmao), var(--amarelo), var(--menta))" }}>
                <i className="mark" style={{ left: `${fng.value}%`, width: 4 }} />
              </div>
              <p className="muted tiny" style={{ marginBottom: 0 }}>Medo costuma aparecer depois de quedas fortes, ganância depois de altas fortes. É um termômetro, não uma previsão.</p>
            </>
          ) : <p className="muted small">Carregando…</p>}
        </section>

        <section className="card s8">
          <div className="card-head">
            <h2>Preço do Bitcoin (US$)</h2>
            <div className="row" style={{ gap: 6 }}>{[7, 30, 90].map((n) => <button key={n} className={`chip ${range === n ? "on" : ""}`} onClick={() => setRange(n)}>{n}d</button>)}</div>
          </div>
          {hist === null ? <p className="muted small">Carregando…</p> : <LineChart points={points} color="laranja" format={(v) => usd(v / 100)} />}
        </section>

        <section className="card s4">
          <div className="card-head"><h2>Indicadores</h2></div>
          <ul className="list small">
            <li className="item"><span className="name"><b>CDI</b><span>quanto rende a renda fixa</span></span><b>{s.market?.cdi ? `${s.market.cdi.annualPct.toFixed(2).replace(".", ",")}% a.a.` : "—"}</b></li>
            <li className="item"><span className="name"><b>Selic</b><span>juros básicos do país</span></span><b>{s.market?.selic != null ? `${s.market.selic.toFixed(2).replace(".", ",")}% a.a.` : "—"}</b></li>
            <li className="item"><span className="name"><b>IPCA 12 meses</b><span>inflação</span></span><b>{s.market?.ipca12m != null ? `${s.market.ipca12m.toFixed(2).replace(".", ",")}%` : "—"}</b></li>
            <li className="item"><span className="name"><b>Dólar</b><span>comercial</span></span><b>{s.market?.usdbrl ? brl(Math.round(s.market.usdbrl * 100)) : s.btc?.brl && s.btc.usd ? brl(Math.round((s.btc.brl / s.btc.usd) * 100)) : "—"}</b></li>
            {quotes.map(({ a, p }) => <li key={a.id} className="item"><span className="name"><b>{a.type === "fundo" ? a.name : tickerOf(a)}</b><span>{a.type === "cripto" ? a.name : a.type === "fundo" ? "cota do fundo" : "bolsa"}</span></span><b>{priceFmt(p.brl)} <span className={pctCls(p.ch24)}>{pct(p.ch24)}</span></b></li>)}
          </ul>
          {!s.market && <p className="muted tiny">CDI, Selic e IPCA chegam pelo robô do GitHub (Banco Central), depois que ele estiver ligado.</p>}
        </section>

        <section className="card s12">
          <div className="card-head">
            <h2>Notícias</h2>
            <div className="row" style={{ gap: 6 }}>{(["todas", "cripto", "mercado"] as const).map((t) => <button key={t} className={`chip ${topic === t ? "on" : ""}`} onClick={() => setTopic(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
          </div>
          {news.length === 0 ? <Empty icon="Newspaper">As manchetes chegam pelo robô do GitHub a cada 30 minutos, depois que ele estiver ligado.</Empty> : (
            <ul className="list">
              {news.slice(0, 30).map((n) => (
                <li key={n.link}>
                  <a className="item" href={n.link} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>
                    <span className={`cat-dot ${n.topic === "cripto" ? "c-laranja" : "c-azul"}`}><Icon name={n.topic === "cripto" ? "CurrencyBtc" : "Newspaper"} size={16} /></span>
                    <span className="name"><b style={{ whiteSpace: "normal" }}>{n.title}</b><span>{n.source} · {n.date.slice(8, 10)}/{n.date.slice(5, 7)}</span></span>
                    <Icon name="ArrowUpRight" size={16} />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
