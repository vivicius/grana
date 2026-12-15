// Modo demonstração: tudo fica no localStorage deste navegador. Mesmo contrato do Firestore.
import { applyOps, COLS, type Col, type Op, type Repo, type RepoHandlers, type Row } from "./repo.ts";

const KEY = "grana2:";

export function createLocalRepo(): Repo {
  const mem = new Map<Col, Map<string, Row>>(COLS.map((c) => [c, new Map()]));
  let settings: Record<string, unknown> | null = null;
  let h: RepoHandlers | null = null;

  const load = () => {
    for (const c of COLS) {
      const raw = localStorage.getItem(KEY + c);
      const rows: Row[] = raw ? JSON.parse(raw) : [];
      mem.set(c, new Map(rows.map((r) => [r.id, r])));
    }
    const s = localStorage.getItem(KEY + "settings");
    settings = s ? JSON.parse(s) : null;
  };
  const save = (c: Col) => localStorage.setItem(KEY + c, JSON.stringify([...mem.get(c)!.values()]));
  const emit = (c: Col) => h?.rows(c, [...mem.get(c)!.values()]);

  // outra aba mudou alguma coisa
  const onStorage = (e: StorageEvent) => {
    if (!e.key?.startsWith(KEY)) return;
    load();
    for (const c of COLS) emit(c);
    h?.settings(settings);
  };

  return {
    kind: "local",
    start(handlers) {
      h = handlers;
      load();
      for (const c of COLS) emit(c);
      h.settings(settings);
      h.market(null);
      h.status({ online: true, pending: 0, error: null });
      h.ready();
      addEventListener("storage", onStorage);
      return () => {
        removeEventListener("storage", onStorage);
        h = null;
      };
    },
    write(ops: Op[]) {
      for (const c of applyOps(mem, ops)) {
        save(c);
        emit(c);
      }
      const st = ops.filter((o) => o.op === "settings");
      if (st.length) {
        settings = Object.assign({}, settings, ...st.map((o) => (o as { data: object }).data));
        localStorage.setItem(KEY + "settings", JSON.stringify(settings));
        h?.settings(settings);
      }
    },
  };
}
