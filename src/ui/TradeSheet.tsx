// Lançar ou mudar uma compra/venda de cripto, ação, FII ou fundo. Feito para o teclado: Enter salva, e se faltar algo
// ele leva até o campo que falta. De quantidade, preço e total, dois bastam: o terceiro o app calcula.
import { useEffect, useMemo, useRef, useState } from "react";
import { priceOnDay } from "../data/live.ts";
import { newId, useStore } from "../data/store.tsx";
import { ASSET_TYPES, type AssetGuess, type AssetType, assetName, cnpjFmt, COINS, guessAsset, isAsset, priceOf, STOCKS, tickerLabel, tickerOf, unitOf } from "../domain/assets.ts";
import { accountLabel, BANKS, bankKey, bankName } from "../domain/banks.ts";
import { addDays, dayLabel } from "../domain/dates.ts";
import { brl, evalMoney } from "../domain/money.ts";
import { cashOf, paidFrom, tradeTitle, withOpening } from "../domain/tradeplan.ts";
import { parseQty, paymentOf, position, priceFmt, qtyFmt, qtyInput, tracked, unitPrice } from "../domain/trades.ts";
import type { Account, Trade } from "../domain/types.ts";
import { Icon } from "./icons.tsx";
import { centsToInput, Seg, Sheet, useToast } from "./kit.tsx";

export interface TradeRequest { acc?: Account; trade?: Trade; side?: Trade["side"]; many?: boolean } // many: continua aberta para lançar vários seguidos

type Field = "qty" | "price" | "total";
const LOOK: Record<AssetType, [string, string[]]> = {
  cripto: ["Coins", ["laranja", "lilas", "azul", "menta", "rosa", "amarelo"]],
  acao: ["ChartLineUp", ["azul", "menta", "amarelo", "rosa", "roxo"]],
  fundo: ["PiggyBank", ["roxo", "areia", "verde"]],
};
const VERB: Record<Trade["side"], string> = { compra: "Compra", venda: "Venda", rendimento: "Rendimento", ganho: "Ganho" };
/** Dinheiro digitado à mão (aceita conta: 100+50), em reais ou dólares. */
const money = (t: string) => { const c = evalMoney(t); return c && c > 0 ? c / 100 : null; };

export function TradeSheet({ acc: fixed, trade, side: side0, many, onClose }: TradeRequest & { onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const form = useRef<HTMLFormElement>(null);
  const adv = s.advanced;
  const usd0 = !!trade?.usd && !!trade.rate;
  const [side, setSide] = useState<Trade["side"]>(trade?.side ?? side0 ?? "compra");
  const [what, setWhat] = useState(fixed ? tickerLabel(fixed) : "");
  const [type, setType] = useState<AssetType | null>(null); // quando o app não conhece o código, a pessoa diz o que é
  const [fundName, setFundName] = useState("");
  const [where, setWhere] = useState(bankName(fixed?.bank));
  const [date, setDate] = useState(trade?.date ?? s.today);
  const [cur, setCur] = useState<"brl" | "usd">(usd0 ? "usd" : "brl");
  const [val, setVal] = useState<Record<Field, string>>({
    qty: trade?.qty ? qtyInput(trade.qty, 15) : "", price: "", total: trade ? (usd0 ? qtyInput(trade.usd) : centsToInput(trade.total)) : "",
  });
  const [typed, setTyped] = useState<Field[]>(trade ? (trade.qty ? ["qty", "total"] : ["total"]) : []); // os dois últimos campos em que mexeu
  const [rate, setRate] = useState(trade?.rate ? qtyInput(trade.rate, 6) : "");
  const [fee, setFee] = useState(centsToInput(trade?.fee));
  const [note, setNote] = useState(trade?.note ?? "");
  const [day, setDay] = useState<{ key: string; brl: number; usd: number | null; rate: number | null } | null>(null);
  const [had, setHad] = useState("");
  const [saved, setSaved] = useState<string[]>([]);

  // ---------- o quê ----------
  const known = useMemo(() => s.accounts.filter((a) => isAsset(a) && !a.archived), [s.accounts]);
  const guess = useMemo<AssetGuess | null>(() => {
    if (fixed) return null;
    const mine = known.find((a) => [tickerOf(a), tickerLabel(a), a.name].some((x) => x && x.toUpperCase() === what.trim().toUpperCase()));
    if (mine) return { type: mine.type as AssetType, ticker: tickerOf(mine), name: mine.name, sure: true };
    const g = guessAsset(what);
    return g && !g.sure && type ? { ...g, type, sure: true } : g;
  }, [what, type, known, fixed]);
  const bank = where.trim() ? bankKey(where) : undefined;
  // a mesma moeda em lugares diferentes são posições separadas; sem dizer o lugar, vale a que existir
  const found = useMemo(() => {
    if (fixed) return fixed;
    if (!guess) return null;
    const same = known.filter((a) => a.type === guess.type && tickerOf(a) === guess.ticker);
    return (bank ? same.find((a) => a.bank === bank) ?? same.find((a) => !a.bank) : same.length === 1 ? same[0] : same.find((a) => !a.bank) ?? same[0]) ?? null;
  }, [fixed, guess, known, bank]);
  const ref: Pick<Account, "type" | "ticker"> | null = found ?? (guess ? { type: guess.type, ticker: guess.ticker } : null);
  const isCoin = ref?.type === "cripto";

  // ---------- preço do dia (o app sugere; o que a pessoa digitar vale mais) ----------
  const nowPrice = ref ? priceOf(ref, s.prices) : null;
  const dollar = s.market?.usdbrl ?? (s.btc?.brl && s.btc.usd ? s.btc.brl / s.btc.usd : null);
  const dayKey = isCoin && date && (date < s.today || (date === s.today && !nowPrice)) ? // moeda nova não tem cotação aqui ainda: busca a de hoje
    `${tickerOf(ref!)}|${date}` : "";
  useEffect(() => {
    if (!dayKey) return;
    let alive = true;
    const t = setTimeout(() => priceOnDay(...(dayKey.split("|") as [string, string])).then((p) => alive && setDay(p && { key: dayKey, ...p })), 350);
    return () => { alive = false; clearTimeout(t); };
  }, [dayKey]);
  const past = dayKey && day?.key === dayKey ? day : null;
  const autoRate = date < s.today ? past?.rate ?? null : dollar ?? past?.rate ?? null;
  const fx = cur === "usd" ? parseQty(rate) || autoRate : 1;
  const autoBrl = date < s.today ? past?.brl ?? null : nowPrice?.brl ?? past?.brl ?? null;
  const auto = autoBrl == null ? null : cur === "brl" ? autoBrl : (date < s.today ? past?.usd : nowPrice?.usd ?? past?.usd) ?? (fx ? autoBrl / fx : null);

  // ---------- dois campos bastam ----------
  const has = (f: Field) => typed.includes(f);
  const got = {
    qty: has("qty") ? parseQty(val.qty, ref?.type === "acao") : null,
    price: has("price") ? parseQty(val.price) : null,
    total: has("total") ? money(val.total) : null,
  };
  const guessPrice = got.price ?? (got.qty && got.total ? got.total / got.qty : auto);
  const qty = got.qty ?? (got.total && guessPrice ? got.total / guessPrice : null);
  const total = got.total ?? (got.qty && guessPrice ? got.qty * guessPrice : null);
  const price = got.price ?? (qty && total ? total / qty : auto);
  const shown = (f: Field) => (has(f) ? val[f] : f === "qty" ? (qty ? qtyInput(qty, 8) : "") : f === "price" ? (price ? qtyInput(price, price >= 1 ? Math.max(3, Math.ceil(Math.log10(price)) + 2) : 4) : "") : total ? centsToInput(Math.round(total * 100)) : "");
  const type_ = (f: Field) => (e: { target: { value: string } }) => {
    const v = e.target.value.replace(f === "total" ? /[^\d.,+\-*/×÷]/g : /[^\d.,]/g, "");
    setVal((x) => ({ ...x, [f]: v }));
    setTyped((t) => (v ? [...t.filter((x) => x !== f), f].slice(-2) : t.filter((x) => x !== f)));
  };

  // ---------- de onde saiu o dinheiro ----------
  const contas = s.accounts.filter((a) => a.type === "conta" && !a.archived);
  const recent = date >= addDays(s.today, -3);
  const [payPick, setPay] = useState<string | null>(trade ? paidFrom(trade, fixed?.id ?? "", s.txs) ?? "" : null);
  const pay = payPick ?? (recent ? (contas.find((a) => bank && a.bank === bank) ?? contas[0])?.id ?? "" : "");

  // ---------- juntar tudo ----------
  const cents = side === "ganho" ? 0 : total && fx ? Math.round(total * fx * 100) : 0;
  const feeCents = Math.round((money(fee) ?? 0) * 100);
  const units = side === "rendimento" ? 0 : qty ?? 0;
  const next: Trade | null = ref && (side === "rendimento" ? cents > 0 : units > 0 && (side === "ganho" || cents > 0)) ? {
    ...(trade ?? {}), id: trade?.id ?? "novo", side, date, qty: units, total: cents,
    fee: feeCents || undefined, usd: cur === "usd" && total ? total : undefined, rate: cur === "usd" && fx ? fx : undefined, note: note.trim() || undefined,
  } : null;
  // ativo que já estava aqui, mas sem quantidade: sem ela o valor antigo sumiria
  const needHad = !!found && !tracked(found) && !found.qty && s.value(found.id) > 0;
  const hadQty = needHad ? parseQty(had, ref?.type === "acao") : null;
  const before = found ? withOpening(found, s, hadQty) : [];
  const after = next ? position([...before.filter((t) => t.id !== next.id), next]) : null;
  const mine = after?.rows.find((r) => r.trade.id === next?.id);
  const otherCash = next && pay ? paymentOf(cashOf(next), date, side === "compra" ? "compra" : "venda", s.txs.filter((t) => t.accountId === pay), s.accounts) : null;
  const needName = guess?.type === "fundo" && !found;
  const missing = !ref || (guess && !guess.sure) ? "what" : !date || date > s.today ? "date" : needName && !fundName.trim() ? "fundName" : needHad && !hadQty ? "had" : !next ? (side === "rendimento" ? "total" : units ? "total" : "qty") : cur === "usd" && !fx ? "rate" : null;
  const unit = ref ? unitOf(ref) : "";
  const sym = cur === "usd" ? "US$" : "R$";

  const checked = useRef(false);
  const focus = (name: string) => { const el = form.current?.elements.namedItem(name) as HTMLInputElement | null; el?.focus(); };
  function submit() {
    // Enter numa compra nova: passa pelos campos que faltam, e só grava com o preço conferido
    const at = (document.activeElement as HTMLInputElement | null)?.name;
    if (!trade && at && typed.length < (side === "compra" || side === "venda" ? 2 : 1)) {
      if (at === "what" && guess?.sure) { focus(needName && !fundName.trim() ? "fundName" : "date"); return; }
      if (at === "fundName" && fundName.trim()) { focus("date"); return; }
      if (at === "date" && date) { focus(side === "rendimento" ? "total" : "qty"); return; }
      if (at === "qty" && next && (side === "compra" || side === "venda") && !checked.current) { checked.current = true; focus("total"); return; }
    }
    if (missing || !next || !ref) {
      focus(missing ?? "what");
      return;
    }
    const t = ref.type as AssetType;
    const acc: Account = found ? { ...found, ...(bank && !found.bank ? { bank } : {}) } : {
      id: newId(), name: needName ? fundName.trim() : guess!.name, type: t, ticker: guess!.ticker, bank,
      icon: guess!.ticker === "BTC" ? "CurrencyBtc" : LOOK[t][0], color: LOOK[t][1][known.filter((a) => a.type === t).length % LOOK[t][1].length],
      initial: 0, initialDate: date, order: s.accounts.length,
    };
    const undo = s.saveTrade(acc, { ...next, id: trade?.id ?? newId() }, pay || null, hadQty);
    const text = side === "rendimento" ? `${tradeTitle(acc, side)}: ${brl(cents)}` : `${tradeTitle(acc, side)}: ${qtyFmt(units)}${side === "ganho" ? "" : ` por ${brl(cents)}`}`;
    toast(trade ? "Alterado" : text, undo);
    if (!many || trade) { onClose(); return; }
    // vários seguidos: guarda o ativo e o lugar, limpa os números e volta para o primeiro campo
    setSaved((x) => [`${dayLabel(date)} · ${text}`, ...x].slice(0, 5));
    checked.current = false;
    setVal({ qty: "", price: "", total: "" }); setTyped([]); setFee(""); setNote(""); setPay(null);
    requestAnimationFrame(() => { const el = form.current?.elements.namedItem("what") as HTMLInputElement | null; el?.focus(); el?.select(); });
  }

  const sides: [Trade["side"], string][] = [["compra", "Comprei"], ["venda", "Vendi"], ["rendimento", "Recebi"], ...(adv || side === "ganho" ? [["ganho", "Ganhei"] as [Trade["side"], string]] : [])];
  const calc = (f: Field) => !has(f) && !!shown(f);
  const num = (f: Field, label: string, hint?: string) => (
    <label className={`field ${calc(f) ? "auto" : ""}`}><span>{label}</span>
      <input name={f} className="input num" inputMode="decimal" autoComplete="off" value={shown(f)} onChange={type_(f)} onFocus={(e) => e.target.select()} placeholder={f === "qty" ? "0" : "0,00"} />
      {hint && calc(f) && <small className="muted">{hint}</small>}
    </label>
  );
  const existing = [...new Map(known.map((a) => [`${tickerLabel(a)}`, a.name])).entries()];

  return (
    <Sheet title={trade ? `Mudar ${VERB[trade.side].toLowerCase()}${fixed ? `: ${fixed.name}` : ""}` : fixed ? fixed.name : "Compra ou venda"} onClose={onClose} wide={adv}>
      <form ref={form} className="stack trade" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Seg<Trade["side"]> value={side} onChange={setSide} options={sides} className={side === "venda" ? "c-salmao" : "c-menta"} />
        {side === "rendimento" && <p className="muted small" style={{ margin: 0 }}>Dividendo, aluguel de fundo imobiliário ou juros que caíram na conta.</p>}
        {side === "ganho" && <p className="muted small" style={{ margin: 0 }}>Unidades que você recebeu sem pagar: staking, bônus, desdobramento.</p>}

        {!fixed && (
          <div className="field">
            <label className="field"><span>O quê</span>
              <input name="what" className="input" autoFocus list="ativos" autoComplete="off" spellCheck={false} value={what} onChange={(e) => { setWhat(e.target.value); setType(null); }} placeholder="Ex.: ETH, Bitcoin, PETR4 ou o CNPJ do fundo" />
            </label>
            <datalist id="ativos">
              {existing.map(([k, n]) => <option key={`m${k}`} value={k}>{n}</option>)}
              {[...COINS, ...STOCKS].filter(([k]) => !existing.some(([m]) => m === k)).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </datalist>
            {guess?.sure && <small className="ok-line"><Icon name="CheckCircle" size={15} /> {guess.type === "fundo" ? `Fundo ${cnpjFmt(guess.ticker)}` : `${guess.name} (${guess.ticker})`}{nowPrice ? ` · agora ${priceFmt(nowPrice.brl)}` : guess.type === "cripto" ? "" : " · a cotação chega com o robô, em até algumas horas"}</small>}
            {guess && !guess.sure && (
              <div className="row wrap small" style={{ gap: 8 }}>Não conheço “{guess.ticker}”. O que é?
                {ASSET_TYPES.filter((t) => t !== "fundo").map((t) => <button key={t} type="button" className="chip" onClick={() => setType(t as AssetType)}>{t === "cripto" ? "Uma cripto" : "Ação, FII ou ETF"}</button>)}
              </div>
            )}
            {!guess && what.trim() && <small className="muted">Escreva o código (ETH, PETR4, HGLG11) ou os 14 números do CNPJ do fundo.</small>}
          </div>
        )}
        {needName && <label className="field"><span>Nome do fundo</span><input name="fundName" className="input" value={fundName} onChange={(e) => setFundName(e.target.value)} placeholder="Como aparece no banco" /></label>}
        {needHad && (
          <label className="field"><span>Antes desta, você já tinha quanto? ({unit})</span>
            <input name="had" className="input num" inputMode="decimal" value={had} onChange={(e) => setHad(e.target.value)} placeholder="Quantidade que aparece no app do banco" />
          </label>
        )}

        <div className={adv ? "grid2" : "stack"}>
          <label className="field"><span>Quando</span><input name="date" className="input" type="date" max={s.today} value={date} onChange={(e) => { setDate(e.target.value); setRate(""); }} /></label>
          {adv && (
            <label className="field"><span>Onde está guardado</span>
              <input name="where" className="input" list="lugares" autoComplete="off" value={where} disabled={!!trade && !!fixed?.bank} onChange={(e) => setWhere(e.target.value)} placeholder="Ex.: Binance, Bradesco, carteira" />
              <datalist id="lugares">{[...new Set([...s.accounts.map((a) => bankName(a.bank)).filter(Boolean), ...BANKS.map((b) => b.name)])].map((n) => <option key={n} value={n} />)}</datalist>
            </label>
          )}
        </div>

        {adv && isCoin && side !== "ganho" && (
          <div className="grid2">
            <div className="field"><span>{side === "compra" ? "Paguei em" : "Recebi em"}</span><Seg<"brl" | "usd"> value={cur} onChange={(c) => { setCur(c); setTyped((t) => t.filter((f) => f === "qty")); }} options={[["brl", "Reais"], ["usd", "Dólares"]]} /></div>
            {cur === "usd" && (
              <label className={`field ${rate ? "" : "auto"}`}><span>Dólar do dia</span>
                <input name="rate" className="input num" inputMode="decimal" value={rate || (autoRate ? qtyInput(autoRate, 5) : "")} onChange={(e) => setRate(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="Ex.: 5,40" />
              </label>
            )}
          </div>
        )}

        {side === "rendimento" ? num("total", `Quanto caiu (${sym})`) : (
          <div className={side === "ganho" ? "" : "grid3"}>
            {num("qty", `Quantidade${unit ? ` (${unit})` : ""}`, "calculada")}
            {side !== "ganho" && num("price", `Preço de 1 (${sym})`, has("qty") && has("total") ? "calculado" : date < s.today ? "preço daquele dia" : "preço de agora")}
            {side !== "ganho" && num("total", side === "venda" ? `Total recebido (${sym})` : `Total pago (${sym})`, "calculado")}
          </div>
        )}
        {side !== "ganho" && side !== "rendimento" && !typed.length && <p className="muted tiny" style={{ margin: 0 }}>Preencha dois dos três: o outro eu calculo.</p>}

        {adv && (
          <div className="grid2">
            {side !== "ganho" && <label className="field"><span>Taxa ou corretagem (R$)</span><input name="fee" className="input num" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="0,00" /></label>}
            <label className="field"><span>Observação</span><input name="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Opcional" /></label>
          </div>
        )}
        {side !== "ganho" && contas.length > 0 && (
          <label className="field"><span>{side === "compra" ? "O dinheiro saiu de" : "O dinheiro foi para"}</span>
            <select name="pay" className="select" value={pay} onChange={(e) => setPay(e.target.value)}>
              <option value="">Não mexer no saldo das contas</option>
              {contas.map((a) => <option key={a.id} value={a.id}>{accountLabel(a)}</option>)}
            </select>
            {otherCash && <small className="ok-line"><Icon name="CheckCircle" size={15} /> Já achei “{otherCash.name}” de {dayLabel(otherCash.date)}, com esse valor: vira o pagamento, sem contar duas vezes.</small>}
          </label>
        )}

        {next && after && side !== "rendimento" && (
          <div className="trade-sum small">
            {mine?.profit != null && <div>{mine.profit >= 0 ? "Lucro" : "Prejuízo"} nesta venda: <b className={mine.profit >= 0 ? "pos" : "neg"}>{brl(Math.abs(mine.profit))}</b></div>}
            <div>Você fica com <b>{qtyFmt(after.qty)} {unit}</b>{after.qty > 0 && <>, preço médio <b>{priceFmt(after.avg)}</b></>}.</div>
            {side === "compra" && (feeCents > 0 || cur === "usd") && <div>Custo total em reais: <b>{brl(cashOf(next))}</b></div>}
            {after.oversold && <div className="neg strong"><Icon name="Warning" size={14} /> Vendeu mais do que tinha: falta lançar alguma compra.</div>}
          </div>
        )}
        {many && saved.length > 0 && <ul className="list small saved-list" aria-label="Lançados agora">{saved.map((x, i) => <li key={`${x}${i}`}><Icon name="Check" size={14} /> {x}</li>)}</ul>}
        <div className="row sheet-foot">
          {trade && fixed && <button type="button" className="btn danger" onClick={() => { const undo = s.deleteTrade(fixed, trade.id); toast("Apagado", undo); onClose(); }}><Icon name="Trash" size={18} /> Apagar</button>}
          {many && saved.length > 0 && <button type="button" className="btn" onClick={onClose}>Terminei</button>}
          <button className="btn primary grow">{trade ? "Salvar" : `Lançar ${VERB[side].toLowerCase()}`}{next && side !== "ganho" ? ` · ${brl(cents)}` : ""}</button>
        </div>
      </form>
    </Sheet>
  );
}

/** Preço de 1 unidade numa linha da tabela, na moeda em que foi pago. */
export const tradePrice = (t: Trade) => (t.usd && t.qty ? priceFmt(t.usd / t.qty, "US$") : t.qty && t.total ? priceFmt(unitPrice(t)) : "");
export const assetTitle = (a: Account) => (a.type === "cripto" ? a.name || assetName("cripto", tickerOf(a)) : a.name);
export { VERB as TRADE_VERB };
