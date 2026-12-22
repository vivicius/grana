// Peças da interface usadas em todas as telas.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { monthLabel, shiftMonth } from "../domain/dates.ts";
import { brl, evalMoney } from "../domain/money.ts";
import type { Account, Category } from "../domain/types.ts";
import type { SyncState } from "../data/repo.ts";
import { Icon } from "./icons.tsx";

export function Money({ cents, sign = false, className = "" }: { cents: number; sign?: boolean; className?: string }) {
  const txt = brl(Math.abs(cents));
  const pre = cents < 0 ? "−" : sign && cents > 0 ? "+" : "";
  return <span className={`money ${className}`}>{pre}{txt}</span>;
}

/** Valor com cor: entrada verde com "+", saída normal com "−". */
export function Amount({ cents, className = "" }: { cents: number; className?: string }) {
  return <Money cents={cents} sign className={`${cents > 0 ? "pos" : ""} ${className}`} />;
}

export function Sheet({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label="Fechar"><Icon name="X" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Campo de dinheiro grande. Guarda o texto; o valor sai em centavos (ou null). Aceita conta: 15,99+2, 3×4,50. */
export function MoneyInput({ value, onChange, autoFocus, label = "Valor" }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; label?: string }) {
  const [focus, setFocus] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const isCalc = /\d\s*[+\-*/x×÷]/.test(value);
  const result = isCalc ? evalMoney(value) : null;
  const put = (op: string) => {
    const v = value.replace(/[+\-*/x×÷]\s*$/, "") + op;
    onChange(v);
    requestAnimationFrame(() => { const el = ref.current; if (el) { el.focus(); el.setSelectionRange(v.length, v.length); } });
  };
  const finish = () => { if (isCalc && result != null && result > 0) onChange(centsToInput(result)); };
  return (
    <div className="money-wrap">
      <label className="money-input">
        <span>R$</span>
        <input
          ref={ref} inputMode="decimal" placeholder="0,00" aria-label={label} value={value} autoFocus={autoFocus}
          onFocus={() => setFocus(true)} onBlur={() => { setFocus(false); finish(); }}
          onChange={(e) => onChange(e.target.value.replace(/[^\d,.+\-*/x×÷]/g, "").replace(/x/g, "×"))}
        />
      </label>
      {isCalc && <div className="calc-result" aria-live="polite">{result != null ? `= ${brl(result)}` : "conta incompleta"}</div>}
      {focus && (
        <div className="calc-keys" role="group" aria-label="Fazer conta">
          {([["+", "+"], ["−", "-"], ["×", "×"], ["÷", "/"]] as const).map(([l, op]) => (
            <button key={l} type="button" className="chip" aria-label={{ "+": "mais", "−": "menos", "×": "vezes", "÷": "dividido" }[l]}
              onPointerDown={(e) => e.preventDefault()} onClick={() => put(op)}>{l}</button>
          ))}
          {isCalc && result != null && result > 0 && <button type="button" className="chip on" onPointerDown={(e) => e.preventDefault()} onClick={finish}>= {brl(result)}</button>}
        </div>
      )}
    </div>
  );
}
export const centsOf = (s: string) => {
  const v = evalMoney(s);
  return v && v > 0 ? v : null;
};
export const centsToInput = (c: number | null | undefined) => (c ? (Math.abs(c) / 100).toFixed(2).replace(".", ",") : "");

export function Seg<T extends string>({ value, options, onChange, className }: { value: T; options: [T, string][]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`seg ${className ?? ""}`} role="radiogroup">
      {options.map(([v, l]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function CatDot({ cat, size = 30 }: { cat?: Category | null; size?: number }) {
  return (
    <span className={`cat-dot c-${cat?.color ?? "cinza"} ${size > 34 ? "lg" : ""}`} style={{ width: size, height: size }}>
      <Icon name={cat?.icon ?? "DotsThreeCircle"} size={Math.round(size * 0.55)} />
    </span>
  );
}

export function AccDot({ acc, size = 30 }: { acc?: Account | null; size?: number }) {
  return (
    <span className={`cat-dot c-${acc?.color ?? "cinza"}`} style={{ width: size, height: size }}>
      <Icon name={acc?.icon ?? "Wallet"} size={Math.round(size * 0.55)} />
    </span>
  );
}

/** Escolha de categoria em botões (rápido no celular). */
export function CategoryPicker({ categories, value, onChange, kind }: { categories: Category[]; value: string | null; onChange: (id: string | null) => void; kind?: Category["kind"] }) {
  const list = kind ? categories.filter((c) => c.kind === kind) : categories;
  return (
    <>
      {list.map((c) => (
        <button key={c.id} type="button" className={`chip c-${c.color} ${value === c.id ? "on" : ""}`} onClick={() => onChange(value === c.id ? null : c.id)}>
          <Icon name={c.icon} size={16} /> {c.name}
        </button>
      ))}
    </>
  );
}

export function CategorySelect({ categories, value, onChange, kind, empty = "Sem categoria", extra = [] }: { categories: Category[]; value: string | null; onChange: (id: string | null) => void; kind?: Category["kind"]; empty?: string; extra?: [string, string][] }) {
  const list = kind ? categories.filter((c) => c.kind === kind) : categories;
  return (
    <select className="select" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{empty}</option>
      {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      {extra.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </select>
  );
}

export function AccountSelect({ accounts, value, onChange, filter }: { accounts: Account[]; value: string; onChange: (id: string) => void; filter?: (a: Account) => boolean }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {accounts.filter((a) => !a.archived && (!filter || filter(a))).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
}

export function MonthNav({ month, onChange, label }: { month: string; onChange: (m: string) => void; label?: string }) {
  return (
    <div className="row" style={{ gap: 6 }}>
      <button className="icon-btn sm" onClick={() => onChange(shiftMonth(month, -1))} aria-label="Mês anterior"><Icon name="CaretLeft" size={16} /></button>
      <b style={{ minWidth: 150, textAlign: "center" }}>{label ?? monthLabel(month)}</b>
      <button className="icon-btn sm" onClick={() => onChange(shiftMonth(month, 1))} aria-label="Próximo mês"><Icon name="CaretRight" size={16} /></button>
    </div>
  );
}

export function Bar({ value, max, state, color, mark }: { value: number; max: number; state?: string; color?: string; mark?: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={`bar ${state ?? ""} ${color ? `c-${color}` : ""}`} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${pct}%`, borderRightWidth: pct === 0 || pct === 100 ? 0 : undefined }} />
      {mark != null && max > 0 && <i className="mark" style={{ left: `${Math.min(100, (mark / max) * 100)}%` }} />}
    </div>
  );
}

export function Empty({ icon = "Tray", children }: { icon?: string; children: ReactNode }) {
  return <div className="empty"><Icon name={icon} size={30} /><div>{children}</div></div>;
}

export function SyncBadge({ sync, mode }: { sync: SyncState; mode: "firebase" | "local" }) {
  if (mode === "local") return <span className="sync off" title="Os dados estão só neste navegador"><Icon name="CloudSlash" size={15} /> Só aqui</span>;
  if (sync.error) return <span className="sync err" title={sync.error}><Icon name="Warning" size={15} /> Erro</span>;
  if (!sync.online) return <span className="sync off" title="Sem internet: o que você lançar fica guardado e sobe sozinho depois"><Icon name="CloudSlash" size={15} /> Offline{sync.pending ? ` · ${sync.pending}` : ""}</span>;
  if (sync.pending) return <span className="sync wait"><Icon name="CloudArrowUp" size={15} /> Enviando {sync.pending}</span>;
  return <span className="sync ok" title="Tudo salvo e em dia"><Icon name="CloudCheck" size={15} /> Em dia</span>;
}

// ---------- aviso com "desfazer" ----------
interface ToastMsg { text: string; undo?: () => void; id: number }
const ToastCtx = createContext<(text: string, undo?: () => void) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const show = useCallback((text: string, undo?: () => void) => {
    clearTimeout(timer.current);
    setMsg({ text, undo, id: Date.now() });
    timer.current = setTimeout(() => setMsg(null), undo ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && (
        <div className="toast" role="status" key={msg.id}>
          <span>{msg.text}</span>
          {msg.undo && <button onClick={() => { msg.undo!(); setMsg(null); }}>Desfazer</button>}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
