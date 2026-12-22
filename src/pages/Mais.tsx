import { useState } from "react";
import { useStore } from "../data/store.tsx";
import { dayBalance, dayLimitOf } from "../domain/daylimit.ts";
import { brl } from "../domain/money.ts";
import { DayLimitSheet } from "../ui/DayLimit.tsx";
import { NAV } from "../ui/Shell.tsx";
import { Icon } from "../ui/icons.tsx";

const COLORS: Record<string, string> = {
  contas: "salmao", investimentos: "menta", mercado: "laranja", planejamento: "azul", importar: "lilas", aprender: "amarelo", ajustes: "areia",
};

export default function Mais() {
  const s = useStore();
  const [limit, setLimit] = useState(false);
  const today = dayLimitOf(s.settings.dayLimits, s.today);
  return (
    <div className="menu-grid">
      <button className="c-menta menu-wide" onClick={() => setLimit(true)}>
        <Icon name="Target" size={26} />
        {today ? <span>Limite de hoje<small>{brl(dayBalance(s.txs, s.today, today.from, s.categories).spent)} de {brl(today.cents)} · mudar</small></span> : <span>Definir limite para o dia<small>quanto posso gastar hoje (ou outro dia)</small></span>}
      </button>
      {limit && <DayLimitSheet onClose={() => setLimit(false)} />}
      {NAV.filter(([k]) => COLORS[k]).map(([k, icon, label]) => (
        <a key={k} href={`#/${k}`} className={`c-${COLORS[k]}`}><Icon name={icon} size={26} />{label}</a>
      ))}
    </div>
  );
}
