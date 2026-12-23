// Primeira vez no app: escolher o jeito de usar, marcar os bancos e dizer quanto tem. Tudo numa tela, com um botão no fim.
import { useState } from "react";
import { newId, useStore } from "../data/store.tsx";
import { BANKS, bankColor, bankName } from "../domain/banks.ts";
import type { Account, AccountType } from "../domain/types.ts";
import { Icon } from "../ui/icons.tsx";
import { centsOf, MoneyInput, useToast } from "../ui/kit.tsx";
import { ModePick } from "../ui/ModePick.tsx";
import { go } from "../ui/Shell.tsx";

interface Pick { bank: string; money: string; saved: string; card: boolean; closing: number; due: number }

export default function Comecar() {
  const s = useStore();
  const toast = useToast();
  const [banks, setBanks] = useState<Pick[]>([]);
  const [all, setAll] = useState(false);
  const [cash, setCash] = useState("");
  const list = BANKS.filter((b) => b.kind === "banco");
  const toggle = (id: string) => setBanks((x) => (x.some((b) => b.bank === id) ? x.filter((b) => b.bank !== id) : [...x, { bank: id, money: "", saved: "", card: false, closing: 1, due: 10 }]));
  const up = (id: string, p: Partial<Pick>) => setBanks((x) => x.map((b) => (b.bank === id ? { ...b, ...p } : b)));

  const start = () => {
    let order = 0;
    const make = (type: AccountType, name: string, icon: string, color: string, initial: number, extra: Partial<Account> = {}): Account =>
      ({ id: newId(), name, type, icon, color, initial, initialDate: s.today, order: order++, ...extra });
    const accs = banks.flatMap((b) => {
      const n = bankName(b.bank), c = bankColor(b.bank), saved = centsOf(b.saved);
      return [
        make("conta", `Conta ${n}`, "Bank", c, centsOf(b.money) ?? 0, { bank: b.bank }),
        ...(b.card ? [make("cartao", `Cartão ${n}`, "CreditCard", c, 0, { bank: b.bank, closingDay: b.closing, dueDay: b.due })] : []),
        ...(saved ? [make("caixinha", `Guardado ${n}`, "PiggyBank", "menta", saved, { bank: b.bank, cdiPct: 100 })] : []),
      ];
    });
    const w = centsOf(cash);
    if (w) accs.push(make("carteira", "Dinheiro vivo", "Wallet", "verde", w));
    for (const a of accs) s.upsert("accounts", a);
    toast("Pronto! Agora é só lançar.");
    scrollTo(0, 0);
  };

  return (
    <div className="stack setup">
      <div><h1>{s.who ? `Oi, ${s.who}!` : "Oi!"}</h1><p className="muted" style={{ margin: "6px 0 0" }}>Três perguntas e está pronto. Tudo pode ser mudado depois em Ajustes.</p></div>
      <section className="card stack-sm">
        <h2>1. Como você quer usar?</h2>
        <ModePick />
      </section>
      <section className="card stack">
        <div><h2>2. Quais bancos você usa?</h2><p className="muted small" style={{ margin: "4px 0 0" }}>Toque em cada um.</p></div>
        <div className="chips big">
          {(all ? list : list.slice(0, 10)).map((b) => {
            const on = banks.some((x) => x.bank === b.id);
            return <button key={b.id} type="button" aria-pressed={on} className={`chip c-${b.color} ${on ? "on" : ""}`} onClick={() => toggle(b.id)}><Icon name={on ? "Check" : "Plus"} size={16} />{b.name}</button>;
          })}
          {!all && <button type="button" className="chip" onClick={() => setAll(true)}>Mais bancos…</button>}
        </div>
        {banks.map((b) => (
          <div key={b.bank} className={`setup-bank c-${bankColor(b.bank)}`}>
            <h3>{bankName(b.bank)}</h3>
            <div className="setup-row">
              <div className="field"><span>Quanto tem na conta hoje</span><MoneyInput value={b.money} onChange={(money) => up(b.bank, { money })} label={`Na conta ${bankName(b.bank)}`} /></div>
              <div className="field"><span>Guardado ou poupança (se tiver)</span><MoneyInput value={b.saved} onChange={(saved) => up(b.bank, { saved })} label={`Guardado no ${bankName(b.bank)}`} /></div>
            </div>
            <label className="row"><input type="checkbox" checked={b.card} onChange={(e) => up(b.bank, { card: e.target.checked })} /> Tenho cartão de crédito deste banco</label>
            {b.card && (
              <div className="grid2">
                <label className="field"><span>A fatura fecha no dia</span><input className="input" type="number" min={1} max={28} value={b.closing} onChange={(e) => up(b.bank, { closing: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })} /></label>
                <label className="field"><span>E vence no dia</span><input className="input" type="number" min={1} max={28} value={b.due} onChange={(e) => up(b.bank, { due: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })} /></label>
              </div>
            )}
          </div>
        ))}
      </section>
      <section className="card stack-sm">
        <h2>3. Tem dinheiro vivo na carteira?</h2>
        <MoneyInput value={cash} onChange={setCash} label="Dinheiro vivo" />
        <p className="muted small" style={{ margin: 0 }}>Se não quiser controlar, deixe vazio.</p>
        <button className="btn primary wide big" disabled={!banks.length && !centsOf(cash)} onClick={start}>Começar a usar</button>
        {!banks.length && !centsOf(cash) && <p className="muted small" style={{ margin: 0, textAlign: "center" }}>Marque pelo menos um banco.</p>}
      </section>
      <button className="card-link" onClick={() => go("ajustes", "geral")}><Icon name="UploadSimple" size={15} /> Já tenho um arquivo de backup do Grana</button>
    </div>
  );
}
