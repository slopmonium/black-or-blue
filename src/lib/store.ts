// A minimal observable value. Writers replace the state (never mutate it);
// readers subscribe to the whole state or to a slice of it.

export type Listener<T> = (next: T, prev: T) => void;

export class Store<T> {
  private state: T;
  private readonly listeners = new Set<Listener<T>>();

  constructor(initial: T) {
    this.state = initial;
  }

  get(): T {
    return this.state;
  }

  set(next: T): void {
    const prev = this.state;
    if (Object.is(prev, next)) return;
    this.state = next;
    for (const l of [...this.listeners]) l(next, prev);
  }

  update(fn: (state: T) => T): void {
    this.set(fn(this.state));
  }

  /** Call `listener` on every change. Returns an unsubscribe function. */
  subscribe(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Call `listener` with `selector(state)` now and whenever that slice changes.
   * `equals` decides what counts as a change (default: same value or reference).
   */
  select<U>(selector: (state: T) => U, listener: (slice: U) => void, equals: (a: U, b: U) => boolean = Object.is): () => void {
    let current = selector(this.state);
    listener(current);
    return this.subscribe((next) => {
      const slice = selector(next);
      if (equals(slice, current)) return;
      current = slice;
      listener(slice);
    });
  }
}

/** Equality for small flat objects and arrays (one level deep). */
export function shallowEqual<U>(a: U, b: U): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
