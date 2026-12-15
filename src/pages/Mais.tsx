import { NAV } from "../ui/Shell.tsx";
import { Icon } from "../ui/icons.tsx";

const COLORS: Record<string, string> = {
  contas: "salmao", investimentos: "menta", mercado: "laranja", planejamento: "azul", importar: "lilas", aprender: "amarelo", ajustes: "areia",
};

export default function Mais() {
  return (
    <div className="menu-grid">
      {NAV.filter(([k]) => COLORS[k]).map(([k, icon, label]) => (
        <a key={k} href={`#/${k}`} className={`c-${COLORS[k]}`}><Icon name={icon} size={26} />{label}</a>
      ))}
    </div>
  );
}
