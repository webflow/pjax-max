import { Transition } from '@webflow/pjax-max';
import { gsap } from 'gsap';
import { INK, inkOf, layers } from './layers.js';
import * as timings from './timings.js';

/**
 * Mask, the default — The next page's color comes up over this one, in a
 * screen-sized layer under the header. The views swap unseen beneath it,
 * and it's switched off, not faded, as the new page enters. Only the mask
 * animates, never a whole view.
 *
 * Switching it off shows nothing new, because nothing beneath it differs
 * from it: the new page is the same color (views have no background, and
 * <html> and the backdrop behind the header took the new page's color as
 * they swapped), and everything on it that would show is hidden, waiting
 * for its entrance, which starts the moment the mask is off.
 *
 * The header stays put over it. It has no background (the mask covers the
 * backdrop too), and its ink changes with the color, to the next page's
 * theme, which the mask carries.
 */
export class Mask extends Transition {
  // It takes its color from the next page's data, so it waits for that
  // page: prefetched on hover, it's in hand before the first frame.
  async out({ next }) {
    const { header, mask } = layers();
    const { data } = await next;
    const headerInk = inkOf(header);

    mask.dataset.theme = data.theme ?? '';
    mask.style.backgroundColor = data.backgroundColor ?? '';

    // Awaited, not returned, so the half resolves with nothing. Resolved
    // with the timeline, a promise that awaits this one (Instant's out)
    // would ask the timeline again once it has finished, and GSAP can miss
    // that it has, its progress a hair short of 1: the half never ends.
    await gsap.timeline({ defaults: { ...timings.mask.out } })
      .fromTo(mask, { autoAlpha: 0 }, { autoAlpha: 1 }, 0)
      .fromTo(header, headerInk, inkOf(mask), 0);
  }

  in({ from }) {
    const { header, mask } = layers();

    from.remove();

    // The header's ink is <html>'s theme's again: the next page's, since
    // the views swapped (paint(), in entrance.js). Each set renders as it's
    // made, not on the timeline's first frame: the mask is off at once.
    return gsap.timeline()
      .set(header, { clearProps: INK.join(','), immediateRender: true })
      .set(mask, { autoAlpha: 0, immediateRender: true });
  }
}
