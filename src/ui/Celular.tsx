// Notificações dos bancos pelo celular: monta o macro do MacroDroid pronto para importar (ou mostra o corpo para montar à mão).
import { useEffect, useState } from "react";
import { firebaseConfig } from "../data/firebase-config.ts";
import { useStore } from "../data/store.tsx";
import { BANKS, bankName } from "../domain/banks.ts";
import { buildMacro, inboxBody, inboxUrl } from "../domain/macro.ts";
import { download as downloadFile } from "./download.ts";
import { Icon } from "./icons.tsx";
import { useToast } from "./kit.tsx";

const REPO = "vivicius/grana";

export function Celular() {
  const s = useStore();
  const toast = useToast();
  const [uid, setUid] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [manual, setManual] = useState(false);
  const [token, setToken] = useState("");
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  useEffect(() => {
    if (s.mode === "firebase") import("../data/firestore.ts").then((m) => setUid(m.firebase().auth.currentUser?.uid ?? null));
  }, [s.mode]);
  if (s.mode !== "firebase") return null;
  const key = s.settings.notifKey && s.settings.notifKey.length >= 32 ? s.settings.notifKey : null;
  const mine = [...new Set(s.accounts.filter((a) => !a.archived && (a.type === "conta" || a.type === "cartao") && BANKS.some((b) => b.id === a.bank)).map((a) => a.bank!))];
  const banks = picked ?? (mine.length ? mine : ["nubank"]);
  const orphan = banks.filter((b) => mine.length > 0 && !s.accounts.some((a) => a.bank === b && a.type === "conta"));
  // primeiro os que já usa, depois os mais comuns; o resto num toque
  const shown = [...BANKS].sort((a, b) => Number(mine.includes(b.id)) - Number(mine.includes(a.id))).slice(0, all ? undefined : Math.max(9, mine.length));
  const makeKey = () => {
    const b = crypto.getRandomValues(new Uint8Array(24));
    s.setSettings({ notifKey: btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") });
    setSure(false);
  };
  const p = firebaseConfig.projectId;
  const copy = (t: string, what: string) => navigator.clipboard.writeText(t).then(() => toast(`${what} copiado`), () => toast("Não consegui copiar"));
  const download = () => {
    try {
      downloadFile("Grana.macro", buildMacro({ projectId: p, uid: uid!, key: key!, banks, githubToken: token, repo: REPO }), "application/octet-stream");
      setToken("");
      toast("Macro baixada: agora abra o MacroDroid e importe");
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <section className="card s12 stack-sm" id="celular">
      <h2>Notificações do celular</h2>
      <p className="muted small" style={{ margin: 0 }}>O aplicativo MacroDroid lê os avisos dos bancos e manda pra cá. Compras e Pix viram lançamento sozinhos, cada um na conta do seu banco. O que der dúvida fica em Importar para você revisar.</p>
      {!key ? (
        <button className="btn primary" style={{ alignSelf: "flex-start" }} onClick={makeKey}><Icon name="Key" size={16} /> Começar</button>
      ) : (
        <>
          <div className="field"><span>De quais bancos?</span>
            <div className="chips">
              {shown.map((b) => {
                const on = banks.includes(b.id);
                return <button key={b.id} type="button" aria-pressed={on} className={`chip c-${b.color} ${on ? "on" : ""}`} onClick={() => setPicked(on ? banks.filter((x) => x !== b.id) : [...banks, b.id])}><Icon name={on ? "Check" : "Plus"} size={14} />{b.name}</button>;
              })}
              {!all && <button type="button" className="chip" onClick={() => setAll(true)}>Mais bancos…</button>}
            </div>
          </div>
          {orphan.length > 0 && <p className="small" style={{ margin: 0 }}><Icon name="Warning" size={14} /> Sem conta de {orphan.map(bankName).join(", ")} cadastrada aqui: os avisos vão ficar para revisar. Crie a conta em <a href="#/ajustes/contas">Contas</a> e escolha o banco nela.</p>}
          <label className="field"><span>Chave do robô, para lançar na hora (opcional)</span>
            <input className="input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Cole aqui a chave do GitHub" />
            <small className="muted">Sem ela, o que chega com o app fechado só entra quando você abre o app ou quando o robô passa, o que pode levar horas. A chave vai dentro da macro e não fica guardada aqui.</small>
          </label>
          <button className="btn primary" style={{ alignSelf: "flex-start" }} disabled={!uid || !banks.length} onClick={download}><Icon name="DownloadSimple" size={17} /> Baixar a macro pronta</button>
          <ol className="steps small">
            <li>Faça isto <b>no celular que recebe os avisos</b>, com esta mesma conta Google.</li>
            <li>Instale o <b>MacroDroid</b> pela Play Store e abra uma vez.</li>
            <li>No MacroDroid, abra <b>Exportar/Importar</b>, toque em <b>Importar</b> e escolha o arquivo <b>Grana.macro</b> em Downloads.</li>
            <li>Ele vai pedir <b>acesso às notificações</b>: permita. Confira se a macro “Grana: avisos dos bancos” está ligada.</li>
            <li>Nas configurações do Android, deixe a bateria do MacroDroid <b>sem restrição</b>, senão o celular desliga ele.</li>
            <li>Para testar, faça um Pix de R$ 0,01 e abra o Grana.</li>
          </ol>
          <p className="muted tiny" style={{ margin: 0 }}>O arquivo tem a sua chave: não mande para ninguém e apague dos Downloads depois de importar.</p>
          <div className="row wrap" style={{ gap: 6 }}>
            <button className="btn sm ghost" aria-expanded={manual} onClick={() => setManual(!manual)}><Icon name="Wrench" size={15} /> Prefiro montar à mão</button>
            <button className="btn sm ghost" onClick={() => (sure ? makeKey() : setSure(true))}><Icon name="ArrowsClockwise" size={15} /> {sure ? "Trocar mesmo? O MacroDroid para até você importar a macro nova" : "Trocar a chave do celular"}</button>
          </div>
          {manual && (
            <div className="stack-sm">
              <p className="small" style={{ margin: 0 }}>No MacroDroid, ação <b>Requisição HTTP</b>, método <b>POST</b>, tipo <b>application/json</b>. Copie aqui no celular e cole lá:</p>
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={() => copy(inboxUrl(p), "Endereço")}><Icon name="Copy" size={15} /> Copiar endereço</button>
                <button className="btn sm" disabled={!uid} onClick={() => copy(inboxBody({ projectId: p, uid: uid!, key }), "Corpo")}><Icon name="Copy" size={15} /> Copiar corpo</button>
              </div>
              <p className="muted tiny" style={{ margin: 0 }}>O corpo já vem com os textos mágicos (título, texto, aplicativo e a hora em milissegundos).</p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
