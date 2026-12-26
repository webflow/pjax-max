import './style.css';
import { Core } from '@webflow/pjax-max';
import { debug } from '@webflow/pjax-max/debug';
import { head } from '@webflow/pjax-max/head';
import { Slide } from './transitions/slide.js';
import { finishTail } from './transitions/layers.js';
import { enter, firstPage, motion, paint, prepare } from './transitions/entrance.js';

const core = new Core({
  // With reduced motion there are no transitions at all: views swap instantly.
  transitions: motion() ? {
    slide: Slide,       // <a data-transition="slide">: the cards on Home and Work
    _popstate: { back: Slide, forward: Slide, priority: true }
  } : {},

  // Slide calls done() early and leaves a tail playing. Finish it before
  // the next navigation animates the same elements.
  onLeave: [finishTail],

  // As the views swap: the page takes the new view's color, and everything
  // that enters is hidden.
  onEnter: [({ to }) => {
    paint(to.data);
    prepare(to.view);
  }],

  pageEntrance: { default: enter },

  // Two views share the screen during a slide, so scroll is managed: a new
  // page starts at the top, back and forward return to where the page was
  // left.
  manualScrollRestoration: true,

  // The header stays between pages. Its nav is marked data-pjax-head, so it
  // is replaced by each page's own, with aria-current on the right link.
  head,

  // Diagnostics in the console, in development only.
  debug: import.meta.env.DEV && debug
});

// onEnter only runs on navigation: the first page is prepared by hand.
firstPage();

// For the checks in node_modules/@webflow/pjax-max/skills/pjax-max/references/verify.md.
if (import.meta.env.DEV) window.core = core;

// The "more about us" panel on the About page. Its view is swapped in and
// out, so the listener is on the document, which stays.
document.addEventListener('click', event => {
  const button = event.target.closest?.('.details__toggle');

  if (!button) return;

  const panel = document.getElementById(button.getAttribute('aria-controls'));
  const open = button.getAttribute('aria-expanded') === 'true';

  button.setAttribute('aria-expanded', String(!open));
  panel.hidden = open;
});

document.querySelector('.footer__year').textContent = new Date().getFullYear();
