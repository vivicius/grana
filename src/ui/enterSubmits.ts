// Enter confirma em qualquer campo: aperta o botão principal da janela/cartão em volta.
// Formulários (<form>) já fazem isso nos campos de texto; aqui entram também as listas, as caixinhas de marcar
// e os botões de escolha. Só o texto de várias linhas fica de fora (nele Enter pula a linha; Ctrl+Enter salva).
const SCOPE = ".sheet, .card, section, [role=dialog]";

export function primaryFor(input: HTMLElement): HTMLButtonElement | null {
  const scope = input.closest(SCOPE);
  if (!scope) return null;
  const btns = [...scope.querySelectorAll<HTMLButtonElement>("button.btn.primary")].filter((b) => !b.disabled && b.offsetParent !== null);
  return btns.length ? btns[btns.length - 1] : null;
}

/** A lista está aberta na tela? Aí o Enter é para escolher o item, não para salvar. */
const isListOpen = (s: HTMLSelectElement) => { try { return s.matches(":open"); } catch { return false; } };

export function onEnterKey(e: KeyboardEvent) {
  if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  const t = e.target as HTMLElement | null;
  if (t instanceof HTMLTextAreaElement) { if (!e.ctrlKey) return; }
  else if (e.ctrlKey) return;
  else if (t instanceof HTMLInputElement) {
    if (["button", "submit", "file", "color"].includes(t.type)) return;
    if (t.form && !["checkbox", "radio"].includes(t.type)) return; // o próprio formulário salva
  } else if (t instanceof HTMLSelectElement) {
    if (isListOpen(t)) return;
  } else if (!(t instanceof HTMLButtonElement && t.getAttribute("role") === "radio" && t.getAttribute("aria-checked") === "true")) return;
  const btn = primaryFor(t);
  if (!btn) return;
  e.preventDefault();
  t.blur(); // garante que o último valor digitado já entrou no estado
  setTimeout(() => btn.click(), 0);
}
