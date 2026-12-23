// Moldura do app: menu lateral (PC), barra de baixo (celular), rotas e a folha de lançar.
import { createContext, Suspense, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useStore } from "../data/store.tsx";
import { billStatus, instancesFor } from "../domain/bills.ts";
import { monthOf } from "../domain/dates.ts";
import { boletoNotice } from "../domain/boletos.ts";
import { notificationPreset } from "../domain/notify.ts";
import type { Tx } from "../domain/types.ts";
import { Icon } from "./icons.tsx";
import { SyncBadge } from "./kit.tsx";
import TxSheet, { type TxPreset } from "./TxSheet.tsx";
import { type TradeRequest, TradeSheet } from "./TradeSheet.tsx";
import { tradeOfTx } from "../domain/tradeplan.ts";
import { onEnterKey } from "./enterSubmits.ts";
import { NotificationInbox } from "./NotificationInbox.tsx";
import { DayLimitWatcher } from "./DayLimit.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { lazyPage, preloadPages } from "./pageLoad.ts";
import { MovedBanner } from "./Moved.tsx";
import Inicio from "../pages/Inicio.tsx";

const Lancamentos = lazyPage(() => import("../pages/Lancamentos.tsx"));
const Cartao = lazyPage(() => import("../pages/Cartao.tsx"));
const Contas = lazyPage(() => import("../pages/Contas.tsx"));
const Investimentos = lazyPage(() => import("../pages/Investimentos.tsx"));
const Mercado = lazyPage(() => import("../pages/Mercado.tsx"));
const Planejamento = lazyPage(() => import("../pages/Planejamento.tsx"));
const Aprender = lazyPage(() => import("../pages/Aprender.tsx"));
const Ajustes = lazyPage(() => import("../pages/Ajustes.tsx"));
const Importar = lazyPage(() => import("../pages/Importar.tsx"));
const Comecar = lazyPage(() => import("../pages/Comecar.tsx"));
const Mais = lazyPage(() => import("../pages/Mais.tsx"));

export type Route = "inicio" | "lancamentos" | "cartao" | "contas" | "investimentos" | "mercado" | "planejamento" | "aprender" | "ajustes" | "importar" | "mais";

export const NAV: [Route, string, string][] = [
  ["inicio", "House", "Início"],
  ["lancamentos", "ListBullets", "Lançamentos"],
  ["cartao", "CreditCard", "Cartão"],
  ["investimentos", "PiggyBank", "Investimentos"],
  ["contas", "Receipt", "Contas a pagar"],
  ["mercado", "CurrencyBtc", "Mercado"],
  ["planejamento", "ChartBar", "Planejamento"],
  ["importar", "UploadSimple", "Importar extrato"],
  ["aprender", "BookOpen", "Aprender"],
  ["ajustes", "Gear", "Ajustes"],
];

/** O que fica na barra de baixo do celular; o resto está no Mais, no topo. */
const BAR: Route[] = ["inicio", "lancamentos", "cartao", "investimentos"];

const parse = (): { route: Route; arg: string | null } => {
  const [r, arg] = location.hash.replace(/^#\/?/, "").split("/");
  const route = (NAV.some(([k]) => k === r) || r === "mais" ? r : "inicio") as Route;
  return { route, arg: arg ? decodeURIComponent(arg) : null };
};
export const go = (route: Route, arg?: string) => { location.hash = `/${route}${arg ? "/" + encodeURIComponent(arg) : ""}`; };

interface Ui { openTx: (p?: TxPreset) => void; editTx: (t: Tx) => void; openTrade: (t: TradeRequest) => void; arg: string | null }
const UiCtx = createContext<Ui>({ openTx: () => {}, editTx: () => {}, openTrade: () => {}, arg: null });
export const useUi = () => useContext(UiCtx);

export default function Shell() {
  const s = useStore();
  const [{ route, arg }, setLoc] = useState(parse);
  const [sheet, setSheet] = useState<{ preset?: TxPreset; tx?: Tx } | null>(null);
  const [trade, setTrade] = useState<TradeRequest | null>(null);
  const [pending, setPending] = useState<string | null>(null); // notificação para revisar que pediu a tela de lançar
  useEffect(() => {
    addEventListener("keydown", onEnterKey);
    // fora dos campos: L abre "Lançar", C abre compra/venda
    const quickKeys = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || t.matches?.("input, textarea, select") || document.querySelector(".sheet")) return;
      const k = e.key.toLowerCase();
      if (k === "l") { e.preventDefault(); setSheet({}); }
      if (k === "c") { e.preventDefault(); setTrade({ side: "compra", many: true }); }
    };
    addEventListener("keydown", quickKeys);
    return () => { removeEventListener("keydown", onEnterKey); removeEventListener("keydown", quickKeys); };
  }, []);

  useEffect(() => {
    // "#/lancar" (atalho do ícone no Android) abre direto a tela de lançar;
    // "#/lancar/<id>" (toque no aviso "Para revisar") abre já preenchida com aquela notificação
    const quick = () => {
      if (!location.hash.startsWith("#/lancar")) return false;
      const id = decodeURIComponent(location.hash.replace(/^#\/lancar\/?/, ""));
      history.replaceState(null, "", "#/inicio");
      setLoc(parse());
      if (id) setPending(id);
      else setSheet({});
      return true;
    };
    quick();
    const on = () => { if (quick()) return; setLoc(parse()); setSheet(null); setTrade(null); scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);

  // com os dados na tela, baixa as outras páginas sem pressa
  useEffect(() => {
    if (!s.ready) return;
    const t = setTimeout(preloadPages, 1500);
    return () => clearTimeout(t);
  }, [s.ready]);

  // espera os dados chegarem para montar o lançamento da notificação
  useEffect(() => {
    if (!pending || !s.ready) return;
    setPending(null);
    const item = s.inbox.find((i) => i.id === pending && i.type === "notificacao");
    if (item && boletoNotice(item.title ?? "", item.text ?? "")) go("contas"); // boleto novo é conta a pagar, não gasto
    else if (item) setSheet({ preset: { ...notificationPreset(item, s), inboxId: item.id } });
    else go("importar"); // já foi resolvida (em outro aparelho, por exemplo)
  }, [pending, s.ready, s.inbox]); // eslint-disable-line react-hooks/exhaustive-deps

  // tema: segue o sistema ou o que ele escolheu
  useEffect(() => {
    const pref = s.settings.theme ?? "auto";
    localStorage.setItem("grana2:theme", pref);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const t = pref === "auto" ? (mq.matches ? "dark" : "light") : pref;
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#16140f" : "#fff4e2");
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [s.settings.theme]);

  const billsDue = useMemo(() => {
    const m = monthOf(s.today);
    return instancesFor(m, s.bills, s.billInstances).filter((i) => {
      const st = billStatus(i, s.billById.get(i.billId ?? ""), s.today);
      return st === "atrasada" || st === "hoje";
    }).length;
  }, [s.bills, s.billInstances, s.billById, s.today]);

  const ui = useMemo<Ui>(() => ({
    openTx: (preset) => setSheet({ preset }),
    // o lançamento que é o pagamento de uma compra de cripto/ação abre a compra (muda os dois juntos)
    editTx: (tx) => { const t = tradeOfTx(tx, s.accounts); if (t) setTrade(t); else setSheet({ tx }); },
    openTrade: setTrade, arg,
  }), [arg, s.accounts]);
  const badge = (r: Route) => (r === "contas" && billsDue ? billsDue : r === "importar" && s.inbox.filter((i) => i.type === "extrato" || i.type === "notificacao").length) || null;
  const title = NAV.find(([k]) => k === route)?.[2] ?? "Mais";

  let page: ReactNode;
  switch (route) {
    case "lancamentos": page = <Lancamentos />; break;
    case "cartao": page = <Cartao />; break;
    case "contas": page = <Contas />; break;
    case "investimentos": page = <Investimentos />; break;
    case "mercado": page = <Mercado />; break;
    case "planejamento": page = <Planejamento />; break;
    case "aprender": page = <Aprender />; break;
    case "ajustes": page = <Ajustes />; break;
    case "importar": page = <Importar />; break;
    case "mais": page = <Mais />; break;
    default: page = s.accounts.length ? <Inicio /> : <Comecar />;
  }

  const themeNext = () => {
    const cur = document.documentElement.dataset.theme;
    s.setSettings({ theme: cur === "dark" ? "light" : "dark" });
  };

  return (
    <UiCtx.Provider value={ui}>
      <div className="app">
        <aside className="side">
          <div className="logo"><span className="logo-mark"><Icon name="Coins" size={19} /></span> Grana</div>
          <button className="btn primary new" title="Atalho: tecla L" onClick={() => setSheet({})}><Icon name="Plus" size={18} /> Lançar</button>
          {NAV.map(([k, icon, label]) => (
            <a key={k} href={`#/${k}`} className={route === k ? "on" : ""} aria-current={route === k ? "page" : undefined}>
              <Icon name={icon} size={19} /> <span className="grow">{label}</span>
              {badge(k) ? <span className="pill">{badge(k)}</span> : null}
            </a>
          ))}
          <div className="side-foot">
            <SyncBadge sync={s.sync} mode={s.mode} />
            <button className="btn sm ghost" onClick={themeNext}><Icon name={document.documentElement.dataset.theme === "dark" ? "Sun" : "Moon"} size={16} /> Tema</button>
          </div>
        </aside>

        <main className="main">
          <div className="topbar mobile-only">
            {route === "inicio" ? <div className="logo"><span className="logo-mark"><Icon name="Coins" size={19} /></span> Grana</div> : <h1>{title}</h1>}
            <div className="row" style={{ gap: 8 }}>
              <SyncBadge sync={s.sync} mode={s.mode} />
              {(route === "inicio" || route === "mais") && <button className="icon-btn sm" onClick={themeNext} aria-label="Trocar tema"><Icon name={document.documentElement.dataset.theme === "dark" ? "Sun" : "Moon"} size={17} /></button>}
              <a href="#/mais" className={`top-more ${BAR.includes(route) ? "" : "on"}`} aria-current={route === "mais" ? "page" : undefined}>
                <span className="nav-ico"><Icon name="SquaresFour" size={17} />{billsDue > 0 && <i className="dot" role="img" aria-label="tem conta vencendo ou atrasada" />}</span>Mais
              </a>
            </div>
          </div>
          <MovedBanner />
          {s.mode === "local" && route === "inicio" && (
            <div className="banner c-lilas" style={{ marginBottom: 14 }}><Icon name="Info" /> Modo demonstração: os dados ficam só neste navegador até o Firebase ser configurado.</div>
          )}
          {s.sync.error && <div className="banner c-salmao" style={{ marginBottom: 14 }}><Icon name="Warning" /> {s.sync.error}</div>}
          {!s.ready ? <p className="muted">Carregando…</p> : <ErrorBoundary key={route}><Suspense fallback={<p className="muted">Abrindo…</p>}>{page}</Suspense></ErrorBoundary>}
        </main>

        <nav className="bottom-nav" aria-label="Navegação">
          <a href="#/inicio" className={route === "inicio" ? "on" : ""}><Icon name="House" size={22} />Início</a>
          <a href="#/lancamentos" className={route === "lancamentos" ? "on" : ""}><Icon name="ListBullets" size={22} />Lançamentos</a>
          <button className="plus" onClick={() => setSheet({})} aria-label="Lançar"><Icon name="Plus" size={30} /></button>
          <a href="#/cartao" className={route === "cartao" ? "on" : ""}><Icon name="CreditCard" size={22} />Cartão</a>
          <a href="#/investimentos" className={route === "investimentos" ? "on" : ""}><Icon name="PiggyBank" size={22} />Investimentos</a>
        </nav>
      </div>
      {sheet && <TxSheet tx={sheet.tx} preset={sheet.preset} onClose={() => setSheet(null)} />}
      {trade && <TradeSheet key={trade.trade?.id ?? trade.side} {...trade} onClose={() => setTrade(null)} />}
      <NotificationInbox />
      <DayLimitWatcher />
    </UiCtx.Provider>
  );
}
