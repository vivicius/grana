import { useState } from "react";
import { useStore, newId } from "../data/store.tsx";
import { amountOf, billStatus, instancesFor } from "../domain/bills.ts";
import { dayLabel, monthOf } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import { normalize } from "../domain/text.ts";
import type { Bill, BillInstance, InboxItem } from "../domain/types.ts";
import { Icon } from "../ui/icons.tsx";
import { AccountSelect, CategorySelect, centsOf, centsToInput, Empty, MoneyInput, MonthNav, Sheet, useToast } from "../ui/kit.tsx";
import { BillRow } from "../ui/parts.tsx";

export default function Contas() {
  const s = useStore();
  const toast = useToast();
  const [month, setMonth] = useState(monthOf(s.today));
  const [edit, setEdit] = useState<Bill | "new" | null>(null);
  const [oneOff, setOneOff] = useState(false);
  const list = instancesFor(month, s.bills, s.billInstances);
  const total = list.reduce((a, i) => a + (amountOf(i, s.billById.get(i.billId ?? "")) ?? 0), 0);
  const paid = list.filter((i) => i.paid).reduce((a, i) => a + (amountOf(i, s.billById.get(i.billId ?? "")) ?? 0), 0);
  const late = list.filter((i) => billStatus(i, s.billById.get(i.billId ?? ""), s.today) === "atrasada").length;
  const boletos = s.inbox.filter((i) => i.type === "boleto");

  const applyBoleto = (item: InboxItem) => {
    const name = item.payee ?? "Conta";
    const m = item.dueDate ? monthOf(item.dueDate) : monthOf(s.today);
    const match = s.bills.find((b) => normalize(name).includes(normalize(b.name)) || normalize(b.name).includes(normalize(name)));
    if (match) {
      const inst = instancesFor(m, s.bills, s.billInstances).find((i) => i.billId === match.id)!;
      s.upsert("billInstances", { ...inst, amount: item.amount ?? inst.amount ?? null, ...(item.barcode ? { barcode: item.barcode } : {}), ...(item.pix ? { pix: item.pix } : {}), source: "claude" as const });
    } else {
      s.upsert("billInstances", {
        id: `avulsa_${item.id}`, billId: null, month: m, name, amount: item.amount ?? null, dueDate: item.dueDate ?? undefined,
        accountId: s.accounts.find((a) => a.type === "conta")?.id, categoryId: null, barcode: item.barcode ?? undefined, pix: item.pix ?? undefined, source: "claude" as const,
      } satisfies BillInstance);
    }
    s.remove("inbox", item.id);
    toast(match ? `${match.name}: valor do mês preenchido` : `${name} entrou na lista de ${dayLabel(item.dueDate ?? s.today)}`);
  };

  return (
    <div className="stack">
      <div className="between wrap">
        <h1 className="desk-only">Contas a pagar</h1>
        <MonthNav month={month} onChange={setMonth} />
        <div className="row">
          <button className="btn sm" onClick={() => setOneOff(true)}><Icon name="Plus" size={15} /> Conta avulsa</button>
          <button className="btn sm" onClick={() => setEdit("new")}><Icon name="Repeat" size={15} /> Conta fixa</button>
        </div>
      </div>

      {boletos.length > 0 && (
        <section className="card block c-azul">
          <div className="card-head"><h2><Icon name="Sparkle" /> Achado no seu e-mail</h2></div>
          <ul className="list">
            {boletos.map((b) => (
              <li key={b.id} className="item">
                <span className="name"><b>{b.payee}</b><span>{b.dueDate ? `vence ${dayLabel(b.dueDate)}` : "sem vencimento"}{b.emailSubject ? ` · “${b.emailSubject}”` : ""}</span></span>
                <span className="amt">{b.amount ? brl(b.amount) : "—"}</span>
                <button className="btn sm" onClick={() => applyBoleto(b)}>Pôr na lista</button>
                <button className="icon-btn sm" aria-label="Ignorar" onClick={() => s.remove("inbox", b.id)}><Icon name="X" size={15} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="dash">
        <section className="card s7">
          <div className="card-head">
            <h2>Do mês</h2>
            <span className="small"><b>{brl(paid)}</b> <span className="muted">de {brl(total)} pagos</span>{late ? <span className="tag bad" style={{ marginLeft: 6 }}>{late} atrasada{late > 1 ? "s" : ""}</span> : null}</span>
          </div>
          {list.length ? <ul className="list">{list.map((i) => <BillRow key={i.id} inst={i} />)}</ul> : <Empty icon="Receipt">Nenhuma conta neste mês.</Empty>}
          <p className="muted tiny" style={{ marginBottom: 0 }}>Riscar lança o gasto na conta ou no cartão de cada uma. Toque no nome para mudar o valor do mês.</p>
        </section>

        <section className="card s5">
          <div className="card-head"><h2>Contas fixas</h2></div>
          <ul className="list">
            {s.bills.map((b) => (
              <li key={b.id}>
                <button className="item" onClick={() => setEdit(b)}>
                  <span className="cat-dot c-areia"><Icon name={b.icon} size={16} /></span>
                  <span className="name"><b>{b.name}{!b.active && <span className="tag" style={{ marginLeft: 6 }}>pausada</span>}</b><span>todo dia {b.dueDay} · {s.accById.get(b.accountId)?.name}{b.autoDebit ? " · automático" : ""}</span></span>
                  <span className="amt">{b.amount != null ? brl(b.amount) : "variável"}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="muted tiny" style={{ marginBottom: 0 }}>Todo dia 1º elas aparecem na lista do mês. As de débito automático são lançadas pelo robô no fim do dia do vencimento, se houver saldo.</p>
        </section>
      </div>

      {edit && <BillSheet bill={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
      {oneOff && <OneOffSheet month={month} onClose={() => setOneOff(false)} />}
    </div>
  );
}

function BillSheet({ bill, onClose }: { bill: Bill | null; onClose: () => void }) {
  const s = useStore();
  const [name, setName] = useState(bill?.name ?? "");
  const [variable, setVariable] = useState(bill ? bill.amount == null : false);
  const [v, setV] = useState(centsToInput(bill?.amount));
  const [day, setDay] = useState(bill?.dueDay ?? 10);
  const [acc, setAcc] = useState(bill?.accountId ?? s.accounts.find((a) => a.type === "conta")?.id ?? "");
  const [cat, setCat] = useState<string | null>(bill?.categoryId ?? null);
  const [auto, setAuto] = useState(bill?.autoDebit ?? false);
  const [active, setActive] = useState(bill?.active ?? true);
  const ok = name.trim() && (variable || centsOf(v)) && day >= 1 && day <= 31;
  const save = () => {
    s.upsert("bills", {
      id: bill?.id ?? newId(), name: name.trim(), amount: variable ? null : centsOf(v), dueDay: day, accountId: acc, categoryId: cat,
      autoDebit: auto && !variable, active, icon: bill?.icon ?? (s.catById.get(cat ?? "")?.icon ?? "Receipt"),
    } satisfies Bill);
    onClose();
  };
  return (
    <Sheet title={bill ? bill.name : "Nova conta fixa"} onClose={onClose}>
      <div className="stack">
        <label className="field"><span>Nome</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Conta de luz" /></label>
        <label className="row small"><input type="checkbox" checked={variable} onChange={(e) => setVariable(e.target.checked)} /> O valor muda todo mês</label>
        {!variable && <MoneyInput value={v} onChange={setV} />}
        <div className="grid2">
          <label className="field"><span>Vence todo dia</span><input className="input" type="number" min={1} max={31} value={day} onChange={(e) => setDay(Number(e.target.value))} /></label>
          <label className="field"><span>Paga com</span><AccountSelect accounts={s.accounts} value={acc} onChange={setAcc} filter={(a) => ["conta", "cartao", "carteira"].includes(a.type)} /></label>
        </div>
        <label className="field"><span>Categoria</span><CategorySelect categories={s.categories} value={cat} onChange={setCat} kind="despesa" /></label>
        {!variable && <label className="row small"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Débito automático (o robô lança no fim do dia, se tiver saldo)</label>}
        {bill && <label className="row small"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Ativa</label>}
        <div className="row">
          {bill && <button className="btn danger" onClick={() => { s.remove("bills", bill.id); onClose(); }}><Icon name="Trash" size={17} /></button>}
          <button className="btn primary grow" disabled={!ok} onClick={save}>Salvar</button>
        </div>
      </div>
    </Sheet>
  );
}

function OneOffSheet({ month, onClose }: { month: string; onClose: () => void }) {
  const s = useStore();
  const [name, setName] = useState("");
  const [v, setV] = useState("");
  const [due, setDue] = useState(`${month}-${s.today.slice(8, 10)}`);
  const [acc, setAcc] = useState(s.accounts.find((a) => a.type === "conta")?.id ?? "");
  const [cat, setCat] = useState<string | null>(null);
  return (
    <Sheet title="Conta avulsa" onClose={onClose}>
      <div className="stack">
        <label className="field"><span>O que é</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: IPVA, boleto da faculdade" /></label>
        <MoneyInput value={v} onChange={setV} />
        <div className="grid2">
          <label className="field"><span>Vence</span><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <label className="field"><span>Paga com</span><AccountSelect accounts={s.accounts} value={acc} onChange={setAcc} filter={(a) => ["conta", "cartao", "carteira"].includes(a.type)} /></label>
        </div>
        <label className="field"><span>Categoria</span><CategorySelect categories={s.categories} value={cat} onChange={setCat} kind="despesa" /></label>
        <button className="btn primary" disabled={!name.trim()} onClick={() => {
          s.upsert("billInstances", { id: `avulsa_${newId()}`, billId: null, month: monthOf(due), name: name.trim(), amount: centsOf(v), dueDate: due, accountId: acc, categoryId: cat, source: "manual" } satisfies BillInstance);
          onClose();
        }}>Adicionar</button>
      </div>
    </Sheet>
  );
}
