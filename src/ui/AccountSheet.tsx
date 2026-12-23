// Criar ou mudar uma conta, cartão, caixinha ou investimento. Usada em Ajustes e em Investimentos.
import { useState } from "react";
import { newId, useStore } from "../data/store.tsx";
import { isAsset, tickerLabel } from "../domain/assets.ts";
import { BANKS, bankKey, bankName } from "../domain/banks.ts";
import { tracked } from "../domain/trades.ts";
import type { Account, AccountType } from "../domain/types.ts";
import { Picker } from "./categories.tsx";
import { Icon } from "./icons.tsx";
import { centsOf, centsToInput, MoneyInput, Sheet, useToast } from "./kit.tsx";
import { useUi } from "./Shell.tsx";

export const TYPE_LABEL: Record<AccountType, string> = {
  conta: "Conta corrente", carteira: "Dinheiro vivo", cartao: "Cartão de crédito", caixinha: "Caixinha ou poupança", tesouro: "Tesouro Direto", acao: "Ação, FII, ETF ou BDR", fundo: "Fundo de investimento", cripto: "Cripto",
};

export function BankInput({ value, onChange, label = "Banco (opcional)" }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="field"><span>{label}</span>
      <input className="input" list="bancos" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder="Ex.: Bradesco" />
      <datalist id="bancos">{BANKS.map((b) => <option key={b.id} value={b.name} />)}</datalist>
    </label>
  );
}

export function AccountSheet({ acc, type, onClose }: { acc: Account | null; type?: AccountType; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const { openTrade } = useUi();
  const [a, setA] = useState<Account>(acc ?? {
    id: newId(), name: "", type: type ?? "conta", icon: type === "caixinha" ? "PiggyBank" : "Bank", color: type === "caixinha" ? "menta" : "azul", initial: 0, initialDate: s.today, order: s.accounts.length,
  });
  const [bank, setBank] = useState(bankName(a.bank));
  const [initial, setInitial] = useState(centsToInput(Math.abs(a.initial)));
  const [debt, setDebt] = useState(a.type === "cartao" && a.initial < 0);
  const [limit, setLimit] = useState(centsToInput(a.limit));
  const [goal, setGoal] = useState(centsToInput(a.goal));
  const [qty, setQty] = useState(a.qty != null ? String(a.qty).replace(".", ",") : "");
  const up = (p: Partial<Account>) => setA((x) => ({ ...x, ...p }));
  const used = s.txs.some((t) => t.accountId === a.id);
  const asset = isAsset(a);
  const byTrades = tracked(a); // valor e quantidade saem das compras lançadas
  const save = () => {
    const ini = centsOf(initial) ?? 0;
    s.upsert("accounts", {
      ...a, name: a.name.trim(), bank: bankKey(bank), ...(byTrades ? {} : { initial: a.type === "cartao" && debt ? -ini : ini }),
      ...(a.type === "cartao" ? { closingDay: a.closingDay ?? 7, dueDay: a.dueDay ?? 14, limit: centsOf(limit) } : {}),
      ...(a.type === "caixinha" ? { cdiPct: a.cdiPct ?? 100, goal: centsOf(goal) } : {}),
      ...(asset && !byTrades ? { qty: Number(qty.replace(",", ".")) || null } : {}),
    });
    toast("Salvo");
    onClose();
  };
  return (
    <Sheet title={acc ? acc.name : "Nova conta"} onClose={onClose}>
      <div className="stack">
        {!acc && (
          <label className="field"><span>Tipo</span>
            <select className="select" value={a.type} onChange={(e) => { const t = e.target.value as AccountType; up({ type: t, icon: { cartao: "CreditCard", caixinha: "PiggyBank", carteira: "Wallet", tesouro: "Scroll" }[t as string] ?? "Bank" }); }}>
              {Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        )}
        {!acc && asset ? (
          <>
            <p style={{ margin: 0 }}>Cripto, ação e fundo entram pela compra: o que você comprou, quando e por quanto. O app cria o resto sozinho.</p>
            <button className="btn primary" onClick={() => { onClose(); openTrade({ side: "compra" }); }}><Icon name="Plus" size={17} /> Lançar a compra</button>
          </>
        ) : (
          <>
            <label className="field"><span>Nome</span><input className="input" value={a.name} onChange={(e) => up({ name: e.target.value })} placeholder={a.type === "cartao" ? "Ex.: Cartão Bradesco" : a.type === "caixinha" ? "Ex.: Reserva" : "Ex.: Conta Bradesco"} /></label>
            {a.type !== "carteira" && <BankInput value={bank} onChange={setBank} label={asset ? "Onde está guardado (opcional)" : undefined} />}
            {!byTrades && (
              <>
                <div className="field"><span>{a.type === "cartao" ? "Fatura em aberto no começo" : "Valor no começo"}</span><MoneyInput value={initial} onChange={setInitial} /></div>
                {a.type === "cartao" && <label className="row small"><input type="checkbox" checked={debt} onChange={(e) => setDebt(e.target.checked)} /> É dívida (fatura já usada antes de começar a lançar aqui)</label>}
                <label className="field"><span>Data desse valor</span><input className="input" type="date" value={a.initialDate} onChange={(e) => up({ initialDate: e.target.value })} /></label>
              </>
            )}
            {a.type === "cartao" && (
              <>
                <div className="grid2">
                  <label className="field"><span>Fecha dia</span><input className="input" type="number" min={1} max={28} value={a.closingDay ?? 7} onChange={(e) => up({ closingDay: Number(e.target.value) })} /></label>
                  <label className="field"><span>Vence dia</span><input className="input" type="number" min={1} max={28} value={a.dueDay ?? 14} onChange={(e) => up({ dueDay: Number(e.target.value) })} /></label>
                </div>
                <div className="field"><span>Limite (opcional)</span><MoneyInput value={limit} onChange={setLimit} label="Limite" /></div>
              </>
            )}
            {a.type === "caixinha" && (
              <div className="grid2">
                <label className="field"><span>% do CDI</span><input className="input" type="number" min={0} max={300} value={a.cdiPct ?? 100} onChange={(e) => up({ cdiPct: Number(e.target.value) })} /></label>
                <label className="field"><span>Meta (opcional)</span><input className="input" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="0,00" /></label>
              </div>
            )}
            {asset && (byTrades ? <p className="muted small" style={{ margin: 0 }}>{tickerLabel(a)} · a quantidade e o valor vêm das compras lançadas.</p> : (
              <div className="grid2">
                <label className="field"><span>Código</span><input className="input" value={a.ticker ?? ""} onChange={(e) => up({ ticker: e.target.value.toUpperCase().trim() })} placeholder={a.type === "cripto" ? "BTC" : "PETR4"} /></label>
                <label className="field"><span>Quantidade</span><input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.,]/g, ""))} /></label>
              </div>
            ))}
            <Picker icon={a.icon} color={a.color} onIcon={(icon) => up({ icon })} onColor={(color) => up({ color })} />
            {acc && <label className="row small"><input type="checkbox" checked={!!a.archived} onChange={(e) => up({ archived: e.target.checked })} /> Arquivar (some das listas, o histórico fica)</label>}
            <div className="row sheet-foot">
              {acc && !used && !byTrades && <button className="btn danger" aria-label="Apagar conta" onClick={() => { s.remove("accounts", acc.id); toast(`${acc.name} apagada`, () => s.upsert("accounts", acc)); onClose(); }}><Icon name="Trash" size={17} /></button>}
              <button className="btn primary grow" disabled={!a.name.trim()} onClick={save}>Salvar</button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
