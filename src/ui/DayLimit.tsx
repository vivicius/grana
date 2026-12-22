// Limite do dia: definir (Mais), acompanhar (Início) e a notificação com a barra que vai enchendo.
import { useEffect, useState } from "react";
import { useStore } from "../data/store.tsx";
import { addDays, longDay } from "../domain/dates.ts";
import { DAY_LIMIT_TAG, dayLimitInfo, dayLimitNote, dayLimitOf, dayBalance, setDayLimit } from "../domain/daylimit.ts";
import { brl } from "../domain/money.ts";
import type { Category, Settings, Tx } from "../domain/types.ts";
import { Icon } from "./icons.tsx";
import { Bar, centsOf, centsToInput, MoneyInput, Seg, Sheet, useToast } from "./kit.tsx";

/** "14:32" */
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** Mostra (ou troca) a notificação do limite, sem som. Só funciona com as notificações do Grana ligadas. */
async function showLimitNotification(title: string, body: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || !("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.getRegistration();
  await reg?.showNotification(title, {
    body, tag: DAY_LIMIT_TAG, silent: true, icon: "./icons/icon-192.png", badge: "./icons/badge-96.png", data: { url: "./#/inicio" }, lang: "pt-BR",
  } as NotificationOptions).catch(() => {});
}

/** Atualiza a notificação da barra se o valor mudou (guarda o último mostrado, para não repetir).
 *  Chamado direto por quem lança, no mesmo passo: com o app em segundo plano o Android congela a página
 *  antes da tela redesenhar, então esperar o DayLimitWatcher deixava a barra parada até abrir o app. */
export function pushDayLimit(dayLimits: Settings["dayLimits"], txs: Tx[], today: string, categories: Category[]) {
  const l = dayLimitOf(dayLimits, today);
  if (!l) return;
  const { spent } = dayBalance(txs, today, l.from, categories);
  const key = `grana:limite-dia:${today}`;
  const now = `${spent}/${l.cents}/${l.from ?? "dia"}`;
  if (localStorage.getItem(key) === now) return; // já mostrou este valor (o robô também manda quando a compra vem do celular)
  localStorage.setItem(key, now);
  const n = dayLimitNote(spent, l.cents);
  showLimitNotification(n.title, n.body);
}

/** Fica de olho nos gastos do dia: quando muda (lançou à mão, mudou o limite...), atualiza a notificação da barra. */
export function DayLimitWatcher() {
  const s = useStore();
  const l = dayLimitOf(s.settings.dayLimits, s.today);
  const limit = l?.cents ?? 0;
  const from = l?.from ?? null;
  const spent = limit ? dayBalance(s.txs, s.today, from, s.categories).spent : 0;
  useEffect(() => {
    if (s.ready && limit) pushDayLimit(s.settings.dayLimits, s.txs, s.today, s.categories);
  }, [s.ready, s.today, limit, from, spent]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Cartão do Início (só aparece no dia que tem limite). */
export function DayLimitCard({ className = "" }: { className?: string }) {
  const s = useStore();
  const [edit, setEdit] = useState(false);
  const l = dayLimitOf(s.settings.dayLimits, s.today);
  if (!l) return null;
  const limit = l.cents;
  const { out, back, spent } = dayBalance(s.txs, s.today, l.from, s.categories);
  const { pct, state, left } = dayLimitInfo(spent, limit);
  return (
    <section className={`card ${className}`} aria-label="Limite de hoje">
      <div className="card-head"><h2><Icon name="Target" /> Limite de hoje{l.from != null && <span className="muted small" style={{ fontWeight: 400 }}> · desde {hhmm(l.from)}</span>}</h2><button className="card-link" onClick={() => setEdit(true)}>Mudar <Icon name="CaretRight" size={14} /></button></div>
      <div className="between"><span><b className="big">{brl(spent)}</b> <span className="muted">de {brl(limit)}</span></span><b className={state === "passou" ? "neg" : ""}>{pct}%</b></div>
      <div style={{ margin: "8px 0 4px" }}><Bar value={spent} max={limit} state={state === "passou" ? "estourou" : state === "perto" ? "alerta" : undefined} color="menta" /></div>
      <div className="small">{left >= 0 ? <>Ainda pode gastar <b>{brl(left)}</b></> : <>Passou <b className="neg">{brl(-left)}</b> do limite</>}</div>
      {back > 0 && <div className="muted small">Gastou {brl(out)} e voltaram {brl(back)}</div>}
      {edit && <DayLimitSheet onClose={() => setEdit(false)} />}
    </section>
  );
}

type When = "hoje" | "amanha" | "outro";
type Count = "agora" | "dia";

export function DayLimitSheet({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const tomorrow = addDays(s.today, 1);
  const [when, setWhen] = useState<When>("hoje");
  const [other, setOther] = useState(addDays(s.today, 2));
  const date = when === "hoje" ? s.today : when === "amanha" ? tomorrow : other;
  const cur = dayLimitOf(s.settings.dayLimits, date);
  const current = cur?.cents ?? null;
  const [v, setV] = useState(centsToInput(current));
  // hoje: por padrão conta só daqui pra frente; quem já tinha limite do dia todo continua assim
  const [count, setCount] = useState<Count>(cur && cur.from == null ? "dia" : "agora");
  useEffect(() => {
    const c = dayLimitOf(s.settings.dayLimits, date);
    setV(centsToInput(c?.cents ?? null));
    setCount(c && c.from == null ? "dia" : "agora");
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const cents = centsOf(v);
  const isToday = date === s.today;
  const keptFrom = isToday && cur?.from != null ? cur.from : null; // mudar o valor não zera o começo
  const spentBefore = isToday ? dayBalance(s.txs, s.today, null, s.categories).out - dayBalance(s.txs, s.today, keptFrom ?? Date.now(), s.categories).out : 0;

  const save = async () => {
    if (!cents || cents <= 0) return;
    const from = isToday && count === "agora" ? keptFrom ?? Date.now() : null;
    s.setSettings({ dayLimits: setDayLimit(s.settings.dayLimits, date, cents, s.today, from) });
    // pede para mostrar a barra na área de notificações (se ainda não deixou)
    if (typeof Notification !== "undefined" && Notification.permission === "default") await Notification.requestPermission().catch(() => {});
    toast(`Limite de ${brl(cents)} para ${date === s.today ? "hoje" : longDay(date)}`);
    onClose();
  };
  const remove = () => {
    s.setSettings({ dayLimits: setDayLimit(s.settings.dayLimits, date, null, s.today) });
    toast("Limite tirado");
    onClose();
  };

  return (
    <Sheet title="Limite do dia" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <p className="muted small" style={{ margin: 0 }}>Quanto você pode gastar, somando tudo (conta e cartão, qualquer categoria). Se um amigo te devolver a parte dele no mesmo dia, eu desconto. Conta paga, débito automático, salário e mesada não entram. Conforme você gasta, a barra enche e eu aviso quando chegar perto.</p>
        <Seg value={when} onChange={setWhen} options={[["hoje", "Hoje"], ["amanha", "Amanhã"], ["outro", "Outro dia"]]} />
        {when === "outro" && (
          <label className="field"><span>Dia</span><input className="input" type="date" min={s.today} value={other} onChange={(e) => e.target.value && setOther(e.target.value)} /></label>
        )}
        {isToday && (
          <div className="field">
            <span>Contar gastos</span>
            <Seg value={count} onChange={setCount} options={[["agora", keptFrom != null ? `Desde ${hhmm(keptFrom)}` : "Desde agora"], ["dia", "O dia todo"]]} />
            {spentBefore > 0 && <small className="muted">{count === "agora" ? `${brl(spentBefore)} gastos antes ficam de fora` : `inclui ${brl(spentBefore)} já gastos hoje`}</small>}
          </div>
        )}
        <div className="field"><span>Posso gastar até</span><MoneyInput value={v} onChange={setV} autoFocus label="Limite do dia" /></div>
        {typeof Notification !== "undefined" && Notification.permission === "denied" && (
          <p className="small neg" style={{ margin: 0 }}>As notificações do Grana estão bloqueadas neste aparelho: a barra aparece só no Início.</p>
        )}
        <button type="submit" className="btn primary" disabled={!cents}>Salvar limite</button>
        {current != null && <button type="button" className="btn ghost" onClick={remove}><Icon name="Trash" size={16} /> Tirar o limite {date === s.today ? "de hoje" : "desse dia"}</button>}
      </form>
    </Sheet>
  );
}
