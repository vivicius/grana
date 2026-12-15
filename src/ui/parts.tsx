// Peças com regra de negócio que aparecem em mais de uma tela (lançamento, conta do mês).
import { useState } from "react";
import { useStore } from "../data/store.tsx";
import { amountOf, billStatus, type BillState } from "../domain/bills.ts";
import { dayLabel } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import type { BillInstance, Tx } from "../domain/types.ts";
import { Icon } from "./icons.tsx";
import { Amount, CatDot, centsOf, centsToInput, MoneyInput, Sheet, useToast } from "./kit.tsx";
import { useUi } from "./Shell.tsx";

export function TxRow({ tx, showAccount = true, showDate = false }: { tx: Tx; showAccount?: boolean; showDate?: boolean }) {
  const s = useStore();
  const { editTx } = useUi();
  const cat = s.catById.get(tx.categoryId ?? "");
  const acc = s.accById.get(tx.accountId);
  const peer = tx.peerAccountId ? s.accById.get(tx.peerAccountId) : null;
  const isTransfer = tx.kind === "transferencia";
  const sub = [
    showDate ? dayLabel(tx.date) : null,
    isTransfer ? (tx.amount < 0 ? `para ${peer?.name ?? "?"}` : `de ${peer?.name ?? "?"}`) : cat?.name ?? (tx.kind === "rendimento" ? "Rendimento" : "Sem categoria"),
    showAccount ? acc?.name : null,
    tx.installment ? `parcela ${tx.installment.n}/${tx.installment.total}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <li>
      <button className={`item ${tx.status === "previsto" ? "previsto" : ""}`} onClick={() => editTx(tx)}>
        {isTransfer ? <span className="cat-dot c-azul"><Icon name="ArrowsLeftRight" size={16} /></span>
          : tx.kind === "rendimento" ? <span className={`cat-dot ${tx.amount >= 0 ? "c-menta" : "c-salmao"}`}><Icon name={tx.amount >= 0 ? "TrendUp" : "TrendDown"} size={16} /></span>
          : <CatDot cat={cat} />}
        <span className="name">
          <b>{tx.name}{!tx.categoryId && !isTransfer && tx.kind !== "rendimento" && <span className="tag warn" style={{ marginLeft: 6 }}>sem categoria</span>}</b>
          <span>{sub}{tx.status === "previsto" ? " · previsto" : ""}</span>
        </span>
        <Amount cents={tx.amount} className="amt" />
      </button>
    </li>
  );
}

const STATE_TAG: Record<BillState, [string, string] | null> = {
  paga: null, aberta: null, "a-definir": ["valor a definir", "warn"], hoje: ["vence hoje", "warn"], atrasada: ["atrasada", "bad"],
};

/** Uma conta do mês com checkbox. Riscar lança o gasto; valor variável pergunta antes. */
export function BillRow({ inst }: { inst: BillInstance }) {
  const s = useStore();
  const toast = useToast();
  const bill = s.billById.get(inst.billId ?? "");
  const [ask, setAsk] = useState(false);
  const state = billStatus(inst, bill, s.today);
  const amount = amountOf(inst, bill);
  const acc = s.accById.get(inst.accountId ?? bill?.accountId ?? "");
  const name = inst.name ?? bill?.name ?? "Conta";
  const tag = STATE_TAG[state];

  const toggle = () => {
    if (!inst.paid && amount == null) { setAsk(true); return; }
    s.toggleBill(inst, bill);
    toast(inst.paid ? `${name} desmarcada` : `${name} paga: ${brl(amount ?? 0)}`, () => s.toggleBill({ ...inst, paid: !inst.paid, txId: inst.paid ? undefined : `bill_${inst.id}` }, bill));
  };

  return (
    <li>
      <div className={`item ${inst.paid ? "done" : ""}`}>
        <button className={`check ${inst.paid ? "on" : ""}`} onClick={toggle} aria-label={inst.paid ? `Desmarcar ${name}` : `Marcar ${name} como paga`} aria-pressed={!!inst.paid}>
          {inst.paid && <Icon name="Check" size={16} weight="bold" />}
        </button>
        <button className="name" style={{ background: "none", border: 0, textAlign: "left", padding: 0 }} onClick={() => setAsk(true)}>
          <b>{name}</b>
          <span>
            dia {inst.dueDate?.slice(8, 10)}{acc ? ` · ${acc.name}` : ""}{bill?.autoDebit ? " · débito automático" : ""}
            {inst.source === "claude" ? " · achado no Gmail" : ""}
          </span>
        </button>
        <span className="amt">
          {amount != null ? brl(amount) : "—"}
          {tag && <small><span className={`tag ${tag[1]}`}>{tag[0]}</span></small>}
          {!tag && inst.autoDebitFailed && <small><span className="tag bad">sem saldo</span></small>}
        </span>
      </div>
      {ask && <BillAmountSheet inst={inst} onClose={() => setAsk(false)} />}
    </li>
  );
}

function BillAmountSheet({ inst, onClose }: { inst: BillInstance; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const bill = s.billById.get(inst.billId ?? "");
  const [v, setV] = useState(centsToInput(amountOf(inst, bill)));
  const name = inst.name ?? bill?.name ?? "Conta";
  const cents = centsOf(v);
  const copy = (txt: string) => navigator.clipboard?.writeText(txt).then(() => toast("Copiado"));
  return (
    <Sheet title={name} onClose={onClose}>
      <div className="stack">
        <MoneyInput value={v} onChange={setV} autoFocus />
        {inst.barcode && <button className="btn" onClick={() => copy(inst.barcode!)}><Icon name="Copy" size={17} /> Copiar código de barras</button>}
        {inst.pix && <button className="btn" onClick={() => copy(inst.pix!)}><Icon name="Copy" size={17} /> Copiar Pix copia-e-cola</button>}
        <div className="row">
          <button className="btn grow" disabled={!cents} onClick={() => { s.setBillAmount(inst, cents); toast("Valor salvo"); onClose(); }}>Só salvar o valor</button>
          {!inst.paid && <button className="btn primary grow" disabled={!cents} onClick={() => { s.toggleBill(inst, bill, cents); toast(`${name} paga: ${brl(cents ?? 0)}`); onClose(); }}>Marcar como paga</button>}
        </div>
        {inst.billId === null && <button className="btn ghost danger" onClick={() => { s.remove("billInstances", inst.id); onClose(); }}><Icon name="Trash" size={16} /> Tirar da lista</button>}
      </div>
    </Sheet>
  );
}
