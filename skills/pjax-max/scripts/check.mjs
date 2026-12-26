#!/usr/bin/env node
// Runs verify.md's definition of done against a running site, in a real
// browser, and prints what it saw: every navigation comes to rest clean, in
// place, back and forward included. It can't judge how a transition looks;
// pass --out and look at the frames it saves for that.
//
//   node node_modules/@webflow/pjax-max/skills/pjax-max/scripts/check.mjs http://localhost:5173/
//
//   --links 6        how many of the start page's links to follow (default 6)
//   --settle 8000    the longest a page may take to come to rest, in ms
//   --out <dir>      save frames of each transition there, as one image per link
//   --browser chrome | msedge | chromium (default: chrome, then whichever is found)
//   --json           print the results as JSON
//
// Needs playwright-core (or playwright) in the project it is run from:
// `npm i -D playwright-core` uses the Chrome already on the machine.

import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);

function option(name, fallback) {
  const at = args.indexOf(`--${name}`);

  return at === -1 ? fallback : args.splice(at, 2)[1];
}

function flag(name) {
  const at = args.indexOf(`--${name}`);

  return at !== -1 && args.splice(at, 1).length === 1;
}

const LINKS = Number(option('links', 6));
const SETTLE = Number(option('settle', 8000));
const OUT = option('out');
const BROWSER = option('browser');
const JSON_OUT = flag('json');
const QUIET = 400;
const SIZE = { width: 1280, height: 800 };
const NARROW = { width: 375, height: 812 };

if (!args[0]) {
  console.error('Usage: check.mjs <url of a page on the running site> [--links 6] [--settle 8000] [--out dir] [--browser chrome] [--json]');
  process.exit(2);
}

const start = new URL(args[0]);
const recorder = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'recorder.js'), 'utf8');

// Playwright, from the project this is run in.
const fromProject = createRequire(join(process.cwd(), 'package.json'));
let chromium;

for (const name of ['playwright-core', 'playwright']) {
  try {
    ({ chromium } = fromProject(name));
    break;
  } catch {}
}

if (!chromium) {
  console.error('check.mjs drives a real browser through Playwright, which this project doesn\'t have.\n  npm i -D playwright-core   (uses the Chrome already installed)\nWithout it, run the checks in verify.md by hand: recorder.js, beside this file, can be evaluated in the page by any browser tool.');
  process.exit(2);
}

let browser;

for (const channel of BROWSER ? [BROWSER] : ['chrome', 'msedge', 'chromium']) {
  try {
    browser = await chromium.launch({ headless: true, ...(channel === 'chromium' ? {} : { channel }) });
    break;
  } catch {}
}

if (!browser) {
  console.error('No browser to drive. Install Chrome, or run `npx playwright install chromium` and pass --browser chromium.');
  process.exit(2);
}

// What happened ------------------------------------------------------------

const results = [];
const check = (name, passed, evidence) => results.push({ name, passed: Boolean(passed), evidence });
const skip = (name, why) => results.push({ name, passed: null, evidence: why });
const logged = [];
const ran = new Set();
const sleep = ms => new Promise(done => setTimeout(done, ms));
const pathOf = url => new URL(url).pathname + new URL(url).search;
const inPage = (page, fn, arg) => page.evaluate(fn, arg).catch(() => null);

async function open(path, options = {}) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, ...options });
  const page = await context.newPage();

  await context.addInitScript(recorder);
  page.on('console', message => {
    const text = message.text();

    if (message.type() === 'error' || (message.type() === 'warning' && text.includes('pjax-max'))) logged.push(`[${message.type()}] ${text}`);
    // With the diagnostics on, each navigation says which transitions ran.
    else if (/^pjax-max: .* out: /.test(text)) ran.add(text.replace(/^pjax-max: /, '').replace(/ in [\d.]+s\./, ':'));
  });
  page.on('pageerror', error => logged.push(`[error] ${error.message}`));
  await page.goto(new URL(path, start).href, { waitUntil: 'load' });

  return { context, page, ms: await settle(page), close: () => context.close() };
}

/** Wait until the page has one view, lets clicks through, has nothing hidden and has stopped moving. */
async function settle(page) {
  const started = Date.now();

  while (Date.now() - started < SETTLE) {
    const still = await inPage(page, quiet => window.__pjaxMaxCheck?.settled(quiet) && window.__pjaxMaxCheck.atRest().hidden === 0, QUIET);

    if (still) return Math.max(0, Date.now() - started - QUIET);

    await sleep(50);
  }

  return null;
}

/** Do something that navigates, and report how the page came to rest. With `film`, add frames at set times after it. */
async function go(page, action, film) {
  const from = page.url();

  await inPage(page, () => {
    window.__stayed = true;
    window.__pjaxMaxCheck.reset();
  });

  const started = Date.now();

  await action();

  for (const at of film ? [40, 120, 200, 300, 450, 700, 1200] : []) {
    await sleep(Math.max(0, at - (Date.now() - started)));
    film.push([`${Date.now() - started}ms`, await page.screenshot()]);
  }

  await page.waitForFunction(url => location.href !== url, from, { timeout: 2000 }).catch(() => {});

  const ms = (await settle(page)) === null ? null : Math.max(0, Date.now() - started - QUIET);

  return {
    ms,
    stayed: (await inPage(page, () => window.__stayed === true)) === true,
    path: pathOf(page.url()),
    rest: await inPage(page, () => window.__pjaxMaxCheck.atRest()),
    seen: await inPage(page, () => window.__pjaxMaxCheck.summary())
  };
}

/** The links on this page that pjax-max would route, one per destination and transition. */
const findLinks = page =>
  page.evaluate(() => {
    const found = new Map();

    for (const a of document.querySelectorAll('a[href]')) {
      const url = new URL(a.getAttribute('href'), location.href);
      const path = url.pathname + url.search;
      const transition = a.dataset.transition ?? null;
      const box = a.getBoundingClientRect();

      if (url.origin !== location.origin || path === location.pathname + location.search) continue;
      if ((a.target && a.target !== '_self') || a.hasAttribute('download') || a.closest('[data-router-disabled]')) continue;
      if (/\.(pdf|zip|png|jpe?g|gif|svg|webp|avif|mp4|webm|mp3|xml|txt|json|md|m?js|ts|css)$/i.test(url.pathname) || !box.width || !box.height) continue;

      const key = `${path}|${transition}`;

      if (!found.has(key)) found.set(key, { path, transition, hash: url.hash, outside: !a.closest('[data-router-view]'), text: (a.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32) });
    }

    return [...found.values()];
  });

const anchor = (page, link) =>
  page.evaluateHandle(({ path, transition }) => [...document.querySelectorAll('a[href]')].find(a => {
    const url = new URL(a.getAttribute('href'), location.href);

    return url.origin === location.origin && url.pathname + url.search === path && (a.dataset.transition ?? null) === transition && a.getBoundingClientRect().width > 0;
  }) ?? null, link).then(handle => handle.asElement());

/** Put the pointer on a link, as a person does before clicking: hover prefetch runs then. */
async function hover(page, link) {
  const a = await anchor(page, link);

  if (!a) throw new Error(`the link to ${link.path} is gone`);

  await a.hover({ timeout: 5000 });
  await sleep(350);

  return a;
}

/** Click a link as a person would, hovering it first unless told not to, then take the pointer off the page's content. */
async function click(page, link, { hover: first = true } = {}) {
  const a = first ? await hover(page, link) : await anchor(page, link);

  if (!a) throw new Error(`the link to ${link.path} is gone`);

  await a.click({ noWaitAfter: true, timeout: 5000 });
  await page.mouse.move(SIZE.width - 1, SIZE.height - 1);
}

/** Click a link from script: no pointer, no scrolling it into view, and it gets past the event mask. */
const press = (page, link) =>
  inPage(page, ({ path, transition }) => [...document.querySelectorAll('a[href]')].find(a => {
    const url = new URL(a.getAttribute('href'), location.href);

    return url.origin === location.origin && url.pathname + url.search === path && (transition === undefined || (a.dataset.transition ?? null) === transition);
  })?.click(), link);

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
    const pixels = async source => {
      const image = new Image();

      await new Promise((done, fail) => {
        image.onload = done;
        image.onerror = fail;
        image.src = source;
      });

      const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
      const context = canvas.getContext('2d');

      context.drawImage(image, 0, 0);

      return context.getImageData(0, 0, image.width, image.height).data;
    };
    const [one, two] = await Promise.all(sources.map(pixels));
    let bad = 0;

    if (one.length !== two.length) return 1;

    for (let i = 0; i < one.length; i += 4) {
      if (Math.abs(one[i] - two[i]) > 16 || Math.abs(one[i + 1] - two[i + 1]) > 16 || Math.abs(one[i + 2] - two[i + 2]) > 16) bad += 1;
    }

    return bad / (one.length / 4);
  }, [a, b].map(shot => `data:image/png;base64,${shot.toString('base64')}`));
}

const label = link => `${link.path}${link.transition ? ` [${link.transition}]` : ''}`;
const percent = share => `${(share * 100).toFixed(2)}%`;
const each = (trips, say) => trips.map(trip => `${trip.name}: ${say(trip)}`).join('; ');
const rested = trip => trip.ms !== null && trip.rest?.views === 1 && !trip.rest.blocked;
const clean = trip => trip.rest && !trip.rest.leftOnView && !trip.rest.leftOnEntering.length && trip.rest.hidden === 0;
const restSays = trip => (trip.ms === null
  ? `never came to rest in ${SETTLE}ms (${trip.rest ? `${trip.rest.views} view(s)${trip.rest.blocked ? ', clicks still blocked' : ''}${trip.rest.hidden ? `, ${trip.rest.hidden} hidden` : ''}` : 'the page was gone'})`
  : `at rest after ${trip.ms}ms`);
const leftSays = trip => (!trip.rest
  ? 'the page was gone'
  : [trip.rest.leftOnView && `view style="${trip.rest.viewStyle}"`, trip.rest.leftOnEntering.length && `entering style="${trip.rest.leftOnEntering[0]}"`, trip.rest.hidden && `${trip.rest.hidden} of ${trip.rest.entering} entering element(s) still hidden`].filter(Boolean).join(', ') || 'clean');

// The run ------------------------------------------------------------------

const firstLine = error => String(error?.message ?? error).split('\n')[0];

/** One part of the checks. If it can't be carried out, that is its result, and the rest still run. */
async function part(name, run) {
  try {
    await run();
  } catch (error) {
    check(name, false, `could not be checked: ${firstLine(error)}`);
  }
}

let startPath = start.pathname + start.search;
let links = [];
// A link outside the views, a header's, to another page than the first link's: one that counts mid-navigation.
let aside;
let routed = false;
const direct = new Map();

await part('The page has a [data-router-wrapper] whose direct child is one [data-router-view]', async () => {
  const { page, close } = await open(start.href);
  routed = await inPage(page, () => Boolean(document.querySelector('[data-router-wrapper] > [data-router-view]')));

  startPath = pathOf(page.url());

  const found = (await findLinks(page))
    // One of each named transition first, then the rest in page order.
    .sort((a, b) => Number(Boolean(b.transition)) - Number(Boolean(a.transition)));

  links = found.slice(0, LINKS);
  aside = found.find(link => link.outside && link.path !== links[0].path);
  await close();

  check('The page has a [data-router-wrapper] whose direct child is one [data-router-view]', routed, routed ? 'found' : 'not found: see "Markup the router can\'t use" in verify.md');
});

if (!routed) {
  skip('Everything else', 'the page isn\'t set up for pjax-max yet, so no navigation can pass: recipes/page.md has the markup');
} else if (!links.length) {
  check('The start page links to another page of this site', false, `no link on ${start.href} that pjax-max would route, so there is nothing to navigate to`);
} else {
  // Each page loaded directly: what a navigation has to end up as.
  await part('Each page, loaded directly, comes to rest with nothing hidden and nothing left inline', async () => {
    const loads = [];

    for (const path of new Set([startPath, ...links.map(link => link.path)])) {
      const { page, ms, close } = await open(path);

      await page.mouse.move(SIZE.width - 1, SIZE.height - 1);
      direct.set(path, await still(page));
      loads.push({ name: path, ms, rest: await inPage(page, () => window.__pjaxMaxCheck.atRest()), seen: await inPage(page, () => window.__pjaxMaxCheck.summary()) });
      await close();
    }

    check('Each page, loaded directly, comes to rest with nothing hidden and nothing left inline',
      loads.every(load => load.ms !== null && clean(load)),
      each(loads, load => (load.ms === null ? restSays(load) : leftSays(load))));

    if (loads.some(load => load.rest?.entering)) {
      check('On a direct load, nothing that enters shows before its entrance',
        loads.every(load => load.seen?.flashed === 0),
        each(loads, load => (load.seen?.flashed ? `${load.seen.flashed} element(s) showed, hid, then entered` : 'none showed early')));
    } else {
      skip('On a direct load, nothing that enters shows before its entrance', 'no element on screen is marked data-entrance, so there is nothing to watch');
    }
  });

  // Each link, by a real click, from a fresh load of the start page.
  const trips = [];

  for (const link of links) {
    const { page, close } = await open(start.href);
    const frames = [];
    let trip;

    try {
      await hover(page, link);
      if (OUT) frames.push(['before the click', await page.screenshot()]);

      trip = await go(page, () => click(page, link, { hover: false }), OUT ? frames : null);
      trip.shot = await still(page);
      trip.differs = direct.has(link.path) ? await differ(trip.shot, direct.get(link.path)) : 0;
    } catch (error) {
      trip = { failed: firstLine(error) };
    }

    trip.name = label(link);
    trip.link = link;
    trips.push(trip);

    if (OUT && trip.shot) {
      frames.push(['at rest', trip.shot]);
      mkdirSync(resolve(OUT), { recursive: true });

      const sheet = await (await browser.newContext({ viewport: { width: 1600, height: 900 } })).newPage();

      await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>
        body { margin: 0; padding: 24px; background: #f2f2f2; font: 500 15px/1.4 system-ui, sans-serif; color: #080808; }
        h1 { margin: 0 0 16px; font-size: 20px; }
        div { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
        figure { margin: 0; }
        img { display: block; width: 100%; border: 1px solid #ccc; }
        figcaption { padding: 6px 2px 0; color: #555; }
      </style><h1>${startPath} → ${trip.name}, in real time</h1><div>${frames.map(([caption, shot]) => `<figure><img src="data:image/png;base64,${shot.toString('base64')}"><figcaption>${caption}</figcaption></figure>`).join('')}</div>`);
      await sheet.screenshot({ path: join(resolve(OUT), `${String(trips.length).padStart(2, '0')}${link.path.replace(/[^\w]+/g, '-').replace(/-$/, '') || '-home'}${link.transition ? `-${link.transition}` : ''}.png`), fullPage: true });
      await sheet.context().close();
    }

    // Back and forward, on the first link's page.
    if (trips.length === 1 && !trip.failed) {
      await part('Back, then forward: both happen in place and come to rest clean', async () => {
        const back = await go(page, () => page.evaluate(() => history.back()));
        const forward = await go(page, () => page.evaluate(() => history.forward()));

        back.name = 'back';
        forward.name = 'forward';

        check('Back, then forward: both happen in place and come to rest clean',
          [back, forward].every(move => move.stayed && rested(move) && clean(move)) && back.path === startPath && forward.path === link.path,
          each([back, forward], move => `${move.stayed ? 'in place' : 'a page load'}, at ${move.path}, ${restSays(move)}, ${leftSays(move)}`));
      });
    }

    await close();
  }

  const or = say => trip => (trip.failed ? `could not be clicked (${trip.failed})` : say(trip));

  check('A link swaps the page in place, without a page load',
    trips.every(trip => trip.stayed && trip.path === trip.link.path),
    each(trips, or(trip => (trip.stayed ? `in place, at ${trip.path}` : 'a page load: see "The page reloads instead of transitioning" in verify.md'))));

  check('Each navigation comes to rest: one view, and clicks let through again',
    trips.every(trip => !trip.failed && rested(trip)),
    each(trips, or(restSays)));

  check('Nothing a transition or an entrance set is left behind, and nothing stays hidden',
    trips.every(trip => !trip.failed && clean(trip)),
    each(trips, or(leftSays)));

  check('A page reached by a link looks as it does loaded directly',
    trips.every(trip => !trip.failed && trip.differs < 0.01),
    each(trips, or(trip => `${percent(trip.differs)} of pixels differ`)));

  check('No frame of a navigation is wider than the screen',
    trips.every(trip => trip.seen && trip.seen.widest <= 0),
    each(trips, or(trip => (trip.seen?.widest > 0 ? `${trip.seen.widest}px too wide at its widest` : 'never wider'))));

  await part('A second click while a navigation is running is followed after it, and the next navigation runs clean', async () => {
    const { page, close } = await open(start.href);
    // pjax-max keeps a link outside the views, a header's, and leaves out one in the page being left.
    const [first] = links;
    const second = aside ?? links[1] ?? first;
    const hurried = await go(page, async () => {
      await click(page, first);
      await sleep(60);
      await press(page, second);
    });
    // And the next navigation: by a link on that page if it has one, else back.
    const [onward] = await findLinks(page).catch(() => []);
    const next = await go(page, () => (onward ? press(page, onward) : page.evaluate(() => history.back())));

    hurried.name = 'the hurried one';
    next.name = 'the next';

    check('A second click while a navigation is running is followed after it, and the next navigation runs clean',
      [hurried, next].every(move => rested(move) && clean(move)) && (!second.outside || hurried.path === second.path),
      `${label(first)}, then ${label(second)} 60ms on${second.outside ? '' : ', which is in the page being left, and so left out'}. ${each([hurried, next], move => `at ${move.path}, ${restSays(move)}, ${leftSays(move)}`)}`);
    await close();
  });

  await part('A page that isn\'t cached, on a slow connection, still arrives in place and clean', async () => {
    const [link] = links;
    const { context, page, close } = await open(start.href);

    await context.route(url => pathOf(url.href) === link.path, async route => {
      await sleep(700);
      await route.continue().catch(() => {});
    });

    // No hover, so nothing was prefetched.
    const slow = await go(page, () => press(page, link));

    slow.name = label(link);
    check('A page that isn\'t cached, on a slow connection, still arrives in place and clean',
      slow.stayed && rested(slow) && clean(slow),
      each([slow], move => `${move.stayed ? 'in place' : 'a page load'}, ${restSays(move)}, ${leftSays(move)}`));
    await close();
  });

  await part('A click while another page is still loading goes straight to its own page', async () => {
    const [first] = links;
    const second = aside;

    if (!second) {
      skip('A click while another page is still loading goes straight to its own page', 'no second link outside the views, as a header\'s is, to click meanwhile');
      return;
    }

    const { context, page, close } = await open(start.href);

    // Never answered: only a navigation that lets go of it can end.
    await context.route(url => pathOf(url.href) === first.path, () => {});

    const turned = await go(page, async () => {
      await press(page, first);
      await sleep(300);
      await press(page, second);
    });

    turned.name = `${label(first)}, still loading, then ${label(second)}`;
    check('A click while another page is still loading goes straight to its own page',
      turned.stayed && rested(turned) && clean(turned) && turned.path === second.path,
      each([turned], move => `${move.stayed ? 'in place' : 'a page load'}, at ${move.path}, ${restSays(move)}, ${leftSays(move)}`));
    await close();
  });

  await part('From a scrolled position, the new page starts at the top and back returns to where the old one was', async () => {
    const { page, close } = await open(start.href);
    const room = await inPage(page, () => document.documentElement.scrollHeight - innerHeight);
    const link = links.find(candidate => !candidate.hash) ?? links[0];

    if (room >= 200) {
      const from = Math.min(300, room);

      await page.evaluate(y => window.scrollTo(0, y), from);
      await sleep(200);

      const forth = await go(page, () => press(page, link));
      const back = await go(page, () => page.evaluate(() => history.back()));

      check('From a scrolled position, the new page starts at the top and back returns to where the old one was',
        forth.rest?.scrollY <= 1 && Math.abs((back.rest?.scrollY ?? -99) - from) <= 2,
        `left ${startPath} at ${from}px; ${link.path} opened at ${forth.rest?.scrollY}px; back returned to ${back.rest?.scrollY}px`);
    } else {
      skip('From a scrolled position, the new page starts at the top and back returns to where the old one was', `${startPath} doesn't scroll at ${SIZE.width}×${SIZE.height}`);
    }

    await close();
  });

  await part('With prefers-reduced-motion, views swap at once and nothing is hidden', async () => {
    const { page, close } = await open(start.href, { reducedMotion: 'reduce' });
    const calm = await go(page, () => click(page, links[0]));

    calm.name = label(links[0]);
    check('With prefers-reduced-motion, views swap at once and nothing is hidden',
      calm.stayed && rested(calm) && clean(calm) && calm.seen.busy <= 250 && calm.seen.lowestViewOpacity >= 0.99,
      each([calm], move => `${move.stayed ? 'in place' : 'a page load'}, the swap took ${move.seen?.busy ?? '?'}ms, ${restSays(move)}, ${leftSays(move)}`));
    await close();
  });

  await part(`On a ${NARROW.width}px screen, no frame of a navigation is wider than the screen`, async () => {
    const { page, close } = await open(start.href, { viewport: NARROW });
    const there = await go(page, () => press(page, links[0]));
    const back = await go(page, () => page.evaluate(() => history.back()));
    const widest = Math.max(there.seen?.widest ?? 0, back.seen?.widest ?? 0);

    check(`On a ${NARROW.width}px screen, no frame of a navigation is wider than the screen`,
      rested(there) && rested(back) && widest <= 0,
      widest > 0 ? `${widest}px too wide at its widest` : `${links[0].path}: ${restSays(there)}; back: ${restSays(back)}; never wider`);
    await close();
  });

  check('The console stays clean: no errors, no pjax-max warnings',
    logged.length === 0,
    logged.length ? [...new Set(logged)].slice(0, 6).join(' | ') : 'nothing logged');
}

await browser.close();

const passed = results.filter(result => result.passed === true).length;
const failed = results.filter(result => result.passed === false).length;
const skipped = results.length - passed - failed;

if (JSON_OUT) {
  console.log(JSON.stringify({ url: start.href, passed, failed, skipped, transitions: [...ran], results }, null, 2));
} else {
  console.log(`pjax-max check: ${start.href}\n`);

  for (const { name, passed: ok, evidence } of results) console.log(`${ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL'}  ${name}\n      ${evidence}`);

  if (ran.size) console.log(`\nTransitions that ran, by the diagnostics:\n${[...ran].map(line => `  ${line}`).join('\n')}`);
  else console.log('\nThe diagnostics are off, so which transition ran each time isn\'t known: pass `debug` from @webflow/pjax-max/debug to Core while you work.');

  console.log(`\n${passed} passed, ${failed} failed${skipped ? `, ${skipped} not checked` : ''}.${OUT ? ` Frames are in ${resolve(OUT)}: look at them.` : ' Pass --out <dir> to save frames of each transition, and look at them.'}`);
}

process.exit(failed ? 1 : 0);
