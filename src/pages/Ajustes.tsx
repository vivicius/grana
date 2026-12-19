import { useEffect, useRef, useState } from "react";
import { BACKUP_FORMAT, COL_LABEL, type ParsedBackup, parseBackup } from "../data/backup.ts";
import type { Col } from "../data/repo.ts";
import { newId, useStore } from "../data/store.tsx";
import { brl } from "../domain/money.ts";
import { importedInMonth, importedMonths } from "../domain/cleanup.ts";
import { monthLabel } from "../domain/dates.ts";
import type { Account, AccountType, Category, Rule, Shortcut } from "../domain/types.ts";
import { Icon } from "../ui/icons.tsx";
import { CategoryDropdown, CategorySheet, Picker } from "../ui/categories.tsx";
import { AccDot, AccountSelect, CatDot, CategorySelect, centsOf, centsToInput, MoneyInput, Seg, Sheet, useToast } from "../ui/kit.tsx";
import { useUi } from "../ui/Shell.tsx";
import { firebaseConfig } from "../data/firebase-config.ts";

type Tab = "contas" | "categorias" | "atalhos" | "regras" | "geral";
const TABS: [Tab, string][] = [["contas", "Contas"], ["categorias", "Categorias"], ["atalhos", "Atalhos"], ["regras", "Regras"], ["geral", "Geral"]];
const TYPE_LABEL: Record<AccountType, string> = {
  conta: "Conta corrente", carteira: "Dinheiro vivo", cartao: "Cartão de crédito", caixinha: "Caixinha", tesouro: "Tesouro Direto", acao: "Ação / BDR", cripto: "Cripto",
};

export default function Ajustes() {
  const { arg } = useUi();
  const [tab, setTab] = useState<Tab>((TABS.some(([t]) => t === arg) ? arg : "contas") as Tab);
  return (
    <div className="stack">
      <h1 className="desk-only">Ajustes</h1>
      <div className="tabs">{TABS.map(([t, l]) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{l}</button>)}</div>
      {tab === "contas" && <Contas />}
      {tab === "categorias" && <Categorias />}
      {tab === "atalhos" && <Atalhos />}
      {tab === "regras" && <Regras />}
      {tab === "geral" && <Geral />}
    </div>
  );
}

// ---------- contas ----------
function Contas() {
  const s = useStore();
  const [edit, setEdit] = useState<Account | "new" | null>(null);
  return (
    <section className="card">
      <div className="card-head"><h2>Contas e investimentos</h2><button className="btn sm" onClick={() => setEdit("new")}><Icon name="Plus" size={15} /> Nova</button></div>
      <ul className="list">
        {s.accounts.map((a) => (
          <li key={a.id}>
            <button className="item" onClick={() => setEdit(a)}>
              <AccDot acc={a} />
              <span className="name"><b>{a.name}{a.archived && <span className="tag" style={{ marginLeft: 6 }}>arquivada</span>}</b><span>{TYPE_LABEL[a.type]} · começou com {brl(a.initial)} em {a.initialDate.split("-").reverse().join("/")}</span></span>
              <span className="amt">{brl(s.value(a.id))}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="muted tiny" style={{ marginBottom: 0 }}>O saldo é sempre calculado: valor inicial + tudo que foi lançado depois da data inicial. Mudou muito? Ajuste o valor inicial ou use “Atualizar valor” em Investimentos.</p>
      {edit && <AccountSheet acc={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function AccountSheet({ acc, onClose }: { acc: Account | null; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const [a, setA] = useState<Account>(acc ?? {
    id: newId(), name: "", type: "conta", icon: "Bank", color: "azul", initial: 0, initialDate: s.today, order: s.accounts.length,
  });
  const [initial, setInitial] = useState(centsToInput(Math.abs(a.initial)));
  const [debt, setDebt] = useState(a.type === "cartao" && a.initial < 0);
  const [limit, setLimit] = useState(centsToInput(a.limit));
  const [goal, setGoal] = useState(centsToInput(a.goal));
  const up = (p: Partial<Account>) => setA((x) => ({ ...x, ...p }));
  const used = s.txs.some((t) => t.accountId === a.id);
  const save = () => {
    const ini = centsOf(initial) ?? 0;
    s.upsert("accounts", {
      ...a, name: a.name.trim(), initial: a.type === "cartao" && debt ? -ini : ini,
      ...(a.type === "cartao" ? { closingDay: a.closingDay ?? 7, dueDay: a.dueDay ?? 14, limit: centsOf(limit) } : {}),
      ...(a.type === "caixinha" ? { cdiPct: a.cdiPct ?? 100, goal: centsOf(goal) } : {}),
    });
    toast("Salvo");
    onClose();
  };
  return (
    <Sheet title={acc ? acc.name : "Nova conta"} onClose={onClose}>
      <div className="stack">
        <label className="field"><span>Nome</span><input className="input" value={a.name} onChange={(e) => up({ name: e.target.value })} /></label>
        {!acc && (
          <label className="field"><span>Tipo</span>
            <select className="select" value={a.type} onChange={(e) => up({ type: e.target.value as AccountType })}>
              {Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        )}
        <div className="field"><span>{a.type === "cartao" ? "Fatura em aberto no começo" : "Valor no começo"}</span><MoneyInput value={initial} onChange={setInitial} /></div>
        {a.type === "cartao" && <label className="row small"><input type="checkbox" checked={debt} onChange={(e) => setDebt(e.target.checked)} /> É dívida (fatura já usada antes de começar a lançar aqui)</label>}
        <label className="field"><span>Data desse valor</span><input className="input" type="date" value={a.initialDate} onChange={(e) => up({ initialDate: e.target.value })} /></label>
        {a.type === "cartao" && (
          <>
            <div className="grid2">
              <label className="field"><span>Fecha dia</span><input className="input" type="number" min={1} max={28} value={a.closingDay ?? 7} onChange={(e) => up({ closingDay: Number(e.target.value) })} /></label>
              <label className="field"><span>Vence dia</span><input className="input" type="number" min={1} max={28} value={a.dueDay ?? 14} onChange={(e) => up({ dueDay: Number(e.target.value) })} /></label>
            </div>
            <div className="field"><span>Limite (opcional)</span><MoneyInput value={limit} onChange={setLimit} label="Limite" /></div>
          </>
        )}
        {a.type === "caixinha" && (
          <div className="grid2">
            <label className="field"><span>% do CDI</span><input className="input" type="number" min={0} max={300} value={a.cdiPct ?? 100} onChange={(e) => up({ cdiPct: Number(e.target.value) })} /></label>
            <div className="field"><span>Meta (opcional)</span><input className="input" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="0,00" /></div>
          </div>
        )}
        {(a.type === "acao" || a.type === "cripto") && (
          <div className="grid2">
            <label className="field"><span>Código</span><input className="input" value={a.ticker ?? ""} onChange={(e) => up({ ticker: e.target.value.toUpperCase() })} placeholder={a.type === "cripto" ? "BTC" : "PETR4"} /></label>
            <label className="field"><span>Quantidade</span><input className="input" inputMode="decimal" value={a.qty != null ? String(a.qty).replace(".", ",") : ""} onChange={(e) => up({ qty: Number(e.target.value.replace(",", ".")) || null })} /></label>
          </div>
        )}
        <Picker icon={a.icon} color={a.color} onIcon={(icon) => up({ icon })} onColor={(color) => up({ color })} />
        {acc && <label className="row small"><input type="checkbox" checked={!!a.archived} onChange={(e) => up({ archived: e.target.checked })} /> Arquivar (some das listas, o histórico fica)</label>}
        <div className="row">
          {acc && !used && <button className="btn danger" onClick={() => { s.remove("accounts", acc.id); onClose(); }}><Icon name="Trash" size={17} /></button>}
          <button className="btn primary grow" disabled={!a.name.trim()} onClick={save}>Salvar</button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------- categorias ----------
function Categorias() {
  const s = useStore();
  const [edit, setEdit] = useState<Category | Category["kind"] | null>(null);
  const list = (k: Category["kind"]) => s.categories.filter((c) => c.kind === k);
  return (
    <div className="dash">
      {(["despesa", "receita"] as const).map((k) => (
        <section key={k} className="card s6">
          <div className="card-head"><h2>{k === "despesa" ? "Gastos" : "Entradas"}</h2><button className="btn sm" onClick={() => setEdit(k)}><Icon name="Plus" size={15} /> Nova</button></div>
          <ul className="list">
            {list(k).map((c) => (
              <li key={c.id}><button className="item" onClick={() => setEdit(c)}><CatDot cat={c} /><span className="name"><b>{c.name}</b>{c.limit ? <span>limite {brl(c.limit)}/mês</span> : null}</span><Icon name="PencilSimple" size={16} /></button></li>
            ))}
          </ul>
        </section>
      ))}
      {edit && <CategorySheet cat={typeof edit === "string" ? null : edit} kind={typeof edit === "string" ? edit : edit.kind} onClose={() => setEdit(null)} />}
    </div>
  );
}

// ---------- atalhos ----------
function Atalhos() {
  const s = useStore();
  const [edit, setEdit] = useState<Shortcut | "new" | null>(null);
  const move = (sc: Shortcut, dir: -1 | 1) => {
    const list = s.shortcuts;
    const i = list.findIndex((x) => x.id === sc.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    s.patch("shortcuts", list[i].id, { order: j });
    s.patch("shortcuts", list[j].id, { order: i });
  };
  return (
    <section className="card">
      <label className="row small" style={{ marginBottom: 10 }}>
        <input type="checkbox" checked={!!s.settings.homeShortcuts} onChange={(e) => s.setSettings({ homeShortcuts: e.target.checked })} />
        Mostrar "Lançar rápido" na tela inicial
      </label>
      <div className="card-head"><h2>Atalhos da tela inicial</h2><button className="btn sm" onClick={() => setEdit("new")}><Icon name="Plus" size={15} /> Novo</button></div>
      <ul className="list">
        {s.shortcuts.map((sc, i) => (
          <li key={sc.id} className="item">
            <span className={`cat-dot c-${sc.color}`}><Icon name={sc.icon} size={16} /></span>
            <button className="name" style={{ background: "none", border: 0, textAlign: "left", padding: 0 }} onClick={() => setEdit(sc)}>
              <b>{sc.label}</b><span>{sc.amount != null ? brl(sc.amount) : "pergunta o valor"} · {s.accById.get(sc.accountId)?.name} · {s.catById.get(sc.categoryId ?? "")?.name ?? "sem categoria"}</span>
            </button>
            <button className="icon-btn sm plain" disabled={i === 0} onClick={() => move(sc, -1)} aria-label="Subir"><Icon name="CaretLeft" size={15} /></button>
            <button className="icon-btn sm plain" disabled={i === s.shortcuts.length - 1} onClick={() => move(sc, 1)} aria-label="Descer"><Icon name="CaretRight" size={15} /></button>
          </li>
        ))}
      </ul>
      <p className="muted tiny" style={{ marginBottom: 0 }}>Com valor fixo, um toque já lança (e dá para desfazer). Sem valor, abre a tela de lançar já preenchida.</p>
      {edit && <ShortcutSheet sc={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function ShortcutSheet({ sc, onClose }: { sc: Shortcut | null; onClose: () => void }) {
  const s = useStore();
  const [x, setX] = useState<Shortcut>(sc ?? { id: newId(), label: "", icon: "Coffee", color: "amarelo", amount: null, accountId: s.accounts.find((a) => a.type === "cartao")?.id ?? s.accounts[0]?.id ?? "", categoryId: null, order: s.shortcuts.length });
  const [v, setV] = useState(centsToInput(x.amount));
  const up = (p: Partial<Shortcut>) => setX((o) => ({ ...o, ...p }));
  return (
    <Sheet title={sc ? sc.label : "Novo atalho"} onClose={onClose}>
      <div className="stack">
        <label className="field"><span>Nome</span><input className="input" value={x.label} onChange={(e) => up({ label: e.target.value })} placeholder="Ex.: Café" /></label>
        <div className="field"><span>Valor fixo (deixe vazio para perguntar)</span><MoneyInput value={v} onChange={setV} /></div>
        <div className="grid2">
          <label className="field"><span>Pago com</span><AccountSelect accounts={s.accounts} value={x.accountId} onChange={(accountId) => up({ accountId })} filter={(a) => ["conta", "cartao", "carteira"].includes(a.type)} /></label>
          <label className="field"><span>Categoria</span><CategoryDropdown value={x.categoryId} onChange={(categoryId) => up({ categoryId })} kind="despesa" /></label>
        </div>
        <Picker icon={x.icon} color={x.color} onIcon={(icon) => up({ icon })} onColor={(color) => up({ color })} />
        <div className="row">
          {sc && <button className="btn danger" onClick={() => { s.remove("shortcuts", sc.id); onClose(); }}><Icon name="Trash" size={17} /></button>}
          <button className="btn primary grow" disabled={!x.label.trim()} onClick={() => { s.upsert("shortcuts", { ...x, label: x.label.trim(), amount: centsOf(v) }); onClose(); }}>Salvar</button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------- regras ----------
function Regras() {
  const s = useStore();
  const [pattern, setPattern] = useState("");
  const [name, setName] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [v, setV] = useState("");
  const add = () => {
    s.upsert("rules", { id: newId(), pattern: pattern.trim().toUpperCase(), amount: centsOf(v), name: name.trim() || pattern.trim(), categoryId: cat } satisfies Rule);
    setPattern(""); setName(""); setCat(null); setV("");
  };
  return (
    <div className="dash">
      <section className="card s7">
        <div className="card-head"><h2>Regras de reconhecimento</h2></div>
        <p className="muted small" style={{ marginTop: 0 }}>Na importação, se a descrição do banco tiver o trecho (e o valor, se houver), o lançamento já vem com o nome e a categoria. Sem IA: só texto.</p>
        <ul className="list">
          {s.rules.slice().sort((a, b) => a.pattern.localeCompare(b.pattern)).map((r) => (
            <li key={r.id} className="item">
              <CatDot cat={s.catById.get(r.categoryId ?? "")} size={26} />
              <span className="name"><b>{r.pattern || "(qualquer texto)"}{r.amount != null ? ` + ${brl(r.amount)}` : ""}</b><span>vira “{r.name}” · {s.catById.get(r.categoryId ?? "")?.name ?? "sem categoria"}</span></span>
              <button className="icon-btn sm plain" aria-label="Apagar regra" onClick={() => s.remove("rules", r.id)}><Icon name="Trash" size={16} /></button>
            </li>
          ))}
        </ul>
      </section>
      <section className="card s5 stack-sm">
        <h2>Nova regra</h2>
        <label className="field"><span>Se a descrição tiver</span><input className="input" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="Ex.: PADARIA" /></label>
        <label className="field"><span>E o valor for (opcional)</span><input className="input" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="Ex.: 6,25" /></label>
        <label className="field"><span>Chamar de</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Padaria do Zé" /></label>
        <label className="field"><span>Categoria</span><CategoryDropdown value={cat} onChange={setCat} /></label>
        <button className="btn primary" disabled={!pattern.trim() && !centsOf(v)} onClick={add}>Adicionar</button>
      </section>
    </div>
  );
}

// ---------- geral ----------
function Geral() {
  const s = useStore();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ParsedBackup | null>(null);
  const [uid, setUid] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (s.mode === "firebase") import("../data/firestore.ts").then((m) => setUid(m.firebase().auth.currentUser?.uid ?? null));
  }, [s.mode]);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try { setPending(parseBackup(await f.text())); } catch (e) { toast((e as Error).message); }
    if (file.current) file.current.value = "";
  };
  const notify = s.settings.notify ?? { bills: true, limits: true, btcMovePct: 8 };
  const setNotify = (p: Partial<typeof notify>) => s.setSettings({ notify: { ...notify, ...p } });

  const enable = async () => {
    setBusy(true);
    try {
      const { enablePush } = await import("../data/push.ts");
      const token = await enablePush();
      const tokens = [...new Set([...(s.settings.fcmTokens ?? []), token])].slice(-5);
      s.setSettings({ fcmTokens: tokens, notify });
      toast("Notificações ligadas neste aparelho");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const backup = () => {
    const data = JSON.stringify({ formato: BACKUP_FORMAT, exportedAt: new Date().toISOString(), accounts: s.accounts, txs: s.txs, categories: s.categories, bills: s.bills, billInstances: s.billInstances, rules: s.rules, shortcuts: s.shortcuts, settings: s.settings }, null, 1);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
    a.download = `grana-backup-${s.today}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="dash">
      <Celular />
      <ApagarImportados />
      <section className="card s6 stack-sm">
        <h2>Aparência</h2>
        <Seg value={s.settings.theme ?? "auto"} onChange={(theme) => s.setSettings({ theme })} options={[["auto", "Igual ao sistema"], ["light", "Claro"], ["dark", "Escuro"]]} />
      </section>

      <section className="card s6 stack-sm">
        <h2>Notificações</h2>
        {s.mode === "local" ? <p className="muted small">Ficam disponíveis depois que o Firebase estiver configurado.</p> : (
          <>
            <button className="btn" disabled={busy} onClick={enable}><Icon name="Bell" size={17} /> {s.settings.fcmTokens?.length ? "Ligar também neste aparelho" : "Ligar neste aparelho"}</button>
            <label className="row small"><input type="checkbox" checked={notify.bills} onChange={(e) => setNotify({ bills: e.target.checked })} /> Contas vencendo e débito automático sem saldo</label>
            <label className="row small"><input type="checkbox" checked={notify.limits} onChange={(e) => setNotify({ limits: e.target.checked })} /> Categoria chegando no limite</label>
            <label className="row small"><input type="checkbox" checked={notify.btcMovePct != null} onChange={(e) => setNotify({ btcMovePct: e.target.checked ? 8 : null })} />
              Bitcoin mexeu mais de
              <input className="input" type="number" min={1} max={50} style={{ width: 70, minHeight: 34, padding: "2px 8px" }} value={notify.btcMovePct ?? 8} disabled={notify.btcMovePct == null} onChange={(e) => setNotify({ btcMovePct: Number(e.target.value) || 8 })} />% em 24h
            </label>
            <p className="muted tiny" style={{ margin: 0 }}>Quem manda as notificações é o robô do GitHub, mesmo com o app fechado.</p>
          </>
        )}
      </section>

      <section className="card s6 stack-sm">
        <h2>Seus dados</h2>
        <p className="muted small" style={{ margin: 0 }}>{s.mode === "firebase" ? "Guardados no Firebase, liberados só para a sua conta Google. Funciona offline e sincroniza sozinho." : "Modo demonstração: guardados só neste navegador."}</p>
        <div className="row wrap">
          <button className="btn" onClick={backup}><Icon name="DownloadSimple" size={17} /> Baixar backup</button>
          <button className="btn" onClick={() => file.current?.click()}><Icon name="UploadSimple" size={17} /> Importar arquivo</button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => pick(e.target.files?.[0])} />
          {s.mode === "firebase" && <button className="btn" onClick={async () => { try { await (await import("../data/firestore.ts")).signOutAndForget(); } catch (e) { toast((e as Error).message); } }}><Icon name="SignOut" size={17} /> Sair e apagar deste aparelho</button>}
        </div>
        <p className="muted tiny" style={{ margin: 0 }}>{s.txs.length} lançamentos · {s.accounts.length} contas · {s.rules.length} regras</p>
        {uid && (
          <button className="item" style={{ border: 0, background: "none", padding: 0, textAlign: "left" }} onClick={() => navigator.clipboard?.writeText(uid).then(() => toast("UID copiado"))}>
            <span className="name"><b>Seu UID (para as regras do Firebase e o robô)</b><span style={{ fontFamily: "monospace", wordBreak: "break-all" }}>{uid}</span></span>
            <Icon name="Copy" size={17} />
          </button>
        )}
      </section>
      {pending && (
        <Sheet title="Importar arquivo" onClose={() => setPending(null)}>
          <div className="stack">
            <p style={{ margin: 0 }}>Vai acrescentar ou atualizar:</p>
            <ul className="list">
              {(Object.keys(pending.counts) as Col[]).map((c) => <li key={c} className="item"><span className="name"><b>{pending.counts[c]} {COL_LABEL[c]}</b></span></li>)}
            </ul>
            <p className="muted small" style={{ margin: 0 }}>Nada é apagado. O que tiver o mesmo id é atualizado; importar duas vezes não duplica.</p>
            <button className="btn primary" onClick={() => { s.restore(pending); setPending(null); toast(`${pending.total} itens importados`); }}>Importar</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Tirar de uma vez o que veio de extrato num mês (ex.: um mês que você não quer no histórico). */
function ApagarImportados() {
  const s = useStore();
  const toast = useToast();
  const months = importedMonths(s.txs);
  const [month, setMonth] = useState("");
  const [sure, setSure] = useState(false);
  const m = month || months.at(-1)?.month || "";
  const ids = m ? importedInMonth(s.txs, m) : [];
  if (!months.length) return null;
  return (
    <section className="card s6 stack-sm">
      <h2>Apagar importados de um mês</h2>
      <p className="muted small" style={{ margin: 0 }}>Tira tudo que veio de extrato com data naquele mês. O que você lançou à mão fica. Importar de novo um extrato desse mês traz tudo de volta.</p>
      <select className="select" value={m} onChange={(e) => { setMonth(e.target.value); setSure(false); }}>
        {months.map((x) => <option key={x.month} value={x.month}>{monthLabel(x.month)} · {x.count} importados</option>)}
      </select>
      <button className="btn danger" disabled={!ids.length} onClick={() => {
        if (!sure) { setSure(true); return; }
        s.removeIds("txs", ids);
        toast(`${ids.length} lançamentos de ${monthLabel(m)} apagados`);
        setSure(false); setMonth("");
      }}><Icon name="Trash" size={16} /> {sure ? `Apagar mesmo os ${ids.length}` : `Apagar ${ids.length} de ${monthLabel(m)}`}</button>
    </section>
  );
}

/** Chave para o MacroDroid mandar as notificações do Nubank. Ela só deixa criar notificação na caixa de entrada. */
function Celular() {
  const s = useStore();
  const toast = useToast();
  const [uid, setUid] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (s.mode === "firebase") import("../data/firestore.ts").then((m) => setUid(m.firebase().auth.currentUser?.uid ?? null));
  }, [s.mode]);
  if (s.mode !== "firebase") return null;
  const key = s.settings.notifKey && s.settings.notifKey.length >= 32 ? s.settings.notifKey : null;
  const makeKey = () => {
    const b = crypto.getRandomValues(new Uint8Array(24));
    s.setSettings({ notifKey: btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") });
    setSure(false);
  };
  const p = firebaseConfig.projectId;
  const url = `https://firestore.googleapis.com/v1/projects/${p}/databases/(default)/documents:commit`;
  const body = key && uid ? JSON.stringify({ writes: [{
    update: { name: `projects/${p}/databases/(default)/documents/users/${uid}/inbox/ntf_HORA`, fields: {
      type: { stringValue: "notificacao" }, chave: { stringValue: key }, title: { stringValue: "TITULO" }, text: { stringValue: "TEXTO" },
    } },
    updateTransforms: [{ fieldPath: "u", setToServerValue: "REQUEST_TIME" }],
    currentDocument: { exists: false },
  }] }) : "";
  const copy = (t: string, what: string) => navigator.clipboard.writeText(t).then(() => toast(`${what} copiado`), () => toast("Não consegui copiar"));
  return (
    <section className="card s6 stack-sm">
      <h2>Notificações do celular</h2>
      <p className="muted small" style={{ margin: 0 }}>O MacroDroid lê as notificações do Nubank e manda pra cá. Compras e Pix viram lançamento sozinhos quando o app abre; o resto fica em Importar para você revisar.</p>
      {!key ? (
        <button className="btn primary" onClick={makeKey}><Icon name="Key" size={16} /> Criar chave do celular</button>
      ) : (
        <>
          <p className="small" style={{ margin: 0 }}>No MacroDroid, ação <b>Requisição HTTP</b>, método <b>POST</b>, tipo <b>application/json</b>. Copie aqui no celular e cole lá:</p>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => copy(url, "Endereço")}><Icon name="Copy" size={15} /> Copiar endereço</button>
            <button className="btn sm" disabled={!body} onClick={() => copy(body, "Corpo")}><Icon name="Copy" size={15} /> Copiar corpo</button>
          </div>
          <p className="muted tiny" style={{ margin: 0 }}>No corpo, troque <b>TITULO</b> e <b>TEXTO</b> pelo título e pelo texto da notificação, e <b>HORA</b> pela hora do sistema em milissegundos (texto mágico do MacroDroid: um número enorme, tipo 1766166354123). Não use a hora do dia (14, 15...): ela se repete e o Grana recusa a notificação como já recebida.</p>
          <button className="btn sm ghost" style={{ alignSelf: "flex-start" }} onClick={() => (sure ? makeKey() : setSure(true))}>
            <Icon name="ArrowsClockwise" size={15} /> {sure ? "Trocar mesmo? O MacroDroid para até você colar o corpo novo" : "Trocar a chave"}
          </button>
        </>
      )}
    </section>
  );
}
