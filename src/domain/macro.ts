// Monta o arquivo que o MacroDroid importa pronto (macro "Grana"): lê os avisos dos bancos e manda para a caixa de entrada.
// O arquivo leva a chave do celular da pessoa: é feito no aparelho dela e não passa por servidor nenhum.
// Formato conferido com macros exportadas do MacroDroid 5 (gatilho NotificationTrigger, ação HttpRequestAction).
import { BANKS } from "./banks.ts";

export interface MacroInput {
  projectId: string;
  uid: string;
  key: string; // a chave do celular (Ajustes > Notificações do celular)
  banks: string[]; // ids de src/domain/banks.ts
  githubToken?: string; // opcional: chama o robô na hora, com o app fechado
  repo?: string;
}

export const inboxUrl = (projectId: string) => `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;

/** Corpo da requisição. Os nomes entre chaves são os "textos mágicos" que o MacroDroid troca na hora. */
export function inboxBody(i: Pick<MacroInput, "projectId" | "uid" | "key">, t = { id: "{system_time_ms}", app: "{not_app_name}", title: "{not_title}", text: "{notification}" }): string {
  const s = (v: string) => ({ stringValue: v });
  return JSON.stringify({ writes: [{
    update: {
      name: `projects/${i.projectId}/databases/(default)/documents/users/${i.uid}/inbox/ntf_${t.id}`,
      fields: { type: s("notificacao"), chave: s(i.key), app: s(t.app), title: s(t.title), text: s(t.text) },
    },
    updateTransforms: [{ fieldPath: "u", setToServerValue: "REQUEST_TIME" }],
    currentDocument: { exists: false },
  }] });
}

// identificadores do MacroDroid: números grandes e negativos. Até 2^53 para o JavaScript não arredondar.
const guid = (rand: () => number) => -Math.floor(1e15 + rand() * 7e15);

function httpAction(id: number, url: string, body: string, headers: [string, string][], wait: boolean) {
  return {
    requestConfig: {
      allFilesAccessPath: "", allowAnyCertificate: false, basicAuthEnabled: false, basicAuthPassword: "", basicAuthUsername: "", blockNextAction: wait,
      clientCertEnabled: false, clientCertKeyStoreDisplayName: "", clientCertKeyStoreUri: "", clientCertPassword: "",
      contentBodyDynamicFileName: "", contentBodyFileDisplayName: "", contentBodyFileUri: "", contentBodyFolderDisplayName: "", contentBodyFolderUri: "",
      contentBodySource: 0, contentBodyText: body, contentType: "application/json", followRedirects: true,
      headerParams: headers.map(([paramName, paramValue]) => ({ paramName, paramValue })),
      localFileUri: "", maxTotalDurationSeconds: 3600, prettifyJson: false, proxyEnabled: false, proxyHost: "", proxyPort: 8080, proxyType: 0, queryParams: [],
      requestTimeOutSeconds: 30, requestType: 1, saveResponseAllFilesAccessPath: "", saveResponseFileName: "", saveResponseFolderPathDisplayName: "", saveResponseFolderPathUri: "",
      saveResponseType: 0, saveResponseUseAllFilesAccess: false, saveReturnCodeToVariable: false, saveReturnHeadersToVariable: false,
      urlToOpen: url, useAllFilesAccess: false, useLocalFileUri: false, useStaticContentBodyFile: true,
    },
    disableLogging: false, m_SIGUID: id, m_classType: "HttpRequestAction", m_comment: "", m_constraintList: [], m_isDisabled: false, m_isOrCondition: false,
  };
}

export function buildMacro(i: MacroInput, now = Date.now(), rand: () => number = Math.random): string {
  const banks = BANKS.filter((b) => i.banks.includes(b.id));
  if (!banks.length) throw new Error("Escolha pelo menos um banco.");
  if (i.key.length < 32 || !i.uid) throw new Error("Falta a chave do celular.");
  const apps = banks.flatMap((b) => b.apps.map((pkg) => ({ pkg, name: b.name })));
  const actions = [httpAction(guid(rand), inboxUrl(i.projectId), inboxBody(i), [], true)];
  const token = i.githubToken?.trim();
  if (token && i.repo) {
    actions.push(httpAction(guid(rand), `https://api.github.com/repos/${i.repo}/actions/workflows/robo.yml/dispatches`, JSON.stringify({ ref: "main", inputs: { job: "celular" } }),
      [["Authorization", `Bearer ${token}`], ["Accept", "application/vnd.github+json"]], false));
  }
  return JSON.stringify({
    globalVariables: [],
    macro: {
      aiGenerated: 0, breakpoints: [], disabledTimestamp: 0, exportedActionBlocks: [], forceEvenIfNotEnabledTimestamp: 0,
      isActionBlock: false, isExtra: false, isFavourite: false, lastEditedTimestamp: now, localVariables: [], localVarsAlphabetical: true,
      m_GUID: guid(rand),
      m_actionList: actions,
      m_category: "Grana", m_completed: true, m_constraintList: [],
      m_description: "Manda os avisos dos bancos para o Grana. Feita em Ajustes > Notificações do celular.",
      m_descriptionOpen: false, m_enabled: true, m_excludeLog: false, m_headingColor: -11382190, m_isOrCondition: false, m_name: "Grana: avisos dos bancos",
      m_triggerList: [{
        enableRegex: false, ignoreCase: true,
        m_applicationNameList: apps.map((a) => a.name), m_exactMatch: false, m_excludeApps: false, m_excludes: false, m_ignoreOngoing: true, m_option: 0,
        m_packageNameList: apps.map((a) => a.pkg), m_soundOption: 0, m_supressMultiples: false, m_textContent: "",
        matchOptionMessage: 0, matchOptionTitle: 0, separateTitleAndMessage: false,
        disableLogging: false, m_SIGUID: guid(rand), m_classType: "NotificationTrigger", m_comment: "", m_constraintList: [], m_isDisabled: false, m_isOrCondition: false,
      }],
    },
    macroExportVersion: 1,
  }, null, 1);
}
