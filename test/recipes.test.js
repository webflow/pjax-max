import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { gsap } from 'gsap';
import { Core } from '../src/pjax-max.js';
import { debug } from '../src/debug.js';
import { Instant } from '../skills/pjax-max/recipes/instant.js';
import { Mask } from '../skills/pjax-max/recipes/mask.js';
import { Morph } from '../skills/pjax-max/recipes/morph.js';
import { Overlap } from '../skills/pjax-max/recipes/overlap.js';
import { Slide } from '../skills/pjax-max/recipes/slide.js';
import { INK, finishTail } from '../skills/pjax-max/recipes/layers.js';
import { enter, firstPage, motion, paint, prepare } from '../skills/pjax-max/recipes/entrance.js';
import { entrance, headline } from '../skills/pjax-max/recipes/timings.js';
import { htmlResponse, mount, serve, tick, views } from './helpers.js';

// The recipes as they ship, driven through real navigations with GSAP.
// What's checked is what breaks a site: a half that doesn't finish, a view
// left behind, a blocked page, styles that outlive the transition. How they
// look is checked in a browser (examples/recipes).

// GSAP plays on the tests' clock: its ticker sleeps, and renders nothing
// when a new animation wakes it (gsap.updateRoot, which it calls, is taken
// off it). Every frame (a turn of the event loop, as happy-dom's
// requestAnimationFrame is) moves it on 1/64 s, however long the frame took. On the wall's clock a busy machine
// stretches a frame, and one frame can carry an in timeline past done() and
// on past its end: a test that reads the page as the navigation ends would
// find the tail already played out. A 64th of a second is a binary
// fraction, so frames add up exactly, and a frame comes out the same in
// every run.
const FPS = 64;

gsap.ticker.remove(gsap.updateRoot);
gsap.ticker.sleep();

// Counted in whole frames, from GSAP's time now, rounded up.
let frame = Math.ceil(gsap.ticker.time * FPS);
let request = null;

gsap.updateRoot(frame / FPS);

function step() {
  gsap.updateRoot(++frame / FPS);
  request = requestAnimationFrame(step);
}

/** Waits while GSAP plays `seconds` on, a frame at a time. */
async function play(seconds) {
  const until = frame + seconds * FPS;

  while (frame < until) await new Promise(requestAnimationFrame);
}

const COLORS = { home: '#080808', about: '#146ef5', work: '#ffffff' };

// The stylesheet the recipes ship with, on every page.
const PAGE_CSS = readFileSync('skills/pjax-max/recipes/page.css', 'utf8');

const NAV = `
  <a id="home" href="/">Home</a>
  <a id="about" href="/about">About</a>
  <a id="work" href="/work">Work</a>`;

// What stands around the wrapper. Only the mask is required (layers.js).
const SHELLS = {
  // The docs site's own: a fixed header with no background, over a backdrop that holds the mask.
  'a see-through header over a backdrop': main => `<header class="site-header">${NAV}</header>${main}<div class="backdrop"><div class="mask"></div></div>`,
  'a header with a background of its own, and no backdrop': main => `<header class="site-header" style="background: #fff">${NAV}</header>${main}<div class="mask"></div>`,
  'no header at all': main => `${main}<div class="mask"></div>`
};

const [SEE_THROUGH] = Object.keys(SHELLS);

const page = (slug, shell) => `<!doctype html>
<html data-theme="${slug === 'work' ? '' : 'ink'}" style="--bg: ${COLORS[slug]}"><head><title>${slug}</title>
<style>${PAGE_CSS}</style>
</head><body>
${SHELLS[shell](`<main data-router-wrapper>
  <article data-router-view="${slug}" data-theme="${slug === 'work' ? '' : 'ink'}" data-router-data='${JSON.stringify({ theme: slug === 'work' ? '' : 'ink', backgroundColor: COLORS[slug] })}'>
    <h1 data-split>The ${slug} page</h1>
    <p data-entrance>Text</p>
    <p data-entrance>More text</p>
  </article>
</main>`)}
</body></html>`;

const pagesOf = shell => ({ '/': page('home', shell), '/about': page('about', shell), '/work': page('work', shell) });

const transitions = {
  default: Mask,
  mask: Mask,
  slide: Slide,
  instant: Instant,
  overlap: Overlap,
  morph: Morph,
  _popstate: { back: Slide, forward: Slide, priority: true }
};

let core;
let warn;

const ended = () => new Promise(resolve => core.addEventListener('NAVIGATE_END', e => resolve(e.detail), { once: true }));
const layer = selector => document.querySelector(selector);
// An element's render hint, wherever it came from: page.css gives one to
// whatever moves or fades, and nothing takes it off (house rule 28).
const hintOf = el => getComputedStyle(el).willChange;
// What a transition left inline on an element, but for a will-change, which
// may stay.
const leftOn = el => (el.getAttribute('style') ?? '').replace(/\s*will-change:[^;]*;/g, '').trim();

function start({ shell = SEE_THROUGH, routes = {}, seen = false, ...options } = {}) {
  const pages = pagesOf(shell);

  const served = { ...pages, ...routes };

  serve(served);
  history.replaceState(null, '', '/');
  // The first page is the one served at /, as a reload of it would be.
  mount(typeof served['/'] === 'string' ? served['/'] : pages['/']);
  document.documentElement.dataset.theme = 'ink';
  document.documentElement.style.setProperty('--bg', COLORS.home);
  // Seen: the critical CSS's 3 seconds ran out before the script arrived.
  document.documentElement.classList.toggle('js-loading', !seen);

  core = new Core({
    transitions,
    onLeave: [finishTail],
    onEnter: [({ to }) => {
      paint(to.data);
      prepare(to.view);
    }],
    pageEntrance: { default: enter },
    manualScrollRestoration: true,
    debug,
    ...options
  });

  firstPage();

  return core;
}

/**
 * The page at rest: one view, nothing blocked, and nothing a transition set
 * to move or place things left on it. A will-change may stay: no hint is
 * ever taken off (house rule 28).
 */
function expectAtRest(slug) {
  const [view, ...others] = views();

  expect(others).toHaveLength(0);
  expect(view.dataset.routerView).toBe(slug);
  expect(core.transitioning).toBe(false);
  expect(layer('[data-pjax-mask]').style.pointerEvents).toBe('none');

  for (const prop of ['position', 'top', 'z-index', 'transform', 'background-color', 'box-sizing', 'height', 'overflow', 'transform-origin']) {
    expect(view.style.getPropertyValue(prop), `the view's ${prop}`).toBe('');
  }

  for (const prop of INK) expect(layer('.site-header')?.style.getPropertyValue(prop) ?? '', `the header's ${prop}`).toBe('');

  expect(layer('.backdrop')?.style.backgroundColor ?? '').toBe('');
  expect(layer('.mask').style.opacity).not.toBe('1');
  expect(layer('.mask').style.transform).toBe('');
  expect(document.documentElement.style.overflow, '<html>\'s overflow').toBe('');
  expect(document.querySelectorAll('.slide-veil, .overlap-blur, .overlap-edge, .morph-wash, .morph-edge'), 'Slide\'s veil, Overlap\'s blur and edge, and Morph\'s wash and lines').toHaveLength(0);
  expect(document.documentElement.classList.contains('is-morphing'), 'Morph\'s class on <html>').toBe(false);
  expect(document.documentElement.style.getPropertyValue('--bg')).toBe(COLORS[slug]);
}

beforeEach(() => {
  request = requestAnimationFrame(step);
  vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cancelAnimationFrame(request);
  finishTail();
  gsap.globalTimeline.clear();
  core?.destroy();
  core = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  ['Mask', 'mask'],
  ['Slide', 'slide'],
  ['Instant', 'instant'],
  ['Overlap', 'overlap']
])('%s', (_, name) => {
  test('finishes both halves and leaves the page at rest, for a page fetched and a page cached', async () => {
    start();

    await core.redirect('/about', name);
    finishTail();
    expectAtRest('about');

    await core.redirect('/', name);
    finishTail();
    expectAtRest('home');

    expect(warn).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  test('comes to rest by itself, without the next navigation to finish it', async () => {
    start();

    await core.redirect('/work', name);
    await play(6);

    expectAtRest('work');
  });

  test('the next navigation can start before its tail has played out', async () => {
    start();

    await core.redirect('/about', name);
    await core.redirect('/work', name);
    finishTail();

    expectAtRest('work');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe.each(Object.keys(SHELLS).slice(1))('on a page with %s', shell => {
  test.each(['mask', 'slide', 'instant', 'overlap'])('%s comes to rest, and nothing is warned about', async name => {
    start({ shell });

    await core.redirect('/about', name);
    await core.redirect('/work', name);
    finishTail();

    expectAtRest('work');
    expect(warn).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });
});

// The two that leave the old view on screen with the new one, after <html>
// has taken the new page's theme.
describe.each([['Slide', 'slide'], ['Overlap', 'overlap']])('%s', (_, name) => {
  // happy-dom doesn't inherit custom properties: a view's ink reads empty
  // there unless a rule gives the view its own, which is what's checked. A
  // browser shows the inheritance itself (examples/recipes).
  test('the old view keeps its own ink while the views share the screen, the default theme\'s too', async () => {
    const ink = view => getComputedStyle(view).getPropertyValue('--ink').trim();

    start();

    await core.redirect('/work', name);
    finishTail();

    const [work] = views();
    const own = ink(work);

    expect(own, 'Work\'s, the default theme\'s').not.toBe('');

    await core.redirect('/', name);

    expect(views()).toEqual([work, expect.anything()]);
    expect(ink(work)).toBe(own);
    expect(ink(views()[1]), 'the incoming view\'s, another theme').not.toBe(own);

    finishTail();
  });
});

describe('a page still loading as another link is pressed', () => {
  const never = () => new Promise(() => {});

  test.each(['mask', 'slide', 'instant', 'overlap', 'morph'])('%s brings that link\'s page in, and comes to rest with it', async name => {
    start({ routes: { '/about': never } });
    core.redirect('/about', name);
    await tick(40);
    await core.redirect('/work');
    finishTail();

    expectAtRest('work');
    expect(location.pathname).toBe('/work');
    expect(warn).not.toHaveBeenCalled();
  });

  test.each(['mask', 'slide', 'instant', 'overlap', 'morph'])('%s brings the page that was left back in, on back', async name => {
    start({ routes: { '/about': never } });
    core.redirect('/about', name);
    await tick(40);

    const end = ended();

    history.back();
    await end;
    finishTail();

    expectAtRest('home');
    expect(location.pathname).toBe('/');
    expect(warn).not.toHaveBeenCalled();
  });

  test('Mask takes the color of the page that comes, not of the one it set out for', async () => {
    let shown;

    start({ routes: { '/about': never } });
    core.addEventListener('NAVIGATE_IN', () => { shown = [layer('.mask').style.opacity, layer('.mask').style.backgroundColor]; });
    core.redirect('/about');
    await tick(40);
    await core.redirect('/work');

    expect(shown).toEqual(['1', COLORS.work]);
  });
});

describe('Slide', () => {
  test('back and forward slide the other way', async () => {
    const ran = [];

    start({ pageEntrance: { default: context => { ran.push(context.transition && [context.transition.name, context.transition.direction]); enter(context); } } });

    await core.redirect('/about', 'slide');

    let done = ended();

    history.back();
    await done;

    expect(ran.at(-1)).toEqual(['_popstate_back', -1]);

    finishTail();
    expectAtRest('home');

    done = ended();
    history.forward();
    await done;
    finishTail();

    expectAtRest('about');
    expect(ran).toEqual([null, ['slide', 1], ['_popstate_back', -1], ['_popstate_forward', 1]]);
  });

  test('back comes from the left whatever key picked Slide: here, pathname keys', async () => {
    const ran = [];

    start({
      transitions: { default: Mask, _home: Slide, about: Slide },
      pageEntrance: { default: context => { ran.push(context.transition && [context.transition.name, context.transition.direction]); enter(context); } }
    });

    await core.redirect('/about');
    expect(gsap.getProperty(views().at(-1), 'xPercent'), 'from the right').toBeGreaterThan(0);
    finishTail();

    let done = ended();

    history.back();
    await done;

    expect(gsap.getProperty(views().at(-1), 'xPercent'), 'from the left').toBeLessThan(0);
    finishTail();
    expectAtRest('home');

    done = ended();
    history.forward();
    await done;

    expect(gsap.getProperty(views().at(-1), 'xPercent'), 'from the right').toBeGreaterThan(0);
    finishTail();
    expectAtRest('about');
    expect(ran).toEqual([null, ['about', 1], ['_home', -1], ['about', 1]]);
  });

  test('ends the navigation part-way, so the entrance plays over the rest, with the old view under its veil', async () => {
    start();

    await core.redirect('/about', 'slide');

    expect(core.transitioning).toBe(false);
    expect(views()).toHaveLength(2);
    expect(views().map(view => view.classList.contains('view-cut')), 'both views cut to the screen').toEqual([true, true]);
    expect(document.documentElement.style.overflow, 'the page held').toBe('hidden');
    expect(document.querySelectorAll('.slide-veil')).toHaveLength(1);

    finishTail();
    expectAtRest('about');
  });

  test('each view is the screen at its place, the old one where it was left, and the page follows where the new one was scrolled', async () => {
    start();

    // The page was left 1200 px down Home's 4000, and pjax-max has put it
    // 500 px down About's 3000: an #anchor, or where back and forward left it.
    const PLACES = { home: [-1200, 4000], about: [-500, 3000] };
    const rect = HTMLElement.prototype.getBoundingClientRect;
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight').get;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const place = PLACES[this.dataset?.routerView];

      return place ? new DOMRect(0, place[0], 1024, place[1]) : rect.call(this);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function () {
      return PLACES[this.dataset?.routerView]?.[1] ?? height.call(this);
    });

    await core.redirect('/about', 'slide');

    const [home, about] = views();
    const vh = window.innerHeight;

    expect([home.style.position, home.style.top, home.style.height]).toEqual(['fixed', '0px', `${vh}px`]);
    expect(home.scrollTop).toBe(1200);
    expect(about.style.height).toBe(`${vh}px`);
    expect(gsap.getProperty(about, 'y')).toBe(500);
    expect(about.scrollTop).toBe(500);
    expect(about.style.marginBottom).toBe(`${3000 - vh}px`);

    // Scroll anchoring moved what's on show 40 px down the view meanwhile.
    about.scrollTop = 540;
    document.documentElement.scrollTop = 500;
    finishTail();

    expectAtRest('about');
    expect(about.classList.contains('view-cut')).toBe(false);
    expect(document.documentElement.scrollTop).toBe(540);
  });

  test('takes no render hint off what it moved: the view and the header\'s mask keep their layers', async () => {
    start();

    await core.redirect('/about', 'slide');
    finishTail();

    expectAtRest('about');
    expect(hintOf(views()[0])).toContain('transform');
    expect(hintOf(layer('.mask'))).toContain('transform');
  });

  test('a viewport with no height, as a hidden tab can have, doesn\'t break the header\'s mask for good', async () => {
    const height = window.innerHeight;

    start();
    window.innerHeight = 0;
    await core.redirect('/about', 'slide');
    finishTail();
    window.innerHeight = height;

    expect(Number.isFinite(gsap.getProperty(layer('.mask'), 'scaleY'))).toBe(true);

    await core.redirect('/', 'slide');

    expect(Number.isFinite(gsap.getProperty(layer('.mask'), 'scaleY'))).toBe(true);

    finishTail();
    expectAtRest('home');
  });
});

describe('Overlap', () => {
  test('ends the navigation part-way, with the card held to the screen and the page held still', async () => {
    start();

    await core.redirect('/about', 'overlap');

    const [, card] = views();

    expect(core.transitioning).toBe(false);
    expect(views()).toHaveLength(2);
    expect(card.style.height).toBe(`${window.innerHeight}px`);
    expect(card.classList.contains('view-cut')).toBe(true);
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.querySelectorAll('.overlap-blur')).toHaveLength(1);
    expect(document.querySelectorAll('.overlap-edge')).toHaveLength(1);

    finishTail();
    expectAtRest('about');
  });

  test('the card is the screen at the page\'s place, and the page follows where the card was scrolled', async () => {
    start();

    // pjax-max has put the page 500 px down a view 3000 px long: an
    // #anchor, or where back and forward left it.
    const about = el => el.dataset.routerView === 'about';
    const rect = Element.prototype.getBoundingClientRect;

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return about(this) ? { top: -500, left: 0, width: 1024, height: 3000 } : rect.call(this);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function () {
      return about(this) ? 3000 : 0;
    });

    await core.redirect('/about', 'overlap');

    const [, card] = views();

    expect(card.classList.contains('view-cut')).toBe(true);
    expect(gsap.getProperty(card, 'y')).toBe(500);
    expect(card.scrollTop).toBe(500);
    expect(card.style.marginBottom).toBe(`${3000 - window.innerHeight}px`);

    // Scroll anchoring moved what's on show 40 px down the card meanwhile.
    card.scrollTop = 540;
    document.documentElement.scrollTop = 500;
    finishTail();

    expectAtRest('about');
    expect(card.classList.contains('view-cut')).toBe(false);
    expect(document.documentElement.scrollTop).toBe(540);
  });

  test('a navigation mid-tail finishes it before its own out starts', async () => {
    start();

    await core.redirect('/about', 'overlap');

    const atLeave = new Promise(resolve => core.addEventListener('NAVIGATE_OUT', () => resolve({
      views: views().length,
      layers: document.querySelectorAll('.overlap-blur, .overlap-edge').length,
      overflow: document.documentElement.style.overflow
    }), { once: true }));
    const next = core.redirect('/work', 'overlap');

    expect(await atLeave).toEqual({ views: 1, layers: 0, overflow: '' });

    await next;
    finishTail();
    expectAtRest('work');
    expect(warn).not.toHaveBeenCalled();
  });

  test('a viewport with no height, as a hidden tab can have, doesn\'t break the header\'s mask for good', async () => {
    const height = window.innerHeight;

    start();
    window.innerHeight = 0;
    await core.redirect('/about', 'overlap');
    finishTail();
    window.innerHeight = height;

    expect(Number.isFinite(gsap.getProperty(layer('.mask'), 'scaleY'))).toBe(true);

    await core.redirect('/', 'overlap');

    expect(Number.isFinite(gsap.getProperty(layer('.mask'), 'scaleY'))).toBe(true);

    finishTail();
    expectAtRest('home');
  });

  test('lays the edge and the header\'s mask on the card wherever the view lays out, as under a header in the flow', async () => {
    const box = HTMLElement.prototype.getBoundingClientRect;

    // The new view 72px down, under a header that isn't fixed, and 8px in.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return this.dataset?.routerView === 'about' ? new DOMRect(8, 72, 1000, 2000) : box.call(this);
    });
    start();

    await core.redirect('/about', 'overlap');

    const [, card] = views();
    const edge = layer('.overlap-edge');
    const vh = window.innerHeight;

    expect([edge.style.top, edge.style.left, edge.style.width, edge.style.height]).toEqual(['72px', '8px', '1000px', `${vh}px`]);
    expect(gsap.getProperty(edge, 'scaleX')).toBe(gsap.getProperty(card, 'scaleX'));
    expect(gsap.getProperty(edge, 'scaleY')).toBe(gsap.getProperty(card, 'scaleY'));
    expect(gsap.getProperty(layer('.mask'), 'y')).toBeCloseTo(72 + (vh * (1 - gsap.getProperty(card, 'scaleY'))) / 2);

    finishTail();
    expectAtRest('about');
  });
});

describe('Morph', () => {
  // Home has a card to fly from, its label in an element of its own; About
  // has a figure to land as, which the other transitions bring in with the
  // entrance. happy-dom lays nothing out, so the boxes are given, and its
  // IntersectionObserver never reports: a stand-in reports everything on
  // screen, a turn later, as a browser does a frame later.
  const RULES = '<style>.ruled { outline: 1px solid rgb(255, 0, 0) } .framed { outline: 2px solid rgb(0, 0, 255) }</style></head>';
  const BOXES = {
    tile: new DOMRect(100, 500, 64, 40),
    plate: new DOMRect(32, 160, 480, 300),
    title: new DOMRect(32, 100, 900, 150),
    'about-title': new DOMRect(32, 200, 900, 150)
  };

  const add = (html, markup) => html.replace('</head>', RULES).replace('</article>', `${markup}</article>`);
  const home = ({ shell = SEE_THROUGH, tile = '' } = {}) => add(page('home', shell).replace('<h1 data-split>', '<h1 data-split id="title">'), `
    <a id="card" href="/about" data-transition="morph" data-morph-from="tile"><span id="tile" class="${tile}"><svg></svg></span><span id="label">About</span></a>
    <a id="by-title" href="/about" data-transition="morph" data-morph-from="title">About, by its title</a>`);
  const about = ({ shell = SEE_THROUGH, plate = '' } = {}) => add(page('about', shell), `<figure id="plate" class="${plate}" data-entrance><svg data-morph></svg></figure>`);

  class OnScreen {
    constructor(report) {
      this.report = report;
      this.observed = [];
    }

    observe(el) {
      if (!this.observed.length) setTimeout(() => this.report(this.observed.map(target => ({ target, isIntersecting: true })), this));
      this.observed.push(el);
    }

    disconnect() {}
  }

  beforeEach(() => {
    const box = Element.prototype.getBoundingClientRect;

    vi.stubGlobal('IntersectionObserver', OnScreen);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return BOXES[this.id] ?? box.call(this);
    });
  });

  async function follow(selector) {
    const end = ended();

    layer(selector).click();
    await end;
  }

  test('flies the next page\'s element from the one the link names, ending the navigation part-way, and comes to rest', async () => {
    start({ routes: { '/': home(), '/about': about() } });

    await follow('#card');

    const [, view] = views();
    const plate = view.querySelector('#plate');
    const scale = gsap.getProperty(plate, 'scaleX');

    expect(core.transitioning).toBe(false);
    expect(views()).toHaveLength(2);
    expect(gsap.getProperty(views()[0].querySelector('#label'), 'opacity'), 'what was round the source').toBe(0);
    expect(layer('#tile').style.visibility, 'the source, gone as the target takes its place').toBe('hidden');
    expect(document.querySelectorAll('.morph-wash')).toHaveLength(1);
    expect(scale, 'mid-flight, from the card\'s width to its own').toBeGreaterThan(64 / 480);
    expect(scale).toBeLessThan(1);
    expect(plate.hasAttribute('data-entrance'), 'out of the entrance: it flies in').toBe(false);
    expect(plate.style.visibility).not.toBe('hidden');
    expect(document.documentElement.classList.contains('is-morphing')).toBe(false);
    expect(warn).not.toHaveBeenCalled();

    finishTail();

    expectAtRest('about');
    expect(leftOn(plate), 'the frame, but its layer').toBe('');
    expect(leftOn(plate.querySelector('svg')), 'the image').toBe('');
    expect(hintOf(plate), 'the layer its entrance had').toContain('transform');
  });

  test('a link with nothing on show to fly from gets Mask, and the figure enters as ever', async () => {
    start({ routes: { '/': home(), '/about': about() } });

    await core.redirect('/about', 'morph');

    expect(layer('#plate').hasAttribute('data-entrance')).toBe(true);
    expect(document.querySelectorAll('.morph-wash')).toHaveLength(0);

    finishTail();
    expectAtRest('about');
    expect(warn).not.toHaveBeenCalled();
  });

  test('with nowhere to land on the next page, the faded page is cut to it', async () => {
    start({ routes: { '/': home() } });

    await follow('#card');

    expectAtRest('about');
    expect(warn).not.toHaveBeenCalled();
  });

  test('a link pressed while the card\'s page is still loading: its page is cut to, and the card\'s image doesn\'t fly into it', async () => {
    const work = add(page('work', SEE_THROUGH), '<figure id="plate" data-entrance><svg data-morph></svg></figure>');

    start({ routes: { '/': home(), '/about': () => new Promise(() => {}), '/work': work } });
    layer('#card').click();
    await tick(40);
    expect(document.documentElement.classList.contains('is-morphing')).toBe(true);

    let washes;

    core.addEventListener('NAVIGATE_END', () => { washes = document.querySelectorAll('.morph-wash').length; }, { once: true });
    await core.redirect('/work');

    expect(washes).toBe(0);
    expect(layer('#plate').hasAttribute('data-entrance'), 'the figure enters as ever').toBe(true);

    finishTail();
    expectAtRest('work');
    expect(warn).not.toHaveBeenCalled();
  });

  test('the source\'s rule flies in as lines in its color and width, which fade where the frame has none', async () => {
    start({ routes: { '/': home({ tile: 'ruled' }), '/about': about() } });

    await follow('#card');

    const plate = views()[1].querySelector('#plate');
    const edge = plate.querySelector('.morph-edge');

    expect(edge.children).toHaveLength(4);
    expect([edge.style.color, edge.style.getPropertyValue('--w')]).toEqual(['rgb(255, 0, 0)', '1px']);
    expect(Number(edge.style.getPropertyValue('--sx'))).toBe(gsap.getProperty(plate, 'scaleX'));
    expect(Number(edge.style.opacity), 'fading').toBeGreaterThan(0);
    expect(Number(edge.style.opacity)).toBeLessThan(1);

    finishTail();

    expectAtRest('about');
    expect(leftOn(plate)).toBe('');
  });

  test('where the frame has a rule of its own, the lines stay and hand over to it', async () => {
    start({ routes: { '/': home({ tile: 'ruled' }), '/about': about({ plate: 'framed' }) } });

    await follow('#card');

    const plate = views()[1].querySelector('#plate');

    expect(plate.querySelector('.morph-edge').style.opacity, 'not faded').toBe('');
    expect(plate.style.outlineColor).toBe('transparent');

    finishTail();

    expectAtRest('about');
    expect(leftOn(plate)).toBe('');
  });

  test('a title flies by itself, and lands whole, out of the glyphs\' entrance', async () => {
    const markup = about().replace('<h1 data-split>', '<h1 data-split data-morph id="about-title">').replace(/<figure[^]*<\/figure>/, '');

    start({ routes: { '/': home(), '/about': markup } });

    await follow('#by-title');

    const title = layer('#about-title');

    expect(gsap.getProperty(title, 'y'), 'mid-flight, from the title above it').toBeLessThan(0);
    expect(title.hasAttribute('data-split')).toBe(false);
    expect(title.getAttribute('aria-label')).toBe('The about page');
    expect(title.style.perspective).toBe('');
    expect([...title.querySelectorAll('.char')].map(leftOn).filter(Boolean), 'its glyphs, landed').toEqual([]);

    finishTail();

    expectAtRest('about');
    expect(leftOn(title)).toBe('');
  });

  test.each(Object.keys(SHELLS).slice(1))('comes to rest on a page with %s, and nothing is warned about', async shell => {
    start({ shell, routes: { '/': home({ shell }), '/about': about({ shell }) } });

    await follow('#card');
    finishTail();

    expectAtRest('about');
    expect(warn).not.toHaveBeenCalled();
  });

  test('a navigation mid-flight finishes it before its own out starts', async () => {
    start({ routes: { '/': home(), '/about': about() } });

    await follow('#card');

    const atLeave = new Promise(resolve => core.addEventListener('NAVIGATE_OUT', () => resolve({
      views: views().length,
      layers: document.querySelectorAll('.morph-wash, .morph-edge').length,
      flying: leftOn(layer('#plate'))
    }), { once: true }));
    const next = core.redirect('/work', 'mask');

    expect(await atLeave).toEqual({ views: 1, layers: 0, flying: '' });

    await next;
    expectAtRest('work');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('Instant', () => {
  const maskAtSwap = () => new Promise(resolve => {
    core.addEventListener('NAVIGATE_IN', () => resolve(layer('.mask').style.opacity), { once: true });
  });

  test('a page in hand swaps without the mask', async () => {
    start();
    core.prefetch('/about');
    await tick();

    const shown = maskAtSwap();

    await core.redirect('/about', 'instant');

    expect(await shown).not.toBe('1');
    expectAtRest('about');
  });

  test('Mask\'s out, which it falls back to, resolves with nothing, never with its timeline', async () => {
    start();

    const out = new Mask(layer('[data-router-wrapper]'), 'mask').out({ next: Promise.resolve({ data: { backgroundColor: COLORS.about } }) });

    // Resolved with the timeline, Instant's out would ask it again once it
    // had finished, which GSAP can miss: the half would never end.
    expect(await out).toBeUndefined();
  });

  test('a page still loading gets Mask', async () => {
    start({ routes: { '/about': async () => {
      await tick(20);
      return htmlResponse(page('about', SEE_THROUGH));
    } } });

    const shown = maskAtSwap();

    await core.redirect('/about', 'instant');

    expect(await shown).toBe('1');
    expectAtRest('about');
  });
});

describe('the entrance', () => {
  const hidden = () => [...views().at(-1).querySelectorAll('[data-entrance]')].map(el => el.style.visibility);

  const styled = () => [...views().at(-1).querySelectorAll('[data-entrance]')].map(leftOn);

  const hinted = () => [...views().at(-1).querySelectorAll('[data-entrance]')].map(hintOf);

  test('everything that enters is hidden as the views swap, then shown, with its styles handed back but its layer kept', async () => {
    start();

    const atSwap = new Promise(resolve => core.addEventListener('NAVIGATE_IN', () => queueMicrotask(() => resolve(hidden())), { once: true }));

    await core.redirect('/about');

    expect(await atSwap).toEqual(['hidden', 'hidden']);

    await play(4);

    expect(styled()).toEqual(['', '']);
    expect(hinted()).toEqual(['transform', 'transform']);
  });

  test('what a link’s #anchor names fades in where the page is put, and the rest rises as ever', async () => {
    const anchored = page('work', SEE_THROUGH).replace('<p data-entrance>More text</p>', '<section id="more"><p data-entrance>More text</p></section>');

    start({
      routes: { '/work': anchored },
      // As page.md wires it: a link's anchor, not back and forward's.
      onEnter: [({ to, location, trigger }) => {
        paint(to.data);
        prepare(to.view, trigger === 'popstate' ? null : location.anchor);
      }]
    });

    const lowered = () => [...views().at(-1).querySelectorAll('[data-entrance]')].map(el => gsap.getProperty(el, 'y'));
    const atSwap = new Promise(resolve => core.addEventListener('NAVIGATE_IN', () => queueMicrotask(() => resolve({ lowered: lowered(), hidden: hidden() })), { once: true }));

    await core.redirect('/work#more');

    expect(await atSwap).toEqual({ lowered: [entrance.y, 0], hidden: ['hidden', 'hidden'] });

    await play(4);

    expect(styled()).toEqual(['', '']);
    expect(hinted()).toEqual(['transform', 'transform']);
  });

  test('the first page is hidden from script, the cover lifted, and its entrance played', async () => {
    start();

    expect(document.documentElement.classList.contains('js-loading')).toBe(false);
    expect(hidden()).toEqual(['hidden', 'hidden']);

    await play(4);

    expect(styled()).toEqual(['', '']);
    expect(hinted()).toEqual(['transform', 'transform']);
  });

  test('with reduced motion nothing is hidden, nothing is split and nothing transitions', async () => {
    vi.stubGlobal('matchMedia', query => ({ matches: query.includes('reduce') }));
    start({ transitions: motion() ? transitions : {} });

    expect(hidden()).toEqual(['', '']);
    expect(views()[0].querySelectorAll('.char')).toHaveLength(0);

    await core.redirect('/about');

    expect(hidden()).toEqual(['', '']);
    expect(views()).toHaveLength(1);
    expect(views()[0].querySelector('h1').outerHTML).toBe('<h1 data-split="">The about page</h1>');
  });

  test('less motion asked for with a page open: what was hidden still enters, and the next click swaps at once', async () => {
    let less = false;

    vi.stubGlobal('matchMedia', query => ({ matches: query.includes('reduce') && less }));

    // As page.md wires it: the map is filled from the setting as each navigation sets off.
    const map = {};
    const follow = () => {
      for (const key of Object.keys(map)) delete map[key];
      if (motion()) Object.assign(map, transitions);
    };

    follow();
    start({
      transitions: map,
      onLeave: [follow, finishTail],
      onEnter: [({ to }) => {
        paint(to.data);
        prepare(to.view);
        // Asked for after the view was hidden, before its entrance.
        less = true;
      }]
    });
    await play(4);
    await core.redirect('/about', 'slide');
    await play(4);

    expect(styled()).toEqual(['', '']);
    expect(hinted()).toEqual(['transform', 'transform']);

    await core.redirect('/', 'slide');

    expect(views()).toHaveLength(1);
    expect(hidden()).toEqual(['', '']);
    expect(views()[0].querySelectorAll('.char')).toHaveLength(0);
  });
});

describe('the headline', () => {
  const { x, stagger, lineStagger, fade } = headline;
  const glyphs = () => [...views().at(-1).querySelectorAll('[data-split] .char')];
  const opacity = el => Number(el.style.opacity);
  const across = el => gsap.getProperty(el, 'x');
  // How a glyph is turned at its start: by how much, and about which point.
  const turn = el => [gsap.getProperty(el, 'rotationX'), el.style.transformOrigin];
  // `from`'s turn, and the same from the left: as far, about a point as far
  // in from the glyph's other edge.
  const [ox, ...oy] = headline.from.transformOrigin.split(' ');
  const fromRight = [headline.from.rotationX, headline.from.transformOrigin];
  const fromLeft = [headline.from.rotationX, [`${100 - parseFloat(ox)}%`, ...oy].join(' ')];

  // The headline's lines, as onTwoLines() lays them out: "The <slug>" above, "page" below.
  const lines = () => {
    const all = glyphs();
    const below = all.findIndex(glyph => glyph.parentElement.textContent === 'page');

    return [all.slice(0, below), all.slice(below)];
  };

  function onTwoLines() {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function () {
      return this.classList.contains('word') && this.textContent === 'page' ? 100 : 0;
    });
  }

  // The recipe's entrance, with each headline's timeline paused as it
  // starts, to be stepped through.
  function paused() {
    const timelines = [];
    const ran = [];

    return {
      timelines,
      ran,
      pageEntrance: {
        default: context => {
          ran.push(context.transition?.name);
          enter(context);

          const glyph = context.view.querySelector('[data-split] .char');
          const tween = glyph && gsap.getTweensOf(glyph).find(each => each.parent !== gsap.globalTimeline);

          timelines.push(tween?.parent.pause() ?? null);
        }
      }
    };
  }

  test('is split into its glyphs as the views swap, hidden, and still reads as one', async () => {
    start();

    const atSwap = new Promise(resolve => core.addEventListener('NAVIGATE_IN', () => queueMicrotask(() => {
      const title = views().at(-1).querySelector('h1');

      resolve({
        label: title.getAttribute('aria-label'),
        words: [...title.querySelectorAll('.word')].map(word => word.getAttribute('aria-hidden')),
        glyphs: glyphs().map(glyph => glyph.textContent).join('|'),
        opacity: [...new Set(glyphs().map(opacity))]
      });
    }), { once: true }));

    await core.redirect('/about');

    expect(await atSwap).toEqual({
      label: 'The about page',
      words: ['true', 'true', 'true'],
      glyphs: 'T|h|e|a|b|o|u|t|p|a|g|e',
      opacity: [0]
    });

    await play(4);

    expect(views().at(-1).querySelector('h1').textContent).toBe('The about page');
    // Handed back, each but for its layer, which it keeps (house rule 28).
    expect(glyphs().map(leftOn)).toEqual(glyphs().map(() => ''));
    expect(glyphs().map(hintOf)).toEqual(glyphs().map(() => 'transform'));
  });

  test('after Slide forward, each line comes in from the right, its first glyph first, a beat after the line above', async () => {
    onTwoLines();

    const { timelines, pageEntrance } = paused();

    start({ pageEntrance });
    await core.redirect('/about', 'slide');

    const [above, below] = lines();

    expect([above.length, below.length]).toEqual([8, 4]);
    expect(glyphs().map(across)).toEqual(glyphs().map(() => x));
    expect(glyphs().map(turn)).toEqual(glyphs().map(() => fromRight));

    // Each glyph fades in `fade.at` after it sets off.
    timelines.at(-1).time(fade.at + 1.5 * stagger);

    expect(opacity(above[0])).toBeGreaterThan(0);
    expect(opacity(above[1])).toBeGreaterThan(0);
    expect(opacity(above[2])).toBe(0);
    expect(opacity(below[0])).toBe(0);

    // A beat after the line above set off, not once its last glyph has.
    timelines.at(-1).time(fade.at + lineStagger + 0.5 * stagger);

    expect(opacity(below[0])).toBeGreaterThan(0);
    expect(opacity(below[1])).toBe(0);
    expect(opacity(above.at(-1))).toBe(0);
  });

  test('after Slide back, each line comes in from the left, its last glyph first, mirrored', async () => {
    onTwoLines();

    const { timelines, pageEntrance, ran } = paused();

    start({ pageEntrance });
    await core.redirect('/about', 'slide');

    const done = ended();

    history.back();
    await done;

    const [above, below] = lines();

    expect(ran.at(-1)).toBe('_popstate_back');
    expect(glyphs().map(across)).toEqual(glyphs().map(() => -x));
    expect(glyphs().map(turn)).toEqual(glyphs().map(() => fromLeft));

    timelines.at(-1).time(fade.at + 1.5 * stagger);

    expect(opacity(above.at(-1))).toBeGreaterThan(0);
    expect(opacity(above.at(-2))).toBeGreaterThan(0);
    expect(opacity(above.at(-3))).toBe(0);
    expect(opacity(above[0])).toBe(0);

    timelines.at(-1).time(fade.at + lineStagger + 0.5 * stagger);

    expect(opacity(below.at(-1))).toBeGreaterThan(0);
    expect(opacity(below.at(-2))).toBe(0);
    expect(opacity(below[0])).toBe(0);
  });

  test('on the first page, and after any other transition, it comes in from the right', async () => {
    onTwoLines();

    const { timelines, pageEntrance, ran } = paused();

    start({ pageEntrance });
    await tick();

    expect(glyphs().map(across)).toEqual(glyphs().map(() => x));

    await core.redirect('/about');

    expect(ran.at(-1)).toBe('default');
    expect(glyphs().map(across)).toEqual(glyphs().map(() => x));
    expect(glyphs().map(turn)).toEqual(glyphs().map(() => fromRight));

    timelines.at(-1).time(fade.at + 1.5 * stagger);

    const [above] = lines();

    expect(opacity(above[0])).toBeGreaterThan(0);
    expect(opacity(above.at(-1))).toBe(0);
  });

  test('a first page seen before the script arrived is left whole; the next is split', async () => {
    start({ seen: true });

    expect(glyphs()).toHaveLength(0);
    expect(views()[0].querySelector('h1').hasAttribute('aria-label')).toBe(false);

    await core.redirect('/about');

    expect(glyphs()).toHaveLength(12);
  });
});
