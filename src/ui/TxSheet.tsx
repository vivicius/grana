// Folha de lançar/editar: gasto, entrada ou transferência. Parcelar quando for no cartão.
import { type KeyboardEvent, useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { suggestPattern } from "../domain/importer.ts";
import { categoryForName, knownNames } from "../domain/memory.ts";
import { learnFromNotification } from "../domain/notify.ts";
import { normalize } from "../domain/text.ts";
import { brl, splitCents } from "../domain/money.ts";
import { isAsset } from "../domain/assets.ts";
import type { Tx } from "../domain/types.ts";
import { newId } from "../data/store.tsx";
import { CategoryChips } from "./categories.tsx";
import { accountLabel } from "../domain/banks.ts";
import { AccountSelect, centsOf, centsToInput, MoneyInput, pickKeys, Seg, Sheet, useToast } from "./kit.tsx";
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
  installments?: number;
  inboxId?: string; // veio de uma notificação para revisar: sai da caixa quando salvar
}

type Kind = "despesa" | "receita" | "transferencia";
type Way = "conta" | "cartao" | "outra"; // gasto: no débito (conta), no cartão, ou outra conta (dinheiro, caixinha...)

/** Quem só usa o teclado digita o valor e já emenda o nome: letra fora de um campo de texto (ou no valor) vai para "O que foi". */
function lettersToName(e: KeyboardEvent<HTMLFormElement>) {
  const t = e.target as HTMLElement;
  if (e.ctrlKey || e.altKey || e.metaKey || !/^\p{L}$/u.test(e.key)) return;
  const inMoney = !!t.closest(".money-input");
  if (inMoney ? /x/i.test(e.key) : t.matches("input:not([type=checkbox]), select, textarea")) return; // x é "vezes"
  (e.currentTarget.elements.namedItem("oque") as HTMLInputElement | null)?.focus();
}

export default function TxSheet({ tx, preset, onClose }: { tx?: Tx; preset?: TxPreset; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const editing = !!tx;
  const usable = s.accounts.filter((a) => !a.archived && !isAsset(a));
  // com mais de uma conta (ou cartão), começa na última em que você lançou à mão (o que chega sozinho do banco não conta)
  const lastUsed = (type: "conta" | "cartao") => {
    const list = usable.filter((a) => a.type === type);
    const last = list.length > 1 ? [...s.txs].filter((t) => (t.source === "manual" || t.source === "atalho") && list.some((a) => a.id === t.accountId)).sort((a, b) => b.createdAt - a.createdAt)[0] : null;
    return last?.accountId ?? list[0]?.id ?? "";
  };
  const [debitId] = useState(() => lastUsed("conta"));
  const [cardId] = useState(() => lastUsed("cartao"));
  const conta = debitId || (usable[0]?.id ?? "");
  const wayOf = (id: string): Way => { const t = s.accById.get(id)?.type; return t === "conta" ? "conta" : t === "cartao" ? "cartao" : "outra"; };

  const [kind, setKind] = useState<Kind>((tx?.kind as Kind) ?? preset?.kind ?? "despesa");
  const [value, setValue] = useState(centsToInput(tx?.amount ?? preset?.amount ?? null));
  const [name, setName] = useState(tx?.name ?? preset?.name ?? "");
  const [cat, setCat] = useState<string | null>(tx?.categoryId ?? preset?.categoryId ?? null);
  // transferência aberta pela ponta que recebeu: "De" é a outra conta
  const inSide = tx?.kind === "transferencia" && tx.amount > 0 && !!tx.peerAccountId;
  const [acc, setAcc] = useState((inSide ? tx?.peerAccountId : tx?.accountId) ?? preset?.accountId ?? conta); // padrão: débito (conta); cartão você escolhe
  const [other, setOther] = useState(() => wayOf(acc) === "outra"); // abriu "Outra conta"
  const [to, setTo] = useState((inSide ? tx?.accountId : tx?.peerAccountId) ?? preset?.toAccountId ?? usable.find((a) => a.id !== (preset?.accountId ?? conta))?.id ?? "");
  const [date, setDate] = useState(tx?.date ?? preset?.date ?? s.today);
  const [parcelas, setParcelas] = useState(preset?.installments ?? 1);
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
  const label = name.trim() || (isTransfer ? "Transferência" : s.catById.get(cat ?? "")?.name ?? (kind === "receita" ? "Entrada" : "Gasto"));

  // gasto: Débito ou Cartão na frente; o resto em "Outra conta"
  const way: Way = other ? "outra" : wayOf(acc);
  const others = usable.some((a) => a.type !== "conta" && a.type !== "cartao");
  const wayOptions: [Way, string][] = [
    ...(debitId ? [["conta", "Débito"] as [Way, string]] : []),
    ...(cardId ? [["cartao", "Cartão"] as [Way, string]] : []),
    ...(others || way === "outra" ? [["outra", "Outra conta"] as [Way, string]] : []),
  ];
  // de qual banco: só pergunta quando há mais de um
  const which = way === "outra" ? [] : usable.filter((a) => a.type === way);
  function pickWay(w: Way) {
    setOther(w === "outra");
    setAcc(w === "conta" ? debitId : w === "cartao" ? cardId : usable.find((a) => wayOf(a.id) === "outra")?.id ?? acc);
  }

  // corrigiu nome/categoria de algo que veio da notificação: aprende para as próximas da mesma loja
  const learn = useMemo(
    () => (editing && tx && !isTransfer ? learnFromNotification(tx, { name: label, categoryId: cat }, s.rules, s.txs, newId) : null),
    [editing, tx, isTransfer, label, cat, s.rules, s.txs],
  );
  const [learnOn, setLearnOn] = useState(false);

  function save() {
    if (!ok || !cents) return;
    if (editing && tx) {
      const signed = tx.kind === "transferencia" ? Math.sign(tx.amount || -1) * cents : kind === "receita" ? cents : -cents;
      // transferência: as duas contas podem mudar (a ponta aberta fica na conta do lado dela)
      const ends = tx.kind === "transferencia" ? (inSide ? { accountId: to, peerAccountId: acc } : { accountId: acc, peerAccountId: to }) : { accountId: acc };
      const moved = ends.accountId !== tx.accountId;
      s.saveTx({ ...tx, kind: tx.kind === "transferencia" ? tx.kind : kind, amount: signed, name: label, categoryId: isTransfer ? null : cat, ...ends, ...(moved ? { invoiceMonth: undefined } : {}), date, ...(note.trim() ? { note: note.trim() } : { note: undefined }) });
      if (remember && cat && tx.description) {
        s.upsert("rules", { id: newId(), pattern: suggestPattern(tx.description), amount: null, name: label, categoryId: cat });
      }
      if (learn && learnOn) {
        const { rule, also } = learn;
        const prevRule = s.rules.find((r) => r.id === rule.id) ?? null;
        const before = s.txs.filter((t) => also.some((a) => a.id === t.id));
        s.upsert("rules", rule);
        for (const t of also) s.saveTx(t);
        toast(`Alterado. Vou lembrar de “${rule.pattern}”${also.length ? ` e arrumei mais ${also.length}` : ""}`, () => {
          s.saveTx(tx);
          for (const t of before) s.saveTx(t);
          if (prevRule) s.upsert("rules", prevRule);
          else s.remove("rules", rule.id);
        });
      } else toast("Alterado");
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
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={lettersToName}>
        {(!editing || tx?.kind !== "transferencia") && (
          <Seg<Kind> value={kind} onChange={(k) => { setKind(k); if (k === "receita" && isCard) setAcc(conta); if (k !== "transferencia") { setCat(null); setCatByHand(false); } }}
            options={editing ? [["despesa", "Gasto"], ["receita", "Entrada"]] : [["despesa", "Gasto"], ["receita", "Entrada"], ["transferencia", "Transferir"]]}
            className={kind === "receita" ? "c-menta" : kind === "despesa" ? "c-salmao" : "c-azul"} />
        )}
        <MoneyInput value={value} onChange={setValue} autoFocus={!editing && !preset?.amount} pad />
        {kind === "despesa" && (
          <div className="field"><span>Pago com</span>
            <Seg<Way> value={way} onChange={pickWay} options={wayOptions} className="pay-way" />
            {which.length > 1 && (
              <div className="chips which" role="radiogroup" aria-label={way === "cartao" ? "Qual cartão" : "Qual conta"} onKeyDown={pickKeys}>
                {which.map((a) => (
                  <button key={a.id} type="button" role="radio" aria-checked={acc === a.id} tabIndex={acc === a.id ? 0 : -1} className={`chip c-${a.color} ${acc === a.id ? "on" : ""}`} onClick={() => setAcc(a.id)}><Icon name={a.icon} size={15} /> {accountLabel(a)}</button>
                ))}
              </div>
            )}
            {way === "outra" && <AccountSelect accounts={s.accounts} value={acc} onChange={setAcc} filter={(a) => a.type !== "conta" && a.type !== "cartao"} />}
          </div>
        )}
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
          <input className="input" name="oque" value={name} onChange={(e) => typeName(e.target.value)} placeholder={isTransfer ? "Ex.: guardar na caixinha" : "Ex.: Lanche"}
            list={isTransfer ? undefined : "nomes-usados"} autoComplete="off" />
          {!isTransfer && <datalist id="nomes-usados">{names.map((n) => <option key={n} value={n} />)}</datalist>}
        </label>
        {!isTransfer && (
          <div className="field"><span>Categoria</span>
            <CategoryChips value={cat} onChange={pickCat} kind={kind === "receita" ? "receita" : "despesa"} />
          </div>
        )}
        {kind === "despesa" ? (
          <label className="field"><span>Data</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        ) : (
          <div className="grid2">
            <label className="field"><span>{isTransfer ? "De" : "Entrou em"}</span>
              <AccountSelect accounts={s.accounts} value={acc} onChange={setAcc} />
            </label>
            {isTransfer ? (
              <label className="field"><span>Para</span>
                <AccountSelect accounts={s.accounts} value={to} onChange={setTo} filter={(a) => a.id !== acc} />
              </label>
            ) : (
              <label className="field"><span>Data</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            )}
          </div>
        )}
        {isTransfer && <label className="field"><span>Data</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>}
        {more ? (
          <label className="field"><span>Observação</span><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
        ) : (
          <button type="button" className="card-link" onClick={() => setMore(true)}><Icon name="Plus" size={14} /> Observação</button>
        )}
        {editing && tx?.description && tx.description !== tx.name && <p className="muted small" style={{ margin: 0 }}>No banco: {tx.description}</p>}
        {learn && (
          <label className="row small learn">
            <input type="checkbox" checked={learnOn} onChange={(e) => setLearnOn(e.target.checked)} />
            <span>Lembrar: as próximas notificações de “{learn.rule.pattern}” já vêm como <b>{label}</b>{cat ? ` · ${s.catById.get(cat)?.name ?? ""}` : ""}
              {learn.also.length ? ` (e arrumo mais ${learn.also.length} que ${learn.also.length > 1 ? "estão" : "está"} como “${tx!.name}”)` : ""}</span>
          </label>
        )}
        {editing && tx?.source === "importacao" && cat && (
          <label className="row small"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Lembrar: próximos “{suggestPattern(tx.description)}” já vêm com esta categoria</label>
        )}
        <div className="row sheet-foot">
          {editing && <button type="button" className="btn danger" onClick={del}><Icon name="Trash" size={18} /> Apagar</button>}
          <button className="btn primary grow" disabled={!ok}>{editing ? "Salvar" : cents ? `Lançar ${brl(cents)}` : "Lançar"}</button>
        </div>
      </form>
    </Sheet>
  );
}
