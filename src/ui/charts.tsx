// Gráficos em SVG puro: colunas (1 ou mais séries) e linha. Toque/passe o mouse para ver os valores.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { brl } from "../domain/money.ts";

export interface Series { key: string; label: string; color: string } // color = nome do bloco ("menta")

const W = 600;

function niceMax(v: number): number {
  if (v <= 0) return 100;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
const short = (cents: number) => {
  const r = Math.abs(cents) / 100;
  const s = r >= 1000 ? `${(r / 1000).toFixed(r >= 10000 ? 0 : 1).replace(".", ",")} mil` : r.toFixed(0);
  return (cents < 0 ? "−" : "") + s;
};

export function Legend({ series }: { series: Series[] }) {
  return (
    <div className="legend">
      {series.map((s) => <span key={s.key}><i style={{ background: `var(--${s.color})` }} />{s.label}</span>)}
    </div>
  );
}

/** Colunas agrupadas por período. `rows[i].values[k]` = série k. Tooltip mostra todas as séries + extra. */
export function Columns({ rows, series, height = 190, extra, onPick, active }: {
  rows: { label: string; values: number[]; key?: string }[];
  series: Series[];
  height?: number;
  extra?: (i: number) => ReactNode;
  onPick?: (i: number) => void;
  active?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.some((r) => r.values.some((v) => v > 0))) return <div className="empty small">Ainda não tem lançamentos nesse período.</div>;
  const H = height, top = 10, bottom = 24, left = 44;
  const plotH = H - top - bottom;
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => r.values)));
  const slot = (W - left) / Math.max(1, rows.length);
  const gap = Math.min(10, slot * 0.18);
  const bw = Math.min(26, (slot - gap * 2) / series.length);
  const y = (v: number) => top + plotH - (Math.max(0, v) / max) * plotH;
  const ticks = [0, max / 2, max];
  const shown = hover ?? null;
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gráfico: ${series.map((s) => s.label).join(" e ")}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={left} x2={W} y1={y(t)} y2={y(t)} />
            <text className="axis" x={left - 6} y={y(t) + 4} textAnchor="end">{short(t)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const x0 = left + i * slot + (slot - bw * series.length) / 2;
          const on = shown === i || active === i;
          return (
            <g key={r.key ?? r.label} opacity={shown != null && shown !== i ? 0.55 : 1}>
              <rect x={left + i * slot} y={top} width={slot} height={plotH} fill={on ? "var(--hair-c)" : "transparent"} rx={6}
                onMouseEnter={() => setHover(i)} onClick={() => { setHover(i); onPick?.(i); }} style={{ cursor: onPick ? "pointer" : "default" }} />
              {r.values.map((v, k) => (
                <rect key={k} x={x0 + k * bw} y={y(v)} width={Math.max(2, bw - 2)} height={Math.max(0, top + plotH - y(v))}
                  fill={`var(--${series[k].color})`} stroke="var(--line)" strokeWidth={1.6} rx={3} pointerEvents="none" />
              ))}
              <text className="axis" x={left + i * slot + slot / 2} y={H - 6} textAnchor="middle" style={{ fontWeight: active === i ? 800 : 500 }}>{r.label}</text>
            </g>
          );
        })}
      </svg>
      {shown != null && rows[shown] && (
        <div className="tip" style={{ left: `${((left + shown * slot + slot / 2) / W) * 100}%`, top: `${(y(Math.max(...rows[shown].values)) / H) * 100}%` }}>
          <b>{rows[shown].label}</b>
          {series.map((s, k) => (
            <div key={s.key} className="between"><span><i style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: `var(--${s.color})`, marginRight: 5 }} />{s.label}</span><b>{brl(rows[shown].values[k])}</b></div>
          ))}
          {extra?.(shown)}
        </div>
      )}
      {series.length > 1 && <Legend series={series} />}
    </div>
  );
}

/** Linha com área (ex.: patrimônio ao longo do tempo). Uma série só, então sem legenda. */
export function LineChart({ points, height = 180, color = "azul", format = brl }: {
  points: { label: string; value: number }[];
  height?: number;
  color?: string;
  format?: (v: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <div className="muted small">Ainda não há histórico suficiente para o gráfico.</div>;
  const H = height, top = 12, bottom = 22, left = 50;
  const vals = points.map((p) => p.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) { hi += 100; lo -= 100; }
  const pad = (hi - lo) * 0.12;
  lo -= pad; hi += pad;
  const x = (i: number) => left + (i / (points.length - 1)) * (W - left - 6);
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${d} L${x(points.length - 1)},${H - bottom} L${x(0)},${H - bottom} Z`;
  const step = Math.ceil(points.length / 6);
  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(((sx - left) / (W - left - 6)) * (points.length - 1)))));
  };
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Gráfico de linha"
        onMouseMove={(e) => pick(e.clientX, e.currentTarget)} onTouchStart={(e) => pick(e.touches[0].clientX, e.currentTarget)}
        onTouchMove={(e) => pick(e.touches[0].clientX, e.currentTarget)}>
        {[lo + pad, (lo + hi) / 2, hi - pad].map((t) => (
          <g key={t}>
            <line className="grid-line" x1={left} x2={W} y1={y(t)} y2={y(t)} />
            <text className="axis" x={left - 6} y={y(t) + 4} textAnchor="end">{short(t)}</text>
          </g>
        ))}
        <path d={area} fill={`var(--${color})`} opacity={0.35} />
        <path d={d} fill="none" stroke="var(--line)" strokeWidth={2.5} strokeLinejoin="round" />
        {points.map((p, i) => i % step === 0 || i === points.length - 1 ? (
          <text key={i} className="axis" x={x(i)} y={H - 5} textAnchor="middle">{p.label}</text>
        ) : null)}
        {hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={top} y2={H - bottom} stroke="var(--line)" strokeDasharray="3 3" />
            <circle cx={x(hover)} cy={y(points[hover].value)} r={5} fill={`var(--${color})`} stroke="var(--line)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {hover != null && (
        <div className="tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(points[hover].value) / H) * 100}%` }}>
          <div className="muted tiny">{points[hover].label}</div>
          <b>{format(points[hover].value)}</b>
        </div>
      )}
    </div>
  );
}

export interface PieSlice { key: string; label: string; value: number; color: string; icon?: ReactNode } // color = nome do bloco

/**
 * Pizza com furo: fatias com contorno de tinta (como o resto do app), total no meio.
 * Tocar/passar numa fatia ou numa linha da lista destaca e mostra o valor no meio.
 */
export function Pie({ slices, total, centerLabel = "Total", format = brl, picked, onPick }: {
  slices: PieSlice[]; total: number; centerLabel?: string; format?: (c: number) => string;
  picked?: string | null; onPick?: (key: string | null) => void; // com onPick, tocar escolhe a fatia (ex.: abrir a lista dela)
}) {
  const [hover, setHot] = useState<string | null>(null);
  const hot = hover ?? picked ?? null;
  const tap = (k: string) => onPick ? onPick(picked === k ? null : k) : setHot(hover === k ? null : k);
  const R = 92, r = 52, C = 100;
  let acc = 0;
  const arcs = slices.map((sl) => {
    const a0 = (acc / total) * Math.PI * 2;
    acc += sl.value;
    const a1 = (acc / total) * Math.PI * 2;
    return { ...sl, a0, a1 };
  });
  const pt = (rad: number, a: number) => `${(C + rad * Math.sin(a)).toFixed(2)} ${(C - rad * Math.cos(a)).toFixed(2)}`;
  const path = (a0: number, a1: number) => {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4; // fatia única: círculo quase fechado
    const big = a1 - a0 > Math.PI ? 1 : 0;
    return `M ${pt(R, a0)} A ${R} ${R} 0 ${big} 1 ${pt(R, a1)} L ${pt(r, a1)} A ${r} ${r} 0 ${big} 0 ${pt(r, a0)} Z`;
  };
  const cur = arcs.find((a) => a.key === hot);
  const pct = (v: number) => `${Math.round((v / total) * 100)}%`;
  return (
    <div className="pie">
      <svg viewBox="0 0 200 200" role="img" aria-label={`${centerLabel}: ${format(total)}. ${slices.map((x) => `${x.label} ${format(x.value)} (${pct(x.value)})`).join(", ")}`}>
        {arcs.map((a) => (
          <path key={a.key} d={path(a.a0, a.a1)} fill={`var(--${a.color})`} stroke="var(--line)" strokeWidth={2} strokeLinejoin="round"
            opacity={hot && hot !== a.key ? 0.35 : 1}
            onMouseEnter={() => setHot(a.key)} onMouseLeave={() => setHot(null)} onClick={() => tap(a.key)} style={{ cursor: "pointer", transition: "opacity .15s" }} />
        ))}
        <FitText x={C} y={C - 6} max={r * 2 - 14} className="pie-k" text={cur ? cur.label : centerLabel} />
        <FitText x={C} y={C + 14} max={r * 2 - 18} className="pie-v" text={format(cur ? cur.value : total)} />
        {cur && <text x={C} y={C + 30} textAnchor="middle" className="pie-k">{pct(cur.value)}</text>}
      </svg>
      <ul className="pie-list">
        {arcs.map((a) => (
          <li key={a.key}>
            <button className={hot === a.key ? "on" : ""} aria-pressed={onPick ? picked === a.key : undefined} onClick={() => tap(a.key)} onMouseEnter={() => setHot(a.key)} onMouseLeave={() => setHot(null)}>
              {a.icon ?? <i style={{ background: `var(--${a.color})` }} />}
              <span className="grow ellipsis">{a.label}</span>
              <b>{format(a.value)}</b>
              <span className="muted pie-pct">{pct(a.value)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Texto de SVG que encolhe para caber na largura (ex.: o valor no furo da pizza). "R$" fica menor que o número. */
function FitText({ x, y, max, className, text }: { x: number; y: number; max: number; className: string; text: string }) {
  const ref = useRef<SVGTextElement>(null);
  const [size, setSize] = useState<number | null>(null); // px; null = o tamanho do CSS
  const base = useRef<number | null>(null); // tamanho do CSS, lido quando não há ajuste
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cur = parseFloat(getComputedStyle(el).fontSize) || 16;
    if (size == null) base.current = cur;
    const w = el.getBBox().width;
    if (!w || !base.current) return;
    const fit = Math.floor(cur * (max / w) * 10) / 10; // tamanho que faz caber
    const next = fit >= base.current ? null : fit;
    if (next !== size) setSize(next);
  }, [text, max, size]);
  const m = /^(-?R\$)\s?(.*)$/.exec(text);
  return (
    <text ref={ref} x={x} y={y} textAnchor="middle" className={className} style={size ? { fontSize: `${size}px` } : undefined}>
      {m ? <><tspan className="pie-cur">{m[1]} </tspan>{m[2]}</> : text}
    </text>
  );
}
