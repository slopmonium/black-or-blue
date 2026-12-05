import type { Classification } from './boundary';
import type { Verdict } from './types';

export interface VerdictResult {
  label: Verdict;
  prob: number;
  probs: Record<Verdict, number>;
}

/**
 * Combine the black/blue decision with the "neither" probability. It's a
 * two-step question: is it black-or-blue at all, and if so, which one.
 */
export function verdict(black: Pick<Classification, 'label' | 'pBlue'>, pNeither: number): VerdictResult {
  const probs: Record<Verdict, number> = {
    neither: pNeither,
    blue: (1 - pNeither) * black.pBlue,
    black: (1 - pNeither) * (1 - black.pBlue),
  };
  const label: Verdict = pNeither > 0.5 ? 'neither' : black.label;
  return { label, prob: probs[label], probs };
}
