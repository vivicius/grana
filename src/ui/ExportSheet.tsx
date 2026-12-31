// Exportar despesas por categoria: escolhe os meses e as contas (cartão também) e leva em texto, planilha ou PDF.
import { useMemo, useState } from "react";
import { useStore } from "../data/store.tsx";
import { accountLabel } from "../domain/banks.ts";
import { monthName, monthOf, monthRange, monthShort, shiftMonth } from "../domain/dates.ts";
import { brl } from "../domain/money.ts";
import { spendPdf } from "../domain/pdf.ts";
import { pctLabel, reportFile, spendAccounts, spendMonths, spendReport, spends, spendText } from "../domain/spendreport.ts";
import { spendXlsx } from "../domain/xlsx.ts";
import { download } from "./download.ts";
import { Icon } from "./icons.tsx";
import { CatDot, Seg, Sheet, useToast } from "./kit.tsx";

type Format = "texto" | "planilha" | "pdf";
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

export function ExportSheet({ month, accountId, onClose }: { month?: string; accountId?: string | null; onClose: () => void }) {
  const s = useStore();
  const toast = useToast();
  const now = monthOf(s.today);
  const [range, setRange] = useState({ from: month ?? now, to: month ?? now });
  const accs = useMemo(() => spendAccounts(s.accounts, s.txs), [s.accounts, s.txs]);
  const [picked, setPicked] = useState<string[]>(accountId && accs.some((a) => a.id === accountId) ? [accountId] : []); // vazio = todas
  const [details, setDetails] = useState(true);
  const [format, setFormat] = useState<Format>("texto");

  const span = useMemo(() => spendMonths(s.txs, s.accounts, now), [s.txs, s.accounts, now]);
  const months = useMemo(() => {
    const min = [span.first, shiftMonth(now, -1), range.from].sort()[0], max = [span.last, range.to].sort()[1];
    return monthRange(min, max).reverse();
  }, [span, now, range]);
  const report = useMemo(() => spendReport({ txs: s.txs, accounts: s.accounts, categories: s.categories, accountIds: picked, ...range }), [s.txs, s.accounts, s.categories, picked, range]);
  const text = useMemo(() => (format === "texto" ? spendText(report, details) : ""), [format, report, details]);

  const quick: [string, string, string][] = [[cap(monthName(now)), now, now], [cap(monthName(shiftMonth(now, -1))), shiftMonth(now, -1), shiftMonth(now, -1)], ["Tudo", span.first, span.last]];
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const save = (kind: "txt" | "xlsx" | "pdf") => {
    try {
      const name = reportFile(report, kind);
      if (kind === "txt") download(name, spendText(report, details), "text/plain;charset=utf-8");
      else if (kind === "xlsx") download(name, spendXlsx(report, details), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      else download(name, spendPdf(report, details, s.today), "application/pdf");
      toast(`${name} baixado`);
    } catch { toast("Não consegui montar o arquivo"); }
  };
  const copy = () => navigator.clipboard.writeText(text).then(() => toast("Texto copiado"), () => toast("Não consegui copiar"));
  const empty = !report.count;

  const monthSelect = (label: string, value: string, set: (m: string) => void) => (
    <label className="field"><span>{label}</span>
      <select className="select" value={value} onChange={(e) => set(e.target.value)}>{months.map((m) => <option key={m} value={m}>{cap(monthShort(m))}/{m.slice(0, 4)}</option>)}</select>
    </label>
  );

  return (
    <Sheet title="Exportar despesas" onClose={onClose}>
      <div className="stack">
        <div className="stack-sm">
          <div className="chips">
            {quick.map(([label, from, to]) => {
              const on = range.from === from && range.to === to;
              return <button key={label} type="button" className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => setRange({ from, to })}>{label}</button>;
            })}
          </div>
          <div className="grid2">
            {monthSelect("De", range.from, (m) => setRange((r) => ({ from: m, to: m > r.to ? m : r.to })))}
            {monthSelect("Até", range.to, (m) => setRange((r) => ({ from: m < r.from ? m : r.from, to: m })))}
          </div>
        </div>

        <div className="field" role="group" aria-label="De quais contas">
          <span>De quais contas</span>
          <div className="chips">
            <button type="button" className={`chip ${picked.length ? "" : "on"}`} aria-pressed={!picked.length} onClick={() => setPicked([])}>Todas</button>
            {accs.map((a) => (
              <button key={a.id} type="button" className={`chip c-${a.color} ${picked.includes(a.id) ? "on" : ""}`} aria-pressed={picked.includes(a.id)} onClick={() => toggle(a.id)}><Icon name={a.icon} size={15} />{accountLabel(a)}</button>
            ))}
          </div>
          {report.hasCard && <small className="muted">O cartão conta no mês em que a fatura vence, como em Lançamentos.</small>}
        </div>

        <div className="field"><span>Mostrar</span><Seg value={details ? "sim" : "nao"} onChange={(v) => setDetails(v === "sim")} options={[["sim", "Cada gasto"], ["nao", "Só os totais"]]} /></div>
        <div className="field"><span>Formato</span><Seg<Format> value={format} onChange={setFormat} options={[["texto", "Texto"], ["planilha", "Planilha"], ["pdf", "PDF"]]} /></div>

        <section className="card flat" aria-live="polite">
          <div className="between"><b>{empty ? "Nenhuma despesa" : spends(report.count)}</b><b className="money">{brl(report.total)}</b></div>
          {format === "texto" && !empty
            ? <textarea className="input export-text" readOnly value={text} rows={8} aria-label="Texto pronto" />
            : (
              <ul className="list export-cats">
                {report.groups.map((g) => (
                  <li key={g.id ?? "none"} className="small"><div className="between"><span className="row" style={{ gap: 7 }}><CatDot cat={s.catById.get(g.id ?? "")} size={24} />{g.name}<span className="muted">{pctLabel(g.pct)}</span></span><b className="money">{brl(g.amount)}</b></div>
                    {g.parts.map((p) => <div key={p.name} className="between muted export-part"><span>{p.name}</span><span className="money">{brl(p.amount)}</span></div>)}
                  </li>
                ))}
              </ul>
            )}
        </section>

        <div className="sheet-foot row">
          {format === "texto" ? (
            <>
              <button className="btn" disabled={empty} onClick={() => save("txt")}><Icon name="DownloadSimple" size={17} /> Baixar</button>
              <button className="btn primary grow" disabled={empty} onClick={copy}><Icon name="Copy" size={17} /> Copiar texto</button>
            </>
          ) : (
            <button className="btn primary wide" disabled={empty} onClick={() => save(format === "pdf" ? "pdf" : "xlsx")}><Icon name="DownloadSimple" size={17} /> Baixar {format === "pdf" ? "PDF" : "planilha"}</button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
