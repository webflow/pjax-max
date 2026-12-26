// Links pressed faster than their pages arrive, by a real mouse, in a real
// browser: what lies under the event mask, and what history and the address
// bar say after it, happy-dom can't tell. Needs Chrome, and dist/ built.
//
//   npm run test:browser                 (builds first)
//   node test/presses.mjs

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// A header outside the wrapper, in the flow and so under the mask, with a link in a web component's
// shadow root; and a view with links of its own, one of them relative to its page.
const page = (slug, view = '') => `<!doctype html>
<html><head><title>${slug}</title><style>
  body { margin: 0; font: 16px sans-serif }
  header, main a { display: flex; gap: 24px; padding: 16px }
  [aria-current] { text-decoration: none }
  /* As a site that keeps its header live has it. */
  .over header { position: relative; z-index: 2 }
  .over [data-pjax-mask] { z-index: 1 !important }
</style></head><body>
<header>
  <a id="home" href="/">Home</a> <a id="about" href="/about">About</a> <a id="work" href="/work">Work</a>
  <a id="team" href="/team"><span>Team</span></a> <a id="broken" href="/broken">Broken</a> <a id="empty" href="/empty">Empty</a>
  <a id="slow" href="/slow">Slow</a> <a id="cart" href="/work">Cart</a> <a id="tab" href="/about" target="_blank">New tab</a> <x-link></x-link>
</header>
<main data-router-wrapper><article data-router-view="${slug}"><h1>${slug}</h1><a class="inside" href="deeper/">Deeper</a>${view}</article></main>
<script type="module">
  import { Core, Transition } from '/dist/pjax-max.js';

  customElements.define('x-link', class extends HTMLElement {
    connectedCallback() { this.attachShadow({ mode: 'open' }).innerHTML = '<a href="/team"><b>Shadow</b></a>'; }
  });

  // A page comes in for as long as the test needs: rest() lets it finish. /broken's then fails.
  class Held extends Transition {
    async out() { window.outs = (window.outs ?? 0) + 1; }

    async in({ from, to, trigger, direction }) {
      window.ins = [...(window.ins ?? []), [to.dataset.routerView, trigger?.id ?? trigger, direction].join(' ')];
      await new Promise(done => { window.release = done; });
      if (to.dataset.routerView === 'broken') throw new Error('broken');
      from.remove();
    }
  }

  document.querySelector('#cart').addEventListener('click', e => { e.preventDefault(); window.carts = (window.carts ?? 0) + 1; });
  window.stayed = true;
  window.log = [];
  window.marks = [];
  const core = window.core = new Core({ transitions: { default: Held } });
  const mark = pathname => { for (const a of document.querySelectorAll('header > a')) a.toggleAttribute('aria-current', a.pathname === pathname); };

  mark(location.pathname);
  core.addEventListener('NAVIGATE_TO', ({ detail }) => { mark(detail.location.pathname); window.log.push('to ' + detail.location.pathname); });
  core.addEventListener('NAVIGATE_IN', ({ detail }) => window.log.push('in ' + detail.location.pathname));
  core.addEventListener('NAVIGATE_END', ({ detail }) => window.log.push('end ' + detail.location.pathname));
  // What the header says as each press is over, before anything is painted.
  addEventListener('click', e => e.isTrusted && window.marks.push(document.querySelector('header [aria-current]')?.id));
</script>
</body></html>`;

const PAGES = { '/': page('home'), '/about': page('about'), '/work': page('work'), '/team': page('team'), '/deeper/': page('deeper'), '/broken': page('broken') };

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const html = body => {
    response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
    response.end(body);
  };

  if (PAGES[pathname]) return html(PAGES[pathname]);

  // A page that never comes; and one the browser stays put for.
  if (pathname === '/slow') return;
  if (pathname === '/empty') return response.writeHead(204).end();

  const file = join(root, normalize(decodeURIComponent(pathname)));

  if (!file.startsWith(join(root, 'dist')) || !existsSync(file) || !statSync(file).isFile()) return response.writeHead(404, { 'content-type': 'text/html' }).end('<p>Not found</p>');

  response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
  createReadStream(file).pipe(response);
});

await new Promise(done => server.listen(0, '127.0.0.1', done));

const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const results = [];

const open = async (path = '/') => {
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const tab = await context.newPage();
  const errors = [];

  tab.on('pageerror', error => errors.push(error.message));
  await tab.goto(origin + path);
  await tab.waitForFunction(() => window.core);

  // Where everything is, measured before anything is pressed: a page load that is pending holds back
  // every question asked of the page, and the header stays where it is.
  const middles = await tab.evaluate(() => {
    const links = [...document.querySelectorAll('header > a, x-link, .inside')];

    return Object.fromEntries(links.map(el => {
      const box = el.getBoundingClientRect();

      return [el.id || el.className || el.localName, [box.x + box.width / 2, box.y + box.height / 2]];
    }));
  });
  const press = (name, options) => tab.mouse.click(...middles[name], options);

  return {
    context, tab, errors, press,
    // Until the first page pressed for is coming in, its view beside the one being left.
    coming: () => tab.waitForFunction(() => document.querySelectorAll('[data-router-view]').length === 2),
    // The navigation that is running, and any that follow it, to their ends.
    rest: () => tab.evaluate(async () => {
      while (window.core.transitioning) {
        window.release?.();
        await new Promise(requestAnimationFrame);
      }
    }),
    go: step => tab.evaluate(step => new Promise(done => {
      addEventListener('popstate', () => done(), { once: true });
      history[step]();
    }), step),
    read: () => tab.evaluate(() => ({
      at: location.pathname,
      shown: [...document.querySelectorAll('[data-router-view]')].map(view => view.dataset.routerView).join(),
      marked: document.querySelector('header [aria-current]')?.id,
      marks: window.marks?.join(),
      log: window.log?.join(', '),
      stayed: window.stayed === true,
      busy: window.core?.transitioning
    }))
  };
};

const check = async (name, run) => {
  const site = await open();

  try {
    const wrong = await run(site);

    results.push([name, !wrong && !site.errors.length, [wrong, ...site.errors].filter(Boolean).join('; ')]);
  } catch (error) {
    results.push([name, false, String(error.message).split('\n')[0]]);
  }

  await site.context.close();
};

const expected = (seen, wanted) => {
  const wrong = Object.keys(wanted).filter(key => seen[key] !== wanted[key]);

  return wrong.map(key => `${key} is ${JSON.stringify(seen[key])}, not ${JSON.stringify(wanted[key])}`).join('; ');
};

await Promise.all([
  check('Links under the mask, four in quick succession: it lands on the last, each marked at its press', async ({ press, coming, tab, read, rest }) => {
    const length = await tab.evaluate(() => history.length);

    await press('about');
    await coming();
    for (const id of ['work', 'about', 'team']) await press(id);
    await rest();

    return expected({ ...(await read()), entries: await tab.evaluate(() => history.length) - length }, {
      at: '/team', shown: 'team', marked: 'team', stayed: true, marks: 'about,work,about,team', entries: 2,
      log: 'to /about, in /about, to /work, to /about, to /team, end /about, in /team, end /team'
    });
  }),

  check('A header over the mask, the same', async ({ press, coming, tab, read, rest }) => {
    await tab.evaluate(() => document.body.classList.add('over'));
    await press('about');
    await coming();

    // The pointer finds the link itself, the mask on all the same.
    const top = await tab.evaluate(() => {
      const { x, y, width, height } = document.querySelector('#work').getBoundingClientRect();

      return [document.elementFromPoint(x + width / 2, y + height / 2).id, getComputedStyle(document.querySelector('[data-pjax-mask]')).pointerEvents].join();
    });

    for (const id of ['work', 'team', 'about', 'work']) await press(id);
    await rest();

    return expected({ ...(await read()), top }, { at: '/work', shown: 'work', marked: 'work', stayed: true, top: 'work,auto' });
  }),

  check('A link in a web component\'s shadow root, under the mask', async ({ press, coming, read, rest }) => {
    await press('about');
    await coming();
    await press('x-link');
    await rest();

    return expected(await read(), { at: '/team', shown: 'team', stayed: true });
  }),

  check('A link whose own listener keeps the click keeps it under the mask too, once', async ({ press, coming, tab, read, rest }) => {
    await press('about');
    await coming();
    await press('cart');
    await rest();

    return expected({ ...(await read()), carts: await tab.evaluate(() => window.carts) }, { at: '/about', shown: 'about', carts: 1 });
  }),

  check('A link to a new tab opens it, and the navigation goes on', async ({ press, coming, context, read, rest }) => {
    await press('work');
    await coming();
    await Promise.all([context.waitForEvent('page', { timeout: 3000 }), press('tab')]);
    await rest();

    return expected(await read(), { at: '/work', shown: 'work', stayed: true });
  }),

  check('With a modifier key held, a press on the mask does nothing', async ({ press, coming, tab, context, read, rest }) => {
    await press('work');
    await coming();
    await tab.keyboard.down('Shift');
    await press('team');
    await tab.keyboard.up('Shift');
    await rest();

    return expected({ ...(await read()), tabs: context.pages().length }, { at: '/work', shown: 'work', marked: 'work', stayed: true, tabs: 1 });
  }),

  check('A link in either view is left out, by the mouse and by Enter pressed again', async ({ press, coming, tab, read, rest }) => {
    await press('about');
    await coming();
    await press('inside');
    await rest();

    const first = await read();

    // Relative, and its page's address the next one's by then, it would lead one deeper each time.
    await tab.locator('.inside').focus();
    for (let i = 0; i < 3; i += 1) await tab.keyboard.press('Enter');
    await rest();

    return [expected(first, { at: '/about', shown: 'about', stayed: true }), expected(await read(), { at: '/deeper/', shown: 'deeper', stayed: true })].filter(Boolean).join('; ');
  }),

  check('Back, then a link, as a page comes in: the link, and back from it is the page before', async ({ press, coming, go, read, rest }) => {
    await press('about');
    await rest();
    await press('work');
    await coming();
    await go('back');
    await press('team');
    await rest();

    const there = await read();

    await go('back');
    await rest();

    const back = await read();

    return [expected(there, { at: '/team', shown: 'team', marked: 'team', stayed: true }), expected(back, { at: '/about', shown: 'about', marked: 'about', stayed: true })].filter(Boolean).join('; ');
  }),

  check('A link, then back, as a page comes in: back', async ({ press, coming, go, read, rest }) => {
    await press('about');
    await rest();
    await press('work');
    await coming();
    await press('team');
    await go('back');
    await rest();

    return expected(await read(), { at: '/about', shown: 'about', marked: 'about', stayed: true });
  }),

  check('Back, then the link of the page coming in: it stays, at its own address', async ({ press, coming, go, read, rest }) => {
    await press('about');
    await coming();
    await go('back');
    await press('about');
    await rest();

    const there = await read();

    await go('back');
    await rest();

    return [expected(there, { at: '/about', shown: 'about', marked: 'about', stayed: true }), expected(await read(), { at: '/', shown: 'home', marked: 'home', stayed: true })].filter(Boolean).join('; ');
  }),

  check('Back and forward, five in quick succession: it lands where they add up to', async ({ press, go, read, rest }) => {
    for (const id of ['about', 'work', 'team']) {
      await press(id);
      await rest();
    }

    for (const step of ['back', 'back', 'forward', 'back', 'back']) await go(step);

    await rest();

    return expected(await read(), { at: '/', shown: 'home', marked: 'home', stayed: true });
  }),

  check('A page that fails with a link pressed since: the browser loads that link\'s', async ({ press, coming, tab, read }) => {
    await press('broken');
    await coming();
    await press('team');
    await tab.evaluate(() => window.release());
    await tab.waitForURL('**/team');
    await tab.waitForFunction(() => window.core);

    return expected(await read(), { at: '/team', shown: 'team', marked: 'team' });
  }),

  check('A page still loading, and another link: straight to that one, the first request dropped and nothing of it in the history', async ({ press, go, tab, read, rest }) => {
    const length = await tab.evaluate(() => history.length);
    const dropped = [];

    tab.on('requestfailed', request => dropped.push(`${new URL(request.url()).pathname} ${request.failure().errorText}`));
    await press('slow');
    await tab.waitForFunction(() => location.pathname === '/slow');

    const marked = (await read()).marked;

    await press('team');
    await rest();

    const there = { ...(await read()), first: marked, entries: await tab.evaluate(() => history.length) - length, outs: await tab.evaluate(() => window.outs), ins: await tab.evaluate(() => window.ins.join()) };
    await go('back');
    await rest();

    return [
      expected({ ...there, dropped: dropped.join() }, { at: '/team', shown: 'team', marked: 'team', first: 'slow', stayed: true, entries: 1, outs: 1, ins: 'team team ', dropped: '/slow net::ERR_ABORTED', log: 'to /slow, to /team, in /team, end /team' }),
      expected(await read(), { at: '/', shown: 'home', marked: 'home', stayed: true })
    ].filter(Boolean).join('; ');
  }),

  check('A page still loading, and back: the page that was left, which the transition is told came by back', async ({ press, go, tab, read, rest }) => {
    await press('about');
    await rest();
    await press('slow');
    await tab.waitForFunction(() => location.pathname === '/slow');
    await go('back');
    await rest();

    return expected({ ...(await read()), ins: await tab.evaluate(() => window.ins.at(-1)) }, { at: '/about', shown: 'about', marked: 'about', stayed: true, ins: 'about popstate back' });
  }),

  check('A page still loading, then back, then a link: the link, and back from it is the page before', async ({ press, go, tab, read, rest }) => {
    await press('about');
    await rest();
    await press('slow');
    await tab.waitForFunction(() => location.pathname === '/slow');
    await go('back');
    await press('work');
    await rest();

    const there = await read();

    await go('back');
    await rest();

    return [expected(there, { at: '/work', shown: 'work', marked: 'work', stayed: true }), expected(await read(), { at: '/about', shown: 'about', marked: 'about', stayed: true })].filter(Boolean).join('; ');
  }),

  check('A page the browser won\'t show, then a link: the link\'s, in full', async ({ press, tab, read }) => {
    // Asked for twice: by pjax-max, and then by the browser, which stays where it is.
    const asked = tab.waitForRequest(request => request.isNavigationRequest() && request.url().endsWith('/empty'));

    await press('empty');
    await asked;
    await press('work');
    await tab.waitForURL('**/work');
    await tab.waitForFunction(() => window.core && window.log.length === 0);

    return expected(await read(), { at: '/work', shown: 'work', marked: 'work' });
  }),

  check('And with no link pressed: the page that was left is back, and marked', async ({ press, read, rest }) => {
    await press('empty');
    await rest();

    return expected(await read(), { at: '/', shown: 'home', marked: 'home', stayed: true });
  })
]);

for (const [name, passed, wrong] of results) console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${wrong ? `\n      ${wrong}` : ''}`);

await browser.close();
server.close();
process.exit(results.every(([, passed]) => passed) ? 0 : 1);
