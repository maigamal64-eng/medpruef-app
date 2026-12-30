/**
 * Runs a component without a DOM: state, refs and effects work as in the
 * browser, and what it renders stays an element tree the test reads. For
 * vi.mock("react"): spread `hooks` over the real module.
 */
type Slot = { value?: unknown; deps?: readonly unknown[]; cleanup?: (() => void) | void; effect?: () => (() => void) | void };
interface Instance { slots: Slot[]; at: number; render: () => void }
let current: Instance | null = null;

function slot(init: () => Slot): [Slot, Instance] {
  const me = current!;
  const i = me.at++;
  me.slots[i] ??= init();
  return [me.slots[i], me];
}

const same = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => !!a && !!b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

export const hooks = {
  useState: (initial: unknown) => {
    const [s, me] = slot(() => ({ value: typeof initial === "function" ? (initial as () => unknown)() : initial }));
    return [s.value, (next: unknown) => { s.value = typeof next === "function" ? (next as (v: unknown) => unknown)(s.value) : next; me.render(); }];
  },
  useRef: (initial: unknown) => slot(() => ({ value: { current: initial } }))[0].value,
  useCallback: (fn: unknown, deps?: readonly unknown[]) => {
    const [s] = slot(() => ({}));
    if (!same(s.deps, deps)) { s.value = fn; s.deps = deps; }
    return s.value;
  },
  useId: () => "id",
  useEffect: (effect: Slot["effect"], deps?: readonly unknown[]) => {
    const [s] = slot(() => ({}));
    if (!same(s.deps, deps)) { s.effect = effect; s.deps = deps; }
  },
};

export function mount<T>(component: () => T) {
  let out: T;
  const me: Instance = {
    slots: [], at: 0,
    render() {
      const outer = current;
      current = me; me.at = 0;
      try { out = component(); } finally { current = outer; }
      for (const s of me.slots) {
        const effect = s.effect;
        if (!effect) continue;
        s.effect = undefined;
        s.cleanup?.();
        s.cleanup = effect();
      }
    },
  };
  me.render();
  return { get out() { return out; }, unmount() { for (const s of me.slots) s.cleanup?.(); } };
}

type Node = { type?: unknown; props?: Record<string, unknown> & { children?: unknown } } | string | null | undefined | boolean | Node[];
/** The props of the first element that matches. */
export function find(node: unknown, match: (props: Record<string, unknown>, type: unknown) => boolean): Record<string, unknown> | null {
  const n = node as Node;
  if (Array.isArray(n)) { for (const child of n) { const hit = find(child, match); if (hit) return hit; } return null; }
  if (!n || typeof n !== "object" || !n.props) return null;
  return match(n.props, n.type) ? n.props : find(n.props.children, match);
}
