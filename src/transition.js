/**
 * Base class for transitions. Subclasses implement `out({ from, trigger,
 * direction, data, next, done })` and `in({ from, to, trigger, direction,
 * data, done })`.
 *
 * - `from`, `to`: the outgoing and incoming view elements, live in the
 *   document. Removing `from` is the transition's job; the base `in` does it.
 * - `data`: the views' `data-router-data`, as `data.from` and, in `in`,
 *   `data.to`.
 * - `next` (`out` only): a Promise for the incoming page, `{ url, slug,
 *   view, data, page }`, parsed but not yet in the document. It resolves as
 *   soon as the page and its Renderer's code are in hand (at once from the
 *   cache or a finished prefetch), and the page it names is the one that
 *   comes in. If the page can't be loaded it stays pending while the
 *   browser loads it instead, and should the browser not replace the page
 *   either, it resolves with the page the navigation left: that one comes
 *   back in, through the `in` of the instance whose `out` ran.
 * - `trigger`: the clicked link, `'popstate'` or `'script'`.
 * - `direction`: `'back'` or `'forward'` when the visitor went back or
 *   forward, null for a link or `redirect()`, whichever key picked the
 *   transition: its `name` says only which key that was.
 *
 * A half finishes when it calls `done()` or when the Promise it returns
 * settles, whichever comes first, so an async method, or one returning a
 * thenable (a GSAP tween, `element.animate().finished`), needs no `done`.
 * `done` ignores what it's called with, so it can be a GSAP callback
 * (`onComplete: done`), whatever GSAP hands it.
 * A half that does neither never finishes, and the navigation waits on it.
 * A half left out finishes at once, so a bare Transition is an instant swap.
 *
 * Another press while the next page is still loading sends the navigation
 * to that one's page. `out` isn't played again: `next` resolves with the
 * page that comes, and `in` brings it in on the same instance, with the
 * `trigger` and `direction` of that press.
 *
 * One instance is created per navigation. When one transition drives both
 * halves (a `data-transition`, a key `choose` returned, a pathname or
 * `_popstate` match, or the same view-level transition on both sides),
 * `out` and `in` share the instance and can pass state through `this`. The
 * page's entrance gets the instance that played `in`, as `transition`.
 */
export default class Transition {

  /** The `[data-router-wrapper]` element. */
  wrap;

  /**
   * The key this transition was picked by: `default`, a pathname, a view
   * slug, a `data-transition` name, a key `choose` returned, or
   * `_popstate_back` / `_popstate_forward`.
   */
  name;

  constructor(wrap, name) {
    this.wrap = wrap;
    this.name = name;
  }

  async out() {}

  async in({ from }) {
    from?.remove();
  }
}

export function play(transition, half, context, watch) {
  let result;

  const playing = new Promise((resolve, reject) => {
    result = transition[half]({ ...context, done: () => resolve() });

    if (typeof result?.then === 'function') result.then(() => resolve(), reject);
  });

  watch?.(transition, half, result, playing);

  return playing;
}
