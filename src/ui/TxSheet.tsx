// Folha de lançar/editar: gasto, entrada ou transferência. Parcelar quando for no cartão.
import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { suggestPattern } from "../domain/importer.ts";
import { categoryForName, knownNames } from "../domain/memory.ts";
import { normalize } from "../domain/text.ts";
import { brl, splitCents } from "../domain/money.ts";
import type { Tx } from "../domain/types.ts";
import { newId } from "../data/store.tsx";
import { CategoryChips } from "./categories.tsx";
import { AccountSelect, centsOf, centsToInput, MoneyInput, Seg, Sheet, useToast } from "./kit.tsx";
import { Icon } from "./icons.tsx";

export interface TxPreset {
  kind?: "despesa" | "receita" | "transferencia";
  accountId?: string;
  toAccountId?: string;
  categoryId?: string | null;
  name?: string;
  amount?: number | null;
  source?: Tx["source"];
  date?: string;
  inboxId?: string; // veio de uma notificação para revisar: sai da caixa quando salvar
}

type Kind = "despesa" | "receita" | "transferencia";

export default function TxSheet({ tx, preset, onClose }: { tx?: Tx; preset?: TxPreset; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const editing = !!tx;
  const usable = s.accounts.filter((a) => !a.archived);
  const conta = usable.find((a) => a.type === "conta")?.id ?? usable[0]?.id ?? "";
  const cartao = usable.find((a) => a.type === "cartao")?.id ?? conta;

  const [kind, setKind] = useState<Kind>((tx?.kind as Kind) ?? preset?.kind ?? "despesa");
  const [value, setValue] = useState(centsToInput(tx?.amount ?? preset?.amount ?? null));
  const [name, setName] = useState(tx?.name ?? preset?.name ?? "");
  const [cat, setCat] = useState<string | null>(tx?.categoryId ?? preset?.categoryId ?? null);
  const [acc, setAcc] = useState(tx?.accountId ?? preset?.accountId ?? (kind === "receita" ? conta : cartao));
  const [to, setTo] = useState(tx?.peerAccountId ?? preset?.toAccountId ?? usable.find((a) => a.id !== (preset?.accountId ?? conta))?.id ?? "");
  const [date, setDate] = useState(tx?.date ?? preset?.date ?? s.today);
  const [parcelas, setParcelas] = useState(1);
  const [note, setNote] = useState(tx?.note ?? "");
  const [remember, setRemember] = useState(false);
  const [more, setMore] = useState(!!tx?.note);
  const [catByHand, setCatByHand] = useState(!!(tx?.categoryId ?? preset?.categoryId)); // escolheu a categoria você mesmo
  const ck = kind === "receita" ? "receita" : "despesa";
  const names = useMemo(() => knownNames(s.txs, ck), [s.txs, ck]);

  // Digitou um nome: a categoria vem junto (categoria de mesmo nome, ou a da última vez que usou esse nome).
  function typeName(v: string) {
    setName(v);
    if (kind === "transferencia" || catByHand) return;
    setCat(categoryForName(v, s.txs, s.categories, ck));
  }
  // Escolheu a categoria sem nome: o nome vira o da categoria (ex.: Uber).
  function pickCat(id: string | null) {
    const prev = s.catById.get(cat ?? "")?.name;
    setCat(id);
    setCatByHand(!!id);
    const c = id ? s.catById.get(id) : null;
    if (c && (!name.trim() || (prev && normalize(name) === normalize(prev)))) setName(c.name);
  }

  const cents = centsOf(value);
  const account = s.accById.get(acc);
  const isCard = account?.type === "cartao";
  const canSplit = !editing && kind === "despesa" && isCard;
  const isTransfer = kind === "transferencia";
  const ok = !!cents && !!acc && (!isTransfer || (to && to !== acc));

  function save() {
    if (!ok || !cents) return;
    const label = name.trim() || (isTransfer ? "Transferência" : s.catById.get(cat ?? "")?.name ?? (kind === "receita" ? "Entrada" : "Gasto"));
    if (editing && tx) {
      const signed = tx.kind === "transferencia" ? Math.sign(tx.amount || -1) * cents : kind === "receita" ? cents : -cents;
      s.saveTx({ ...tx, kind: tx.kind === "transferencia" ? tx.kind : kind, amount: signed, name: label, categoryId: isTransfer ? null : cat, accountId: tx.kind === "transferencia" ? tx.accountId : acc, date, ...(note.trim() ? { note: note.trim() } : { note: undefined }) });
      if (remember && cat && tx.description) {
        s.upsert("rules", { id: newId(), pattern: suggestPattern(tx.description), amount: null, name: label, categoryId: cat });
      }
      toast("Alterado");
      onClose();
      return;
    }
    let ids: string[];
    if (isTransfer) ids = s.transfer({ from: acc, to, amount: cents, date, name: name.trim() || undefined });
    else ids = s.addTx({ date, amount: kind === "receita" ? cents : -cents, accountId: acc, kind, categoryId: cat, name: label, note: note.trim() || undefined, installments: canSplit ? parcelas : 1, source: preset?.source });
    if (preset?.inboxId) s.remove("inbox", preset.inboxId);
    toast(`${label}: ${brl(cents)}${parcelas > 1 && canSplit ? ` em ${parcelas}×` : ""}`, () => s.removeIds("txs", ids));
    onClose();
  }

  function del() {
    if (!tx) return;
    const backup = tx;
    s.deleteTx(tx);
    toast("Apagado", () => s.saveTx(backup));
    onClose();
  }

  return (
    <Sheet title={editing ? "Editar lançamento" : "Novo lançamento"} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {(!editing || tx?.kind !== "transferencia") && (
          <Seg<Kind> value={kind} onChange={(k) => { setKind(k); if (k === "receita" && isCard) setAcc(conta); if (k !== "transferencia") { setCat(null); setCatByHand(false); } }}
            options={editing ? [["despesa", "Gasto"], ["receita", "Entrada"]] : [["despesa", "Gasto"], ["receita", "Entrada"], ["transferencia", "Transferir"]]}
            className={kind === "receita" ? "c-menta" : kind === "despesa" ? "c-salmao" : "c-azul"} />
        )}
        <MoneyInput value={value} onChange={setValue} autoFocus={!editing && !preset?.amount} />
        {canSplit && (
          <div className="field">
            <span>Parcelas</span>
            <div className="scroller">
              {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                <button key={n} type="button" className={`chip c-amarelo ${parcelas === n ? "on" : ""}`} onClick={() => setParcelas(n)}>
                  {n === 1 ? "À vista" : `${n}×`}
                </button>
              ))}
            </div>
            {parcelas > 1 && cents && <span className="muted small">{parcelas}× de {brl(splitCents(cents, parcelas)[1])} · a 1ª entra na fatura de agora, as outras nas próximas</span>}
          </div>
        )}
        <label className="field"><span>{isTransfer ? "Descrição (opcional)" : "O que foi"}</span>
          <input className="input" value={name} onChange={(e) => typeName(e.target.value)} placeholder={isTransfer ? "Ex.: guardar na caixinha" : "Ex.: Lanche"}
            list={isTransfer ? undefined : "nomes-usados"} autoComplete="off" />
          {!isTransfer && <datalist id="nomes-usados">{names.map((n) => <option key={n} value={n} />)}</datalist>}
        </label>
        {!isTransfer && (
          <div className="field"><span>Categoria</span>
            <CategoryChips value={cat} onChange={pickCat} kind={kind === "receita" ? "receita" : "despesa"} />
          </div>
        )}
        <div className="grid2">
          <label className="field"><span>{isTransfer ? "De" : kind === "receita" ? "Entrou em" : "Pago com"}</span>
            {editing && tx?.kind === "transferencia" ? <input className="input" disabled value={account?.name ?? ""} /> : <AccountSelect accounts={s.accounts} value={acc} onChange={setAcc} />}
          </label>
          {isTransfer ? (
            <label className="field"><span>Para</span>
              {editing ? <input className="input" disabled value={s.accById.get(to)?.name ?? ""} /> : <AccountSelect accounts={s.accounts} value={to} onChange={setTo} filter={(a) => a.id !== acc} />}
            </label>
          ) : (
            <label className="field"><span>Data</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          )}
        </div>
        {isTransfer && <label className="field"><span>Data</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        {more ? (
          <label className="field"><span>Observação</span><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        ) : (
          <button type="button" className="card-link" onClick={() => setMore(true)}><Icon name="Plus" size={14} /> Observação</button>
        )}
        {editing && tx?.description && tx.description !== tx.name && <p className="muted small" style={{ margin: 0 }}>No banco: {tx.description}</p>}
        {editing && tx?.source === "importacao" && cat && (
          <label className="row small"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Lembrar: próximos “{suggestPattern(tx.description)}” já vêm com esta categoria</label>
        )}
        <div className="row">
          {editing && <button type="button" className="btn danger" onClick={del}><Icon name="Trash" size={18} /> Apagar</button>}
          <button className="btn primary grow" disabled={!ok}>{editing ? "Salvar" : "Lançar"}</button>
        </div>
      </form>
    </Sheet>
  );
}
