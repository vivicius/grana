import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { isAsset, priceOf, unitOf } from "../domain/assets.ts";
import { balanceOf } from "../domain/balances.ts";
import { addDays, dayLabel, monthOf, monthShort, shiftMonth } from "../domain/dates.ts";
import { type AssetPerf, assetPerf, INVEST_TYPES, investedForGain, yieldByMonth } from "../domain/invest.ts";
import { brl, usd } from "../domain/money.ts";
import { position, priceFmt, qtyFmt, tracked } from "../domain/trades.ts";
import type { Account } from "../domain/types.ts";
import { AccountSheet } from "../ui/AccountSheet.tsx";
import { AssetSheet, CsvButton, PasteSheet, PositionsTable, TradesTable } from "../ui/AssetTables.tsx";
import { Columns, LineChart, Pie, type PieSlice } from "../ui/charts.tsx";
import { Icon } from "../ui/icons.tsx";
import { MoveSheet } from "../ui/MoveSheet.tsx";
import { useUi } from "../ui/Shell.tsx";
import { AccDot, Bar, centsOf, centsToInput, Money, MoneyInput, Seg, Sheet, useToast } from "../ui/kit.tsx";

const GROUPS: [string, string][] = [["caixinha", "Caixinhas"], ["tesouro", "Tesouro Direto"], ["acao", "Ações e fundos da bolsa"], ["fundo", "Fundos de investimento"], ["cripto", "Cripto"]];

export default function Investimentos() {
  const s = useStore();
  const { openTrade } = useUi();
  const [detail, setDetail] = useState<Account | null>(null);
  const [paste, setPaste] = useState(false);
  const [newPocket, setNewPocket] = useState(false);
  const [act, setAct] = useState<{ acc: Account; mode: "guardar" | "resgatar" | "valor" } | null>(null);
  const accs = s.accounts.filter((a) => INVEST_TYPES.includes(a.type) && !a.archived);
  const cdiYear = s.market?.cdi?.annualPct;
  const month = monthOf(s.today);

  const perf = useMemo(() => new Map(accs.map((a) => [a.id, assetPerf(a, s.txs, s.value(a.id), s.today)])), [accs, s.txs, s.today, s.value]);
  const total = accs.reduce((t, a) => t + s.value(a.id), 0);
  const invested = accs.reduce((t, a) => t + perf.get(a.id)!.invested, 0);
  const gain = total - invested;
  const known = accs.filter((a) => perf.get(a.id)!.monthGain != null);
  const monthGain = known.reduce((t, a) => t + perf.get(a.id)!.monthGain!, 0);
  const unknownMonth = accs.length - known.length;
  const anySinceStart = accs.some((a) => perf.get(a.id)!.sinceStart);

  const months = useMemo(() => Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5)), [month]);
  const yields = useMemo(() => yieldByMonth(accs, s.txs, months), [accs, s.txs, months]);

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

  const slices: PieSlice[] = accs.map((a) => ({ key: a.id, label: a.name, value: s.value(a.id), color: a.color, icon: <AccDot acc={a} size={20} /> }))
    .filter((x) => x.value > 0).sort((x, y) => y.value - x.value);
  const ranked = [...accs].sort((x, y) => perf.get(y.id)!.gain - perf.get(x.id)!.gain);
  const maxAbs = Math.max(1, ...accs.map((a) => Math.abs(perf.get(a.id)!.gain)));
  const sign = (c: number) => `${c > 0 ? "+" : c < 0 ? "−" : ""}${brl(Math.abs(c))}`;
  const pct = (x: number | null) => x == null ? "" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(1).replace(".", ",")}%`;

  const assets = accs.filter(isAsset);
  const pocket = assets.reduce((t, a) => { const p = position(a.trades); return t + p.realized + p.income; }, 0); // vendas já feitas e dividendos
  const newBtn = (cls = "") => <button className={`btn primary ${cls}`} title="Atalho: tecla C" onClick={() => openTrade({ side: "compra", many: true })}><Icon name="Plus" size={17} /> Compra ou venda</button>;
  const sheets = (
    <>
      {detail && !act && <AssetSheet acc={detail} onClose={() => setDetail(null)} onValue={(a) => setAct({ acc: a, mode: "valor" })} />}
      {paste && <PasteSheet onClose={() => setPaste(false)} />}
      {newPocket && <AccountSheet acc={null} type="caixinha" onClose={() => setNewPocket(false)} />}
      {act && (act.mode === "valor" ? <ValueSheet acc={act.acc} onClose={() => setAct(null)} /> : <MoveSheet mode={act.mode === "guardar" ? "guardar" : "pegar"} pocketId={act.acc.id} onClose={() => setAct(null)} />)}
    </>
  );
  if (!accs.length) {
    return (
      <div className="stack">
        <h1 className="desk-only">Investimentos</h1>
        <section className="card stack">
          <h2>Nada por aqui ainda</h2>
          <p style={{ margin: 0 }}>Comprou cripto, ação, fundo imobiliário ou fundo de investimento? Lance a compra: o que foi, quando, quanto e por quanto. A cotação e o lucro eu acompanho.</p>
          <div className="row wrap">{newBtn()}<button className="btn" onClick={() => setPaste(true)}><Icon name="UploadSimple" size={17} /> Trazer da planilha</button><button className="btn" onClick={() => setNewPocket(true)}><Icon name="PiggyBank" size={17} /> Criar caixinha ou poupança</button></div>
        </section>
        {sheets}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="between wrap"><h1 className="desk-only">Investimentos</h1><div className="row wrap grow-mobile">{newBtn()}</div></div>
      <div className="dash">
        <section className="card block c-menta s12" aria-label="Resumo dos investimentos">
          <div className="inv-hero">
            <div><p className="kicker">Investido hoje</p><div className="huge"><Money cents={total} /></div></div>
            <div><p className="kicker">{pocket ? "Lucro do que você tem" : "Lucro total"}</p><div className="big">{sign(gain)}</div><div className="small">{pct(invested > 0 ? gain / invested : null)} sobre {brl(invested)}{pocket ? <><br />mais {sign(pocket)} já no bolso</> : null}</div></div>
            <div><p className="kicker">Lucro em {monthShort(month)}</p><div className="big">{sign(monthGain)}</div><div className="small">{unknownMonth ? `${unknownMonth} sem histórico do mês` : "juros + valorização"}</div></div>
            <div><p className="kicker">CDI</p><div className="big">{cdiYear ? `${cdiYear.toFixed(2).replace(".", ",")}%` : "—"}</div><div className="small">ao ano</div></div>
          </div>
        </section>

        {s.advanced && assets.length > 0 && (
          <>
            <section className="card s12" aria-label="O que você tem">
              <div className="card-head"><h2>O que você tem</h2><span className="muted small desk-only">clique numa linha para ver as compras</span></div>
              <PositionsTable accs={assets} onOpen={setDetail} />
            </section>
            <section className="card s12" aria-label="Compras e vendas">
              <div className="card-head wrap"><h2>Compras e vendas</h2><div className="row wrap" style={{ gap: 6 }}><button className="btn sm" onClick={() => setPaste(true)}><Icon name="UploadSimple" size={15} /> Trazer planilha</button><CsvButton accs={assets} /></div></div>
              <TradesTable accs={assets} />
            </section>
          </>
        )}
        <div className="dash-col s7">
          <section className="card" aria-label="Lucro por investimento">
            <div className="card-head"><h2>Quem está dando lucro</h2></div>
            <ul className="gain-list">
              {ranked.map((a) => {
                const p = perf.get(a.id)!;
                const w = (Math.abs(p.gain) / maxAbs) * 50;
                return (
                  <li key={a.id}>
                    <span className="row" style={{ gap: 8, minWidth: 0 }}><AccDot acc={a} size={24} /><span className="ellipsis">{a.name}</span></span>
                    <span className="gain-track" aria-hidden="true"><i className={p.gain >= 0 ? "up" : "down"} style={p.gain >= 0 ? { left: "50%", width: `${w}%` } : { right: "50%", width: `${w}%` }} /></span>
                    <span className="gain-val"><b>{p.gain >= 0 ? "▲" : "▼"} {sign(p.gain)}</b><small className="muted">{pct(p.gainPct)}{p.monthGain != null ? ` · ${monthShort(month)} ${sign(p.monthGain)}` : ""}</small></span>
                  </li>
                );
              })}
            </ul>
            {anySinceStart && <p className="muted tiny" style={{ marginBottom: 0 }}>Sem o valor que você investiu, o lucro conta desde {dayLabel(accs.filter((a) => perf.get(a.id)!.sinceStart).reduce((m, a) => (a.initialDate < m ? a.initialDate : m), s.today))}, quando o app começou. Em “Atualizar”, informe o lucro ou prejuízo que o app do banco mostra para ver o resultado desde a compra.</p>}
          </section>

          {GROUPS.map(([type, label]) => {
            const list = accs.filter((a) => a.type === type);
            if (!list.length || (s.advanced && isAsset(list[0]))) return null; // no avançado, já está na tabela
            return (
              <section key={type} className="card">
                <div className="card-head"><h2>{label}</h2><b className="small"><Money cents={list.reduce((t, a) => t + s.value(a.id), 0)} /></b></div>
                <ul className="list">{list.map((a) => <AssetRow key={a.id} acc={a} perf={perf.get(a.id)!} onAct={(mode) => setAct({ acc: a, mode })} onOpen={() => setDetail(a)} />)}</ul>
              </section>
            );
          })}
        </div>

        <div className="dash-col s5">
          <section className="card o-mes" aria-label="Onde está o dinheiro">
            <div className="card-head"><h2>Onde está o dinheiro</h2></div>
            {slices.length ? <Pie slices={slices} total={total} centerLabel="Investido" /> : <p className="muted small">Nada investido ainda.</p>}
          </section>
          <section className="card" aria-label="Rendimentos por mês">
            <div className="card-head"><h2>Rendimentos por mês</h2></div>
            <Columns rows={months.map((m, i) => ({ label: monthShort(m), values: [Math.max(0, yields[i])], key: m }))} active={5} series={[{ key: "y", label: "Rendeu", color: "menta" }]} height={150} />
            <p className="muted tiny" style={{ margin: "6px 0 0" }}>Juros das caixinhas (lançados pelo robô) e valorização que você atualizou à mão. Ação, fundo e cripto seguem a cotação e não entram aqui.</p>
          </section>
          <section className="card" aria-label="Patrimônio">
            <div className="card-head"><h2>Patrimônio</h2><span className="muted small">conta + investimentos</span></div>
            <LineChart points={history} color="menta" />
          </section>
        </div>
      </div>
      <p className="muted tiny">Caixinhas: o rendimento é uma estimativa (saldo × CDI do dia × % do CDI, em dias úteis), lançada todo dia pelo robô. O valor exato está no app do banco: se divergir, use “Atualizar”.</p>
      {sheets}
    </div>
  );
}

function AssetRow({ acc, perf, onAct, onOpen }: { acc: Account; perf: AssetPerf; onAct: (m: "guardar" | "resgatar" | "valor") => void; onOpen: () => void }) {
  const s = useStore();
  const { openTrade } = useUi();
  const price = priceOf(acc, s.prices);
  const value = s.value(acc.id);
  const cdi = s.market?.cdi?.annualPct;
  const monthly = acc.type === "caixinha" && cdi && acc.cdiPct ? Math.round(value * (Math.pow(1 + cdi / 100, 1 / 12) - 1) * (acc.cdiPct / 100)) : null;
  const gain = perf.gain;
  const detail = acc.type === "caixinha" ? `${acc.cdiPct ?? 100}% do CDI${monthly ? ` · ~${brl(monthly)}/mês` : ""}`
    : isAsset(acc) ? (acc.qty ? `${qtyFmt(acc.qty)} ${unitOf(acc)}${acc.type === "cripto" && price?.usd ? ` · ${usd(acc.qty * price.usd)}` : price ? ` · ${priceFmt(price.brl)} cada` : ""}` : tracked(acc) ? "vendeu tudo" : "quantidade a definir")
    : "atualize pelo valor do app do banco";
  return (
    <li>
      <div className="item" style={{ flexWrap: "wrap" }}>
        <AccDot acc={acc} />
        <span className="name"><b>{acc.name}</b><span>{detail}</span></span>
        <span className="amt"><Money cents={value} />{gain !== 0 && <small className={gain > 0 ? "pos" : "neg"}>{gain > 0 ? "▲ +" : "▼ −"}{brl(Math.abs(gain))} {perf.sinceStart ? "desde o início" : "de lucro"}</small>}</span>
        {acc.goal ? <div style={{ flexBasis: "100%", paddingLeft: 41 }}><Bar value={value} max={acc.goal} color={acc.color} /><span className="muted tiny">meta {brl(acc.goal)} · {Math.round((value / acc.goal) * 100)}%</span></div> : null}
        <div className="row inv-acts">
          {isAsset(acc) ? (
            <>
              <button className="btn sm" onClick={() => openTrade({ acc, side: "compra" })}><Icon name="Plus" size={14} /> Comprei</button>
              <button className="btn sm" onClick={() => openTrade({ acc, side: "venda" })}><Icon name="ArrowUpRight" size={14} /> Vendi</button>
              <button className="btn sm ghost" onClick={onOpen}><Icon name="ListBullets" size={14} /> Detalhes</button>
            </>
          ) : (
            <>
              <button className="btn sm" onClick={() => onAct("guardar")}><Icon name="ArrowUpRight" size={14} /> Guardar</button>
              <button className="btn sm" onClick={() => onAct("resgatar")}><Icon name="ArrowDownLeft" size={14} /> Pegar</button>
              <button className="btn sm ghost" onClick={() => onAct("valor")}><Icon name="PencilSimple" size={14} /> Atualizar</button>
            </>
          )}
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
  const [cdiPct, setCdiPct] = useState(acc.cdiPct != null ? String(acc.cdiPct).replace(".", ",") : "100");
  const [inv, setInv] = useState(centsToInput(acc.invested ?? null));
  // o jeito fácil: o resultado que o app do banco mostra hoje (o investido sai dele)
  const [how, setHow] = useState<"resultado" | "investido">(acc.invested == null ? "resultado" : "investido");
  const [side, setSide] = useState<"lucro" | "prejuizo">("prejuizo");
  const [res, setRes] = useState("");
  const priced = acc.type === "cripto" || !!priceOf(acc, s.prices);
  const cents = centsOf(v);
  const pctNum = Number(cdiPct.replace(",", "."));
  const pctOk = acc.type !== "caixinha" || (pctNum > 0 && pctNum <= 300);
  const save = () => {
    if (!pctOk) return;
    const newQty = priced ? Number(qty.replace(",", ".")) || null : null;
    // valor que vai valer depois de salvar (a quantidade pode ter mudado agora)
    const after = priced ? (acc.qty && newQty ? Math.round((now * newQty) / acc.qty) : now) : cents ?? now;
    const r = centsOf(res);
    const invested = how === "resultado"
      ? (r != null ? investedForGain(acc, s.txs, after, side === "lucro" ? r : -r, s.today) : acc.invested ?? null)
      : centsOf(inv) ?? null;
    const patch: Partial<Account> = { invested };
    if (acc.type === "caixinha") patch.cdiPct = pctNum;
    if (priced) patch.qty = newQty;
    s.patch("accounts", acc.id, patch);
    if (!priced && cents != null && cents !== now) s.updateValue(acc, cents);
    toast("Salvo");
    onClose();
  };
  return (
    <Sheet title={`Atualizar ${acc.name}`} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {priced ? (
          <>
            <label className="field"><span>Quantidade ({unitOf(acc)})</span>
              <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d,.]/g, ""))} />
            </label>
            <p className="muted small" style={{ margin: 0 }}>O valor segue a cotação automaticamente. Veja a quantidade exata no app do banco.</p>
          </>
        ) : (
          <>
            <div className="field"><span>Quanto vale hoje (no app do banco)</span><MoneyInput value={v} onChange={setV} autoFocus label="Valor hoje" /></div>
            {cents != null && cents !== now && <p className="small" style={{ margin: 0 }}>Diferença: <b className={cents > now ? "pos" : "neg"}>{cents > now ? "+" : "−"}{brl(Math.abs(cents - now))}</b>, que vira {cents > now ? "valorização" : "desvalorização"} no histórico.</p>}
          </>
        )}
        {acc.type === "caixinha" && (
          <label className="field"><span>Rentabilidade (% do CDI)</span>
            <input className="input" inputMode="decimal" value={cdiPct} onChange={(e) => setCdiPct(e.target.value.replace(/[^\d,.]/g, ""))} />
            {!pctOk && <small className="neg">Use um número entre 1 e 300.</small>}
          </label>
        )}
        <div className="field"><span>Lucro desde a compra (opcional)</span>
          <Seg<"resultado" | "investido"> value={how} onChange={setHow} options={[["resultado", "Lucro ou prejuízo hoje"], ["investido", "Quanto investi"]]} />
        </div>
        {how === "resultado" ? (
          <>
            <Seg<"lucro" | "prejuizo"> value={side} onChange={setSide} options={[["lucro", "Lucro"], ["prejuizo", "Prejuízo"]]} />
            <MoneyInput value={res} onChange={setRes} label={side === "lucro" ? "Lucro hoje" : "Prejuízo hoje"} />
            <p className="muted tiny" style={{ margin: 0 }}>Copie do app do banco o resultado de hoje (o “rendimento” em reais). Daqui pra frente o lucro segue a cotação sozinho.</p>
          </>
        ) : (
          <>
            <div className="field"><span>Quanto você investiu ao todo até {dayLabel(acc.initialDate)}</span><MoneyInput value={inv} onChange={setInv} label="Valor investido" /></div>
            <p className="muted tiny" style={{ margin: 0 }}>Com ele, o lucro conta desde a compra. Sem ele, desde que o app começou. Guardar e Pegar depois disso já entram sozinhos.</p>
          </>
        )}
        <button type="submit" className="btn primary" disabled={!pctOk}>Salvar</button>
      </form>
    </Sheet>
  );
}
