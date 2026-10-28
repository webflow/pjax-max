/**
 * Which transition runs, from Core's `transitions` map. Pathname keys,
 * view-slug keys and `data-transition` names share one flat map; keys
 * starting with `_` are reserved (`_home` for `/`, `_popstate`).
 *
 * Highest first:
 *   1. the link's `data-transition` (or `redirect()`'s `contextual`)
 *   2. the key Core's `choose` option returns, from both pages
 *   3. the destination pathname, matched exactly: `/work/project/` is
 *      `work/project`
 *   4. `_popstate.back` / `_popstate.forward`, on back and forward only
 *   5. the view slug: the outgoing view's for `out`, the incoming view's
 *      for `in`
 *   6. `default`
 * `_popstate.priority: true` swaps 3 and 4. A match in 1–4 drives both
 * halves; 5–6 are resolved for each half separately. No match at all is an
 * instant swap.
 */

export function pathKey(pathname) {
  return pathname.replace(/^\/+|\/+$/g, '') || '_home';
}

function pick(map, key, name = key) {
  return key && map && Object.hasOwn(map, key) && typeof map[key] === 'function'
    ? { Transition: map[key], name }
    : null;
}

/** Tiers 1–4. `choose` is called only when `contextual` names no transition. */
export function resolveOverride(map, { contextual, choose, pathname, direction }) {
  const byPath = pick(map, pathKey(pathname));
  const popstate = map && Object.hasOwn(map, '_popstate') ? map._popstate : null;
  const byDirection = pick(popstate, direction, `_popstate_${direction}`);

  return pick(map, contextual)
    ?? pick(map, choose && choose())
    ?? (popstate?.priority ? byDirection ?? byPath : byPath ?? byDirection);
}

/** Tiers 5–6. */
export function resolveForView(map, slug) {
  const bySlug = slug && !slug.startsWith('_') ? pick(map, slug) : null;

  return bySlug ?? pick(map, 'default');
}
