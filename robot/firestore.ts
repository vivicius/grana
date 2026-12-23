// Cliente mínimo da API REST do Firestore para o robô.
import { decodeFields, encodeFields, type FsValue } from "./codec.ts";

type FsDoc = { name?: string; fields?: Record<string, FsValue> };

/** Documento -> linha. O app não grava o campo `id` (é o nome do documento), então ele vem do nome. */
export function rowOf(doc: FsDoc): Record<string, unknown> {
  const o = decodeFields(doc.fields ?? {});
  const fromName = doc.name?.split("/").pop();
  return fromName && o.id == null ? { ...o, id: fromName } : o;
}

export class Firestore {
  readonly root: string;
  constructor(private project: string, private token: string) {
    this.root = `projects/${project}/databases/(default)/documents`;
  }
  private async call(method: string, url: string, body?: unknown) {
    const res = await fetch(`https://firestore.googleapis.com/v1/${url}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore ${method}: ${res.status} ${(await res.json().catch(() => ({})))?.error?.status ?? ""}`);
    return res.json();
  }

  async get<T>(path: string): Promise<T | null> {
    const d = await this.call("GET", `${this.root}/${path}`);
    return d ? (rowOf(d) as T) : null;
  }

  /** Todos os documentos de uma coleção, sem os apagados (lápides). */
  async list<T>(path: string): Promise<T[]> {
    return (await this.listAll(path)).filter((o) => !o.del) as T[];
  }

  /** Os ids de uma coleção, mesmo os que só têm subcoleções (users/<uid> não tem campos próprios). */
  async ids(path: string): Promise<string[]> {
    const out: string[] = [];
    let page = "";
    do {
      const d = await this.call("GET", `${this.root}/${path}?pageSize=300&showMissing=true&mask.fieldPaths=__name__${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      for (const doc of (d?.documents ?? []) as FsDoc[]) out.push(doc.name!.split("/").pop()!);
      page = d?.nextPageToken ?? "";
    } while (page);
    return out;
  }

  /** Só os documentos com `field` igual a `value` (lê bem menos que a coleção inteira; as lápides não têm o campo). */
  async where<T>(parent: string, col: string, field: string, value: string): Promise<T[]> {
    const rows = await this.call("POST", `${this.root}/${parent}:runQuery`, {
      structuredQuery: { from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: value } } } },
    });
    return ((rows ?? []) as { document?: FsDoc }[]).filter((r) => r.document).map((r) => rowOf(r.document!)).filter((o) => !o.del) as T[];
  }

  /** Todos, com as lápides ({ del: true }) — para diagnóstico. */
  async listAll(path: string): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = [];
    let page = "";
    do {
      const d = await this.call("GET", `${this.root}/${path}?pageSize=1000${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      for (const doc of (d?.documents ?? []) as FsDoc[]) out.push(rowOf(doc));
      page = d?.nextPageToken ?? "";
    } while (page);
    return out;
  }

  /**
   * Grava documentos inteiros (ou só alguns campos, com `fields`) em lotes de até 450.
   * `stamp` carimba "u" com a hora do servidor, que é o que os aparelhos usam para sincronizar.
   */
  async commit(items: { path: string; data: Record<string, unknown>; fields?: string[]; stamp?: boolean }[]) {
    for (let i = 0; i < items.length; i += 450) {
      const writes = items.slice(i, i + 450).map((it) => ({
        update: { name: `${this.root}/${it.path}`, fields: encodeFields(it.data) },
        ...(it.fields ? { updateMask: { fieldPaths: it.fields } } : {}),
        ...(it.stamp ? { updateTransforms: [{ fieldPath: "u", setToServerValue: "REQUEST_TIME" }] } : {}),
      }));
      await this.call("POST", `projects/${this.project}/databases/(default)/documents:commit`, { writes });
    }
  }
}
