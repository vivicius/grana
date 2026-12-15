// Enter num campo de texto confirma: aperta o botão principal da janela/cartão em volta.
// Formulários (<form>) já fazem isso sozinhos e ficam de fora; textarea e select também.
const SCOPE = ".sheet, .card, section, [role=dialog]";

export function primaryFor(input: HTMLElement): HTMLButtonElement | null {
  const scope = input.closest(SCOPE);
  if (!scope) return null;
  const btns = [...scope.querySelectorAll<HTMLButtonElement>("button.btn.primary")].filter((b) => !b.disabled && b.offsetParent !== null);
  return btns.length ? btns[btns.length - 1] : null;
}

export function onEnterKey(e: KeyboardEvent) {
  if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
  const t = e.target as HTMLElement | null;
  if (!(t instanceof HTMLInputElement)) return;
  if (["checkbox", "radio", "button", "submit", "file", "range", "color"].includes(t.type) || t.form) return;
  const btn = primaryFor(t);
  if (!btn) return;
  e.preventDefault();
  t.blur(); // garante que o último valor digitado já entrou no estado
  setTimeout(() => btn.click(), 0);
}
