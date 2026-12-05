import { describe, expect, test, vi } from 'vitest';
import { bind } from '../src/app/bind';
import { Store, shallowEqual } from '../src/lib/store';

describe('Store', () => {
  test('notifies subscribers with the new and previous state', () => {
    const s = new Store({ n: 1 });
    const seen: [number, number][] = [];
    s.subscribe((next, prev) => seen.push([next.n, prev.n]));
    s.update((x) => ({ n: x.n + 1 }));
    expect(s.get()).toEqual({ n: 2 });
    expect(seen).toEqual([[2, 1]]);
  });

  test('setting the same reference is not a change', () => {
    const state = { n: 1 };
    const s = new Store(state);
    const l = vi.fn();
    s.subscribe(l);
    s.set(state);
    expect(l).not.toHaveBeenCalled();
  });

  test('unsubscribe stops notifications', () => {
    const s = new Store(0);
    const l = vi.fn();
    const off = s.subscribe(l);
    off();
    s.set(1);
    expect(l).not.toHaveBeenCalled();
  });

  test('select fires now, then only when its slice changes', () => {
    const s = new Store({ mode: 'camera', tick: 0 });
    const modes: string[] = [];
    s.select((x) => x.mode, (m) => modes.push(m));
    s.update((x) => ({ ...x, tick: 1 }));
    s.update((x) => ({ ...x, mode: 'white' }));
    s.update((x) => ({ ...x, tick: 2 }));
    expect(modes).toEqual(['camera', 'white']);
  });
});

test('shallowEqual compares one level deep', () => {
  expect(shallowEqual({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBe(true);
  expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);
  expect(shallowEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  expect(shallowEqual({ a: [1] }, { a: [1] })).toBe(false); // nested arrays are compared by reference
  expect(shallowEqual([1, 2], [1, 2])).toBe(true);
  expect(shallowEqual(null, {})).toBe(false);
});

test('bind renders on start and only when the props change', () => {
  const a = new Store(1), b = new Store('x');
  const render = vi.fn();
  bind([a, b], () => ({ even: a.get() % 2 === 0, b: b.get() }), render);
  a.set(3); // still odd: same props
  a.set(4);
  b.set('y');
  expect(render.mock.calls.map(([p]) => p)).toEqual([{ even: false, b: 'x' }, { even: true, b: 'x' }, { even: true, b: 'y' }]);
});
