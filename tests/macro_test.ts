import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import { BANKS } from "../src/domain/banks.ts";
import { buildMacro } from "../src/domain/macro.ts";

const base = { projectId: "proj", uid: "uid123", key: "k".repeat(32), banks: ["bradesco", "nubank"] };

Deno.test("macro para importar: um gatilho com os aplicativos escolhidos e a requisição pronta", () => {
  const m = JSON.parse(buildMacro(base)).macro;
  assertEquals(m.m_triggerList.length, 1);
  assertEquals(m.m_triggerList[0].m_packageNameList, ["com.nu.production", "com.bradesco", "br.com.bradesco.cartoes"]);
  assertEquals(m.m_triggerList[0].m_applicationNameList.length, 3);
  assertEquals(m.m_actionList.length, 1); // sem a chave do GitHub, só manda
  const r = m.m_actionList[0].requestConfig;
  assertEquals([r.requestType, r.contentType, r.urlToOpen, r.blockNextAction], [1, "application/json", "https://firestore.googleapis.com/v1/projects/proj/databases/(default)/documents:commit", true]);
  const w = JSON.parse(r.contentBodyText).writes[0];
  assertEquals(w.update.name, "projects/proj/databases/(default)/documents/users/uid123/inbox/ntf_{system_time_ms}");
  assertEquals(Object.keys(w.update.fields).sort(), ["app", "chave", "text", "title", "type"]); // só o que as regras do Firebase aceitam
  assertEquals(w.update.fields.app.stringValue, "{not_app_name}");
  const ids = [m.m_GUID, m.m_triggerList[0].m_SIGUID, r && m.m_actionList[0].m_SIGUID];
  assert(ids.every((x) => Number.isSafeInteger(x) && x < 0) && new Set(ids).size === 3);
});

Deno.test("com a chave do GitHub, chama o robô na hora; sem banco ou sem chave, avisa", () => {
  const m = JSON.parse(buildMacro({ ...base, githubToken: " tok ", repo: "dono/app" })).macro;
  const r = m.m_actionList[1].requestConfig;
  assertEquals([r.urlToOpen, r.contentBodyText, r.headerParams[0].paramValue], ["https://api.github.com/repos/dono/app/actions/workflows/robo.yml/dispatches", '{"ref":"main","inputs":{"job":"celular"}}', "Bearer tok"]);
  assertThrows(() => buildMacro({ ...base, banks: [] }));
  assertThrows(() => buildMacro({ ...base, key: "curta" }));
});

Deno.test("cada banco tem aplicativo e nenhum pacote se repete", () => {
  const all = BANKS.flatMap((b) => b.apps);
  assertEquals(new Set(all).size, all.length);
  assert(BANKS.every((b) => b.apps.length > 0));
});
