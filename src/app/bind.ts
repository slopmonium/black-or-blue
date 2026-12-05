// Connect state to a view: recompute the view's props whenever any of the
// given stores change, and render only when they actually differ.

import { shallowEqual } from '../lib/store';

export interface Subscribable {
  subscribe(listener: () => void): unknown;
}

export function bind<P>(
  stores: readonly Subscribable[],
  props: () => P,
  render: (props: P) => void,
  equals: (a: P, b: P) => boolean = shallowEqual,
): void {
  let last: { props: P } | null = null;
  const update = () => {
    const next = props();
    if (last && equals(next, last.props)) return;
    last = { props: next };
    render(next);
  };
  update();
  for (const s of stores) s.subscribe(update);
}
