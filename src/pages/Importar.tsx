// Importar extrato do banco: o app reconhece se é fatura ou conta, mostra a lista e você escolhe as categorias.
import { balanceOf } from "../domain/balances.ts";
import { useMemo, useState } from "react";
import { newId, useStore } from "../data/store.tsx";
import { dayLabel } from "../domain/dates.ts";
import { parseStatement, suggestPattern, toDrafts, type Draft, type ParsedRow } from "../domain/importer.ts";
import { brl } from "../domain/money.ts";
import { normalize } from "../domain/text.ts";
import type { Rule, Tx } from "../domain/types.ts";
import { BoletoList } from "../ui/BoletoList.tsx";
import { Icon } from "../ui/icons.tsx";
import { CategoryDropdown } from "../ui/categories.tsx";
import { AccountSelect, Amount, Empty, useToast } from "../ui/kit.tsx";
import { go, useUi } from "../ui/Shell.tsx";
import { boletoNotice } from "../domain/boletos.ts";
import { notificationPreset } from "../domain/notify.ts";

interface Loaded { fileName: string; kind: "conta" | "cartao" | "desconhecido"; rows: ParsedRow[]; inboxId?: string }
interface RowState { include: boolean; categoryId: string | null; remember: boolean; peer?: string; touched: boolean }

export default function Importar() {
  const s = useStore();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const extratos = s.inbox.filter((i) => i.type === "extrato");
  const { openTx } = useUi();
  const doCelular = s.inbox.filter((i) => i.type === "notificacao" && !boletoNotice(i.title ?? "", i.text ?? "")).sort((a, b) => b.createdAt - a.createdAt);

  const open = (fileName: string, text: string, inboxId?: string) => {
    try {
      const r = parseStatement(fileName, text);
      if (!r.rows.length) throw new Error("O arquivo não tem lançamentos.");
      setErr(null);
      setLoaded({ fileName, kind: r.kind, rows: r.rows, inboxId });
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const onFiles = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const buf = await f.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) text = new TextDecoder("latin1").decode(buf); // arquivo em Latin-1
    open(f.name, text);
  };

  if (loaded) return <Review loaded={loaded} onDone={() => setLoaded(null)} />;

  return (
    <div className="stack">
      <h1 className="desk-only">Importar extrato</h1>
      <section className="card block c-lilas stack-sm">
        <h2>Fatura do cartão ou extrato da conta</h2>
        <p className="small" style={{ margin: 0 }}>No app ou no site do banco, exporte o extrato em <b>OFX</b> (no Nubank também serve CSV) e escolha o arquivo aqui. Eu reconheço sozinho se é fatura ou conta, separo parcelas e marco o que já foi lançado.</p>
        <label className="btn" style={{ alignSelf: "flex-start" }}>
          <Icon name="UploadSimple" size={18} /> Escolher arquivo
          <input type="file" accept=".csv,.ofx,text/csv" className="sr" onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
        </label>
      </section>
      {err && <div className="banner c-salmao"><Icon name="Warning" /> {err}</div>}

      <BoletoList />

      {doCelular.length > 0 && (
        <section className="card">
          <div className="card-head"><h2><Icon name="Bell" /> Do celular: para revisar</h2></div>
          <p className="muted small" style={{ marginTop: 0 }}>Avisos dos bancos que mexem em dinheiro mas que eu não lanço sozinho (fatura, caixinha, investimento, estorno), que têm o mesmo valor de outro de agora há pouco ou que não entendi.</p>
          <ul className="list">
            {doCelular.map((x) => {
              return (
                <li key={x.id} className="item">
                  <span className="cat-dot c-azul"><Icon name="Bell" size={16} /></span>
                  <span className="name"><b>{x.title || "Notificação"}</b><span className="full">{x.text}{x.createdAt ? ` · ${new Date(x.createdAt < 1e12 ? x.createdAt * 1000 : x.createdAt).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}</span></span>
                  <button className="btn sm" onClick={() => openTx({ ...notificationPreset(x, s), inboxId: x.id })}>Lançar</button>
                  <button className="icon-btn sm" aria-label="Descartar" onClick={() => s.remove("inbox", x.id)}><Icon name="X" size={15} /></button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {s.gmail && <section className="card">
        <div className="card-head"><h2><Icon name="Sparkle" /> Chegou pelo e-mail</h2></div>
        {extratos.length === 0 ? <Empty icon="Tray">Nenhum extrato esperando. Todo dia 3, o Claude procura extratos do Nubank no seu Gmail e deixa aqui.</Empty> : (
          <ul className="list">
            {extratos.map((x) => (
              <li key={x.id} className="item">
                <span className="cat-dot c-lilas"><Icon name="Receipt" size={16} /></span>
                <span className="name"><b>{x.fileName}</b><span>{x.emailSubject ?? ""}{x.emailDate ? ` · ${dayLabel(x.emailDate)}` : ""}</span></span>
                <button className="btn sm" onClick={() => open(x.fileName ?? "extrato.csv", x.content ?? "", x.id)}>Revisar</button>
                <button className="icon-btn sm" aria-label="Descartar" onClick={() => s.remove("inbox", x.id)}><Icon name="X" size={15} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>}
    </div>
  );
}

function Review({ loaded, onDone }: { loaded: Loaded; onDone: () => void }) {
  const s = useStore();
  const toast = useToast();
  const usable = s.accounts.filter((a) => !a.archived);
  const [accId, setAccId] = useState(() => usable.find((a) => a.type === (loaded.kind === "cartao" ? "cartao" : "conta"))?.id ?? usable[0]?.id ?? "");
  const acc = s.accById.get(accId)!;
  const [showDup, setShowDup] = useState(false);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [dropSeeds, setDropSeeds] = useState(true);

  const { drafts, projections, staleSeeds } = useMemo(
    () => toDrafts(loaded.rows, acc, s.txs, { accounts: s.accounts, rules: s.rules, now: Date.now() }),
    // recalcula só quando muda o arquivo ou a conta (não a cada lançamento novo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, accId],
  );
  const [state, setState] = useState<Record<string, RowState>>({});
  const st = (d: Draft): RowState => state[d.tx.id] ?? { include: !d.duplicate, categoryId: d.tx.categoryId, remember: false, peer: d.tx.peerAccountId, touched: false };

  const setCat = (d: Draft, categoryId: string | null) => {
    setState((prev) => {
      const next = { ...prev, [d.tx.id]: { ...st(d), categoryId, remember: !d.suggested && !!categoryId, touched: true } };
      // mesma descrição sem categoria ainda: aplica junto
      const key = normalize(d.tx.description);
      for (const o of drafts) {
        if (o.tx.id === d.tx.id || o.duplicate || normalize(o.tx.description) !== key) continue;
        const cur = prev[o.tx.id];
        if (!cur?.touched && !o.tx.categoryId) next[o.tx.id] = { ...(cur ?? st(o)), categoryId, touched: false };
      }
      return next;
    });
  };
  const patch = (d: Draft, p: Partial<RowState>) => setState((prev) => ({ ...prev, [d.tx.id]: { ...st(d), ...p } }));

  const fresh = drafts.filter((d) => !d.duplicate);
  const dups = drafts.filter((d) => d.duplicate);
  const chosen = drafts.filter((d) => st(d).include);
  // transferência antiga (só histórico) pode ficar sem a outra conta: não mexe em saldo nenhum
  const needsAnswer = chosen.filter((d) => (d.tx.kind === "transferencia" && !st(d).peer && !d.beforeStart) || (d.tx.kind !== "transferencia" && d.tx.kind !== "rendimento" && !st(d).categoryId));
  const blocked = chosen.filter((d) => d.tx.kind === "transferencia" && !st(d).peer && !d.beforeStart);
  const drop = dropSeeds ? staleSeeds : [];
  const visible = (showDup ? drafts : fresh).filter((d) => !onlyOpen || needsAnswer.includes(d));
  const total = chosen.reduce((a, d) => a + d.tx.amount, 0);
  const history = fresh.filter((d) => d.beforeStart).length;
  // como fica o saldo desta conta se importar o que está marcado (linhas antes do começo não contam)
  const balNow = s.balance(accId);
  const dropIds = new Set(drop.map((t) => t.id));
  const balAfter = acc ? balanceOf(acc, [...s.txs.filter((t) => !dropIds.has(t.id)), ...chosen.filter((d) => !blocked.includes(d)).map((d) => d.tx)]) : balNow;
  const isCard = acc?.type === "cartao";

  const save = () => {
    const txs: Tx[] = chosen.filter((d) => !blocked.includes(d)).map((d) => {
      const r = st(d);
      return { ...d.tx, categoryId: d.tx.kind === "transferencia" ? null : r.categoryId, ...(d.tx.kind === "transferencia" ? { peerAccountId: r.peer } : {}) };
    });
    const pats = new Set(s.rules.map((r) => `${normalize(r.pattern)}|${r.amount ?? ""}`));
    const rules: Rule[] = [];
    for (const d of chosen) {
      const r = st(d);
      if (!r.remember || !r.categoryId) continue;
      const pattern = suggestPattern(d.tx.description);
      const key = `${normalize(pattern)}|`;
      if (!pattern || pats.has(key)) continue;
      pats.add(key);
      rules.push({ id: newId(), pattern, amount: null, name: d.tx.name, categoryId: r.categoryId });
    }
    if (drop.length) s.removeIds("txs", drop.map((t) => t.id));
    s.importTxs(txs, projections, rules);
    if (loaded.inboxId) s.remove("inbox", loaded.inboxId);
    toast(`${txs.length} lançamento${txs.length === 1 ? "" : "s"} importado${txs.length === 1 ? "" : "s"}${rules.length ? ` · ${rules.length} regra${rules.length > 1 ? "s" : ""} nova${rules.length > 1 ? "s" : ""}` : ""}`);
    onDone();
    go("lancamentos");
  };

  return (
    <div className="stack">
      <div className="between wrap">
        <button className="btn sm ghost" onClick={onDone}><Icon name="CaretLeft" size={16} /> Voltar</button>
        <span className="pill block c-lilas">{loaded.kind === "cartao" ? "Fatura do cartão" : loaded.kind === "conta" ? "Extrato da conta" : "Extrato"} · {loaded.fileName}</span>
      </div>

      <section className="card stack-sm">
        <div className="grid2">
          <label className="field"><span>Lançar em</span><AccountSelect accounts={s.accounts} value={accId} onChange={(v) => { setAccId(v); setState({}); }} /></label>
          <div className="field"><span>Resumo</span>
            <div className="small">{fresh.length} novos · {dups.length} já lançados{projections.length ? ` · ${projections.length} parcelas futuras` : ""}</div>
          </div>
        </div>
        <div className="between small" style={{ gap: 8 }}>
          <span>{isCard ? "Em aberto no cartão" : `Saldo de ${acc?.name ?? ""}`}</span>
          <span className="row" style={{ gap: 6 }}>
            <Amount cents={isCard ? -balNow : balNow} /> <Icon name="ArrowRight" size={14} /> <Amount cents={isCard ? -balAfter : balAfter} className="strong" />
          </span>
        </div>
        {history > 0 && <p className="muted tiny" style={{ margin: 0 }}>{history} já {history === 1 ? "está" : "estão"} dentro do valor que você informou no começo ({isCard ? "faturas de antes" : `até ${dayLabel(acc.initialDate)}`}): entra{history === 1 ? "" : "m"} só como histórico, sem mexer no saldo.</p>}
        {staleSeeds.length > 0 && (
          <div className="stack-sm" style={{ gap: 4 }}>
            <label className="row small" style={{ alignItems: "flex-start" }}>
              <input type="checkbox" checked={dropSeeds} onChange={(e) => setDropSeeds(e.target.checked)} style={{ marginTop: 2 }} />
              <span>Trocar {staleSeeds.length === 1 ? "o gasto anotado" : `os ${staleSeeds.length} gastos anotados`} no começo que a fatura não confirmou pelos de verdade do arquivo:</span>
            </label>
            <div className="muted tiny">{staleSeeds.map((t) => `${t.name} ${brl(-t.amount)}`).join(" · ")}</div>
          </div>
        )}
        <div className="row wrap" style={{ gap: 6 }}>
          {dups.length > 0 && <button className={`chip ${showDup ? "on" : ""}`} onClick={() => setShowDup(!showDup)}>{showDup ? "Esconder" : "Mostrar"} os já lançados</button>}
          {needsAnswer.length > 0 && <button className={`chip c-amarelo ${onlyOpen ? "on" : ""}`} onClick={() => setOnlyOpen(!onlyOpen)}>Só os {needsAnswer.length} sem resposta</button>}
        </div>
      </section>

      <section className="card">
        {visible.length === 0 ? <Empty icon="CheckCircle">{fresh.length ? "Tudo respondido." : "Tudo deste arquivo já estava lançado."}</Empty> : (
          <ul className="list">
            {visible.map((d) => {
              const r = st(d);
              const isT = d.tx.kind === "transferencia";
              return (
                <li key={d.tx.id} style={{ padding: "10px 0", opacity: r.include ? 1 : 0.55 }}>
                  <div className="row" style={{ alignItems: "flex-start" }}>
                    <input type="checkbox" checked={r.include} onChange={(e) => patch(d, { include: e.target.checked })} aria-label="Importar este" style={{ marginTop: 4, width: 18, height: 18 }} />
                    <div className="grow stack-sm" style={{ gap: 6 }}>
                      <div className="between">
                        <b className="ellipsis">{d.tx.name}</b>
                        <Amount cents={d.tx.amount} className="strong" />
                      </div>
                      <div className="muted tiny">
                        {dayLabel(d.tx.date)} · {d.tx.description}
                        {d.tx.installment ? ` · parcela ${d.tx.installment.n}/${d.tx.installment.total}` : ""}
                        {d.duplicate ? (d.matchId ? " · parece o que você lançou à mão" : d.movedFrom ? ` · já importado com data de ${dayLabel(d.movedFrom)}` : " · já importado") : ""}
                        {d.confirmsForecast ? " · confirma a parcela prevista" : ""}
                        {d.beforeStart && !d.duplicate ? " · só histórico" : ""}
                      </div>
                      {isT ? (
                        <div className="row small" style={{ gap: 6 }}>
                          <Icon name="ArrowsLeftRight" size={16} /> {d.tx.amount < 0 ? "para" : "de"}
                          <div className="grow"><select className="select" value={r.peer ?? ""} onChange={(e) => patch(d, { peer: e.target.value || undefined })}>
                            <option value="">Qual conta?</option>
                            {s.accounts.filter((a) => a.id !== accId && !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                          </select></div>
                        </div>
                      ) : d.tx.kind === "rendimento" ? <span className="tag ok">rendimento</span> : (
                        <div className="row" style={{ gap: 6 }}>
                          <div className="grow"><CategoryDropdown value={r.categoryId} onChange={(c) => setCat(d, c)} kind={d.tx.amount > 0 && !(acc?.type === "cartao") ? "receita" : "despesa"} empty="Escolher categoria" /></div>
                          {r.categoryId && (
                            <button className={`icon-btn sm ${r.remember ? "" : "plain"}`} title="Lembrar para os próximos" aria-pressed={r.remember} onClick={() => patch(d, { remember: !r.remember })} style={r.remember ? { background: "var(--amarelo)", color: "var(--block-ink)" } : {}}>
                              <Icon name="Sparkle" size={16} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="card block c-amarelo between wrap" style={{ position: "sticky", bottom: "calc(var(--nav-h) + 22px)", zIndex: 5 }}>
        <div className="small">
          <b>{chosen.length - blocked.length}</b> para importar · total <b>{brl(total)}</b>
          {needsAnswer.length > 0 && <div>{needsAnswer.length} sem categoria (dá para resolver depois)</div>}
          {blocked.length > 0 && <div>{blocked.length} transferência{blocked.length > 1 ? "s" : ""} sem conta ficam de fora</div>}
        </div>
        <button className="btn primary" disabled={chosen.length - blocked.length === 0} onClick={save}><Icon name="Check" size={18} /> Importar</button>
      </div>
      <p className="muted tiny"><Icon name="Sparkle" size={12} /> ligado = da próxima vez, esse texto já vem com a categoria.</p>
    </div>
  );
}
