# The page the recipes expect

The recipes animate layers that outlive every page, and they take a page's color from its data rather than from its styles. This file is what a site needs for that. Set it up once; every recipe then drops in.

This file and [`page.css`](page.css) are all of it: the package has no example site to look for.

## Markup

```html
<html lang="en" data-theme="ink" style="--bg: #080808">
<head>
  <script>
    document.documentElement.classList.add('js-loading');
    setTimeout(() => document.documentElement.classList.remove('js-loading'), 3000);
  </script>
  <style>
    @media (prefers-reduced-motion: no-preference) {
      .js-loading [data-entrance],
      .js-loading [data-split] { visibility: hidden; }
    }
  </style>
  …
</head>
<body>
  <header class="site-header">
    <a href="/" data-prefetch="hover">Home</a>
    <a href="/about" data-prefetch="hover">About</a>
  </header>

  <main data-router-wrapper>
    <article data-router-view="home" data-theme="ink"
             data-router-data='{"theme":"ink","backgroundColor":"#080808"}'>
      <h1 data-split>Home</h1>
      <p data-entrance>…</p>
      <footer data-entrance>…</footer>
    </article>
  </main>

  <div class="backdrop" aria-hidden="true"><div class="mask"></div></div>
</body>
```

What each part is for:

- **`[data-router-wrapper]` and one `[data-router-view="slug"]`**, the view its direct child. Everything that scrolls with the page is inside the view, the footer included, even when it is the same on every page: left outside, it belongs to neither page while two share the screen, and it is on screen with no entrance whenever a page is short or was left scrolled to its end. Only what holds still on screen stays outside the wrapper: the header and the mask.
- **The header's current-page mark** (`aria-current`) is yours to move: the header is never swapped. The script below does it on `NAVIGATE_TO`, at the click. The header is live while a page comes in, and a link clicked then is followed as its transition ends: marked in `onEnter`, it would look as if the click had done nothing. The same goes for anything else outside the views that says where the visitor is.
- **A `<title>` of its own on every page.** As each view comes in, pjax-max reads its page's title to screen readers, and once the in half has finished it moves focus left in the old view to the start of the document, as a page load would. Add no announcer or focus reset of your own.
- **`data-router-data`** on the view: JSON, with the page's `backgroundColor` (any CSS color) and, if the site has themes, its `theme`. Transitions read the next page's color from here before its view is in the document. Leave a key out and the stylesheet's value is used.
- **`<html style="--bg: …" data-theme="…">`**, rendered by the server for the first paint. After that `paint()` keeps them in step with each incoming view.
- **`data-theme` on the view** as well, if the site has themes: a view that shares the screen with another keeps its own ink.
- **`.backdrop` holding `.mask`**, after the wrapper. The mask is the only layer every recipe needs.
- **`[data-entrance]`** on everything that should enter. Anything that could be on a first screen needs one, or it pops in when the mask is cut. Mark each block the eye reads on its own: the lede, each card in a grid, each item in a list of features, the footer. Not one on the grid or on a container of many: they then rise as a slab, and the stagger that makes an entrance read as one is lost. A column of running text can enter as one, as the docs site's does. An element that enters can't have an `opacity` or a transform of its own in the stylesheet: the entrance animates both and then hands them back, so an `opacity: 0.8` pops at the end. Mute it by color, with alpha: `color: color-mix(in srgb, currentColor 80%, transparent)`. Never mix it with `--bg`, which is already the next page's while the old view is still on screen, so its text changes color mid-transition. Or put the attribute on a wrapper.
- **`[data-split]`** on a headline that enters a glyph at a time, in place of `data-entrance`. `entrance.js` splits it into its words and glyphs as its view comes in, and its glyphs come in from the side the view did: after Slide back from the left, turned the same way, otherwise from the right, each line a beat after the one above. Plain text only: markup inside it, a `<br>` included, is replaced. A headline that should rise whole keeps `data-entrance`. The house entrance splits each page's main headline, whatever the recipe: use `data-split` on it unless the user asked for something subtle or the headline holds markup, and say in the report when you don't.
- **`data-morph-from` and `data-morph`**, for Morph only. On the link, `data-transition="morph"` and `data-morph-from`, the `id` of the element it flies from: a card's image, or the frame round it that has the card's rule, or a title. It can be inside the link or anywhere on the page: `<a href="/work/one" data-transition="morph" data-morph-from="card-one">`. On the page the link goes to, `data-morph` on the one element it becomes: an `<img>`, an inline `<svg>` or a `<video>` that fills its parent, which is its frame (it flies, and clips the image), or a title. The frame has to be a box: an image in a `<picture>` needs the `<picture>` set `display: block`. What's around the element it flies from fades, element by element, and what it's inside doesn't: text beside it (a card's label) needs an element of its own, and a box round it that the link or the card draws itself (a border, a background) stays on screen, empty, as it flies out. Put those on the element it flies from, or on one beside it. The target can keep the `data-entrance` the other transitions need: Morph takes it out of the entrance as it flies it in.
- **The inline script and style in `<head>`** hide what enters before any script has loaded, for 3 seconds at most, and only when motion is welcome. They have to be inline: a stylesheet or a module arrives too late.
- **`data-prefetch="hover"`** on every internal link, the ones a named transition drives included. Every transition's in half waits for the next page, and Mask takes its color from it; prefetched on hover, the page is in hand by the click.

## Styles

Bring [`page.css`](page.css) into the site's stylesheet and keep the site's own values. The rules that matter, and why:

| Rule | Why |
|---|---|
| `html { background: var(--bg) }`, and views with no background | The page's color belongs to the page, not the view. A mask in the next page's color can then be cut, not faded, over a view that has none of its own. |
| The default theme's ink on `:root, [data-theme]`, each named theme after it | Every view keeps its own ink while it shares the screen, the default theme's too. A view with `data-theme=""` and no ink of its own takes `<html>`'s, the next page's from the moment the views swap: dark type turns white on its own white page as it slides away. A site's default ink is often on `:root` alone: add `[data-theme]` to that rule. |
| `html { scrollbar-gutter: stable }` | A pinned view leaves the flow. Without this the scrollbar's space comes and goes, and the page shifts sideways. |
| `.site-header` fixed, `z-index: 100`, no background, no CSS transition | It stays put while the color changes under it. A transition of its own would fight the tween. |
| `.backdrop` fixed, the header's height, `z-index: 95`, `background: var(--bg)` | The page's color behind the header. It holds the old color while two views share the screen. |
| `.mask` fixed, `inset: 0`, hidden, `will-change: transform, opacity` | Covers the page and the backdrop, under the header. It's a layer of its own from the first paint: Mask fades it, and the others scale or slide it, Overlap by `quickSetter()`. |
| `[data-router-wrapper] { overflow-x: clip }` | A view sliding in from the side must not widen the page. |
| `[data-router-view] { will-change: transform }` | A layer of its own from the first paint: the transitions slide, scale and pin views. It's then the box anything `position: fixed` inside it is placed in, so what keeps to the screen in a view is sticky instead, or outside the wrapper. |
| `[data-entrance] { will-change: transform }` | What enters has its layer before its entrance starts, not as the tween that brings it in is made. |
| `.word` and `.char`, `inline-block`, and `.char { will-change: transform }` | A split headline's words stay whole on their lines, and each glyph is a box of its own that a transform can move, on a layer of its own. |
| `[data-split]` and `.word { transform-style: preserve-3d }` | The glyphs turn in the headline's perspective, which `entrance.js` gives it while they move. Without these, a word flattens its glyphs and the turn has no depth. |
| `[data-split]` with no kerning and no ligatures, when motion is welcome | A glyph in a box of its own can't be kerned. Set the headline that way before it's split too, or the split rewraps it, and the page moves under a scroll that's just been restored. |
| `.slide-veil` fixed, `inset: 0`, a wash and a `backdrop-filter`, hidden, `will-change: opacity` (Slide only) | Veils the old view from the screen as the new one comes over it: over it and under the new one. In the old view, which the slide moves, a fixed layer would be placed in that view, and slide away with it. |
| `.overlap-blur` fixed, `inset: 0`, a `backdrop-filter`, hidden, `will-change: opacity` (Overlap only) | Blurs the old view from the screen, over it and under the new one. In the view, anything with a z-index of its own would stay sharp over it, and a `filter` on the view would fade its edges to transparent. |
| `.overlap-edge` fixed, the card's rule and shadow, hidden, `will-change: transform, opacity` (Overlap only) | Says where the card ends over a page of its own color. It's a layer of its own, scaled with the card and faded in: on the view, every change to the edge would paint the whole view again. |
| `[data-morph]`, and an image's frame, `will-change: transform` (Morph only) | What flies is a layer of its own from the first paint: the title, or the image's frame and the image in it, which is scaled frame by frame to keep it covering the frame. |
| `.is-morphing [data-morph-from]:focus-visible { outline: none }` (Morph only) | The link that set it off shows no ring round what's left of its card while the image flies away. A ring drawn another way, or a hover effect on the element it flies from, needs a rule of its own under `.is-morphing`. |
| `.morph-wash` fixed, `inset: 0`, `background-color: var(--bg)`, hidden, `will-change: opacity` (Morph only) | The next page's color coming in over the old view while the element flies: over it, and under the new view. As the new view's own color, each frame of the fade would paint the whole view. |
| `.morph-edge` and its four lines, in `currentColor`, scaled back by `--sx` and `--sy` (Morph only) | The rule round the element it flies from, which flies in with it, kept as wide as it was: an outline would be scaled with the frame, to nothing at a card's size. |
| `.view-cut { overflow: hidden; padding-top: 0 }`, and a `::before` the header's height (Overlap and Slide) | A view that moves is cut to what of it is seen, so that's all that moves, not the whole page: Overlap's card and the view Slide brings in are the screen at the page's place, and the view Slide leaves is the screen where it was left, each cut to the screen's height and scrolled within itself. A box that scrolls insets what sticks in it by its padding, where the screen has none, so the padding at the top is a block instead. |

## Script

Copy the recipes you use into the project, together with `layers.js`, `timings.js` and `entrance.js`, keeping them side by side. Instant and Morph build on Mask: copy `mask.js` with either. Then:

```js
import { Core } from '@webflow/pjax-max';
import { debug } from '@webflow/pjax-max/debug';
import { Instant } from './transitions/instant.js';
import { Mask } from './transitions/mask.js';
import { Morph } from './transitions/morph.js';
import { Slide } from './transitions/slide.js';
import { finishTail } from './transitions/layers.js';
import { enter, firstPage, motion, paint, prepare } from './transitions/entrance.js';

// The header outlives every page, so its current-page mark is moved by hand.
function current({ pathname }) {
  for (const link of document.querySelectorAll('.site-header a[href]')) {
    if (new URL(link.href).pathname === pathname) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

const all = {
  default: Mask,
  slide: Slide,         // <a data-transition="slide">
  morph: Morph,         // <a data-transition="morph" data-morph-from="id">
  instant: Instant,
  _popstate: { back: Slide, forward: Slide, priority: true }
};

// With reduced motion there are no transitions at all: views swap
// instantly. Core reads this map after its onLeave hooks, so it's filled
// from the visitor's setting as each navigation sets off: one changed with
// a page open counts from the next click.
const transitions = {};
const follow = () => {
  for (const key of Object.keys(transitions)) delete transitions[key];
  if (motion()) Object.assign(transitions, all);
};

follow();

const core = new Core({
  transitions,

  // The setting first, before Core reads the map. And a recipe that calls
  // done() early leaves a tail playing: finish it before the next
  // navigation animates the same elements.
  onLeave: [follow, finishTail],

  // As the views swap: the page takes the new view's color, and everything
  // that enters is hidden. A link's #anchor is where the page opens, so
  // what it names fades in where it is; back and forward go back to where
  // the page was left.
  onEnter: [({ to, location, trigger }) => {
    paint(to.data);
    prepare(to.view, trigger === 'popstate' ? null : location.anchor);
  }],

  // The entrance, once the in half is done. Core hands it the transition,
  // so a split headline comes in from the side its view did.
  pageEntrance: { default: enter },

  // Two views share the screen in some recipes, so scroll is managed: a new
  // page starts at the top or its #anchor, back and forward return to where
  // the page was left. A reload starts at the top too.
  manualScrollRestoration: true,

  // While you work. Take it out of the production build.
  debug
});

// The header answers each press at the press, one made while a page is
// still coming in included.
core.addEventListener('NAVIGATE_TO', ({ detail }) => current(detail.location));

// onEnter only runs on navigation: the first page is prepared by hand.
firstPage();
```

Register only the recipes the site uses. `_popstate` is optional; without it, back and forward use whatever the destination would get from a link.

## When the site isn't shaped like this

Adapt the site's markup to the contract: the wrapper and view, the data, the mask. Not its look. A header that has a background, or sits in the flow, keeps it: use the row below that fits rather than restyle the site to the page above. Changing how the site looks (a header made see-through or fixed, a footer that sits or looks different once it is in the view, a color changed) is a choice for the user: if you make one, name it first in your report.

| The site has | Do this |
|---|---|
| A header with a background of its own, or none | Leave out `.backdrop` and put `.mask` straight in `<body>`, with a `z-index` under the header's. Set `INK` to `[]` in `layers.js`. Nothing else changes: the helpers stand in for what's missing. |
| A header in the flow (static or sticky), not fixed | As the row above, and the view makes no room for it: no `padding-top` on the view, `min-height: calc(100svh - <the header's height>)`, and for Overlap and Slide no `.view-cut::before` (it stands in for that padding). |
| No themes: the type is the same color on every page | Set `INK` to `[]` and leave `theme` out of the data. |
| One page color throughout | Leave `backgroundColor` out of the data. The mask takes `--bg` from the stylesheet. |
| Views with backgrounds of their own that can't move to `<html>` | Mask still works if the mask's color matches the incoming view's. Slide works as written. |
| Other class names | Change `SELECTORS` at the top of `layers.js`, not the recipes. |
| A header inside the view | Move it out of the wrapper. A header inside the view is replaced on every navigation and moves with every transition. |
| No GSAP | The recipes need it. Ask before adding the dependency. If the answer is no, the proven option is the instant swap: no `transitions`, and no entrance. Say that anything else would be new, unproven work. |

What must not be adapted away: `in` removing `from`; every half finishing; `finishTail` in `onLeave` when any recipe calls `done()` early; `follow` in `onLeave`, which leaves no transitions with reduced motion.
