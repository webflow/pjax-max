import { gsap } from 'gsap';
import * as timings from './timings.js';

/**
 * What every page does as it arrives, whichever transition brought it:
 * it's painted in its own color and theme as the views swap, everything
 * that enters is hidden before its in transition, and its entrance plays
 * once the transition is done, from the side its view came in from. page.md
 * shows where each is wired into Core.
 */

/** Whether motion is welcome. Without it there are no transitions and no entrances. */
export const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

// Each split headline's lines, top to bottom, each a list of its glyphs.
// Measured as its view comes in, for its entrance to stagger by.
const lines = new WeakMap();

// The views prepare() hid, for enter() to play. Whether a view enters is
// decided once, as it's hidden: less motion asked for between the two can't
// leave it hidden for good.
const hidden = new WeakSet();

// A word's glyphs: by grapheme where the browser can tell, so an accented
// letter or an emoji stays one glyph.
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const glyphsOf = word => (graphemes ? [...graphemes.segment(word)].map(({ segment }) => segment) : [...word]);

/**
 * Hand the page to a view's colors, from its data: its background to
 * <html> (as --bg, which the backdrop behind the header paints too) and its
 * theme. Run as the views swap (Core's onEnter): Mask's mask is over the
 * page then, and the other transitions have pinned the old view in its own
 * color. Each is only set on a change.
 */
export function paint({ theme = '', backgroundColor = '' }) {
  const root = document.documentElement;

  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  if (root.style.getPropertyValue('--bg') !== backgroundColor) root.style.setProperty('--bg', backgroundColor);
}

/**
 * Split a headline into its glyphs, for an entrance that brings them in one
 * at a time: each glyph a `.char`, in a `.word` that's kept whole on its
 * line (page.css). It still reads as one: its text is its aria-label, and
 * the words are hidden from assistive technology. Plain text only: markup
 * inside it, a `<br>` included, is replaced.
 */
export function split(el) {
  const words = el.textContent.trim().split(/\s+/).filter(Boolean);

  el.setAttribute('aria-label', words.join(' '));
  el.replaceChildren(...words.flatMap((word, i) => {
    const w = document.createElement('span');

    w.className = 'word';
    w.setAttribute('aria-hidden', 'true');
    w.append(...glyphsOf(word).map(glyph => Object.assign(document.createElement('span'), { className: 'char', textContent: glyph })));

    return i ? [' ', w] : [w];
  }));
}

// A split headline's glyphs, line by line: words with the same top share a
// line. Not wrapped in an element per line, so the headline still rewraps
// when the window changes size; the lines only time its entrance. Every
// word is read in one pass, so call it after the split and before any
// other write.
function measure(el) {
  const words = [...el.querySelectorAll('.word')];
  const tops = words.map(word => word.offsetTop);
  const rows = [];

  words.forEach((word, i) => {
    if (!i || tops[i] !== tops[i - 1]) rows.push([]);
    rows.at(-1).push(...word.querySelectorAll('.char'));
  });

  return rows;
}

/**
 * Get a view ready before its in transition (Core's onEnter). A headline
 * marked data-split is split into its glyphs and its lines measured first:
 * one layout, which the new view needs anyway, before any write. Then each
 * headline is given the perspective its glyphs turn in, its glyphs their
 * start, and everything else its entrance will reveal is hidden, each in
 * one set, since GSAP reads every element before it writes any. Hidden
 * outright (autoAlpha), as the critical CSS hides it before this runs:
 * what's waiting to enter can't be seen, focused or clicked, even under the
 * mask.
 *
 * `anchor` is the `#anchor` the view opens at, if it does: a link's
 * (`location.anchor`), not back and forward's, which return to where the
 * page was left. pjax-max has put the page there before onEnter runs, so
 * what the anchor names isn't lowered: it fades in where it is, and the
 * page is at the anchor when the mask is cut (inPlace()).
 */
export function prepare(view, anchor = null) {
  if (!motion()) return;

  const headlines = [...view.querySelectorAll('[data-split]')];
  const entrances = [...view.querySelectorAll('[data-entrance]')];
  const still = inPlace(view, anchor);

  headlines.forEach(split);
  for (const el of headlines) lines.set(el, measure(el));

  const glyphs = headlines.flatMap(el => lines.get(el).flat());

  for (const el of headlines) el.style.perspective = `${timings.headline.perspective}px`;
  if (glyphs.length) gsap.set(glyphs, { ...timings.headline.from });
  if (entrances.length) gsap.set(entrances, { autoAlpha: 0, y: i => (still.has(entrances[i]) ? 0 : timings.entrance.y) });
  hidden.add(view);
}

// What an #anchor names, among what enters: the entrances it's in, or else
// the first one inside it (a section's head). Empty without an anchor, or
// where it names nothing in the view.
function inPlace(view, anchor) {
  const target = anchor && anchor.length > 1 ? view.querySelector(`#${CSS.escape(decodeURIComponent(anchor.slice(1)))}`) : null;
  const still = new Set();

  if (!target) return still;

  for (let el = target.closest('[data-entrance]'); el && view.contains(el); el = el.parentElement?.closest('[data-entrance]')) still.add(el);
  if (!still.size && target.querySelector('[data-entrance]')) still.add(target.querySelector('[data-entrance]'));

  return still;
}

// Where a glyph lands: each number of its start (headline.from) at rest, 1
// for an opacity or a scale and 0 for the rest.
const LANDED = Object.fromEntries(Object.entries(timings.headline.from)
  .filter(([, value]) => typeof value === 'number')
  .map(([key]) => [key, /^(opacity|scale)/.test(key) ? 1 : 0]));

/**
 * Leave an element out of its page's entrance: one a transition brings in
 * itself, as Morph flies its target, mustn't enter as well. It, and
 * anything it's inside that would enter, is shown as it is and dropped from
 * the entrance (enter() finds it no longer marked). A headline that's it or
 * in it lands whole, as type flies: its glyphs are put where their own
 * entrance would leave them, and it no longer enters a glyph at a time.
 * Call it in the in half, after prepare() has hidden the view and before
 * it's seen. Each keeps the layer page.css gave it for its entrance: the
 * hint is read before the attribute that gives it goes, and written in
 * (house rule 28).
 */
export function exempt(el, view) {
  const entering = [];

  for (let at = el.closest('[data-entrance]'); at && view.contains(at); at = at.parentElement?.closest('[data-entrance]')) entering.push(at);

  const headlines = [el, ...el.querySelectorAll('[data-split]')].filter(headline => headline.hasAttribute('data-split'));
  // Read together, then written.
  const hints = entering.map(at => getComputedStyle(at).willChange);

  entering.forEach((at, i) => {
    if (!at.style.willChange && hints[i] !== 'auto') at.style.willChange = hints[i];
    at.removeAttribute('data-entrance');
  });
  // At rest first, so GSAP's cache matches what's handed back.
  if (entering.length) gsap.set(entering, { autoAlpha: 1, y: 0 });
  handBack(entering);

  for (const headline of headlines) {
    const glyphs = (lines.get(headline) ?? []).flat();

    headline.removeAttribute('data-split');
    headline.style.removeProperty('perspective');
    if (glyphs.length) gsap.set(glyphs, LANDED);
    handBack(glyphs);
  }
}

/**
 * The first page is prepared by hand, as onEnter only runs on navigation;
 * then the critical CSS's cover is lifted. It was painted by the server.
 * Call it once, after `new Core()`.
 */
export function firstPage(view = document.querySelector('[data-router-view]')) {
  const root = document.documentElement;

  // The critical CSS in <head> hides everything that enters until this
  // script has hidden it itself, or for 3 seconds at most (js-loading). If
  // the 3 seconds ran out first, the page has been seen, so it's left as it
  // is: its entrance is skipped rather than hidden and played. A page loaded
  // at an #anchor opens there, as one reached by a link does.
  if (root.classList.contains('js-loading')) prepare(view, location.hash);

  root.classList.remove('js-loading');
}

/**
 * Play a page's entrance once its transition is done (Core's
 * pageEntrance): its split headline's glyphs, and everything marked
 * data-entrance, in order, both at once, if prepare() hid them. Anything
 * that could be on a first screen needs one or the other, or it pops in at
 * the mask's cut.
 *
 * The glyphs come in from the side the view did. A transition that brought
 * its view in from the left says so with a `direction` of -1 (Slide, going
 * back): then they come from the left, the last of each line first, with
 * their start mirrored, turned the same way about a point on the other
 * side of each glyph. After any other, and on the first page, they come
 * from the right, the first of each line first, as `from` has them.
 */
export function enter({ view, transition }) {
  if (!hidden.has(view)) return;

  hidden.delete(view);
  glyphs(view, transition?.direction === -1 ? -1 : 1);
  rise(view);
}

// The glyphs of the view's split headlines, from `side` (1 the right, -1
// the left), a line at a time: each line sets off `lineStagger` after the
// one above it did, and its glyphs go `stagger` apart along it, from that
// side, so every line is moving at once.
function glyphs(view, side) {
  const headlines = [...view.querySelectorAll('[data-split]')];
  const rows = headlines.flatMap(el => lines.get(el) ?? []);
  const all = rows.flat();

  if (!all.length) return;

  const { x, stagger, lineStagger, ease, drop, grow, fade } = timings.headline;
  // When each glyph starts: its line's beat, and its place along the line,
  // counted from the side it comes in from.
  const starts = rows.flatMap((row, line) => row.map((_, i) => line * lineStagger + (side < 0 ? row.length - 1 - i : i) * stagger));

  // Still unseen, so they can be moved to that side now, all in one set, and
  // from the left, their start mirrored.
  gsap.set(all, { x: x * side, ...(side < 0 && mirrored(timings.headline.from)) });

  gsap.timeline({ defaults: { ease, stagger: i => starts[i] } })
    .to(all, { x: 0, yPercent: 0, z: 0, rotationX: 0, duration: drop.duration, ease: drop.ease ?? ease }, drop.at)
    .to(all, { scale: 1, duration: grow.duration }, grow.at)
    .to(all, { opacity: 1, duration: fade.duration, ease: fade.ease ?? ease }, fade.at)
    .call(() => {
      handBack(all);
      // Nothing turns any more, so nothing needs a perspective.
      for (const el of headlines) el.style.removeProperty('perspective');
    });
}

const OTHER_EDGE = { left: 'right', right: 'left' };

// A glyph's start from the left: what of `from` works across the glyph,
// mirrored. The point it turns about is as far in from the glyph's other
// edge (transformOrigin's x: 25% becomes 75%, left becomes right). The rest
// is the same from either side, its turn (rotationX) included: a turn on a
// horizontal axis is its own mirror.
function mirrored({ transformOrigin }) {
  const start = {};

  if (transformOrigin) start.transformOrigin = transformOrigin.replace(/^\S+/, x => OTHER_EDGE[x] ?? (x.endsWith('%') ? `${100 - parseFloat(x)}%` : x));

  return start;
}

// Everything marked data-entrance rises and fades in, in order: the fade
// shorter than the rise, so each is whole well before it's home. What an
// #anchor named was never lowered (prepare()), so it only fades.
function rise(view) {
  const entrances = view.querySelectorAll('[data-entrance]');
  const { y, fade, stagger, ...move } = timings.entrance;

  if (!entrances.length) return;

  gsap.to(entrances, { y: 0, ...move, stagger, onComplete: () => handBack(entrances) });
  gsap.to(entrances, { autoAlpha: 1, ...fade, stagger });
}

// Handed back by hand once the last has landed. Each element, and each
// glyph, keeps its layer, page.css's (house rule 28).
function handBack(elements) {
  for (const el of elements) {
    for (const prop of ['transform', 'transform-origin', 'translate', 'rotate', 'scale', 'opacity', 'visibility']) el.style.removeProperty(prop);
  }
}
