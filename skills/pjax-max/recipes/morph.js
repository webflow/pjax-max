import { gsap } from 'gsap';
import { Mask } from './mask.js';
import { exempt } from './entrance.js';
import { INK, doneAt, headerMask, inkOf, layers, pin, settle } from './layers.js';
import * as timings from './timings.js';

/**
 * What a Morph starts from: the element the link names in data-morph-from,
 * if it's on show, shown and laid out (a breakpoint can leave it out). A
 * navigation from script has no link. Read at the click, before anything
 * is written.
 */
function morphSource(trigger) {
  const id = trigger instanceof Element ? trigger.dataset.morphFrom : null;
  const source = id ? document.getElementById(id) : null;

  if (!source || getComputedStyle(source).visibility === 'hidden') return null;

  const { width, height } = source.getBoundingClientRect();

  return width && height ? source : null;
}

/**
 * Everything in a view but one element: its siblings, its parent's
 * siblings, and so on up to the view. Without them, the element is on its
 * own, still in place. An element outside the view leaves all of it.
 * Elements only, and not what it's inside: text loose beside it (a link's
 * label that isn't in an element of its own) is its parent's, and stays
 * with it, as does a border or a background its link or its card draws.
 */
function surroundings(el, view) {
  if (!view.contains(el)) return [...view.children];

  const around = [];

  for (; el !== view; el = el.parentElement) {
    for (const sibling of el.parentElement.children) {
      if (sibling !== el) around.push(sibling);
    }
  }

  return around;
}

/**
 * Give each of these elements a layer of its own for the fade it's about
 * to take, unless it has one: what's around the source and the target,
 * which only a click can say, so the stylesheet can't give it from the
 * first paint. Read together, then written, and left on (house rule 28).
 */
function layered(elements) {
  const bare = elements.filter(el => getComputedStyle(el).willChange === 'auto');

  for (const el of bare) el.style.willChange = 'opacity';

  return elements;
}

/**
 * Which of these elements are on screen. An IntersectionObserver does the
 * collision detection, a frame later, from the layout the browser works out
 * for that frame anyway, so nothing here measures the page.
 */
function onScreen(elements) {
  if (!elements.length) return Promise.resolve([]);

  return new Promise(resolve => {
    const observer = new IntersectionObserver(entries => {
      observer.disconnect();
      resolve(entries.filter(entry => entry.isIntersecting).map(entry => entry.target));
    });

    for (const el of elements) observer.observe(el);
  });
}

/**
 * How to set an element where another is, looking just like it (for an
 * image, its frame's). Tween those back to nothing and it lands where it is.
 *
 * An image's frame (the element it fills) is scaled onto the other's box,
 * on each axis, clipping the image to it where their shapes differ (a tall
 * card landing as a wide hero); coverFrame() keeps the image covering it,
 * unsquashed. Type is scaled by its size and set from the same corner: its
 * box can be wider than its line, and its descenders hang below it, so it
 * isn't clipped.
 */
function startAt(el, other, frame = null) {
  const b = other.getBoundingClientRect();

  if (frame) {
    const a = frame.getBoundingClientRect();

    return {
      x: b.left + b.width / 2 - (a.left + a.width / 2),
      y: b.top + b.height / 2 - (a.top + a.height / 2),
      scaleX: b.width / a.width,
      scaleY: b.height / a.height
    };
  }

  const a = el.getBoundingClientRect();
  const scale = parseFloat(getComputedStyle(other).fontSize) / parseFloat(getComputedStyle(el).fontSize);

  // It scales about its center, which moves its corner in.
  return {
    x: b.left - a.left - ((1 - scale) * a.width) / 2,
    y: b.top - a.top - ((1 - scale) * a.height) / 2,
    scale
  };
}

/**
 * Keep an image covering its frame while the frame is scaled unevenly: the
 * image is scaled back by the frame's squash on each axis, to the larger of
 * the two overall, about the center they share. From GSAP's cache, so it's
 * run per frame without reading layout.
 *
 * An image contained in its frame instead (`object-fit: contain`, a product
 * on a panel of flat color) is scaled back to one scale on both axes,
 * eased from its size on the source to its own: it only grows, evenly, and
 * the frame's squash shows only on the panel. That's the image's share of
 * the frame on each page, read at the click with the rest.
 */
function coverFrame(frame, image) {
  const setX = gsap.quickSetter(image, 'scaleX');
  const setY = gsap.quickSetter(image, 'scaleY');

  return () => {
    const sx = gsap.getProperty(frame, 'scaleX');
    const sy = gsap.getProperty(frame, 'scaleY');
    const s = Math.max(sx, sy);

    setX(s / sx);
    setY(s / sy);
  };
}

/**
 * Keep the source's rule as wide as it was while the frame flies. An
 * outline would be scaled with the frame, to all but nothing at a card's
 * size: so for the flight it's four lines inside the frame (.morph-edge in
 * page.css), in the rule's color and width, each scaled back across its
 * width by the frame's scale on that axis, given to them as --sx and --sy.
 * The frame's own outline, if it has one, is hidden meanwhile and put back
 * as it lands. From GSAP's cache, so it's run per frame without reading
 * layout; each line is a layer of its own, so nothing's painted. The frame
 * is transformed by then, which makes it the lines' containing block.
 * Returns the lines, their draw, and what takes them away.
 */
function edgeFrame(frame, { color, width }) {
  const edge = frame.appendChild(document.createElement('span'));

  edge.className = 'morph-edge';
  edge.innerHTML = '<span></span>'.repeat(4);
  edge.style.color = color;
  edge.style.setProperty('--w', width);

  // Its own color put back after, where the page set one inline.
  const outline = frame.style.outlineColor;

  frame.style.outlineColor = 'transparent';

  return {
    lines: edge,
    draw() {
      edge.style.setProperty('--sx', gsap.getProperty(frame, 'scaleX'));
      edge.style.setProperty('--sy', gsap.getProperty(frame, 'scaleY'));
    },
    remove() {
      edge.remove();
      if (outline) frame.style.outlineColor = outline;
      else frame.style.removeProperty('outline-color');
    }
  };
}

/**
 * Morph — One element travels: the element a link names becomes an element
 * of the next page, and nothing is cloned to get it there. `out` fades
 * everything on screen around it and hands it to `in` through `this` (one
 * instance runs both halves, under a `data-transition` name), and `in`
 * flies the next page's element up from its box into its own place, as the
 * new page's color comes in over the old one. The page's entrance plays
 * round it as it lands.
 *
 * Wired on the link: `data-transition="morph"`, and `data-morph-from`, the
 * id of the element it starts from (a card's image or its frame, a title),
 * in the link or anywhere on the page. On the next page, `data-morph` on
 * the element it becomes, one per page. An image (an <img>, an inline
 * <svg>, a <video>) flies in its frame, its parent, the box it fills, which
 * clips it; anything else is type, and flies by itself, scaled by its font
 * size and changing ink with its page.
 *
 * With nothing to start from (no data-morph-from, or its element isn't on
 * show) it's Mask. With nowhere to land (no [data-morph] on the next page,
 * or one that isn't laid out), the faded page is cut to the new one, as
 * Instant cuts, and its entrance plays. So it is where another press came
 * while the link's page was still loading, and that one's page comes in: its
 * [data-morph] isn't what the link's element becomes.
 */
export class Morph extends Mask {
  async out(context) {
    const { from, trigger, data } = context;
    const source = morphSource(trigger);

    if (!source) return super.out(context);

    this.source = source;
    this.link = trigger;
    pin(from, data.from);

    // A source outside the view (a preview that follows the pointer) may
    // hide itself as its page is left. It's held where it is, for `in` to
    // take over from.
    if (!from.contains(source)) gsap.killTweensOf(source);

    // While this class is on, the link that set it off shows no focus ring
    // round what's left of it (page.css). A hover effect on the source
    // should let go of it too: the flight starts from the source's box as
    // it's drawn.
    document.documentElement.classList.add('is-morphing');

    // By opacity alone: hidden too (autoAlpha), all they hold would be
    // restyled as the fade ends, in a view on its way out. pjax-max's mask
    // takes the pointer meanwhile. Awaited, not returned: Mask's out says
    // why.
    const shown = layered(await onScreen(surroundings(source, from)));

    if (shown.length) await gsap.to(shown, { opacity: 0, ...timings.morph.fade });
  }

  // Not async, and where it flies it returns nothing: done() is called
  // part-way, by doneAt(), and the timeline plays on past it.
  in(context) {
    const { from, to, data, trigger, done } = context;
    const { source } = this;
    const { header } = layers();
    const root = document.documentElement;
    const target = source && trigger === this.link ? to.querySelector('[data-morph]') : null;
    // An image flies in its frame, which clips it; type flies by itself.
    const image = target?.matches('img, svg, video') ?? false;
    const frame = image ? target.parentElement : null;
    const flier = frame ?? target;
    // Where it lands, as the new view lays out: the one layout it needs
    // anyway.
    const home = flier?.getBoundingClientRect();

    // Nowhere to land: Mask's in, a cut. A source outside the view would
    // stay on screen.
    if (!home?.width || !home.height) {
      if (source) gsap.set(source, { autoAlpha: 0 });
      root.classList.remove('is-morphing');
      return super.in(context);
    }

    // A source still moving (raised by a hover just before the click)
    // stops where it is, and is measured there, as it's drawn: the target
    // takes over from wherever it had got to, and nothing plays on under it
    // to show it again.
    gsap.killTweensOf(source);

    // The flight is the target's entrance: it, and anything it's in that
    // would enter, are shown as they are (exempt(), in entrance.js). What's
    // left enters round it.
    exempt(target, to);

    // The new page's color comes in over the old view, and under the new
    // one: a layer on the screen that fades (.morph-wash in page.css), where
    // the new view's own color would paint the whole view again on every
    // frame. Over the old view by its place in the document, under the new
    // one by the z-index the new one is given, as Slide's veil is.
    const wash = document.body.appendChild(document.createElement('div'));

    wash.className = 'morph-wash';
    wash.style.backgroundColor = data.to.backgroundColor ?? '';
    gsap.set(to, { position: 'relative', zIndex: 1 });

    // Read together, with the new view and the wash in the document and
    // before anything else is written. Where the target starts, on the
    // source's box; the source's ink, for type; the header's, the old
    // page's, from the old view; the source's rule, if it has one, for the
    // lines it flies in with, and whether the frame lands with one of its
    // own for them to hand over to. An outline's computed width is 0 where
    // its style is none.
    const flight = startAt(target, source, frame);
    const style = getComputedStyle(source);
    const ink = style.color;
    const rule = frame && parseFloat(style.outlineWidth) > 0 ? { color: style.outlineColor, width: style.outlineWidth } : null;
    const ruled = frame && parseFloat(getComputedStyle(frame).outlineWidth) > 0;
    const headerInk = inkOf(from);
    // The new page's color behind the header, faded in with the wash.
    const band = headerMask(data);
    // What's around the target comes in with its page, each on a layer of
    // its own. What enters waits for the entrance.
    const around = layered(surroundings(target, to).filter(el => !el.matches('[data-entrance]')));
    const landing = { x: 0, y: 0, scale: 1 };

    // The target takes the source's place, and the source goes, in the
    // same frame.
    gsap.set(flier, flight);
    gsap.set(source, { autoAlpha: 0 });

    // The image covers its frame all the way, however the frame's squashed,
    // and the source's rule stays as wide as it was, however small the
    // frame is. Drawn by the tween, not the timeline, whose onUpdate would
    // come after the hand-back at its end.
    //
    // An image that isn't loaded yet flies empty: a bigger cut of the
    // source's photo, say, which only starts loading as the view comes in
    // (a hover prefetches the page, not its images). Hand the target the
    // source's file, already decoded, before the flight (its currentSrc, in
    // the same crossorigin mode, or the browser loads it again), and swap
    // its own in once that has decoded: then it flies as the photo it was.
    const cover = frame && coverFrame(frame, target);
    const edge = rule && edgeFrame(frame, rule);

    if (frame) {
      frame.style.overflow = 'clip';
      cover();
      edge?.draw();
      landing.onUpdate = () => {
        cover();
        edge?.draw();
      };
    }

    const tl = gsap.timeline({ defaults: { ...timings.morph.fly } })
      .to(flier, landing, 0)
      // The new page's color comes in over the old one's, and behind the
      // header, whose ink changes with it. Then it's <html>'s alone.
      .fromTo(wash, { autoAlpha: 0 }, { autoAlpha: 1 }, 0)
      .fromTo(band, { autoAlpha: 0 }, { autoAlpha: 1 }, 0)
      .from(header, { ...headerInk, clearProps: INK.join(',') }, 0);

    // GSAP warns of a tween with nothing to tween.
    if (around.length) tl.from(around, { opacity: 0, clearProps: 'opacity' }, 0);

    // Type changes ink with its page. An image has none.
    if (!image) tl.from(target, { color: ink, clearProps: 'color' }, 0);

    // The lines are the source's rule. Where the frame lands with none of
    // its own, they fade from `edge.at` of the way through the flight and
    // are gone `edge.by` of the way; where it has one, its outline takes
    // over as it lands.
    if (edge && !ruled) {
      const { at, by, ease } = timings.morph.edge;
      const fades = tl.duration() * at;

      tl.to(edge.lines, { opacity: 0, duration: Math.max(0, tl.duration() * Math.min(1, by) - fades), ease }, fades);
    }

    // Home: the old view and the wash go, the header's color is handed
    // back, and so is all the flight set, by hand, but the layers, which
    // stay (house rule 28). It's home, so GSAP's cache matches. The frame's
    // rule is an outline again before it's no longer the lines' box.
    tl.call(() => {
      from.remove();
      wash.remove();
      settle();
      edge?.remove();
      for (const el of [flier, target]) {
        for (const prop of ['transform', 'translate', 'rotate', 'scale']) el.style.removeProperty(prop);
      }
      frame?.style.removeProperty('overflow');
      for (const prop of ['position', 'z-index']) to.style.removeProperty(prop);
    });

    // The page's entrance plays round the target as it lands.
    doneAt(tl, timings.morph.doneAt, () => {
      root.classList.remove('is-morphing');
      done();
    });
  }
}
