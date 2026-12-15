// O repositório é público, então os registros do GitHub Actions também são: qualquer pessoa pode ler.
// Nada que identifique as suas contas, valores, ações ou ids pode ir para o console.
// `safe` limpa mensagens de erro de terceiros (que costumam repetir o endereço e o caminho do documento).
export function safe(msg: string): string {
  return msg
    .replace(/https?:\/\/\S+/g, "<endereço>")
    .replace(/users\/[^\s"']+/g, "users/…")
    .replace(/\b(documents|Document)\b[^\n]*/g, "$1 …")
    .slice(0, 160);
}

/** Resume uma lista de gravações por coleção, sem ids: { txs: 3, billInstances: 1 }. */
export function countBy<T>(items: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) out[key(i)] = (out[key(i)] ?? 0) + 1;
  return out;
}
