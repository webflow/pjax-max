import { Mask } from './mask.js';

/**
 * Whether a Promise has settled within this task. For `next`, whether the
 * page is in hand: a page from the cache (prefetched, or visited before)
 * resolves in microtasks, and one still coming over the network can't.
 */
function settled(promise) {
  return new Promise(resolve => {
    promise.then(() => resolve(true));
    setTimeout(() => resolve(false));
  });
}

/**
 * Instant — Nothing animates: the views swap the moment the link is
 * clicked, which is as fast as a prefetched page can be. A page that isn't
 * in hand yet would sit there, looking like nothing had happened, while it
 * loads, so then it's Mask. One instance runs both halves, so `out` tells
 * `in` which it was. The page's entrance still plays.
 */
export class Instant extends Mask {
  async out(context) {
    this.instant = await settled(context.next);

    if (!this.instant) return super.out(context);
  }

  // Not Mask's, whose timeline would end a tick later, holding back the
  // page's entrance by a frame.
  async in(context) {
    if (!this.instant) return super.in(context);

    context.from.remove();
  }
}
