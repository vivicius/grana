// Tudo de categoria que aparece em mais de uma tela: o editor e os seletores com "Nova categoria".
import { useState } from "react";
import { createPortal } from "react-dom";
import { newId, useStore } from "../data/store.tsx";
import type { Category } from "../domain/types.ts";
import { COLOR_CHOICES, Icon, ICON_CHOICES } from "./icons.tsx";
import { CategoryPicker, CategorySelect, centsOf, centsToInput, MoneyInput, pickKeys, Seg, Sheet } from "./kit.tsx";

export function Picker({ icon, color, onIcon, onColor }: { icon: string; color: string; onIcon: (v: string) => void; onColor: (v: string) => void }) {
  return (
    <>
      <div className="field"><span>Cor</span>
        <div className="chips" role="radiogroup" onKeyDown={pickKeys}>{COLOR_CHOICES.map((c) => <button key={c} type="button" role="radio" aria-checked={color === c} tabIndex={color === c ? 0 : -1} aria-label={c} className={`chip c-${c} ${color === c ? "on" : ""}`} style={{ width: 34, height: 34, padding: 0, background: "var(--block)", outline: color === c ? "3px solid var(--ink)" : undefined }} onClick={() => onColor(c)} />)}</div>
      </div>
      <div className="field"><span>Ícone</span>
        <div className="chips" role="radiogroup" onKeyDown={pickKeys}>{ICON_CHOICES.map((i) => <button key={i} type="button" role="radio" aria-checked={icon === i} tabIndex={icon === i ? 0 : -1} aria-label={i} className={`chip c-${color} ${icon === i ? "on" : ""}`} style={{ padding: 7 }} onClick={() => onIcon(i)}><Icon name={i} size={18} /></button>)}</div>
      </div>
    </>
  );
}

export function CategorySheet({ cat, kind = "despesa", onClose, onSaved }: { cat: Category | null; kind?: Category["kind"]; onClose: () => void; onSaved?: (id: string) => void }) {
  const s = useStore();
  const [c, setC] = useState<Category>(cat ?? { id: newId(), name: "", icon: "DotsThreeCircle", color: "cinza", kind, limit: null, order: s.categories.length });
  const [limit, setLimit] = useState(centsToInput(c.limit));
  const [confirm, setConfirm] = useState(false);
  const usedBy = cat ? s.txs.filter((t) => t.categoryId === cat.id).length : 0;
  const up = (p: Partial<Category>) => setC((x) => ({ ...x, ...p }));
  const name = c.name.trim();
  const twin = s.categories.find((x) => x.id !== c.id && x.kind === c.kind && x.name.trim().toLowerCase() === name.toLowerCase());
  return createPortal(
    <Sheet title={cat ? cat.name : "Nova categoria"} onClose={onClose}>
      <div className="stack">
        <label className="field"><span>Nome</span><input className="input" autoFocus={!cat} value={c.name} onChange={(e) => up({ name: e.target.value })} /></label>
        {twin && <p className="muted small" style={{ margin: 0 }}>Já existe “{twin.name}”.</p>}
        <Seg<Category["kind"]> value={c.kind} onChange={(kind) => up({ kind })} options={[["despesa", "Gasto"], ["receita", "Entrada"]]} />
        {c.kind === "despesa" && <div className="field"><span>Limite por mês (opcional)</span><MoneyInput value={limit} onChange={setLimit} label="Limite" /></div>}
        <Picker icon={c.icon} color={c.color} onIcon={(icon) => up({ icon })} onColor={(color) => up({ color })} />
        <div className="row">
          {cat && <button className="btn danger" onClick={() => {
            if (usedBy && !confirm) { setConfirm(true); return; }
            s.remove("categories", cat.id);
            onClose();
          }}><Icon name="Trash" size={17} />{confirm ? ` Apagar mesmo (${usedBy} ficam sem categoria)` : ""}</button>}
          <button className="btn primary grow" disabled={!name || !!twin} onClick={() => {
            s.upsert("categories", { ...c, name, limit: c.kind === "despesa" ? centsOf(limit) : null });
            onSaved?.(c.id);
            onClose();
          }}>Salvar</button>
        </div>
      </div>
    </Sheet>,
    document.body,
  );
}

/** Chips de categoria + "Nova", que cria e já escolhe. */
export function CategoryChips({ value, onChange, kind }: { value: string | null; onChange: (id: string | null) => void; kind: Category["kind"] }) {
  const s = useStore();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <div className="chips" role="radiogroup" aria-label="Categoria" onKeyDown={pickKeys}>
        <CategoryPicker categories={s.categories} value={value} onChange={onChange} kind={kind} />
        <button type="button" className="chip" onClick={() => setCreating(true)}><Icon name="Plus" size={16} /> Nova</button>
      </div>
      {creating && <CategorySheet cat={null} kind={kind} onClose={() => setCreating(false)} onSaved={onChange} />}
    </>
  );
}

const NEW = "__nova__";
/** Lista de categorias com "+ Nova categoria…" no fim, que cria e já escolhe. */
export function CategoryDropdown({ value, onChange, kind, empty }: { value: string | null; onChange: (id: string | null) => void; kind?: Category["kind"]; empty?: string }) {
  const s = useStore();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <CategorySelect categories={s.categories} value={value} kind={kind} empty={empty} extra={[[NEW, "+ Nova categoria…"]]}
        onChange={(id) => id === NEW ? setCreating(true) : onChange(id)} />
      {creating && <CategorySheet cat={null} kind={kind ?? "despesa"} onClose={() => setCreating(false)} onSaved={onChange} />}
    </>
  );
}
