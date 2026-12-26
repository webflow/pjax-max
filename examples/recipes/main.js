// The recipes, wired as skills/pjax-max/recipes/page.md describes, and
// imported from where they ship: what runs here is what an agent copies.
import { Core } from '@webflow/pjax-max';
import { debug } from '@webflow/pjax-max/debug';
import { Instant } from '../../skills/pjax-max/recipes/instant.js';
import { Mask } from '../../skills/pjax-max/recipes/mask.js';
import { Morph } from '../../skills/pjax-max/recipes/morph.js';
import { Overlap } from '../../skills/pjax-max/recipes/overlap.js';
import { Slide } from '../../skills/pjax-max/recipes/slide.js';
import { finishTail } from '../../skills/pjax-max/recipes/layers.js';
import { enter, firstPage, motion, paint, prepare } from '../../skills/pjax-max/recipes/entrance.js';

// The header outlives every page, so its current-page mark is moved by hand.
function current({ pathname }) {
  for (const link of document.querySelectorAll('.site-header a[href]')) {
    if (new URL(link.href).pathname === pathname) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

const all = {
  default: Mask,

  // <a data-transition="slide">
  mask: Mask,
  slide: Slide,
  instant: Instant,
  overlap: Overlap,
  morph: Morph,       // and data-morph-from, the id of the tile it flies from

  // Back and forward always slide.
  _popstate: { back: Slide, forward: Slide, priority: true }
};

// With reduced motion there are no transitions at all, and views swap
// instantly: the setting is read as each navigation sets off, before Core
// reads the map.
const transitions = {};
const follow = () => {
  for (const key of Object.keys(transitions)) delete transitions[key];
  if (motion()) Object.assign(transitions, all);
};

follow();

const core = new Core({
  transitions,

  // The setting first. Then: Slide, Overlap and Morph call done() before
  // their in timelines end, and one still playing when the next navigation
  // starts is finished.
  onLeave: [follow, finishTail],

  onEnter: [({ to }) => {
    paint(to.data);
    prepare(to.view);
  }],

  // The entrance, once the in half is done. Core hands it the transition,
  // so a split headline comes in from the side its view did.
  pageEntrance: { default: enter },

  // A pinned view leaves the flow, so the new page starts at the top (or at
  // its anchor), and back and forward return to where a page was left.
  manualScrollRestoration: true,

  debug
});

// The header answers each press at the press, one made while a page is
// still coming in included.
core.addEventListener('NAVIGATE_TO', ({ detail }) => current(detail.location));

firstPage();

// For checks from the console and from an automated browser.
window.core = core;
