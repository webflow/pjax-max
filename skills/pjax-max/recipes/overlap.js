import { Transition } from '@webflow/pjax-max';
import { gsap } from 'gsap';
import { INK, doneAt, headerMask, inkOf, layers, pin, screenful } from './layers.js';
import * as timings from './timings.js';

/**
 * Overlap — Both views on screen: the new one opens out of a line across
 * the middle of the screen as a card, then grows to fill it, over the old
 * one blurring behind it. One instance runs both halves under a
 * `data-transition` name, so `out` hands `in` the blur through `this`.
 *
 * The card is the screenful of the next page at the place pjax-max puts it
 * (its top, an #anchor, or, back and forward, where it was left), and the
 * page's scroll is held there till it's full size.
 */
export class Overlap extends Transition {
  // Doesn't wait for the blur: the new page opens the moment it's in hand.
  async out({ from, data }) {
    pin(from, data.from);

    // A layer that blurs what's behind it (.overlap-blur in page.css): on
    // the screen, over the old view and under the new one by its place in
    // the document, and handed to `in` to go with the old view. Not in the
    // old view, where anything with a z-index of its own (a hero's head, a
    // title over its picture) would be over it, and sharp.
    this.blur = document.body.appendChild(document.createElement('div'));
    this.blur.className = 'overlap-blur';
    gsap.to(this.blur, { autoAlpha: 1, ...timings.overlap.blur });
  }

  // Not async, and it returns nothing: done() is called part-way, by
  // doneAt(), and the timeline plays on past it.
  in({ from, to, data, done }) {
    const { header, backdrop, mask } = layers();
    const { blur } = this;
    const vh = window.innerHeight;
    // How open the card is, top to bottom, and how big, both as scales:
    // its scale on screen is size across, and size × open down.
    const { open, grow, doneAt: at } = timings.overlap;
    const card = { open: 0, size: grow.from };
    // Its edge: a layer on the card's box, scaled as it is, which fades in by
    // opacity alone (.overlap-edge in page.css). On the screen, as the blur
    // is, and after it, so over it. On body, not in a view: a transformed
    // view becomes the box a fixed layer inside it is placed in.
    const edge = document.createElement('div');

    edge.className = 'overlap-edge';
    document.body.append(edge);

    // Read together, with the new view and the edge in the document and
    // before anything is written: the one layout this costs is the one the
    // new view needs anyway. Making a setter reads its element's transform.
    const headerH = backdrop.offsetHeight;
    // Where the new view lays out on the screen, and how long the page is:
    // the view is all of it. pjax-max has put the page at its place (its
    // top, an #anchor, or where back and forward left it), so the view's top
    // is above the screen by as far as the page is scrolled past it.
    const { top, left: cardLeft, width: cardWidth } = to.getBoundingClientRect();
    const length = to.offsetHeight;
    // The card shows the screen at that place (screenful()): its box at the
    // top of the screen, or below a header that's in the flow, when the page
    // is at its top.
    const cardTop = Math.max(0, top);
    const headerInk = inkOf(from);
    const setCardX = gsap.quickSetter(to, 'scaleX');
    const setCardY = gsap.quickSetter(to, 'scaleY');
    const setEdgeX = gsap.quickSetter(edge, 'scaleX');
    const setEdgeY = gsap.quickSetter(edge, 'scaleY');
    const setMaskX = gsap.quickSetter(mask, 'scaleX');
    const setMaskY = gsap.quickSetter(mask, 'scaleY');
    const setMaskTop = gsap.quickSetter(mask, 'y', 'px');

    // The card, and the new page's color under the header wherever the card
    // is: nowhere, until it grows into it. It's scaled about its middle, a
    // screen's height tall, so its top is as far above that as it's tall,
    // halved; the mask, scaled from its top, starts there and ends at the
    // header's foot. A tab that's hidden can have no height at all: dividing
    // by it would hand GSAP Infinity, which it keeps.
    const draw = () => {
      const scaleY = card.size * card.open;
      const top = cardTop + (vh * (1 - scaleY)) / 2;

      setCardX(card.size);
      setCardY(scaleY);
      setEdgeX(card.size);
      setEdgeY(scaleY);
      setMaskX(card.size);
      setMaskTop(top);
      setMaskY(vh ? Math.max(0, headerH - top) / vh : 0);
    };

    // The new page's color behind the header, held off by draw() till the
    // card grows into it. draw() scales it frame by frame with quickSetter(),
    // on the layer page.css gives it from the first paint.
    headerMask(data);

    // The edge on the card's box, a screen's height tall as the card is held.
    Object.assign(edge.style, { top: `${cardTop}px`, right: 'auto', left: `${cardLeft}px`, width: `${cardWidth}px`, height: `${vh}px` });

    // Only the screenful on show comes in, as a card three-fifths the size
    // of the screen, in the middle of it, in its page's color: cut to the
    // screen's height till it's full size, and nothing scrolls till then
    // (screenful()). draw() scales it.
    const letGo = screenful(to, data.to, { top, length });

    draw();

    // Drawn by the tweens, not the timeline, whose onUpdate would come after
    // the hand-back at its end.
    const tl = gsap.timeline()
      // It opens out of a line across the middle, scaled from nothing top
      // to bottom, so what's on it is squashed till it's open.
      .to(card, { open: 1, ...open, onUpdate: draw })
      // Then, open, it grows to full size, and the header's ink changes as
      // it grows in under it.
      .to(card, { size: 1, duration: grow.duration, ease: grow.ease, onUpdate: draw }, grow.at)
      .from(header, { ...headerInk, duration: grow.duration, ease: grow.ease, clearProps: INK.join(',') }, '<')
      // Full size: the old view, the blur and the edge go, and the card is
      // handed back as the page, where it was scrolled to.
      .call(() => letGo(from, blur, edge));

    // The page's entrance rises in the card as it grows, from the moment
    // it's open, and the card's edge fades in with it: whole by the time
    // the card is all but full size, `edge.by` of the way through the grow.
    const entering = tl.duration() * at;
    const { by, ease } = timings.overlap.edge;

    tl.fromTo(edge, { autoAlpha: 0 }, { autoAlpha: 1, duration: Math.max(0, grow.at + grow.duration * by - entering), ease }, entering);
    doneAt(tl, at, done);
  }
}
