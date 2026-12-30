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
    isTransfer ? `${tx.amount < 0 ? "para" : "de"} ${peer?.name ?? (/rdb|guardad|caixinha/i.test(tx.description) ? "caixinha (qual?)" : "outra conta")}` : cat?.name ?? (tx.kind === "rendimento" ? "Rendimento" : "Sem categoria"),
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
    if (inst.paid && inst.paidBy) { s.toggleBill(inst, bill); toast(`${name} desmarcada`); return; }
    const linked = s.toggleBill(inst, bill);
    const payId = inst.paid ? undefined : linked?.id ?? `bill_${inst.id}`;
    toast(inst.paid ? `${name} desmarcada` : linked ? `${name} paga com a cobrança que já estava lançada` : `${name} paga: ${brl(amount ?? 0)}`,
      () => s.toggleBill({ ...inst, paid: !inst.paid, txId: payId }, bill));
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
            dia {inst.dueDate?.slice(8, 10)}{inst.paidBy === "pai" ? " · pai pagou" : inst.paidBy === "fora" ? " · paga por fora" : acc ? ` · ${acc.name}` : ""}{bill?.autoDebit && !inst.paidBy ? " · débito automático" : ""}
            {inst.paid && inst.txId?.startsWith("ntf_") ? " · pela notificação" : ""}
            {inst.source === "claude" ? " · achado no Gmail" : inst.source === "celular" ? " · boleto avisado pelo banco" : ""}
            {inst.boletoAt && !inst.dueReal && !inst.paid ? " · vencimento a confirmar" : ""}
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
      {/* Enter salva o valor */}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!cents) return; s.setBillAmount(inst, cents); toast("Valor salvo"); onClose(); }}>
        <MoneyInput value={v} onChange={setV} autoFocus />
        {inst.barcode && <button className="btn" onClick={() => copy(inst.barcode!)}><Icon name="Copy" size={17} /> Copiar código de barras</button>}
        {inst.pix && <button className="btn" onClick={() => copy(inst.pix!)}><Icon name="Copy" size={17} /> Copiar Pix copia-e-cola</button>}
        {inst.codeFrom && (inst.barcode || inst.pix) && <p className="muted small" style={{ margin: 0, overflowWrap: "anywhere" }}>O código veio do e-mail de <b>{inst.codeFrom}</b>. Antes de pagar, confira no banco o nome de quem recebe.</p>}
        <div className="row">
          <button type="submit" className="btn grow" disabled={!cents}>Só salvar o valor</button>
          {!inst.paid && <button type="button" className="btn primary grow" disabled={!cents} onClick={() => { const linked = s.toggleBill(inst, bill, cents); toast(linked ? `${name} paga com a cobrança que já estava lançada` : `${name} paga: ${brl(cents ?? 0)}`); onClose(); }}>Marcar como paga</button>}
        </div>
        {!inst.paid && (
          <div className="row">
            <button type="button" className="btn grow" onClick={() => { s.toggleBill(inst, bill, cents, "pai"); toast(`${name}: pai pagou (não saiu do seu saldo)`); onClose(); }}><Icon name="HandHeart" size={17} /> Pai pagou</button>
            <button type="button" className="btn grow" onClick={() => { s.toggleBill(inst, bill, cents, "fora"); toast(`${name}: já estava paga (não saiu do seu saldo)`); onClose(); }}><Icon name="CheckCircle" size={17} /> Já estava paga</button>
          </div>
        )}
        {inst.paid && <button type="button" className="btn" onClick={() => { s.toggleBill(inst, bill); toast(`${name} desmarcada`); onClose(); }}>Desmarcar{inst.paidBy ? "" : inst.txId && inst.txId !== `bill_${inst.id}` ? " (o gasto continua lançado)" : " (apaga o gasto lançado)"}</button>}
        {inst.billId === null && <button type="button" className="btn ghost danger" onClick={() => { s.remove("billInstances", inst.id); onClose(); }}><Icon name="Trash" size={16} /> Tirar da lista</button>}
      </form>
    </Sheet>
  );
}
