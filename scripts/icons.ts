// Gera os ícones do app (pilha de moedas, estilo Zine) sem dependências:
//   deno run -A scripts/icons.ts
// O mesmo desenho está em public/icons/icon.svg.
type RGBA = [number, number, number, number];
const YELLOW: RGBA = [0xff, 0xd2, 0x3f, 255], CREAM: RGBA = [0xff, 0xf4, 0xe2, 255], INK: RGBA = [0x12, 0x12, 0x12, 255];
const WHITE: RGBA = [255, 255, 255, 255], CLEAR: RGBA = [0, 0, 0, 0];
const CX = 256, RX = 118, RY = 50, TOP = 196, MID = 256, BOT = 316, STROKE = 26, SHADOW = 14;

// distância aproximada até a borda de uma elipse (bom o bastante para traço grosso)
function ellipseDist(x: number, y: number, cy: number) {
  const dx = x - CX, dy = y - cy;
  const f = (dx / RX) ** 2 + (dy / RY) ** 2 - 1;
  const g = Math.hypot((2 * dx) / RX ** 2, (2 * dy) / RY ** 2) || 1e-6;
  return { d: Math.abs(f) / g, inside: f <= 0 };
}
function inShape(x: number, y: number) {
  return ellipseDist(x, y, TOP).inside || ellipseDist(x, y, BOT).inside || (x >= CX - RX && x <= CX + RX && y >= TOP && y <= BOT);
}
function onStroke(x: number, y: number) {
  const h = STROKE / 2;
  if (ellipseDist(x, y, TOP).d <= h) return true; // tampa inteira
  if (y >= BOT && ellipseDist(x, y, BOT).d <= h) return true; // fundo
  if (y >= MID && ellipseDist(x, y, MID).d <= h) return true; // divisão entre as moedas
  if (y >= TOP && y <= BOT && (Math.abs(x - (CX - RX)) <= h || Math.abs(x - (CX + RX)) <= h)) return true; // laterais
  return false;
}
function colorAt(x: number, y: number, mono: boolean): RGBA {
  if (mono) return inShape(x, y) || onStroke(x, y) ? WHITE : CLEAR;
  if (onStroke(x, y)) return INK;
  if (inShape(x, y)) return CREAM;
  const sx = x - SHADOW, sy = y - SHADOW;
  if (inShape(sx, sy) || onStroke(sx, sy)) return INK;
  return YELLOW;
}

function crc32(buf: Uint8Array) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
async function png(size: number, file: string, mono = false) {
  const s = 512 / size, SS = 4;
  const raw = new Uint8Array(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const acc = [0, 0, 0, 0];
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
        const c = colorAt((x + (i + 0.5) / SS) * s, (y + (j + 0.5) / SS) * s, mono);
        for (let k = 0; k < 4; k++) acc[k] += c[k];
      }
      raw.set(acc.map((v) => Math.round(v / (SS * SS))), y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size); dv.setUint32(4, size); ihdr.set([8, 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", z), chunk("IEND", new Uint8Array())];
  const total = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { total.set(p, off); off += p.length; }
  await Deno.writeFile(`public/icons/${file}`, total);
}
await png(192, "icon-192.png");
await png(512, "icon-512.png");
await png(180, "apple-touch-icon.png");
await png(96, "badge-96.png", true); // ícone pequeno da barra de notificações do Android (branco e transparente)
console.log("ícones gerados em public/icons/");
