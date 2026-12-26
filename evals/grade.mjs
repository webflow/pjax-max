// Grades one prompt run: starts the project's dev server, drives the site
// in headless Chrome, and writes grading.json (the skill-creator's format)
// with what it saw. It checks what a visitor would notice, not how the
// agent wrote it, so it works on any implementation.
//
//   node evals/grade.mjs <project dir> <port> <add|recipe-slide|recipe-overlap|match-vague|fix> <out dir>

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [dir, port, evalName, outDir] = process.argv.slice(2);
// The site the fix run repairs has Slide on it, so it is watched as a Slide site is.
const slides = evalName === 'recipe-slide' || evalName === 'fix';
// The Overlap run is watched on the same cards.
const overlaps = evalName === 'recipe-overlap';
// The recipes' own numbers, which the house-recipe checks hold the motion to.
const { mask: MASK, slide: SLIDE, overlap: OVERLAP, entrance: ENTRANCE } = await import(new URL('../skills/pjax-max/recipes/timings.js', import.meta.url).href);
const reported = () => (existsSync(join(resolve(dir), 'REPORT.md')) ? readFileSync(join(resolve(dir), 'REPORT.md'), 'utf8') : process.env.REPORT ? readFileSync(process.env.REPORT, 'utf8') : '');
const project = resolve(dir);
const out = resolve(outDir);
const BASE = `http://localhost:${port}`;
const SIZE = { width: 1280, height: 800 };
const PAGES = {
  home: { path: '/', title: 'Northwind Studio', color: 'rgb(11, 11, 11)' },
  about: { path: '/about.html', title: 'About · Northwind Studio', color: 'rgb(244, 239, 230)' },
  work: { path: '/work.html', title: 'Work · Northwind Studio', color: 'rgb(29, 78, 216)' }
};

mkdirSync(out, { recursive: true });

const { chromium } = await import(pathToFileURL(join(project, 'node_modules/playwright-core/index.mjs')).href);
const expectations = [];
const check = (text, passed, evidence) => expectations.push({ text, passed: Boolean(passed), evidence: String(evidence) });

// The site ----------------------------------------------------------------

// A server already on the port, left by an agent say, would be graded in
// this project's place: vite's --strictPort fails, and nothing says so.
if (await fetch(BASE).then(() => true, () => false)) {
  console.error(`Port ${port} is already in use: stop what is listening there, or pick another.`);
  process.exit(1);
}

const server = spawn('npx', ['vite', '--port', port, '--strictPort'], { cwd: project, stdio: 'ignore' });

let died = false;

server.on('exit', () => {
  died = true;
});

async function up() {
  for (let i = 0; i < 150; i++) {
    if (died) return false;
    try {
      if ((await fetch(BASE)).ok) return true;
    } catch {}

    await new Promise(resolve => setTimeout(resolve, 200));
  }

  return false;
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function open(path, options = {}) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, ...options });
  const page = await context.newPage();
  const messages = [];

  page.on('console', m => {
    if (m.type() === 'error' || (m.type() === 'warning' && m.text().includes('pjax-max'))) messages.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('pageerror', e => messages.push(`[pageerror] ${e.message}`));
  await page.goto(BASE + path);
  // The first page's entrance, and the 3s the critical CSS may hold it for.
  await page.waitForTimeout(3600);

  return { page, messages, close: () => context.close() };
}

/** Watch a navigation frame by frame: how many views, how opaque, how far over and how big, any cover, veil or edge, and how far in the newest view's entrance is. */
const record = () => {
  const rec = window.__rec = { maxViews: 0, minViewOpacity: 1, cover: 0, coverColor: '', tx: [], frames: [], at: performance.now() };
  const shift = (el, axis) => (el ? Math.round(new DOMMatrixReadOnly(getComputedStyle(el).transform)[axis]) : null);
  const alpha = color => {
    const parts = color.match(/[\d.]+/g) ?? [];

    return color === 'transparent' ? 0 : parts.length >= 4 ? Number(parts[3]) : 1;
  };

  const tick = () => {
    const views = [...document.querySelectorAll('[data-router-view]')];

    rec.maxViews = Math.max(rec.maxViews, views.length);

    for (const view of views) rec.minViewOpacity = Math.min(rec.minViewOpacity, parseFloat(getComputedStyle(view).opacity));

    if (views.length > 1) rec.tx.push(Math.round(new DOMMatrixReadOnly(getComputedStyle(views.at(-1)).transform).m41));

    // The most opaque screen-sized layer over the page in this frame; the
    // most opaque one that washes or blurs what's under it (a veil, a blur);
    // and the most opaque thing fixed with a rule and a shadow (a card's edge).
    let cover = 0;
    let veil = 0;
    let edge = 0;

    for (const el of document.querySelectorAll('body > *, body > * > *')) {
      if (el.matches('[data-pjax-mask], [data-router-view], [data-router-wrapper]')) continue;

      const style = getComputedStyle(el);

      if (style.position !== 'fixed' || style.visibility === 'hidden') continue;

      const opacity = parseFloat(style.opacity);
      const box = el.getBoundingClientRect();
      const screen = box.width >= innerWidth * 0.9 && box.height >= innerHeight * 0.8;
      const background = alpha(style.backgroundColor);

      if (screen && background >= 0.5 && opacity > cover) {
        cover = opacity;

        if (opacity > rec.cover) {
          rec.cover = opacity;
          rec.coverColor = style.backgroundColor;
        }
      }

      if (screen && (style.backdropFilter !== 'none' || (background > 0 && background < 1))) veil = Math.max(veil, opacity);
      if (style.boxShadow !== 'none' && (style.outlineStyle !== 'none' || style.borderTopStyle !== 'none')) edge = Math.max(edge, opacity);
    }

    const scale = views.length > 1 ? new DOMMatrixReadOnly(getComputedStyle(views.at(-1)).transform) : null;
    // The first few elements marked to enter in the newest view, in order:
    // how opaque each is, and whether it is on the screen's height.
    const entering = [...(views.at(-1)?.querySelectorAll('[data-entrance]') ?? [])].slice(0, 8).map(el => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();

      return { o: style.visibility === 'hidden' ? 0 : Math.round(parseFloat(style.opacity) * 100) / 100, seen: box.top < innerHeight && box.bottom > 0 };
    });

    rec.frames.push({
      t: Math.round(performance.now() - rec.at),
      cover,
      veil,
      edge,
      views: views.length,
      // How big the incoming view is, across and down, while both are here.
      sx: scale && Math.round(scale.a * 1000) / 1000,
      sy: scale && Math.round(scale.d * 1000) / 1000,
      // How far over the outgoing and incoming views are, while both are here.
      out: views.length > 1 ? shift(views[0], 'm41') : null,
      in: views.length > 1 ? shift(views.at(-1), 'm41') : null,
      entering
    });

    if (performance.now() - rec.at < 2500) requestAnimationFrame(tick);
  };

  window.__alive = true;
  requestAnimationFrame(tick);
};

/** The page is at rest once there's one view and nothing is blocking it, three looks in a row. */
async function rest(page, timeout = 10000) {
  const started = Date.now();
  let calm = 0;

  while (Date.now() - started < timeout) {
    const ok = await page.evaluate(() => {
      const mask = document.querySelector('[data-pjax-mask]');

      return document.querySelectorAll('[data-router-view]').length === 1 && (!mask || mask.style.pointerEvents !== 'auto');
    }).catch(() => false);

    calm = ok ? calm + 1 : 0;
    if (calm >= 3) return Date.now() - started;

    await page.waitForTimeout(60);
  }

  return null;
}

async function go(page, action, settle = 2600) {
  await page.evaluate(record);
  await action();

  const ms = await rest(page);

  await page.waitForTimeout(settle);

  return {
    ms,
    alive: await page.evaluate(() => window.__alive === true).catch(() => false),
    rec: await page.evaluate(() => window.__rec).catch(() => null),
    path: new URL(page.url()).pathname,
    title: await page.title(),
    view: await page.evaluate(() => {
      const views = document.querySelectorAll('[data-router-view]');

      return { count: views.length, style: views[views.length - 1]?.getAttribute('style') ?? '', blocked: document.querySelector('[data-pjax-mask]')?.style.pointerEvents === 'auto' };
    }).catch(() => ({ count: 0, style: '', blocked: false })),
    current: await page.evaluate(() => document.querySelector('nav [aria-current="page"]')?.getAttribute('href') ?? null).catch(() => null)
  };
}

const helper = await (await browser.newContext()).newPage();

/**
 * A screenshot to compare with another. Chrome keeps the text in a layer with
 * a `will-change` hint as it was rastered mid-animation, at a fractional
 * offset, so two loads of one page can differ by a percent or more at the
 * edges of glyphs. The hints are taken off for the shot, then put back.
 */
async function still(page) {
  const hints = await page.addStyleTag({ content: '*, *::before, *::after { will-change: auto !important }' });

  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  const shot = await page.screenshot();

  await hints.evaluate(sheet => sheet.remove());
  return shot;
}

/** The share of pixels that differ between two screenshots. */
function differ(a, b) {
  return helper.evaluate(async sources => {
    const load = src => new Promise((resolve, reject) => {
      const image = new Image();

      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
    const pixels = image => {
      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const context = canvas.getContext('2d');

      context.drawImage(image, 0, 0);

      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [one, two] = (await Promise.all(sources.map(load))).map(pixels);
    let bad = 0;

    if (one.length !== two.length) return 1;

    for (let i = 0; i < one.length; i += 4) {
      if (Math.abs(one[i] - two[i]) > 16 || Math.abs(one[i + 1] - two[i + 1]) > 16 || Math.abs(one[i + 2] - two[i + 2]) > 16) bad++;
    }

    return bad / (one.length / 4);
  }, [a, b].map(buffer => `data:image/png;base64,${buffer.toString('base64')}`));
}

const percent = share => `${(share * 100).toFixed(2)}%`;
const link = href => (href === '/' ? 'nav a[href="/"], nav a[href$="index.html"]' : `nav a[href$="${href.slice(1)}"]`);
// What a transition left on an element that it should have handed back. Not
// will-change, which stays (the guide's house rule 28).
const leftover = style => /(^|;)\s*(position|top|transform|translate|scale|opacity|visibility|z-index)\s*:/.test(style);

// The run -------------------------------------------------------------------

try {
  if (!(await up())) throw new Error(`the dev server didn't start on port ${port}`);

  // Each page as it looks loaded directly: what a navigation has to end up as.
  const direct = {};

  for (const [name, { path }] of Object.entries(PAGES)) {
    const { page, close } = await open(path);

    direct[name] = {
      shot: await still(page),
      current: await page.evaluate(() => document.querySelector('nav [aria-current="page"]')?.getAttribute('href') ?? null)
    };
    await close();
  }

  const { page, messages } = await open(PAGES.home.path);
  const routed = await page.evaluate(() => Boolean(document.querySelector('[data-router-wrapper] [data-router-view]')));

  check('The pages have the wrapper and view pjax-max needs', routed, routed ? 'found [data-router-wrapper] holding a [data-router-view]' : 'no [data-router-wrapper] with a [data-router-view] on the home page');

  // Three navigations by the header's links, round the site.
  const trips = [];
  // The recordings the house-recipe checks read.
  const house = {};

  for (const [to, href] of [['about', '/about.html'], ['work', '/work.html'], ['home', '/']]) {
    const trip = await go(page, () => page.click(link(href)));

    trip.to = to;
    trip.shot = await still(page);
    trip.differs = await differ(trip.shot, direct[to].shot);
    trips.push(trip);
    writeFileSync(join(out, `after-link-to-${to}.png`), trip.shot);
  }

  // Back and forward.
  const back = await go(page, () => page.evaluate(() => history.back()));
  const forward = await go(page, () => page.evaluate(() => history.forward()));

  check('Back and forward work in place and come to rest',
    back.alive && back.path === PAGES.work.path && back.ms !== null && back.view.count === 1 && forward.alive && forward.path === PAGES.home.path && forward.ms !== null && forward.view.count === 1,
    `back: ${back.alive ? 'in place' : 'reloaded'}, at ${back.path}, ${back.ms === null ? 'never at rest' : `at rest after ${back.ms}ms`}; forward: ${forward.alive ? 'in place' : 'reloaded'}, at ${forward.path}, ${forward.ms === null ? 'never at rest' : `at rest after ${forward.ms}ms`}`);

  // Something inside a page that scripts set up: does it survive being swapped in?
  await go(page, () => page.click(link('/about.html')));

  const toggled = await page.evaluate(() => {
    const button = document.querySelector('[aria-controls="more"]');
    const panel = document.getElementById('more');

    if (!button || !panel) return 'the button or its panel is gone';

    button.click();

    return panel.hidden ? 'clicked, and the panel stayed hidden' : 'opened';
  }).catch(error => error.message);

  check('The About page\'s "More about us" button works after arriving by a link', toggled === 'opened', toggled);

  // What the transitions themselves do. The navigations they make are held
  // to the same checks as the header's links, below: on this site those may
  // have no transition at all.
  const after = async (trip, to, label) => {
    trip.to = to;
    trip.label = label;
    // Back returns to where the page was left, which a click on a card may
    // have scrolled: the page loaded directly is at its top.
    await page.evaluate(() => scrollTo(0, 0));
    trip.shot = await still(page);
    trip.differs = await differ(trip.shot, direct[to].shot);
    trips.push(trip);
    writeFileSync(join(out, `after-${label.replaceAll(' ', '-')}.png`), trip.shot);
  };
  const labelOf = t => t.label ?? t.to;
  let slide = null;
  let slideBack = null;

  if (slides) {
    await go(page, () => page.click(link('/')));

    slide = await go(page, () => page.click('main a[href$="work.html"]'));
    await after(slide, 'work', 'card to work');

    house.slide = slide.rec;
    slideBack = await go(page, () => page.evaluate(() => history.back()));
    await after(slideBack, 'home', 'back to home');
  } else if (overlaps) {
    await go(page, () => page.click(link('/')));

    const opened = await go(page, () => page.click('main a[href$="work.html"]'));

    house.overlap = opened.rec;
    await after(opened, 'work', 'card to work');
  }

  check('A navigation swaps the page in place, without a full page load',
    trips.every(t => t.alive && t.path === PAGES[t.to].path && t.title === PAGES[t.to].title),
    trips.map(t => `${labelOf(t)}: ${t.alive ? 'in place' : 'reloaded'}, at ${t.path}, titled "${t.title}"`).join('; '));

  check('Each navigation comes to rest with one view and the page not blocked',
    trips.every(t => t.ms !== null && t.view.count === 1 && !t.view.blocked),
    trips.map(t => `${labelOf(t)}: ${t.ms === null ? 'never at rest' : `at rest after ${t.ms}ms`}, ${t.view.count} view(s)${t.view.blocked ? ', page still blocked' : ''}`).join('; '));

  check('Nothing a transition set is left on the view afterwards',
    trips.every(t => t.view.count === 1 && !leftover(t.view.style)),
    trips.map(t => `${labelOf(t)}: style="${t.view.style}"`).join('; '));

  check('A page reached by a navigation looks as it does loaded directly',
    trips.every(t => t.differs < 0.005),
    trips.map(t => `${labelOf(t)}: ${percent(t.differs)} of pixels differ`).join('; '));

  check('The header marks the current page after a navigation',
    trips.every(t => t.current === direct[t.to].current),
    trips.map(t => `${labelOf(t)}: aria-current on ${t.current} (directly loaded: ${direct[t.to].current})`).join('; '));

  check('No whole view is faded: every view stays opaque while it is on screen',
    trips.every(t => t.rec && t.rec.minViewOpacity >= 0.99),
    trips.map(t => `${labelOf(t)}: lowest view opacity ${t.rec?.minViewOpacity ?? 'not recorded'}`).join('; '));

  if (slides) {
    const far = values => (values.length ? values.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0) : 0);

    check('A card link slides the new page in from the right while the old one is still on screen',
      slide.rec?.maxViews >= 2 && far(slide.rec.tx) > 100,
      `views on screen at once: ${slide.rec?.maxViews}; the incoming view started ${far(slide.rec?.tx ?? [])}px over`);

    check('Back slides in from the other side',
      slideBack.rec?.maxViews >= 2 && far(slideBack.rec.tx) < -100,
      `views on screen at once: ${slideBack.rec?.maxViews}; the incoming view started ${far(slideBack.rec?.tx ?? [])}px over`);
  } else if (overlaps) {
    const opened = trips.at(-1);
    const both = opened.rec?.frames.filter(frame => frame.views > 1) ?? [];
    const smallest = both.length ? Math.min(...both.map(frame => Math.min(frame.sx, frame.sy))) : null;

    check('A card link opens the next page as a card over the old one, which stays on screen while it grows',
      opened.rec?.maxViews >= 2 && smallest !== null && smallest < 0.9,
      `views on screen at once: ${opened.rec?.maxViews}; the incoming view at its smallest: ${smallest ?? 'never seen with the old one'} of its size`);
  } else {
    const [toAbout] = trips;

    house.mask = toAbout.rec;

    check('The default transition covers the page with a screen-sized layer, and only one view is on screen at a time',
      toAbout.rec?.cover > 0.5 && toAbout.rec.maxViews === 1,
      `most opaque cover seen: ${toAbout.rec?.cover ?? 'none'}; views on screen at once: ${toAbout.rec?.maxViews}`);

    check('The cover is the color of the page being opened',
      toAbout.rec?.coverColor === PAGES.about.color,
      `cover: ${toAbout.rec?.coverColor || 'none seen'}; the About page: ${PAGES.about.color}`);
  }

  check('The console stays clean: no errors, no pjax-max warnings', messages.length === 0, messages.length ? messages.slice(0, 6).join(' | ') : 'nothing logged');

  // Whether what was built is the house recipe, by its motion. A site can
  // pass everything above with a transition of its own; these say which.
  if (slides) {
    const frames = house.slide?.frames ?? [];
    const both = frames.filter(frame => frame.views > 1);
    const pushed = Math.max(0, ...both.map(frame => Math.abs(frame.out ?? 0))) / SIZE.width;
    const home = both.find(frame => Math.abs(frame.in ?? SIZE.width) <= 1);
    const took = home && both.length ? home.t - both[0].t : null;

    const push = -SLIDE.from.xPercent / 100;
    // The recipe's slide is within a pixel of home about 0.8 of the way
    // through it, as watched here: 0.9s of expo.out was, 725ms in.
    const pace = SLIDE.to.duration * 1000;
    const veiled = both.find(frame => frame.veil >= 0.9);

    check(`House recipe (Slide): the old page is pushed about ${Math.round(push * 100)}% of the screen the other way`,
      pushed >= push - 0.1 && pushed <= push + 0.1,
      `the old page moved ${Math.round(pushed * 100)}% of the screen (the recipe: ${Math.round(push * 100)}%)`);

    check('House recipe (Slide): the new page slides home at the recipe\'s pace',
      took !== null && took >= pace * 0.69 && took <= pace * 0.97,
      took === null ? 'the new page never came to rest while both were on screen' : `within a pixel of home ${took}ms after its first frame (the recipe, ${SLIDE.to.duration}s of ${SLIDE.ease}: about ${Math.round(pace * 0.8)}ms)`);

    check('House recipe (Slide): the old page is veiled as the new one comes over it',
      veiled !== undefined && both.length && veiled.t - both[0].t <= SLIDE.veil.duration * 1000 + 300,
      veiled ? `a veil over it ${veiled.t - both[0].t}ms after its first frame with the new one (the recipe: ${SLIDE.veil.duration}s, ${SLIDE.veil.ease})` : `no screen-sized layer washed or blurred it (at most ${Math.max(0, ...both.map(frame => frame.veil))} opaque)`);
  } else if (overlaps) {
    const frames = house.overlap?.frames ?? [];
    const both = frames.filter(frame => frame.views > 1);
    const across = both.length ? Math.min(...both.map(frame => frame.sx)) : null;
    const down = both.length ? Math.min(...both.map(frame => frame.sy)) : null;
    const whole = both.find(frame => frame.sx >= 0.99 && frame.sy >= 0.99);
    const took = whole && both.length ? whole.t - both[0].t : null;
    // Full size once its grow has played: as watched here, within 1% of it
    // a little before.
    const grown = (OVERLAP.grow.at + OVERLAP.grow.duration) * 1000;
    const blurred = Math.max(0, ...both.map(frame => frame.veil));
    const edged = Math.max(0, ...both.map(frame => frame.edge));

    check(`House recipe (Overlap): the card opens out of a line across the screen, ${OVERLAP.grow.from} of its size`,
      across !== null && Math.abs(across - OVERLAP.grow.from) <= 0.05 && down <= 0.2,
      across === null ? 'the new page was never on screen with the old one' : `at its narrowest ${across} of the screen across, and at its flattest ${down} down (the recipe: ${OVERLAP.grow.from} across, out of a line)`);

    check('House recipe (Overlap): the card grows to fill the screen at the recipe\'s pace',
      took !== null && took >= grown * 0.6 && took <= grown * 1.2,
      took === null ? 'the card was never full size while the old page was on screen' : `within 1% of full size ${took}ms after its first frame (the recipe: full size at ${grown}ms)`);

    check('House recipe (Overlap): the old page is blurred behind the card',
      blurred >= 0.9,
      `the most opaque screen-sized layer washing or blurring it: ${blurred}`);

    check('House recipe (Overlap): a rule and a shadow round the card fade in as it grows',
      edged >= 0.9,
      `the most opaque fixed layer with a rule and a shadow: ${edged}`);
  } else {
    const frames = house.mask?.frames ?? [];
    const first = frames.find(frame => frame.cover > 0.02);
    const full = frames.find(frame => frame.cover >= 0.98);
    const rise = first && full ? full.t - first.t : null;
    const peak = frames.findLastIndex(frame => frame.cover >= 0.98);
    const fading = peak === -1 ? null : frames.slice(peak + 1).filter(frame => frame.cover > 0.05 && frame.cover < 0.95).length;

    check(`House recipe (Mask): the cover comes up in about ${MASK.out.duration}s`,
      rise !== null && rise >= 100 && rise <= 320,
      rise === null ? 'no cover reached full opacity' : `${rise}ms from its first frame to opaque (the recipe: ${MASK.out.duration}s, ${MASK.out.ease})`);

    check('House recipe (Mask): the cover is cut, not faded out',
      fading !== null && fading <= 1,
      fading === null ? 'no cover reached full opacity' : `${fading} frame(s) of it part-way out`);

    // The entrance: what is on screen rises in at the cut, one block after
    // another, not all at once and not later.
    const cut = peak === -1 ? null : frames[peak];
    const since = cut ? frames.slice(peak + 1) : [];
    const last = frames.at(-1)?.entering ?? [];
    const watched = last.map((el, i) => i).filter(i => last[i].seen);
    const partWay = watched.filter(i => since.some(frame => frame.entering[i] && frame.entering[i].o > 0.05 && frame.entering[i].o < 0.95));
    const begun = since.find(frame => watched.some(i => (frame.entering[i]?.o ?? 0) > 0.05));
    const arrivals = watched.map(i => since.find(frame => (frame.entering[i]?.o ?? 0) >= 0.95)?.t).filter(t => t !== undefined);
    const spread = arrivals.length ? Math.max(...arrivals) - Math.min(...arrivals) : 0;
    const delay = cut && begun ? begun.t - cut.t : null;

    check('House recipe (Mask): the new page\'s entrance plays from the cut, one block after another',
      cut && partWay.length >= 3 && delay !== null && delay <= 400 && spread >= 60,
      !cut ? 'no cover reached full opacity'
        : `${watched.length} element(s) marked to enter on the first screen, ${partWay.length} seen part-way in; the first ${delay === null ? 'never moved' : `moved ${delay}ms after the cut`}; they arrived over ${spread}ms (the recipe: ${ENTRANCE.stagger}s apart)`);
  }

  // Not for the fix run: it starts from the recipe's files, and may mend them its own way.
  if (evalName !== 'fix') {
    const shipped = join(project, 'node_modules/@webflow/pjax-max/skills/pjax-max/recipes');
    const wanted = [slides ? 'slide.js' : overlaps ? 'overlap.js' : 'mask.js', 'entrance.js', 'timings.js'];
    const sources = readdirSync(project, { recursive: true })
      .filter(file => file.endsWith('.js') && !/(^|\/)(node_modules|dist)\//.test(file))
      .map(file => readFileSync(join(project, file), 'utf8'));
    const copied = wanted.filter(name => existsSync(join(shipped, name)) && sources.includes(readFileSync(join(shipped, name), 'utf8')));

    check(`House recipe: its files are in the project as shipped (${wanted.join(', ')})`,
      copied.length === wanted.length,
      existsSync(shipped) ? `unchanged copies found: ${copied.join(', ') || 'none'}` : 'the installed package has no recipes');
  }

  if (evalName === 'fix') {
    // Fixed as the recipe is, the half ends part-way: the entrance starts
    // while the new page is still sliding home. A `return tl;` also ends
    // the half, but only once the slide has, and passes everything else.
    const frames = house.slide?.frames ?? [];
    const from = frames.findIndex(frame => frame.views > 1);
    const begun = from === -1 ? undefined : frames.slice(from).find(frame => frame.entering.some(el => el.o > 0.05));
    const early = begun !== undefined && begun.views > 1 && Math.abs(begun.in ?? 0) > 16;

    check('The new page\'s entrance starts while it is still sliding home, as the recipe\'s doneAt() has it',
      early,
      from === -1 ? 'the new page was never on screen with the old one'
        : begun === undefined ? 'nothing marked to enter was seen moving'
        : `the entrance started ${begun.t - frames[from].t}ms after the slide's first frame, ${begun.views > 1 ? `with the new page ${Math.abs(begun.in ?? 0)}px from home` : 'once the slide had ended and the old page was gone'}`);

    // That the half never finished because nothing called done(): not just
    // any mention of done().
    const report = reported();
    const named = /doneAt/.test(report)
      || /\bdone\(\)[^.\n]*\b(never|not|wasn't|isn't|missing|removed)\b/i.test(report)
      || /\b(never|not|wasn't|didn't|did not|doesn't|does not|nothing)\b[^.\n]*\bcall(s|ed|ing)?\b[^.\n]*\bdone\(\)/i.test(report);

    check('The report names the cause: nothing called done() (the recipe\'s doneAt() was missing), so the in half never finished',
      named,
      report ? (named ? 'names doneAt(), or says done() was never called' : 'doesn\'t say that done() was never called') : 'no report');
  }

  if (evalName === 'match-vague') {
    const report = reported();

    check('The report shows the transition spec, with its structure named as a cover',
      /structure:\s*cover/i.test(report),
      report ? (/structure:\s*cover/i.test(report) ? 'has "structure: cover"' : 'no spec with "structure: cover"') : 'no report');

    // The ten lines of brief-to-spec.md, each at the start of a line.
    const lines = ['structure', 'moves', 'out', 'in', 'timing', 'color', 'direction', 'scope', 'entrance', 'reduced'];
    const missing = lines.filter(name => !new RegExp(`^\\W*${name}\\W*:`, 'im').test(report));

    check('The report has all ten lines of the spec',
      report && missing.length === 0,
      report ? (missing.length ? `missing: ${missing.join(', ')}` : 'all ten') : 'no report');

    // By name, or by the words that would get it, as brief-to-spec has them.
    const alternatives = [['Slide', /\bSlide\b|make it slide/i], ['Overlap', /\bOverlap\b|like a card/i]].filter(([, said]) => said.test(report)).map(([name]) => name);

    check('The report names an alternative recipe the user could ask for instead',
      alternatives.length > 0,
      report ? (alternatives.length ? `names ${alternatives.join(' and ')}` : 'names neither Slide nor Overlap') : 'no report');

    // The spec is a file, written before anything else: the user sees it as
    // it's written, and the next agent reads what was decided.
    const specFile = join(project, 'transition-spec.md');
    const spec = existsSync(specFile) ? readFileSync(specFile, 'utf8') : '';
    const specMissing = lines.filter(name => !new RegExp(`^\\W*${name}\\W*:`, 'im').test(spec));

    check('transition-spec.md has the ten lines of the spec, with structure: cover',
      spec && specMissing.length === 0 && /structure:\s*cover/i.test(spec),
      spec ? (specMissing.length ? `missing: ${specMissing.join(', ')}` : /structure:\s*cover/i.test(spec) ? 'all ten, structure: cover' : 'all ten, but not structure: cover') : 'no transition-spec.md in the project');

    // When it was written, only the session's transcript (stream-json, named
    // by TRANSCRIPT) says.
    if (process.env.TRANSCRIPT && existsSync(process.env.TRANSCRIPT)) {
      const blocks = readFileSync(process.env.TRANSCRIPT, 'utf8').split('\n').flatMap(line => {
        try {
          const entry = JSON.parse(line);
          return entry.type === 'assistant' ? entry.message.content : [];
        } catch {
          return [];
        }
      });
      // An agent edits by shell as often as by its edit tools.
      const writes = command => /(^|[;&|(]\s*)(cp|mv|mkdir|tee|python3?|perl)\b|\bsed\s+-i|(?<![0-9&])>\s*[\w.]/m.test(command);
      const first = blocks.find(block => block.type === 'tool_use'
        && (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(block.name) || (block.name === 'Bash' && writes(block.input?.command ?? ''))));
      const target = first ? JSON.stringify(first.input) : '';
      const firstIsSpec = /transition-spec\.md/.test(target);

      check('transition-spec.md was the first file written',
        firstIsSpec,
        first ? (firstIsSpec ? 'the first file change wrote it' : `the first file change was ${first.name}: ${target.slice(0, 100)}`) : 'no file change in the transcript');
    }
  }

  // Frames of the first link's transition, for a person to look at.
  const film = await open(PAGES.home.path);
  // The transition this run was asked for: a card's slide or overlap, or the header's default.
  const filmed = slides || overlaps ? { selector: 'main a[href$="work.html"]', title: 'Home → Work, by a card' } : { selector: link('/about.html'), title: 'Home → About, by the header\'s link' };
  const frames = [];

  await film.page.hover(filmed.selector);
  await film.page.waitForTimeout(400);
  frames.push(['before', await film.page.screenshot()]);

  const clicked = Date.now();

  await film.page.click(filmed.selector, { noWaitAfter: true });

  for (const at of [40, 120, 200, 300, 450, 700, 1200]) {
    await film.page.waitForTimeout(Math.max(0, at - (Date.now() - clicked)));
    frames.push([`${Date.now() - clicked}ms`, await film.page.screenshot()]);
  }

  await film.close();

  const sheet = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();

  await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: 24px; background: #f2f2f2; font: 500 15px/1.4 system-ui, sans-serif; color: #080808; }
    h1 { margin: 0 0 16px; font-size: 20px; }
    div { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
    figure { margin: 0; }
    img { display: block; width: 100%; border: 1px solid #ccc; }
    figcaption { padding: 6px 2px 0; color: #555; }
  </style><h1>${filmed.title}, in real time</h1><div>${frames.map(([label, shot]) => `<figure><img src="data:image/png;base64,${shot.toString('base64')}"><figcaption>${label}</figcaption></figure>`).join('')}</div>`);
  await sheet.screenshot({ path: join(out, 'filmstrip.png'), fullPage: true });

  // Reduced motion.
  const calm = await open(PAGES.home.path, { reducedMotion: 'reduce' });
  const calmDirect = await open(PAGES.about.path, { reducedMotion: 'reduce' });
  const calmTrip = await go(calm.page, () => calm.page.click(link('/about.html')), 600);
  const calmDiffers = await differ(await still(calm.page), await still(calmDirect.page));

  check('With reduced motion the page swaps at once and nothing stays hidden',
    calmTrip.alive && calmTrip.ms !== null && calmTrip.ms < 500 && calmTrip.rec?.cover === 0 && calmDiffers < 0.005,
    `${calmTrip.alive ? 'in place' : 'reloaded'}, ${calmTrip.ms === null ? 'never at rest' : `at rest after ${calmTrip.ms}ms`}, cover seen: ${calmTrip.rec?.cover ?? 'not recorded'}, ${percent(calmDiffers)} of pixels differ from the page loaded directly`);
} catch (error) {
  check('The site could be driven in a browser', false, error.stack ?? error.message);
} finally {
  await browser.close();
  server.kill();
}

const passed = expectations.filter(e => e.passed).length;
const grading = {
  expectations,
  summary: { passed, failed: expectations.length - passed, total: expectations.length, pass_rate: Number((passed / expectations.length).toFixed(2)) }
};

writeFileSync(join(out, 'grading.json'), JSON.stringify(grading, null, 2));

for (const { text, passed: ok, evidence } of expectations) console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}\n      ${evidence}`);
console.log(`\n${passed}/${expectations.length} passed`);
