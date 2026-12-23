// Pegar dinheiro guardado (caixinha → conta) ou guardar (conta → caixinha) em poucos toques.
// Usado no Início e em Investimentos.
import { useState } from "react";
import { useStore } from "../data/store.tsx";
import { brl } from "../domain/money.ts";
import type { Account } from "../domain/types.ts";
import { Icon } from "./icons.tsx";
import { AccountSelect, centsOf, centsToInput, MoneyInput, Sheet, useToast } from "./kit.tsx";

export type MoveMode = "pegar" | "guardar";
export interface MoveRequest { mode: MoveMode; pocketId?: string; suggest?: number | null }

// de onde dá para pegar (e onde guardar): o que tem valor "parado", sem cotação de mercado
const POCKET_TYPES: Account["type"][] = ["caixinha", "tesouro", "carteira"];
const MAIN_TYPES: Account["type"][] = ["conta", "carteira"];

export function MoveSheet({ mode, pocketId, suggest, onClose }: MoveRequest & { onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const mains = s.accounts.filter((a) => !a.archived && MAIN_TYPES.includes(a.type));
  const [mainId, setMainId] = useState(mains.find((a) => a.type === "conta")?.id ?? mains[0]?.id ?? "");
  const pockets = s.accounts
    .filter((a) => a.id === pocketId || (!a.archived && POCKET_TYPES.includes(a.type) && a.id !== mainId && (mode === "guardar" || s.value(a.id) > 0)))
    .sort((a, b) => POCKET_TYPES.indexOf(a.type) - POCKET_TYPES.indexOf(b.type) || a.order - b.order);
  const [pocket, setPocket] = useState(pocketId ?? pockets[0]?.id ?? "");
  const [v, setV] = useState(suggest && suggest > 0 ? centsToInput(suggest) : "");

  const cents = centsOf(v) ?? 0;
  const pocketAcc = s.accById.get(pocket);
  const from = mode === "pegar" ? pocket : mainId;
  const to = mode === "pegar" ? mainId : pocket;
  const available = s.value(from);
  const tooMuch = cents > available;
  const quick: [string, number][] = [
    ...(suggest && suggest > 0 ? [[`Falta ${brl(suggest)}`, suggest] as [string, number]] : []),
    ["R$ 20", 2000], ["R$ 50", 5000], ["R$ 100", 10000],
    ...(available > 0 ? [["Tudo", available] as [string, number]] : []),
  ];

  const go = () => {
    const name = mode === "pegar" ? `Resgate de ${pocketAcc?.name}` : `Guardado em ${pocketAcc?.name}`;
    const ids = s.transfer({ from, to, amount: cents, date: s.today, name });
    toast(`${brl(cents)} ${mode === "pegar" ? `pego de ${pocketAcc?.name}` : `guardado em ${pocketAcc?.name}`}`, () => s.removeIds("txs", ids));
    onClose();
  };

  return (
    <Sheet title={mode === "pegar" ? "Pegar dinheiro" : "Guardar dinheiro"} onClose={onClose}>
      <div className="stack">
        <div className="field">
          <span>{mode === "pegar" ? "De onde" : "Onde guardar"}</span>
          {pockets.length ? (
            <div className="pockets">
              {pockets.map((a) => (
                <button key={a.id} type="button" className={`pocket c-${a.color} ${pocket === a.id ? "on" : ""}`} onClick={() => setPocket(a.id)} aria-pressed={pocket === a.id}>
                  <Icon name={a.icon} size={18} />
                  <span className="n ellipsis">{a.name}</span>
                  <span className="v">{brl(s.value(a.id))}</span>
                </button>
              ))}
            </div>
          ) : <p className="muted small" style={{ margin: 0 }}>Nenhuma caixinha {mode === "pegar" ? "com saldo" : "cadastrada"}. Crie em Ajustes › Contas.</p>}
        </div>

        <MoneyInput value={v} onChange={setV} autoFocus={!suggest} pad />
        <div className="chips">
          {quick.map(([label, value]) => (
            <button key={label} type="button" className={`chip ${cents === value ? "on" : ""}`} onClick={() => setV(centsToInput(value))}>{label}</button>
          ))}
        </div>

        {mains.length > 1 && (
          <label className="field"><span>{mode === "pegar" ? "Vai para" : "Sai de"}</span>
            <AccountSelect accounts={mains} value={mainId} onChange={setMainId} />
          </label>
        )}
        <p className={`small ${tooMuch ? "neg strong" : "muted"}`} style={{ margin: 0 }}>
          {tooMuch ? `Só tem ${brl(available)} em ${s.accById.get(from)?.name}.` : `${s.accById.get(from)?.name} fica com ${brl(available - cents)} · ${s.accById.get(to)?.name} fica com ${brl(s.value(to) + cents)}`}
        </p>
        <button className="btn primary sheet-foot-btn" disabled={!cents || !pocket || !mainId || tooMuch} onClick={go}>
          <Icon name={mode === "pegar" ? "ArrowDownLeft" : "ArrowUpRight"} size={18} />
          {cents ? (mode === "pegar" ? ` Pegar ${brl(cents)} de ${pocketAcc?.name ?? ""}` : ` Guardar ${brl(cents)} em ${pocketAcc?.name ?? ""}`) : mode === "pegar" ? " Pegar" : " Guardar"}
        </button>
      </div>
    </Sheet>
  );
}
