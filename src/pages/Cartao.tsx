import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { buildInvoices, type Invoice } from "../domain/card.ts";
import { addDays, dayLabel, monthName, monthOf } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import type { Account } from "../domain/types.ts";
import { ExportSheet } from "../ui/ExportSheet.tsx";
import { Icon } from "../ui/icons.tsx";
import { AccountSelect, Bar, CatDot, centsOf, centsToInput, Empty, Money, MoneyInput, Sheet, useToast } from "../ui/kit.tsx";
import { TxRow } from "../ui/parts.tsx";
import { useUi } from "../ui/Shell.tsx";

const STATE: Record<Invoice["state"], [string, string]> = {
  aberta: ["aberta", "c-azul"], fechada: ["fechada · a pagar", "c-salmao"], paga: ["paga", "c-menta"], futura: ["próxima", "c-lilas"],
};

export default function Cartao() {
  const s = useStore();
  const { arg, openTx } = useUi();
  const cards = s.accounts.filter((a) => a.type === "cartao" && !a.archived);
  // o endereço traz "cartão~mês", só o cartão, ou só o mês
  const [argCard, argMonth] = arg?.includes("~") ? arg.split("~") : cards.some((c) => c.id === arg) ? [arg, null] : [null, arg];
  const [cardId, setCardId] = useState((cards.find((c) => c.id === argCard) ?? cards[0])?.id ?? "");
  const card = s.accById.get(cardId);
  const invoices = useMemo(() => (card ? buildInvoices(card, s.txs, s.today) : []), [card, s.txs, s.today]);
  const openIdx = invoices.findIndex((i) => i.state === "aberta");
  const [sel, setSel] = useState<string | null>(argMonth || null);
  const inv = invoices.find((i) => i.month === sel) ?? invoices[openIdx] ?? invoices[invoices.length - 1];
  const [paying, setPaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [view, setView] = useState<"cat" | "list">("cat");

  if (!card) return <Empty icon="CreditCard">Nenhum cartão cadastrado. Crie um em Ajustes.</Empty>;

  const byCat = inv ? groupByCat(inv) : [];
  const futureInstallments = s.txs.filter((t) => t.accountId === card.id && t.status === "previsto" && t.installment);
  const usedLimit = Math.max(0, -s.balance(card.id)) + futureInstallments.reduce((a, t) => a - t.amount, 0);

  return (
    <div className="stack">
      <div className="between wrap">
        <h1 className="desk-only">Cartão</h1>
        {cards.length > 1 && <div style={{ maxWidth: 260 }}><AccountSelect accounts={cards} value={cardId} onChange={setCardId} /></div>}
      </div>

      <div className="tabs" role="tablist">
        {invoices.map((i) => (
          <button key={i.month} role="tab" aria-selected={inv?.month === i.month} className={inv?.month === i.month ? "on" : ""} onClick={() => setSel(i.month)}>
            {monthName(i.month).slice(0, 3)}/{i.month.slice(2, 4)}{i.state === "aberta" ? " ●" : ""}
          </button>
        ))}
      </div>

      {inv && (
        <div className="dash">
          <div className="dash-col s5">
            <section className={`card block ${STATE[inv.state][1]}`}>
              <div className="between"><p className="kicker">Fatura de {monthName(inv.month)}</p><span className="pill soft">{STATE[inv.state][0]}</span></div>
              <div className="huge"><Money cents={inv.total} /></div>
              <div className="small" style={{ marginTop: 6 }}>Compras de {dayLabel(prevDay(inv.closing, true))} a {dayLabel(prevDay(inv.closing))} · fecha {dayLabel(inv.closing)} · vence <b>{dayLabel(inv.due)}</b></div>
              <div className="split">
                <div>Compras<b><Money cents={inv.purchases} /></b></div>
                {inv.carried > 0 && <div>Ficou da anterior<b><Money cents={inv.carried} /></b></div>}
                <div>Já pago<b><Money cents={inv.payments} /></b></div>
                <div>Falta pagar<b><Money cents={Math.max(0, inv.remaining)} /></b></div>
              </div>
              {inv.state !== "futura" && inv.remaining > 0 && (
                <button className="btn wide" style={{ marginTop: 12 }} onClick={() => setPaying(true)}><Icon name="Bank" size={18} /> Pagar fatura</button>
              )}
            </section>

            {inv.paymentsTx.length > 0 && (
              <section className="card">
                <h2 style={{ marginBottom: 6 }}>Pagamentos</h2>
                <ul className="list">{inv.paymentsTx.map((t) => <TxRow key={t.id} tx={t} showAccount={false} showDate />)}</ul>
              </section>
            )}
          </div>

          <div className="dash-col s7">
            <section className="card">
              <div className="card-head">
                <h2>{view === "cat" ? "Por categoria" : "Compras"}</h2>
                <div className="row" style={{ gap: 6 }}>
                  <button className={`chip ${view === "cat" ? "on" : ""}`} onClick={() => setView("cat")}>Categorias</button>
                  <button className={`chip ${view === "list" ? "on" : ""}`} onClick={() => setView("list")}>Lista</button>
                </div>
              </div>
              {inv.items.length === 0 ? <Empty icon="CreditCard">Nenhuma compra nesta fatura.</Empty> : view === "cat" ? (
                <div className="stack-sm">
                  {byCat.map(({ id, amount, count }) => {
                    const c = s.catById.get(id ?? "");
                    return (
                      <div key={id ?? "none"}>
                        <div className="between small"><span className="row" style={{ gap: 7 }}><CatDot cat={c} size={24} />{c?.name ?? "Sem categoria"} <span className="muted">· {count}</span></span><b>{brl(amount)}</b></div>
                        <div style={{ marginTop: 4 }}><Bar value={amount} max={byCat[0].amount} color={c?.color} /></div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <ul className="list">{[...inv.items].reverse().map((t) => <TxRow key={t.id} tx={t} showAccount={false} showDate />)}</ul>
              )}
              <div className="row wrap" style={{ marginTop: 12 }}>
                <button className="btn sm" onClick={() => openTx({ kind: "despesa", accountId: card.id })}><Icon name="Plus" size={15} /> Compra no cartão</button>
                <button className="btn sm" onClick={() => setExporting(true)}><Icon name="DownloadSimple" size={15} /> Exportar</button>
              </div>
              {/* exportar conta pelo dia da compra: abre no mês em que caiu a maior parte desta fatura */}
              {exporting && <ExportSheet month={monthOf(addDays(inv.closing, -15))} accountId={card.id} onClose={() => setExporting(false)} />}
            </section>

            <section className="card">
              <div className="card-head"><h2>Limite e parcelas</h2></div>
              {card.limit ? (
                <>
                  <div className="between small"><span>Usado (com parcelas futuras)</span><b>{brl(usedLimit)} de {brl(card.limit)}</b></div>
                  <div style={{ margin: "6px 0 12px" }}><Bar value={usedLimit} max={card.limit} state={usedLimit > card.limit * 0.8 ? "alerta" : ""} /></div>
                </>
              ) : <p className="muted small" style={{ marginTop: 0 }}>Coloque o limite do cartão em Ajustes para ver quanto sobra.</p>}
              {futureInstallments.length === 0 ? <p className="muted small">Nenhuma parcela futura.</p> : (
                <ul className="list">{futureInstallments.slice().sort((a, b) => a.date.localeCompare(b.date)).slice(0, 12).map((t) => <TxRow key={t.id} tx={t} showAccount={false} showDate />)}</ul>
              )}
            </section>
          </div>
        </div>
      )}
      {paying && inv && <PaySheet card={card} inv={inv} onClose={() => setPaying(false)} />}
    </div>
  );
}

function prevDay(closing: string, startOfPeriod = false) {
  // período de compras: do dia do fechamento anterior até a véspera do fechamento
  const [y, m, d] = closing.split("-").map(Number);
  const dt = startOfPeriod ? new Date(Date.UTC(y, m - 2, d)) : new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

function groupByCat(inv: Invoice) {
  const m = new Map<string | null, { amount: number; count: number }>();
  for (const t of inv.items) {
    const k = t.categoryId;
    const cur = m.get(k) ?? { amount: 0, count: 0 };
    m.set(k, { amount: cur.amount - t.amount, count: cur.count + 1 });
  }
  return [...m].map(([id, v]) => ({ id, ...v })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
}

function PaySheet({ card, inv, onClose }: { card: Account; inv: Invoice; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const sources = s.accounts.filter((a) => !a.archived && a.type !== "cartao");
  const [from, setFrom] = useState(sources.find((a) => a.type === "conta")?.id ?? sources[0]?.id ?? "");
  const [v, setV] = useState(centsToInput(inv.remaining));
  const [date, setDate] = useState(s.today);
  const cents = centsOf(v);
  const bal = s.balance(from);
  return (
    <Sheet title={`Pagar fatura de ${monthName(inv.month)}`} onClose={onClose}>
      <div className="stack">
        <MoneyInput value={v} onChange={setV} autoFocus />
        <div className="chips">
          <button className="chip c-amarelo" onClick={() => setV(centsToInput(inv.remaining))}>Tudo ({brl(inv.remaining)})</button>
          {bal > 0 && bal < inv.remaining && <button className="chip c-azul" onClick={() => setV(centsToInput(bal))}>O que tem na conta ({brl(bal)})</button>}
        </div>
        <div className="grid2">
          <label className="field"><span>Sai de</span><AccountSelect accounts={sources} value={from} onChange={setFrom} /></label>
          <label className="field"><span>Data</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Saldo em {s.accById.get(from)?.name}: <b>{brl(bal)}</b>.
          {cents && cents < inv.remaining ? ` Faltam ${brl(inv.remaining - cents)}, que vão para a próxima fatura.` : ""}
          {" "}Os gastos continuam nas categorias de cada compra.
        </p>
        <button className="btn primary" disabled={!cents} onClick={() => {
          const ids = s.transfer({ from, to: card.id, amount: cents!, date, name: `Fatura de ${monthName(inv.month)}`, invoiceMonth: inv.month });
          toast(`Pagamento de ${brl(cents!)} lançado`, () => s.removeIds("txs", ids));
          onClose();
        }}>Pagar {cents ? brl(cents) : ""}</button>
      </div>
    </Sheet>
  );
}
