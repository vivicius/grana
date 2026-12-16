// Firestore com cache offline e sincronização por diferença.
//
// Por que "por diferença": o Firestore cobra a leitura de TODOS os documentos de novo quando o app
// reabre depois de 30 min. Com alguns milhares de lançamentos isso estoura a cota grátis.
// Então cada documento guarda `u` (hora do servidor da última mudança). Ao abrir, o app lê tudo do
// cache local (de graça, funciona offline) e só pede ao servidor o que mudou depois do maior `u` que já
// tem. Apagar vira "lápide" ({del: true}) para que os outros aparelhos fiquem sabendo.
import { initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, signOut as fbSignOut, type User,
} from "firebase/auth";
import {
  CACHE_SIZE_UNLIMITED, clearIndexedDbPersistence, collection, doc, getDocFromServer, getDocsFromCache, initializeFirestore, onSnapshot,
  persistentLocalCache, persistentMultipleTabManager, query, serverTimestamp, terminate, Timestamp, waitForPendingWrites, where, writeBatch,
  type Firestore,
} from "firebase/firestore";
import { firebaseConfig } from "./firebase-config.ts";
import { applyOps, clean, COLS, type Col, type Op, type Repo, type RepoHandlers, type Row } from "./repo.ts";

let app: FirebaseApp | null = null;
let db: Firestore | null = null;

export function firebase() {
  if (!app) {
    app = initializeApp(firebaseConfig);
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_SIZE_UNLIMITED }),
      ignoreUndefinedProperties: true,
    });
  }
  return { app, db: db!, auth: getAuth(app) };
}

export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(firebase().auth, cb);

export async function signIn() {
  const { auth } = firebase();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "auth/popup-blocked") await signInWithRedirect(auth, provider);
    else if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") throw e;
  }
}

export const signOut = () => fbSignOut(firebase().auth);

/**
 * Sair de verdade: espera o que falta subir para a nuvem, sai da conta e apaga a cópia local
 * (o cache offline tem todos os lançamentos). Assim nada fica num computador emprestado.
 */
export async function signOutAndForget(after?: () => void): Promise<void> {
  const { db, auth } = firebase();
  const synced = await Promise.race([
    waitForPendingWrites(db).then(() => true),
    new Promise<boolean>((r) => setTimeout(() => r(false), 8000)),
  ]);
  if (!synced) throw new Error("Ainda tem lançamento esperando internet para subir. Conecte e tente de novo.");
  await fbSignOut(auth);
  await terminate(db);
  await clearIndexedDbPersistence(db).catch(() => {}); // outra aba aberta impede; ela já está deslogada
  for (const k of Object.keys(localStorage)) if (k.startsWith("grana2:") && k !== "grana2:theme") localStorage.removeItem(k);
  for (const k of Object.keys(localStorage)) if (k.startsWith("grana:")) localStorage.removeItem(k);
  if (after) after();
  else location.reload();
}

/** O servidor já tem os dados iniciais? (só pergunta online, para nunca semear por cima do que existe) */
export async function serverSettings(uid: string): Promise<Record<string, unknown> | null> {
  const snap = await getDocFromServer(doc(firebase().db, "users", uid, "meta", "settings"));
  return snap.exists() ? snap.data() : null;
}

export function createFirestoreRepo(uid: string): Repo {
  const { db } = firebase();
  const mem = new Map<Col, Map<string, Row>>(COLS.map((c) => [c, new Map()]));
  const pending = new Set<string>(); // "col/id" esperando confirmação do servidor
  const fromCache = new Map<string, boolean>();
  let error: string | null = null;
  let h: RepoHandlers | null = null;

  const colRef = (c: Col) => collection(db, "users", uid, c);
  const settingsRef = doc(db, "users", uid, "meta", "settings");
  const marketRef = doc(db, "users", uid, "meta", "market");

  const status = () =>
    h?.status({
      online: navigator.onLine && ![...fromCache.values()].some(Boolean),
      pending: pending.size,
      error,
    });
  const emit = (c: Col) => h?.rows(c, [...mem.get(c)!.values()]);

  const toRow = (id: string, data: Record<string, unknown>): Row => {
    const { u, del: _del, ...rest } = data;
    // notificação do celular chega sem "createdAt": vale a hora em que o servidor recebeu
    if (rest.type === "notificacao" && rest.createdAt == null && u instanceof Timestamp) rest.createdAt = u.toMillis();
    return { ...rest, id };
  };

  async function listen(c: Col, unsubs: (() => void)[]) {
    const m = mem.get(c)!;
    let cursor: Timestamp | null = null;
    try {
      const cached = await getDocsFromCache(colRef(c));
      for (const d of cached.docs) {
        const data = d.data({ serverTimestamps: "estimate" });
        const u = d.data().u;
        if (u instanceof Timestamp && (!cursor || u.toMillis() > cursor.toMillis())) cursor = u;
        if (d.metadata.hasPendingWrites) pending.add(`${c}/${d.id}`);
        if (data.del) m.delete(d.id);
        else m.set(d.id, toRow(d.id, data));
      }
    } catch { /* cache indisponível: lê tudo do servidor */ }
    emit(c);
    const q = cursor ? query(colRef(c), where("u", ">", cursor)) : query(colRef(c));
    unsubs.push(onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
      fromCache.set(c, snap.metadata.fromCache);
      let changed = false;
      for (const d of snap.docs) {
        const key = `${c}/${d.id}`;
        if (d.metadata.hasPendingWrites) continue; // a versão local já está na tela
        if (pending.delete(key)) changed = true;
        const data = d.data();
        if (data.del) changed = m.delete(d.id) || changed;
        else {
          m.set(d.id, toRow(d.id, data));
          changed = true;
        }
      }
      if (changed) emit(c);
      status();
    }, (e) => {
      error = e.code === "permission-denied" ? "Essa conta não tem acesso aos dados." : e.message;
      status();
    }));
  }

  return {
    kind: "firebase",
    start(handlers) {
      h = handlers;
      const unsubs: (() => void)[] = [];
      let stopped = false;
      Promise.all(COLS.map((c) => listen(c, unsubs))).then(() => {
        if (stopped) unsubs.forEach((u) => u());
        else h?.ready();
      });
      unsubs.push(onSnapshot(settingsRef, (s) => h?.settings(s.exists() ? s.data() : null), () => {}));
      unsubs.push(onSnapshot(marketRef, (s) => h?.market(s.exists() ? s.data() : null), () => {}));
      const net = () => status();
      addEventListener("online", net);
      addEventListener("offline", net);
      status();
      return () => {
        stopped = true;
        removeEventListener("online", net);
        removeEventListener("offline", net);
        unsubs.forEach((u) => u());
        h = null;
      };
    },
    write(ops: Op[]) {
      for (const c of applyOps(mem, ops)) emit(c);
      // (ajustes: o ouvinte do documento já devolve a versão local na hora)
      // lote de no máximo 450 operações (o limite do Firestore é 500)
      for (let i = 0; i < ops.length; i += 450) {
        const batch = writeBatch(db);
        const keys: string[] = [];
        for (const o of ops.slice(i, i + 450)) {
          const u = serverTimestamp();
          if (o.op === "settings") {
            batch.set(settingsRef, clean(o.data), { merge: true });
            continue;
          }
          const ref = doc(db, "users", uid, o.col, o.op === "set" ? o.row.id : o.id);
          keys.push(`${o.col}/${ref.id}`);
          if (o.op === "set") {
            const { id: _id, ...data } = o.row;
            batch.set(ref, { ...clean(data), u });
          } else if (o.op === "patch") batch.set(ref, { ...clean(o.data), u }, { merge: true });
          else batch.set(ref, { del: true, u });
        }
        keys.forEach((k) => pending.add(k));
        status();
        batch.commit().then(() => {
          keys.forEach((k) => pending.delete(k));
          error = null;
          status();
        }, (e) => {
          error = (e as { code?: string }).code === "permission-denied" ? "O servidor recusou a gravação (sem permissão)." : String(e);
          keys.forEach((k) => pending.delete(k));
          status();
        });
      }
    },
  };
}
