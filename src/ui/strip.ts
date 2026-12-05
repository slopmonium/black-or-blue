// The settings sheet's black↔blue strip: your examples, the dividing line,
// and where the camera's reading is now. Builds SVG markup; no DOM access.

import type { Label } from '../analysis';

export interface StripInput {
  examples: readonly { yb: number; label: Label }[];
  boundary: number;
  /** The current (or held) reading, if any. */
  current: number | null;
}

const L = 14, R = 306, Y = 40;

export function stripSvg({ examples, boundary, current }: StripInput): string {
  const values = [...examples.map((s) => s.yb), boundary, ...(current != null ? [current] : [])];
  const lo = Math.min(-0.3, ...values) - 0.06;
  const hi = Math.max(0.7, ...values) + 0.06;
  const x = (v: number) => (L + ((v - lo) / (hi - lo)) * (R - L)).toFixed(1);
  let s =
    `<defs><linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#0b0b0c"/><stop offset="${((boundary - lo) / (hi - lo)).toFixed(3)}" stop-color="#30343e"/><stop offset="1" stop-color="#3d8bff"/></linearGradient></defs>` +
    `<rect x="${L}" y="${Y - 3}" width="${R - L}" height="6" rx="3" fill="url(#sg)"/>` +
    `<line class="zero" x1="${x(0)}" x2="${x(0)}" y1="${Y + 5}" y2="${Y + 9}"/>` +
    `<text class="lbl" x="${x(0)}" y="${Y + 20}" font-size="9" text-anchor="middle">neutral</text>` +
    `<line class="bound-line" x1="${x(boundary)}" x2="${x(boundary)}" y1="10" y2="${Y + 24}" stroke-width="2"/>` +
    `<text class="bound" x="${x(boundary)}" y="8" font-size="9.5" text-anchor="middle">dividing line</text>` +
    `<text class="end" x="${L}" y="80" font-size="10">← BLACK</text>` +
    `<text class="end" x="${R}" y="80" font-size="10" text-anchor="end">BLUE →</text>`;
  for (const p of examples) {
    const black = p.label === 'black';
    s += `<circle cx="${x(p.yb)}" cy="${black ? Y - 13 : Y + 13}" r="5" fill="${black ? '#111' : '#2563eb'}" stroke="${black ? '#8e8e93' : '#9cc0ff'}" stroke-width="1.2"/>`;
  }
  if (current != null) s += `<path class="now" d="M${x(current)} ${Y - 1} l-5 -9 h10 z" stroke-width="1"/>`;
  return s;
}
