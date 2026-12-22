// Boletos esperando: os do e-mail e os que o celular avisou e eu não soube de qual conta são.
import { useState } from "react";
import { useStore } from "../data/store.tsx";
import { type Boleto, boletoNotice, looseBoleto, placeBoleto } from "../domain/boletos.ts";
import { dayLabel, today } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import { aliasOf, guessBill } from "../domain/payees.ts";
import type { Bill, InboxItem } from "../domain/types.ts";
import { Icon } from "./icons.tsx";
import { Sheet, useToast } from "./kit.tsx";

const dayOf = (at: number) => today(new Date(at < 1e12 ? at * 1000 : at));

export function emailBoleto(i: InboxItem): Boleto {
  const date = /^\d{4}-\d{2}-\d{2}/.exec(i.emailDate ?? "")?.[0] ?? dayOf(i.createdAt);
  return { amount: i.amount ?? null, date, dueDate: i.dueDate, barcode: i.barcode, pix: i.pix, source: "claude" };
}

export const isBoleto = (i: InboxItem) => i.type === "boleto" || (i.type === "notificacao" && !!boletoNotice(i.title ?? "", i.text ?? ""));

export function BoletoList() {
  const s = useStore();
  const toast = useToast();
  const [choose, setChoose] = useState<InboxItem | null>(null);
  const list = s.inbox.filter(isBoleto);
  if (!list.length) return null;

  const read = (i: InboxItem): { payee: string; b: Boleto } => {
    if (i.type === "boleto") return { payee: i.payee ?? "Conta", b: emailBoleto(i) };
    const n = boletoNotice(i.title ?? "", i.text ?? "")!;
    return { payee: n.payee, b: { amount: n.amount, date: dayOf(i.createdAt), source: "celular" } };
  };

  const put = (i: InboxItem, bill: Bill | null, learn: boolean) => {
    const { payee, b } = read(i);
    const placed = bill ? placeBoleto(b, bill, s.billInstances) : null;
    if (bill && !placed) { toast(`${bill.name} já está paga nesse mês. Escolha “Conta avulsa” se for outra cobrança.`); return; }
    if (placed?.remove) s.remove("billInstances", placed.remove);
    s.upsert("billInstances", placed?.inst ?? looseBoleto(i.id, payee, b, s.accounts.find((a) => a.type === "conta" && !a.archived)?.id));
    const alias = aliasOf(payee);
    if (bill && learn && alias.length >= 3 && !(bill.aliases ?? []).includes(alias)) s.upsert("bills", { ...bill, aliases: [...(bill.aliases ?? []), alias] });
    s.remove("inbox", i.id);
    setChoose(null);
    toast(bill ? `${bill.name}: boleto na lista de contas${learn ? ". Vou lembrar" : ""}` : `${payee} entrou na lista de contas`);
  };

  return (
    <section className="card block c-azul">
      <div className="card-head"><h2><Icon name="Receipt" /> Boletos para conferir</h2></div>
      <ul className="list">
        {list.map((i) => {
          const { payee, b } = read(i);
          const bill = guessBill(payee, s.bills, s.categories);
          return (
            <li key={i.id} className="item" style={{ flexWrap: "wrap" }}>
              <span className="name"><b>{payee}</b><span style={{ color: "inherit" }}>{b.dueDate ? `vence ${dayLabel(b.dueDate)}` : `chegou ${dayLabel(b.date)}`}{i.emailSubject ? ` · “${i.emailSubject}”` : ""}</span></span>
              <span className="amt">{b.amount ? brl(b.amount) : "—"}</span>
              <span className="row" style={{ gap: 6, flexBasis: "100%" }}>
                {bill && <button className="btn sm" onClick={() => put(i, bill, false)}>É {bill.name}</button>}
                <button className={`btn sm ${bill ? "ghost" : ""}`} onClick={() => setChoose(i)}>{bill ? "Outra" : "Escolher conta"}</button>
                <button className="icon-btn sm" aria-label="Ignorar" onClick={() => s.remove("inbox", i.id)}><Icon name="X" size={15} /></button>
              </span>
            </li>
          );
        })}
      </ul>
      {choose && (
        <Sheet title="De qual conta é?" onClose={() => setChoose(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}><b>{read(choose).payee}</b>{read(choose).b.amount ? ` · ${brl(read(choose).b.amount!)}` : ""}</p>
            <ul className="list">
              {s.bills.filter((x) => x.active).map((x) => (
                <li key={x.id}><button className="item" onClick={() => put(choose, x, true)}>
                  <span className="cat-dot c-areia"><Icon name={x.icon} size={16} /></span>
                  <span className="name"><b>{x.name}</b><span>{x.amount != null ? brl(x.amount) : "valor variável"} · todo dia {x.dueDay}</span></span>
                </button></li>
              ))}
            </ul>
            <button className="btn" onClick={() => put(choose, null, false)}><Icon name="Plus" size={16} /> Conta avulsa (só desta vez)</button>
            <p className="muted tiny" style={{ margin: 0 }}>Escolhendo uma conta fixa, os próximos boletos deste nome já entram nela.</p>
          </div>
        </Sheet>
      )}
    </section>
  );
}
