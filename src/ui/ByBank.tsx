// Quanto tem em cada banco: na conta, guardado/investido e devendo no cartão.
import { useStore } from "../data/store.tsx";
import { byBank } from "../domain/banks.ts";
import { brl } from "../domain/money.ts";
import type { Account } from "../domain/types.ts";
import { AccDot } from "./kit.tsx";

export function ByBank({ onPick }: { onPick?: (a: Account) => void }) {
  const s = useStore();
  const groups = byBank(s.accounts, s.value);
  return (
    <div className="banks">
      {groups.map((g) => (
        <div key={g.key} className="bank">
          <div className={`bank-head c-${g.color}`}><b>{g.name}</b><b>{brl(g.money + g.invested)}</b></div>
          <ul className="list">
            {g.accounts.map((a) => {
              const row = <><AccDot acc={a} size={26} /><span className="name"><b>{a.name}</b></span><span className={`amt ${a.type === "cartao" && s.value(a.id) < 0 ? "neg" : ""}`}>{brl(s.value(a.id))}</span></>;
              return <li key={a.id}>{onPick ? <button className="item" onClick={() => onPick(a)}>{row}</button> : <div className="item">{row}</div>}</li>;
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
