import { Transition } from '@webflow/pjax-max';
import { gsap } from 'gsap';
import { INK, doneAt, headerMask, inkOf, layers, pin, screenful } from './layers.js';
import * as timings from './timings.js';

/**
 * Slide — Direction-aware. The new view slides in over the old one, which
 * is pushed a little the other way under a veil. One class serves links and
 * both ways through history: back comes from the left, read from the
 * `direction` each half is given, whatever key picked Slide.
 *
 * They move only across, so only what of each the screen shows moves, not
 * the whole page (house rule 1): each is cut to the screen, the old one
 * where it was left (pin()) and the new one at the place pjax-max puts the
 * page (screenful()), and the page's scroll is held there till it's home.
 */
export class Slide extends Transition {
  // 1 when the new view comes in from the right, -1 from the left. The
  // page's entrance reads it too (Core hands it this instance), and brings a
  // split headline in from the same side: keep the name (entrance.js).
  direction = 1;

  async out({ from, data }) {
    pin(from, data.from, { cut: true });
  }

  // Not async, and it returns nothing: done() is called part-way, by
  // doneAt(), and the timeline plays on past it.
  in({ from, to, data, direction, done }) {
    this.direction = direction === 'back' ? -1 : 1;

    const { header } = layers();
    const d = this.direction;
    const { ease, to: slideTo, ink, from: slideFrom, veil: veiling } = timings.slide;
    const headerInk = inkOf(from);
    // Where the new view lays out on the screen, and how long it is, read
    // with the header's height (headerMask()) before anything is written:
    // the one layout this costs is the one the new view needs anyway.
    const { top } = to.getBoundingClientRect();
    const length = to.offsetHeight;
    const band = headerMask(data);
    // A veil over the old view (.slide-veil in page.css): on the screen, over
    // it and under the new one by its place in the document. Not in the old
    // view, which the slide moves, making it the box a fixed layer is placed
    // in, so the veil would slide away with it.
    const veil = document.body.appendChild(document.createElement('div'));

    veil.className = 'slide-veil';

    // Only the screenful at the page's place comes in (screenful()).
    const letGo = screenful(to, data.to, { top, length });

    const tl = gsap.timeline({ defaults: { ease } })
      // Its color slides in behind the header with it, and the header's ink
      // changes as it does.
      .fromTo([to, band], { xPercent: 100 * d }, { xPercent: 0, ...slideTo }, 0)
      // The old view is veiled as it's covered: at a pace of its own, a
      // little ahead of the slide.
      .fromTo(veil, { autoAlpha: 0 }, { autoAlpha: 1, ...veiling }, 0)
      .from(header, { ...headerInk, ...ink, clearProps: INK.join(',') }, 0)
      .to(from, { xPercent: slideFrom.xPercent * d, duration: slideFrom.duration }, 0)
      // Home: the old view and its veil go, and the new one is handed back
      // as the page, where it was scrolled to.
      .call(() => letGo(from, veil));

    // The page's entrance starts as it slides home: going back, from the
    // left, sooner.
    doneAt(tl, d === -1 ? timings.slide.back.doneAt : timings.slide.doneAt, done);
  }
}
