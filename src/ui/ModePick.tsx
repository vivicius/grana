// Caseiro ou avançado: duas opções grandes, com o que muda em cada uma.
import { useStore } from "../data/store.tsx";
import { Icon } from "./icons.tsx";
import { pickKeys } from "./kit.tsx";

const MODES = [
  ["caseiro", "House", "Caseiro", "O essencial do dia a dia: saldo, gastos, cartão e investimentos num resumo simples."],
  ["avancado", "ChartLineUp", "Avançado", "Tudo do caseiro, mais o dinheiro separado por banco e uma tabela com cada compra de cripto, ação e fundo."],
] as const;

export function ModePick() {
  const s = useStore();
  const cur = s.settings.mode ?? "caseiro";
  return (
    <div className="mode-pick" role="radiogroup" aria-label="Jeito de usar" onKeyDown={pickKeys}>
      {MODES.map(([k, icon, name, text]) => (
        <button key={k} type="button" role="radio" aria-checked={cur === k} tabIndex={cur === k ? 0 : -1} className={cur === k ? "on" : ""} onClick={() => s.setSettings({ mode: k })}>
          <Icon name={icon} size={24} /><span><b>{name}</b><small>{text}</small></span>{cur === k && <Icon name="CheckCircle" size={22} />}
        </button>
      ))}
    </div>
  );
}
