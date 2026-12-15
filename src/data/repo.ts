// Contrato entre o app e onde os dados moram (Firestore ou só este navegador).

export const COLS = ["accounts", "txs", "categories", "bills", "billInstances", "rules", "shortcuts", "inbox"] as const;
export type Col = (typeof COLS)[number];
export type Row = { id: string } & Record<string, unknown>;

export type Op =
  | { op: "set"; col: Col; row: Row } // cria ou substitui o documento inteiro
  | { op: "patch"; col: Col; id: string; data: Record<string, unknown> } // muda só alguns campos
  | { op: "del"; col: Col; id: string }
  | { op: "settings"; data: Record<string, unknown> };

export interface SyncState {
  online: boolean;
  pending: number; // alterações feitas aqui que o servidor ainda não confirmou
  error: string | null;
}

export interface RepoHandlers {
  rows(col: Col, rows: Row[]): void;
  settings(data: Record<string, unknown> | null): void;
  market(data: Record<string, unknown> | null): void;
  status(s: SyncState): void;
  ready(): void;
}

export interface Repo {
  kind: "firebase" | "local";
  /** Começa a ouvir os dados. Devolve a função que para tudo. */
  start(h: RepoHandlers): () => void;
  /** Aplica na hora (a tela já mostra) e sincroniza em segundo plano, mesmo offline. */
  write(ops: Op[]): void;
}

/** Aplica operações num espelho em memória. Usado pelos dois repositórios. */
export function applyOps(mem: Map<Col, Map<string, Row>>, ops: Op[]): Set<Col> {
  const touched = new Set<Col>();
  for (const o of ops) {
    if (o.op === "settings") continue;
    const m = mem.get(o.col)!;
    touched.add(o.col);
    if (o.op === "set") m.set(o.row.id, clean(o.row));
    else if (o.op === "patch") {
      const prev = m.get(o.id);
      if (prev) m.set(o.id, clean({ ...prev, ...o.data, id: o.id }));
    } else m.delete(o.id);
  }
  return touched;
}

/** Tira campos undefined (o Firestore não aceita e o localStorage perderia). */
export function clean<T extends Record<string, unknown>>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as T;
}
