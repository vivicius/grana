// Páginas que o app baixa só quando você abre. Se saiu uma versão nova com o app aberto, os arquivos da antiga
// somem do site e a página não carrega: aqui o app se recarrega sozinho (na mesma aba do menu) e pega a nova.
import { type ComponentType, lazy } from "react";
import { canReload } from "../domain/reload.ts";

const KEY = "grana2:recarregou";

type Page = { default: ComponentType };
const loaders: (() => Promise<Page>)[] = [];

export function lazyPage(load: () => Promise<Page>) {
  loaders.push(load);
  return lazy(() => load().catch((e) => {
    if (!navigator.onLine || !canReload(sessionStorage.getItem(KEY), Date.now())) throw e;
    sessionStorage.setItem(KEY, String(Date.now()));
    location.reload();
    return new Promise<Page>(() => {}); // fica em "Abrindo…" até recarregar
  }));
}

/** Baixa as outras páginas logo depois de abrir: trocar de aba fica na hora, funciona sem internet e não depende da versão no site. */
export async function preloadPages() {
  for (const load of loaders) await load().catch(() => { /* tenta de novo quando você abrir a página */ });
}
