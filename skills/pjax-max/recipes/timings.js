/**
 * The site's motion, in seconds and GSAP eases. Change motion here, not as
 * literals in the transitions, so every page moves the same.
 *
 * Pass GSAP a copy (`{ ...mask.out }`), never the object itself:
 * `gsap.set()` writes into its vars.
 *
 * `at` is a start time within its timeline. `doneAt` is how far through an
 * `in` timeline done() is called, as a fraction of it: the page's entrance
 * starts there, and the rest of the timeline plays out under it.
 */

// Mask: the mask comes up over the page. Its `in` is a cut.
export const mask = {
  out: { duration: 0.18, ease: 'sine.out' }
};

// Slide: the new view (and its color behind the header) slides in, the
// header's ink turning a little ahead of it, as the old one is pushed
// `from.xPercent` the other way, under a veil that comes up as the new one
// comes in, a little ahead of it (`veil`). Going back, the new view comes
// in from the left, and the page's entrance starts sooner (`back.doneAt`).
export const slide = {
  ease: 'expo.out',
  to: { duration: 0.85 },
  ink: { duration: 0.8 },
  from: { xPercent: -45, duration: 0.95 },
  veil: { duration: 0.18, ease: 'sine.out' },
  doneAt: 0.22,
  back: { doneAt: 0.16 }
};

// Overlap: the old view blurs, and the new one opens out of a line across
// the middle as a card, `grow.from` the screen's size, then grows to fill
// it. The card's edge (its rule and its shadow) fades in with the page's
// entrance, from done(), and is whole `edge.by` of the way through the
// grow, when the card is all but full size.
export const overlap = {
  blur: { duration: 0.28, ease: 'sine.out' },
  open: { duration: 1.2, ease: 'expo.out' },
  grow: { from: 0.57, at: 0.3, duration: 0.9, ease: 'expo.inOut' },
  edge: { by: 0.7, ease: 'sine.inOut' },
  doneAt: 0.55
};

// Morph: what's around the element the link names fades, then the next
// page's element flies from that one's box into its own place (`fly`), as
// the new page's color comes in under it. A rule round the element it left
// from flies in with it, and fades where it lands with none of its own:
// from `edge.at` of the way through the flight, before the page's entrance
// starts at done(), till it's gone `edge.by` of the way.
export const morph = {
  fade: { duration: 0.2, ease: 'sine.out' },
  fly: { duration: 0.8, ease: 'expo.inOut' },
  edge: { at: 0.3, by: 0.6875, ease: 'sine.inOut' },
  doneAt: 0.6
};

// The page's entrance, from done(): everything marked data-entrance rises
// `y` px over `duration`, and fades in over its own, shorter `fade`, so
// it's whole well before it's home: in order, `stagger` apart.
export const entrance = {
  y: 48,
  duration: 1,
  ease: 'expo.out',
  fade: { duration: 0.7, ease: 'expo.out' },
  stagger: 0.08
};

// A headline marked data-split, with the entrance: each glyph comes into
// place from `from` (above its line, in front of the page, turned on a
// horizontal axis near its foot) and `x` px across, from the side the view
// came in from, seen in the headline's `perspective` (px), fading in just
// behind (`fade`). `grow` brings back a scale, where `from` has one. A line
// at a time: each line sets off `lineStagger` after the one above it did,
// not once its last glyph has, and its glyphs go `stagger` apart along it.
// `from` is the start from the right. From the left (back, after Slide),
// its transformOrigin's x is mirrored, its turn the same (entrance.js).
export const headline = {
  from: { yPercent: -55, z: 180, rotationX: 150, transformOrigin: '25% 90%', opacity: 0 },
  x: 120,
  perspective: 900,
  stagger: 0.026,
  lineStagger: 0.08,
  ease: 'expo.out',
  drop: { at: 0, duration: 0.8 },
  grow: { at: 0, duration: 0.8 },
  fade: { at: 0.05, duration: 0.2, ease: 'sine.inOut' }
};
