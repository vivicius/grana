/** "Pagamento - Luz Distribuidora" -> "PAGAMENTO - LUZ DISTRIBUIDORA" */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Hash curto e estável (FNV-1a 32 bits, base 36) para montar ids determinísticos. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** "VIACAO CENTRAL" -> "Viacao Central" */
export const titleCase = (s: string) => s.toLowerCase().replace(/(^|\s|\/)\S/g, (c) => c.toUpperCase());
