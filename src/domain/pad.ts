// Teclado de números do app: o que cada tecla faz no texto do campo. Puro, para testar.
const OP = /[+\-*/×÷]/;
export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "," | "+" | "-" | "×" | "/" | "apaga" | "limpa";

/** Aplica a tecla na posição do cursor (a..b é o trecho selecionado). Devolve o texto novo e onde o cursor fica. */
export function pressKey(value: string, key: PadKey, a = value.length, b = a): { value: string; at: number } {
  if (key === "limpa") return { value: "", at: 0 };
  const head = value.slice(0, a), tail = value.slice(b);
  if (key === "apaga") {
    const h = a === b ? head.slice(0, -1) : head;
    return { value: h + tail, at: h.length };
  }
  let h = head, k: string = key;
  if (OP.test(key)) {
    h = head.replace(/[+\-*/×÷\s]+$/, ""); // dois sinais seguidos: vale o último
    if (!h) return { value, at: a };
  } else if (key === ",") {
    const num = /[\d.,]*$/.exec(head)![0];
    if (num.includes(",")) return { value, at: a };
    if (!num) k = "0,";
  } else {
    const num = /[\d.,]*$/.exec(head)![0];
    if (num === "0") h = head.slice(0, -1); // "05" vira "5"
    if (/,\d\d$/.test(num) && !/^\d/.test(tail)) return { value, at: a }; // centavos completos
  }
  return { value: h + k + tail, at: h.length + k.length };
}
