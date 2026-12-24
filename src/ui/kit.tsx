// Peças da interface usadas em todas as telas.
import { createContext, type KeyboardEvent as ReactKeyboardEvent, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { monthLabel, shiftMonth } from "../domain/dates.ts";
import { isAsset } from "../domain/assets.ts";
import { accountLabel } from "../domain/banks.ts";
import { brl, evalMoney } from "../domain/money.ts";
import { type PadKey, pressKey } from "../domain/pad.ts";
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

const FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]), select, textarea";

export function Sheet({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  // no computador: abre já no primeiro campo, com o conteúdo selecionado, e ao fechar volta para onde estava
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const el = box.current!;
    if (!isTouch) {
      if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>(FIELD) ?? el.querySelector<HTMLElement>("button.btn.primary"))?.focus();
      const a = document.activeElement;
      if (a instanceof HTMLInputElement && el.contains(a) && a.value) a.select();
    }
    return () => { if (!isTouch && from?.isConnected) from.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = box.current!;
      const sheets = document.querySelectorAll(".sheet");
      if (sheets[sheets.length - 1] !== el) return; // só a janela de cima responde
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab") return;
      // o Tab dá a volta dentro da janela, sem ir parar na página de trás
      const all = [...el.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")].filter((x) => x.tabIndex >= 0 && !(x as HTMLButtonElement).disabled && x.offsetParent !== null);
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (!all.length || (e.shiftKey ? at > 0 : at >= 0 && at < all.length - 1)) return;
      e.preventDefault();
      all[e.shiftKey ? all.length - 1 : 0].focus();
    };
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
      <div ref={box} className={`sheet ${wide ? "wide" : ""}`} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)"><Icon name="X" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Celular ou tablet. Notebook com tela de toque também responde "coarse", mas tem teclado: Windows e ChromeOS contam como computador. */
export const isTouch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches && !/Windows|CrOS/.test(navigator.userAgent);

const PAD: [PadKey, string, string][] = [
  ["7", "7", ""], ["8", "8", ""], ["9", "9", ""], ["/", "÷", "dividido"], ["apaga", "⌫", "apagar"],
  ["4", "4", ""], ["5", "5", ""], ["6", "6", ""], ["×", "×", "vezes"], ["limpa", "C", "limpar tudo"],
  ["1", "1", ""], ["2", "2", ""], ["3", "3", ""], ["-", "−", "menos"],
  ["0", "0", ""], [",", ",", "vírgula"], ["+", "+", "mais"],
];

/**
 * Campo de dinheiro grande. Guarda o texto; o valor sai em centavos (ou null). Aceita conta: 15,99+2, 3×4,50.
 * No celular, `pad` = teclado de números sempre aberto; sem ele, o teclado abre ao tocar no campo (no lugar do teclado
 * do sistema, que não tem + − × ÷); no computador ele nunca aparece: é só digitar a conta no teclado de verdade.
 */
export function MoneyInput({ value, onChange, autoFocus, label = "Valor", pad = false }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; label?: string; pad?: boolean }) {
  const [open, setOpen] = useState(pad);
  const ref = useRef<HTMLInputElement>(null);
  const used = useRef(false); // já esteve no campo: respeita onde está o cursor
  const isCalc = /\d\s*[+\-*/x×÷]/.test(value);
  const result = isCalc ? evalMoney(value) : null;
  const put = (key: PadKey) => {
    const el = ref.current!;
    const r = pressKey(value, key, used.current ? el.selectionStart ?? value.length : value.length, used.current ? el.selectionEnd ?? value.length : value.length);
    used.current = true;
    flushSync(() => onChange(r.value)); // na hora: quem toca rápido não pode achar o cursor no lugar velho
    el.focus({ preventScroll: true });
    el.setSelectionRange(r.at, r.at);
  };
  const finish = () => { if (isCalc && result != null && result > 0) onChange(centsToInput(result)); };
  // recolhe só quando outro campo é usado (se recolhesse ao tocar num botão, o botão fugia do dedo)
  useEffect(() => {
    if (pad || !open) return;
    const on = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      if (t !== ref.current && t.matches?.("input:not([type=checkbox]), select, textarea")) setOpen(false);
    };
    addEventListener("focusin", on);
    return () => removeEventListener("focusin", on);
  }, [pad, open]);
  return (
    <div className="money-wrap">
      <label className="money-input">
        <span>R$</span>
        <input
          ref={ref} inputMode={isTouch ? "none" : "decimal"} placeholder="0,00" aria-label={label} value={value} autoFocus={autoFocus} autoComplete="off"
          onFocus={() => { used.current = true; setOpen(true); }} onBlur={finish}
          onChange={(e) => onChange(e.target.value.replace(/[^\d,.+\-*/x×÷]/g, "").replace(/x|\*/g, "×"))}
        />
        {isCalc && <b className="calc-result" aria-live="polite">{result != null ? `= ${brl(result).replace("R$", "").trim()}` : "…"}</b>}
      </label>
      {open && isTouch && (
        // fora do Tab: quem usa teclado digita direto e o Tab já vai para o próximo campo
        <div className="pad" role="group" aria-label="Teclado de números" onPointerDown={(e) => e.preventDefault()}>
          {PAD.map(([k, l, name]) => (
            <button key={k} type="button" tabIndex={-1} className={"0123456789,".includes(k) ? "" : `op ${k === "apaga" || k === "limpa" ? "del" : ""}`} data-k={k} aria-label={name || undefined} onClick={() => put(k)}>{l}</button>
          ))}
          <button type="button" tabIndex={-1} className="op eq" data-k="=" aria-label="igual" disabled={!isCalc || result == null} onClick={finish}>=</button>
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

/** Grupo de botões em que se escolhe um: o Tab para uma vez só e as setas trocam a escolha (como nos programas do computador). */
export function pickKeys(e: ReactKeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  const i = btns.indexOf(document.activeElement as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  const next = btns[(i + step + btns.length) % btns.length];
  next.focus();
  if (next.getAttribute("aria-checked") !== "true") next.click();
}

export function Seg<T extends string>({ value, options, onChange, className }: { value: T; options: [T, string][]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`seg ${className ?? ""}`} role="radiogroup" onKeyDown={pickKeys}>
      {options.map(([v, l], i) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={value === v || (i === 0 && !options.some(([o]) => o === value)) ? 0 : -1} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>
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
      {list.map((c, i) => (
        <button key={c.id} type="button" role="radio" aria-checked={value === c.id} tabIndex={value === c.id || (i === 0 && !list.some((x) => x.id === value)) ? 0 : -1}
          className={`chip c-${c.color} ${value === c.id ? "on" : ""}`} onClick={() => onChange(value === c.id ? null : c.id)}>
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

/** Contas para receber ou pagar. Cripto, ação e fundo ficam de fora: neles se compra e se vende (Investimentos). */
export function AccountSelect({ accounts, value, onChange, filter }: { accounts: Account[]; value: string; onChange: (id: string) => void; filter?: (a: Account) => boolean }) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {accounts.filter((a) => a.id === value || (!a.archived && !isAsset(a) && (!filter || filter(a)))).map((a) => <option key={a.id} value={a.id}>{accountLabel(a)}</option>)}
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
