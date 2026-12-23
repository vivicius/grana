import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { priceOf, tickerOf } from "../domain/assets.ts";
import { monthSummary } from "../domain/balances.ts";
import { accountLabel } from "../domain/banks.ts";
import { instancesFor, pendingFrom } from "../domain/bills.ts";
import { buildInvoices } from "../domain/card.ts";
import { dayLabel, longDay, monthOf, monthShort, shiftMonth } from "../domain/dates.ts";
import { limitStatus } from "../domain/limits.ts";
import { brl, usd } from "../domain/money.ts";
import { Columns } from "../ui/charts.tsx";
import { SpendingPie } from "../ui/SpendingPie.tsx";
import { isBoleto } from "../ui/BoletoList.tsx";
import { Icon } from "../ui/icons.tsx";
import { ByBank } from "../ui/ByBank.tsx";
import { AccDot, Bar, CatDot, Money, useToast } from "../ui/kit.tsx";
import { type MoveRequest, MoveSheet } from "../ui/MoveSheet.tsx";
import { BillRow } from "../ui/parts.tsx";
import { DayLimitCard } from "../ui/DayLimit.tsx";
import { go, useUi } from "../ui/Shell.tsx";

export default function Inicio() {
  const s = useStore();
  const toast = useToast();
  const { openTx } = useUi();
  const month = monthOf(s.today);

  const cards = useMemo(() => s.accounts.filter((a) => a.type === "cartao" && !a.archived).map((card) => {
    const invoices = buildInvoices(card, s.txs, s.today);
    return { card, open: invoices.find((i) => i.state === "aberta"), unpaid: invoices.filter((i) => i.state === "fechada") };
  }), [s.accounts, s.txs, s.today]);

  const group = (types: string[]) => s.accounts.filter((a) => types.includes(a.type) && !a.archived).reduce((t, a) => t + s.value(a.id), 0);
  const bills = instancesFor(month, s.bills, s.billInstances);
  const billsLeft = bills.filter((b) => !b.paid).length;
  const billsTotal = pendingFrom(bills.map((b) => ({ ...b, paid: false })), s.bills, new Set(s.accounts.map((a) => a.id)));
  const billsOpen = pendingFrom(bills, s.bills, new Set(s.accounts.map((a) => a.id)));

  // o dinheiro do dia a dia: a conta corrente. O resto (guardado, investido) aparece menor.
  const mains = s.accounts.filter((a) => a.type === "conta" && !a.archived);
  const saldo = mains.reduce((t, a) => t + s.value(a.id), 0);
  const carteira = group(["carteira"]);
  const leaving = pendingFrom(bills, s.bills, new Set(mains.map((a) => a.id)));
  const after = saldo - leaving.total;
  const [move, setMove] = useState<MoveRequest | null>(null);

  const months = useMemo(() => Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 4)), [month]); // 4 para trás, este, o próximo (fatura)
  const sums = useMemo(() => months.map((m) => monthSummary(m, s.accounts, s.txs)), [months, s.accounts, s.txs]);
  const cur = sums[4];
  const limited = s.categories.filter((c) => c.limit).map((c) => {
    const spent = cur.byCategory.find((x) => x.categoryId === c.id)?.amount ?? 0;
    return { c, spent, state: limitStatus(spent, c.limit) };
  }).sort((a, b) => b.spent / (b.c.limit || 1) - a.spent / (a.c.limit || 1));
  const coins = s.accounts.filter((a) => a.type === "cripto" && !a.archived && s.value(a.id) > 0).sort((a, b) => s.value(b.id) - s.value(a.id));
  const onlyBtc = coins.every((a) => tickerOf(a) === "BTC");
  const boletos = s.inbox.filter(isBoleto).length;
  const extratos = s.inbox.filter((i) => i.type === "extrato").length;

  const tapShortcut = (id: string) => {
    const sc = s.shortcuts.find((x) => x.id === id)!;
    if (sc.amount == null) { openTx({ kind: "despesa", accountId: sc.accountId, categoryId: sc.categoryId, name: sc.label, source: "atalho" }); return; }
    const ids = s.addTx({ date: s.today, amount: -sc.amount, accountId: sc.accountId, kind: "despesa", categoryId: sc.categoryId, name: sc.label, source: "atalho" });
    toast(`${sc.label}: ${brl(sc.amount)} lançado`, () => s.removeIds("txs", ids));
  };

  // "Lançar rápido" saiu do Início; volta em Ajustes › Atalhos
  const showSc = !!s.settings.homeShortcuts;
  const hero = (
        <section className="card block c-amarelo s7 o-hero" aria-label="Saldo">
          <p className="kicker">{mains.length > 1 ? "Saldo nas contas" : "Saldo na conta"}</p>
          <div className="huge"><Money cents={saldo} /></div>
          <div className="small" style={{ marginTop: 6 }}>
            {leaving.count === 0 ? "Nenhuma conta para sair da conta este mês." : (
              <>
                Ainda sai este mês: <b>{brl(leaving.total)}</b>{leaving.unknown ? ` + ${leaving.unknown} sem valor` : ""}
                {" · "}{after >= 0 ? <>sobra <b>{brl(after)}</b></> : <>faltam <b className="neg">{brl(-after)}</b></>}
              </>
            )}
          </div>
          <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
            <button className="btn sm" onClick={() => setMove({ mode: "pegar", suggest: after < 0 ? -after : null })}><Icon name="ArrowDownLeft" size={16} /> Pegar dinheiro</button>
            <button className="btn sm" onClick={() => setMove({ mode: "guardar" })}><Icon name="ArrowUpRight" size={16} /> Guardar</button>
          </div>
          <div className="split sub">
            {!s.advanced && mains.length > 1 && mains.map((a) => <div key={a.id}>{accountLabel(a)}<b><Money cents={s.value(a.id)} /></b></div>)}
            <div>Guardado<b><Money cents={group(["caixinha"])} /></b></div>
            <div>{group(["fundo"]) ? "Tesouro, ações e fundos" : "Tesouro e ações"}<b><Money cents={group(["tesouro", "acao", "fundo"])} /></b></div>
            <div>{onlyBtc ? "Bitcoin" : "Cripto"}<b><Money cents={group(["cripto"])} /></b></div>
            {carteira !== 0 && <div>Carteira<b><Money cents={carteira} /></b></div>}
          </div>
          <div className="tiny hero-total">
            Tudo: <b><Money cents={s.totals.assets} /></b>{s.totals.cardDebt > 0 && <> · tirando o cartão <b><Money cents={s.totals.net} /></b></>}
          </div>
        </section>
  );
  const atalhos = (
        <section className="s5 stack-sm o-atalhos" aria-label="Atalhos">
          <div className="between"><h2>Lançar rápido</h2><a className="card-link desk-only" href="#/ajustes/atalhos">Editar</a></div>
          <div className="quick">
            {s.shortcuts.map((sc) => (
              <button key={sc.id} className={`c-${sc.color}`} onClick={() => tapShortcut(sc.id)}>
                <Icon name={sc.icon} size={24} />
                <span className="t ellipsis">{sc.label}</span>
                <span className="v">{sc.amount != null ? brl(sc.amount).replace("R$ ", "") : "valor?"}</span>
              </button>
            ))}
            <button className="add" onClick={() => openTx()}><Icon name="Plus" size={24} /><span className="t">Outro</span><span className="v">gasto</span></button>
          </div>
        </section>
  );

  return (
    <div className="stack">
      <div className="between desk-only">
        <div><h1>{s.who ? `E aí, ${s.who}` : "E aí"}</h1><div className="muted">{longDay(s.today)}</div></div>
      </div>
      <div className="mobile-only muted small" style={{ marginTop: -8 }}>{longDay(s.today)}</div>
      {(boletos > 0 || extratos > 0) && (
        <button className="banner c-azul" style={{ textAlign: "left" }} onClick={() => go(boletos ? "contas" : "importar")}>
          <Icon name="Sparkle" /> <span className="grow">Chegou para você conferir: {[boletos && `${boletos} boleto${boletos > 1 ? "s" : ""}`, extratos && `${extratos} extrato${extratos > 1 ? "s" : ""}`].filter(Boolean).join(" e ")}</span> <Icon name="CaretRight" size={16} />
        </button>
      )}

      <div className="dash">
        {showSc && hero}
        {showSc && atalhos}
        <div className="dash-col s7">
          {!showSc && hero}
          <section className="card o-mes" aria-label="Gastos por categoria">
            <div className="card-head"><h2>Para onde foi o dinheiro</h2></div>
            <SpendingPie />
            {limited.length > 0 && (
              <div className="stack-sm" style={{ marginTop: 14 }}>
                <h3 className="small" style={{ margin: 0 }}>Limites de {monthShort(month)}</h3>
                {limited.slice(0, 4).map(({ c, spent, state }) => (
                  <div key={c.id}>
                    <div className="between small"><span className="row" style={{ gap: 6 }}><CatDot cat={c} size={22} />{c.name}</span><span><b>{brl(spent)}</b> <span className="muted">/ {brl(c.limit!)}</span></span></div>
                    <div style={{ marginTop: 4 }}><Bar value={spent} max={c.limit!} state={state} color={c.color} /></div>
                  </div>
                ))}
              </div>
            )}
            <div className="row wrap" style={{ gap: 12, marginTop: 8 }}>
              <a className="card-link" href="#/planejamento">Limites e faturas <Icon name="CaretRight" size={14} /></a>
            </div>
          </section>
          <section className="card o-chart" aria-label="Entradas e saídas">
            <div className="card-head"><h2>Entradas e saídas</h2><a className="card-link" href="#/planejamento">Planejamento <Icon name="CaretRight" size={14} /></a></div>
            <Columns
              rows={sums.map((m) => ({ label: m.month > month ? `${monthShort(m.month)}*` : monthShort(m.month), values: [m.income, m.expense], key: m.month }))}
              active={4}
              series={[{ key: "in", label: "Entrou", color: "menta" }, { key: "out", label: "Saiu", color: "salmao" }]}
              extra={(i) => <div className="between" style={{ borderTop: "1.5px dashed var(--hair-c)", marginTop: 4, paddingTop: 4 }}><span>Sobrou</span><b className={sums[i].net >= 0 ? "pos" : "neg"}>{brl(sums[i].net)}</b></div>}
            />
            <p className="muted tiny" style={{ margin: "6px 0 0" }}>Gastos do cartão contam no mês em que a fatura vence. * = mês que vem (fatura já lançada).</p>
          </section>
        </div>
        <div className="dash-col s5">
          <DayLimitCard className="o-limite" />
          {s.advanced && (
            <section className="card o-bancos" aria-label="Por banco">
              <div className="card-head"><h2>Onde está cada coisa</h2><a className="card-link" href="#/ajustes/contas">Mudar <Icon name="CaretRight" size={14} /></a></div>
              <ByBank />
            </section>
          )}
          {cards.map(({ card, open, unpaid }) => (
          <section key={card.id} className="card o-fatura" aria-label={`Fatura: ${card.name}`}>
            <div className="card-head"><h2>{cards.length > 1 ? accountLabel(card) : "Fatura aberta"}</h2><a className="card-link" href={`#/cartao/${card.id}`}>Ver <Icon name="CaretRight" size={14} /></a></div>
            {open ? (
              <>
                <div className="big"><Money cents={open.total} /></div>
                <div className="muted small">fecha {dayLabel(open.closing)} · vence {dayLabel(open.due)}</div>
                {card.limit ? <div style={{ marginTop: 10 }}><Bar value={Math.max(0, -s.balance(card.id))} max={card.limit} /><div className="muted tiny" style={{ marginTop: 4 }}>limite {brl(card.limit)}</div></div> : null}
              </>
            ) : <p className="muted">Nada na fatura.</p>}
            {unpaid.map((i) => (
              <div key={i.month} className="banner c-salmao" style={{ marginTop: 10 }}>
                <span className="grow">Fatura que venceu {dayLabel(i.due)}: falta <b>{brl(i.remaining)}</b></span>
                <a className="btn sm" href={`#/cartao/${card.id}~${i.month}`}>Pagar</a>
              </div>
            ))}
          </section>
          ))}
          {s.accounts.some((a) => a.type === "cripto" && !a.archived) && <section className="card o-btc" aria-label="Cripto">
            <div className="card-head"><h2>{onlyBtc ? "Bitcoin" : "Cripto"}</h2><a className="card-link" href="#/mercado">Mercado <Icon name="CaretRight" size={14} /></a></div>
            {s.btc ? (
              <>
                <div className="row">
                  <span className="cat-dot lg c-laranja"><Icon name="CurrencyBtc" size={22} /></span>
                  <div className="grow">
                    <div className="big">{usd(s.btc.usd)}</div>
                    <div className="small"><span className={s.btc.ch24 >= 0 ? "pos strong" : "neg strong"}>{s.btc.ch24 >= 0 ? "▲" : "▼"} {Math.abs(s.btc.ch24).toFixed(1).replace(".", ",")}%</span> <span className="muted">em 24h{s.btc.brl ? ` · ${brl(Math.round(s.btc.brl * 100))}` : ""}</span></div>
                  </div>
                </div>
                {onlyBtc ? coins.length > 0 && <div className="between small" style={{ marginTop: 10 }}><span className="muted">O seu vale</span><b><Money cents={group(["cripto"])} /></b></div> : (
                  <ul className="list small" style={{ marginTop: 8 }}>
                    {coins.slice(0, 6).map((a) => {
                      const p = priceOf(a, s.prices);
                      return <li key={a.id} className="between" style={{ padding: "6px 0" }}><span className="row" style={{ gap: 7, minWidth: 0 }}><AccDot acc={a} size={22} /><b className="ellipsis">{accountLabel(a)}</b>{p?.ch24 != null && <span className={p.ch24 >= 0 ? "pos" : "neg"}>{p.ch24 >= 0 ? "▲" : "▼"} {Math.abs(p.ch24).toFixed(1).replace(".", ",")}%</span>}</span><b><Money cents={s.value(a.id)} /></b></li>;
                    })}
                  </ul>
                )}
              </>
            ) : <p className="muted small">Buscando a cotação…</p>}
          </section>}
          <section className="card o-contas" aria-label="Contas do mês">
            <div className="card-head"><h2>Contas do mês</h2><a className="card-link" href="#/contas">{billsLeft ? `${billsLeft} faltando` : "tudo pago"} <Icon name="CaretRight" size={14} /></a></div>
            {bills.length ? (
              <>
                <div className="small">
                  {billsLeft ? <>Falta pagar <b>{brl(billsOpen.total)}</b> <span className="muted">de {brl(billsTotal.total)}{billsOpen.unknown ? ` · ${billsOpen.unknown} sem valor` : ""}</span></> : <b>Tudo pago</b>}
                </div>
                <div style={{ margin: "6px 0 4px" }}><Bar value={billsTotal.total - billsOpen.total} max={billsTotal.total || 1} color="menta" /></div>
                <ul className="list">{bills.slice(0, 6).map((b) => <BillRow key={b.id} inst={b} />)}</ul>
              </>
            ) : <p className="muted">Nenhuma conta fixa.</p>}
          </section>
        </div>
      </div>
      {move && <MoveSheet {...move} onClose={() => setMove(null)} />}
    </div>
  );
}
