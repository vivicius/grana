// Backup e arquivo inicial: o mesmo formato. Importar só acrescenta ou atualiza (ids fixos), nunca apaga.
import type { Settings } from "../domain/types.ts";
import { type Col, COLS, type Row } from "./repo.ts";

export const BACKUP_FORMAT = "grana-backup-1";
const RESTORABLE = COLS.filter((c) => c !== "inbox");
const ID = /^[A-Za-z0-9_\-.]{1,200}$/;

export interface ParsedBackup {
  rows: Partial<Record<Col, Row[]>>;
  settings: Partial<Settings>;
  counts: Partial<Record<Col, number>>;
  total: number;
}

export function parseBackup(text: string): ParsedBackup {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error("O arquivo não é um JSON válido."); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Formato desconhecido.");
  const o = data as Record<string, unknown>;
  const rows: ParsedBackup["rows"] = {};
  const counts: ParsedBackup["counts"] = {};
  let total = 0;
  for (const col of RESTORABLE) {
    const list = o[col];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new Error(`"${col}" deveria ser uma lista.`);
    const ok: Row[] = [];
    for (const item of list) {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Item inválido em "${col}".`);
      const { u: _u, del, ...row } = item as Record<string, unknown>;
      if (del) continue; // apagado: não volta
      if (typeof row.id !== "string" || !ID.test(row.id)) throw new Error(`Id inválido em "${col}": ${String(row.id).slice(0, 40)}`);
      ok.push(row as Row);
    }
    if (ok.length) { rows[col] = ok; counts[col] = ok.length; total += ok.length; }
  }
  if (!total) throw new Error("Não achei nada para importar nesse arquivo.");
  const s = (o.settings ?? {}) as Partial<Settings>;
  const settings: Partial<Settings> = {};
  if (s.theme === "auto" || s.theme === "light" || s.theme === "dark") settings.theme = s.theme;
  if (s.notify && typeof s.notify === "object") settings.notify = s.notify;
  return { rows, settings, counts, total };
}

export const COL_LABEL: Record<Col, string> = {
  accounts: "contas", txs: "lançamentos", categories: "categorias", bills: "contas fixas",
  billInstances: "contas do mês", rules: "regras", shortcuts: "atalhos", inbox: "caixa de entrada",
};
