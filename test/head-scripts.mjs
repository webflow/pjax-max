// The head merge and runViewScripts run a page's scripts in the order a
// load of that page does. happy-dom loads a script without async or defer
// as it's inserted, so the order external scripts finish in is only real in
// a browser: this loads one page in full, then navigates to it with
// pjax-max, and compares. Needs Chrome, and dist/ built.
//
//   npm run test:browser                 (builds first)
//   node test/head-scripts.mjs

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// An external script that records its name, served `ms` late.
const late = (name, ms, attributes = '') => `<script src="/late.js?name=${name}&ms=${ms}"${attributes}></script>`;

const page = (slug, head = '', view = '', end = '') => `<!doctype html>
<html><head><title>${slug}</title><script>window.order = []</script>${head}</head><body>
<main data-router-wrapper><article data-router-view="${slug}"><h1>${slug}</h1>${view}</article></main>
${end}
<script type="module">
  import { Core } from '/dist/pjax-max.js';
  import { head } from '/dist/head.js';
  window.core = new Core({ head, runViewScripts: true });
</script>
</body></html>`;

const PAGES = {
  '/': page('home'),
  '/next': page('next', `
<!-- pjax-zone:head -->${late('head-lib', 200)}<script>order.push('head-inline')</script><!-- /pjax-zone:head -->
${late('keyed-lib', 50, ' data-pjax-head="lib"')}`, `
${late('view-lib', 100)}<script>order.push('view-inline')</script>`, `
<!-- pjax-zone:end -->
<script type="module">order.push('module')</script>
${late('defer', 400, ' defer')}
${late('b', 300)}
${late('c', 50)}
<script>order.push('inline sees ' + document.querySelectorAll('[data-router-view="next"]').length + ' view')</script>
${late('async', 1, ' async')}
<!-- /pjax-zone:end -->`)
};

const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');

  if (url.pathname === '/late.js') {
    setTimeout(() => {
      response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      response.end(`window.order.push(${JSON.stringify(url.searchParams.get('name'))})`);
    }, Number(url.searchParams.get('ms')));
    return;
  }

  if (PAGES[url.pathname]) {
    response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
    response.end(PAGES[url.pathname]);
    return;
  }

  const file = join(root, normalize(decodeURIComponent(url.pathname)));

  if (!file.startsWith(join(root, 'dist')) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end();
    return;
  }

  response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
  createReadStream(file).pipe(response);
});

await new Promise(done => server.listen(0, '127.0.0.1', done));

const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const finished = () => tab.waitForFunction(() => window.order?.includes('defer') && window.order.includes('async'), null, { timeout: 10000 });
const tab = await browser.newPage();
let status = 1;

try {
  await tab.goto(`${origin}/next`);
  await finished();
  const loaded = await tab.evaluate(() => window.order);

  await tab.goto(`${origin}/`);
  await tab.waitForFunction(() => window.core);
  await tab.evaluate(() => window.core.redirect('/next'));
  await finished();
  const navigated = await tab.evaluate(() => window.order);

  // An async script runs whenever it loads, on a page load too.
  const ordered = order => order.filter(name => name !== 'async');

  console.log(`page load:  ${ordered(loaded).join(', ')}`);
  console.log(`navigation: ${ordered(navigated).join(', ')}`);

  status = JSON.stringify(ordered(loaded)) === JSON.stringify(ordered(navigated)) ? 0 : 1;
  console.log(status ? 'The navigation ran the scripts in another order.' : 'Same order.');
} finally {
  await browser.close();
  server.close();
}

process.exit(status);
