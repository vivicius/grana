// Cota diária dos fundos de investimento: a CVM publica todo dia um arquivo com todos os fundos do Brasil (dados abertos).
// Só guardo a cota dos CNPJs pedidos. O arquivo do mês tem uns 8 MB compactados.
export interface FundQuote { price: number; ch: number; date: string }

/** Conteúdo do primeiro arquivo de um .zip, já descompactado, como fluxo. */
export function unzipFirst(buf: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array<ArrayBuffer>> {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let end = buf.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("arquivo zip inválido");
  const dir = v.getUint32(end + 16, true);
  const method = v.getUint16(dir + 10, true);
  const size = v.getUint32(dir + 20, true);
  const at = v.getUint32(dir + 42, true);
  const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
  const body = new Blob([buf.subarray(start, start + size)]).stream();
  return method === 0 ? body : body.pipeThrough(new DecompressionStream("deflate-raw"));
}

/** Lê o CSV da CVM e devolve a última cota (e a variação do dia) de cada CNPJ pedido (só números). */
export async function quotesFromCsv(lines: AsyncIterable<string>, wanted: Set<string>): Promise<Map<string, FundQuote>> {
  let cCnpj = -1, cSub = -1, cDate = -1, cQuota = -1;
  const best = new Map<string, Map<string, { price: number; sub: boolean }>>(); // cnpj -> dia -> cota
  for await (const line of lines) {
    const f = line.split(";");
    if (cCnpj < 0) {
      cCnpj = f.findIndex((x) => x.startsWith("CNPJ_FUNDO"));
      cSub = f.indexOf("ID_SUBCLASSE");
      cDate = f.indexOf("DT_COMPTC");
      cQuota = f.indexOf("VL_QUOTA");
      if (cCnpj < 0 || cDate < 0 || cQuota < 0) throw new Error("a CVM mudou o formato do arquivo");
      continue;
    }
    const id = f[cCnpj]?.replace(/\D/g, "");
    if (!id || !wanted.has(id)) continue;
    const price = Number(f[cQuota]);
    if (!(price > 0)) continue;
    const sub = cSub >= 0 && !!f[cSub];
    const days = best.get(id) ?? best.set(id, new Map()).get(id)!;
    const old = days.get(f[cDate]);
    if (!old || (old.sub && !sub)) days.set(f[cDate], { price, sub }); // a classe principal vale mais que a subclasse
  }
  const out = new Map<string, FundQuote>();
  for (const [id, days] of best) {
    const ds = [...days.keys()].sort();
    const last = ds.at(-1)!, prev = ds.at(-2);
    const price = days.get(last)!.price;
    out.set(id, { price, date: last, ch: prev ? (price / days.get(prev)!.price - 1) * 100 : 0 });
  }
  return out;
}

async function* linesOf(stream: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<string> {
  let rest = "";
  for await (const chunk of stream.pipeThrough(new TextDecoderStream("latin1"))) {
    const parts = (rest + chunk).split("\n");
    rest = parts.pop()!;
    for (const p of parts) yield p.replace(/\r$/, "");
  }
  if (rest) yield rest;
}

export async function fetchFunds(cnpjs: string[], now: number): Promise<Map<string, FundQuote>> {
  const out = new Map<string, FundQuote>();
  const d = new Date(now);
  // no começo do mês o arquivo novo ainda não tem todo mundo: completa com o do mês passado
  for (let back = 0; back < 2 && out.size < cnpjs.length; back++) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)).toISOString().slice(0, 7).replace("-", "");
    const r = await fetch(`https://dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS/inf_diario_fi_${m}.zip`, { signal: AbortSignal.timeout(90_000) });
    if (!r.ok) { await r.body?.cancel(); if (back) throw new Error(`${r.status} CVM`); continue; }
    const got = await quotesFromCsv(linesOf(unzipFirst(new Uint8Array(await r.arrayBuffer()))), new Set(cnpjs.filter((c) => !out.has(c))));
    for (const [k, q] of got) out.set(k, q);
  }
  return out;
}
