import { gsap } from 'gsap';

/**
 * What the transitions share: the layers that outlive every page, and the
 * helpers that keep two views, and the header over them, in the right
 * colors while they share the screen. page.md has the markup and CSS these
 * expect.
 *
 * Adapt the two things below to the site, and leave the rest.
 */

/** The header, the backdrop (the page's color behind it), and the mask. */
const SELECTORS = { header: '.site-header', backdrop: '.backdrop', mask: '.mask' };

/**
 * The header's ink: the custom properties a page's theme gives its type.
 * The header has no background, so its ink is tweened in step with the
 * color that comes in behind it. Leave this empty if the header has a
 * background of its own, or its type is the same on every page.
 */
export const INK = ['--ink', '--rule', '--muted'];

/**
 * Looked up at each navigation: a query at a click costs nothing, and
 * nothing is held from before the DOM was ready.
 *
 * Only the mask is required. A site whose header has its own background has
 * no backdrop (and may have no header to speak of): each is then stood in
 * for by an element that's in no document, so the transitions run as
 * written and what they do to it is never seen.
 */
export function layers() {
  const find = selector => document.querySelector(selector) ?? document.createElement('div');

  return {
    header: find(SELECTORS.header),
    backdrop: find(SELECTORS.backdrop),
    mask: document.querySelector(SELECTORS.mask)
  };
}

/**
 * An element's ink, for the header to tween from or to. A view has its
 * page's theme, the mask the next page's, and the header <html>'s, which
 * is the new page's once the views swap: an `in` reads the old one from
 * the old view.
 */
export function inkOf(el) {
  const style = getComputedStyle(el);

  return Object.fromEntries(INK.map(name => [name, style.getPropertyValue(name).trim()]));
}

/**
 * Take the outgoing view out of the flow, fixed where it is on screen, so
 * the incoming view can lay out (and the page scroll) underneath it.
 *
 * It keeps its page's color. Views have no background of their own: the
 * page's is on <html>, which takes the new page's as the views swap. So a
 * view that shares the screen with another is given its color, from its
 * data, for as long as it's there.
 *
 * One that moves as it goes (Slide's) is cut first, `cut: true`, so only
 * what of it the screen shows moves, not the whole page (house rule 1): a
 * box from where it starts on the screen to the screen's foot, and `below`
 * px past it for what a move up brings into view, which scrolls, scrolled
 * within itself to where it was (.view-cut in page.css). It turns and
 * scales about the screen's middle.
 */
export function pin(view, { backgroundColor = '' }, { cut = false, below = 0 } = {}) {
  const { top } = view.getBoundingClientRect();
  // Cut, its box starts on the screen, however far down the view that is.
  // Read with how long the view is, before anything is written.
  const at = cut ? Math.max(0, top) : top;
  const length = cut ? view.offsetHeight : 0;

  gsap.set(view, { position: 'fixed', top: at, left: 0, right: 0, zIndex: 0 });
  view.style.backgroundColor = backgroundColor;

  if (!cut) return;

  // Its padding included in its height, whatever the site's box-sizing.
  view.classList.add('view-cut');
  view.style.boxSizing = 'border-box';
  view.style.height = `${Math.max(0, Math.min(window.innerHeight - at + below, length - (at - top)))}px`;
  view.style.transformOrigin = `50% ${window.innerHeight / 2 - at}px`;
  // The one layout this costs, as everything's written.
  view.scrollTop = at - top;
}

/**
 * Bring the incoming view in as the screenful at the page's place, for an
 * `in` that moves it (Overlap's card, Slide's view): only what of it the
 * screen shows moves, not the whole page (house rule 1). pjax-max has put
 * the page at its place (its top, an #anchor, or where back and forward
 * left it), so the view's top is above the screen by as far as the page is
 * scrolled past it. Its box is moved down by that much, to the top of the
 * screen (or below a header that's in the flow, at the page's top), cut to
 * `height`, its padding included whatever the site's box-sizing, and
 * scrolled within itself as far (.view-cut in page.css), in its page's
 * color. It turns and scales about the middle of the screenful it shows. Its
 * margin keeps the page as long as it was, so the page stays at its place
 * all along, and nothing moves as it lets go. The move is a transform,
 * which layout doesn't see. Nothing scrolls meanwhile, which would carry it
 * off the screen.
 *
 * `top` and `length` are the view's top on the screen and its offsetHeight,
 * read by the `in` with whatever else it reads, before anything is
 * written. Returns what lets it go, at the end of the `in`: it takes the
 * old view and what else goes with it, hands the header's color back
 * (settle()), and hands the view back at rest, the page where it was
 * scrolled to.
 */
export function screenful(view, { backgroundColor = '' }, { top, length, height = window.innerHeight }) {
  const root = document.documentElement;
  const shift = Math.max(0, -top);

  view.classList.add('view-cut');
  view.style.backgroundColor = backgroundColor;
  view.style.boxSizing = 'border-box';
  view.style.height = `${height}px`;
  view.style.marginBottom = `${Math.max(0, length - height)}px`;
  view.style.transformOrigin = `50% ${window.innerHeight / 2}px`;
  // The transition moves it from here, with a tween or quickSetter(): a
  // view has its own layer from the first paint (page.css).
  gsap.set(view, { position: 'relative', zIndex: 1, y: shift });
  // The one layout this costs, as everything's written.
  view.scrollTop = shift;
  root.style.overflow = 'hidden';

  return (...leaving) => {
    // Where it's scrolled to: the page's place, unless what's above that in
    // it changed height meanwhile, and the browser kept what's on show where
    // it was (scroll anchoring). The page follows, so it shows what the view
    // did. Read before anything is written.
    const at = view.scrollTop;

    for (const el of leaving) el?.remove();
    settle();
    root.style.removeProperty('overflow');
    // Handed back by hand, all but its layer, which it keeps (house rule
    // 28). It's put at rest first, so GSAP's cache matches. Its color is
    // <html>'s by now.
    gsap.set(view, { x: 0, y: 0, xPercent: 0, scale: 1 });
    view.classList.remove('view-cut');
    for (const prop of ['position', 'z-index', 'box-sizing', 'height', 'margin-bottom', 'transform-origin', 'transform', 'translate', 'rotate', 'scale', 'background-color']) view.style.removeProperty(prop);
    if (at !== shift) root.scrollTop += at - shift;
  };
}

/**
 * The new page's color behind the header, for an `in` that shows both
 * pages to bring in with its own motion: the mask, scaled down from the
 * top to the header's height, and shown. Under it, the backdrop keeps the
 * old page's color till then, which would otherwise be <html>'s, the new
 * page's, from the moment the views swap. settle() hands both back.
 *
 * Read at a click, not per frame: the one layout this costs is the one the
 * new view needs anyway.
 */
export function headerMask({ from, to }) {
  const { backdrop, mask } = layers();
  // A tab that's hidden can have no height at all. Dividing by it would
  // hand GSAP Infinity, which it keeps: the mask would never scale again.
  const height = window.innerHeight;

  backdrop.style.backgroundColor = from.backgroundColor ?? '';
  mask.style.backgroundColor = to.backgroundColor ?? '';
  mask.style.transformOrigin = '50% 0';
  gsap.set(mask, { scaleY: height ? backdrop.offsetHeight / height : 0, autoAlpha: 1 });

  return mask;
}

/**
 * Once the new page's color is all the way in behind the header, the
 * backdrop takes it from <html>, and the mask is switched off and made
 * whole again: GSAP's cached transform too, or Mask's next tween would
 * render it back. The style by hand: the mask keeps its layer, as
 * everything that moves or fades does (page.css gives it one from the
 * first paint).
 */
export function settle() {
  const { backdrop, mask } = layers();

  backdrop.style.removeProperty('background-color');
  gsap.set(mask, { autoAlpha: 0, x: 0, y: 0, xPercent: 0, scale: 1 });
  for (const prop of ['transform-origin', 'transform', 'translate', 'rotate', 'scale']) mask.style.removeProperty(prop);
}

/** What's left of an in timeline that called done() before its end. */
let tail = null;

/**
 * Call done() `at` of the way through an in timeline, rather than at its
 * end: pjax-max ends the navigation there, so the new page's entrance
 * starts while the rest of the timeline plays out. The in half mustn't be
 * async, and mustn't return the timeline, or the half would end when that
 * settles instead.
 */
export function doneAt(tl, at, done) {
  tl.call(done, null, tl.duration() * at);
  tail = tl;
}

/**
 * Jump what's left of the last in timeline to its end, clean-up and all.
 * Run as each navigation starts (Core's onLeave), so an out never animates
 * what an in still is.
 */
export function finishTail() {
  tail?.progress(1);
  tail = null;
}
