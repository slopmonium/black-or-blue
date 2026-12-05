// The "Show measurements" readout: raw numbers, for the curious.

import type { BoundaryModel, BrightThreads } from '../analysis';
import type { Reading } from './reading';

export function measurementText(r: Reading, model: BoundaryModel, boxPx: number, bright: BrightThreads | null): string {
  const threads = bright ? `blue ${(bright.yb - r.il.yb).toFixed(3)} ×${bright.ratio.toFixed(1)} brighter` : '—';
  return (
    `blue ${r.yb.toFixed(3)}  raw ${r.raw.yb.toFixed(3)}  light ${r.il.yb.toFixed(3)}\n` +
    `r-g  ${r.rg.toFixed(3)}  raw ${r.raw.rg.toFixed(3)}  light ${r.il.rg.toFixed(3)}\n` +
    `bound ${model.t.toFixed(3)} (${model.source})  p(blue) ${r.pBlue.toFixed(2)}  p(neither) ${r.pNeither.toFixed(2)} d ${r.nd.toFixed(1)}\n` +
    `se ${r.se.toFixed(3)}  jitter ${r.jitter.toFixed(3)}  cells ${r.cellSd.toFixed(3)}  lvl ${r.level.toFixed(4)}\n` +
    `box ${boxPx}px  light threads ${threads}${r.mixed ? '  (ignored)' : ''}`
  );
}
