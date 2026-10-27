import { afterEach, expect, test, vi } from 'vitest';
import { Core } from '../src/pjax-max.js';
import { head } from '../src/head.js';

// happy-dom 20 doesn't run scripts unless asked. These are our own fixtures.
Object.assign(window.happyDOM.settings, { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true });

const page = (slug, body = '', head = '', end = '') => `<!doctype html><html><head><title>${slug}</title>${head}</head><body>
<main data-router-wrapper><article data-router-view="${slug}">${body}</article></main>${end}</body></html>`;

const SCRIPT = '<script data-kind="inline">window.__ran = (window.__ran || 0) + 1</script>';
const push = name => `<script>window.__order.push('${name}')</script>`;
const zone = (name, content) => `<!-- pjax-zone:${name} -->${content}<!-- /pjax-zone:${name} -->`;

let core;

function start(options, about = page('about', SCRIPT)) {
  history.replaceState(null, '', '/');
  document.body.innerHTML = new DOMParser().parseFromString(page('home'), 'text/html').body.innerHTML;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(about, { headers: { 'content-type': 'text/html' } })));
  core = new Core(options);
}

afterEach(() => {
  core?.destroy();
  vi.unstubAllGlobals();
  window.__ran = 0;
  window.__order = [];
  delete window.__found;
});

test('view scripts stay inert by default, like any inserted HTML', async () => {
  start();
  await core.redirect('/about');

  expect(window.__ran ?? 0).toBe(0);
});

test('runViewScripts executes them once, keeping their attributes', async () => {
  start({ runViewScripts: true });
  await core.redirect('/about');

  expect(window.__ran).toBe(1);
  expect(document.querySelector('[data-router-view] script').dataset.kind).toBe('inline');
});

// happy-dom loads an external script without async or defer as it's
// inserted, and fires nothing for one whose URL it can't parse. That one
// stays pending, and the test says when it has loaded.
test('runViewScripts runs them as a page load does: a script waits for the external one before it', async () => {
  start({ runViewScripts: true }, page('about', `<script src="http://["></script>${SCRIPT}`));
  await core.redirect('/about');

  expect(window.__ran).toBe(0);

  document.querySelector('[data-router-view] script[src]').dispatchEvent(new Event('load'));

  expect(window.__ran).toBe(1);
});

test('the head merge runs once the incoming view is in, so the scripts a page ends with find it', async () => {
  start({ head }, page('about', '', '', zone('end', '<script>window.__found = document.querySelectorAll(\'[data-router-view="about"]\').length</script>')));
  await core.redirect('/about');

  expect(window.__found).toBe(1);
});

test('with the head merge, a view\'s scripts run in its place: after the head\'s, before the ones after it', async () => {
  start({ head, runViewScripts: true }, page('about', push('view'), zone('head', push('head')), zone('end', push('end'))));
  await core.redirect('/about');

  expect(window.__order).toEqual(['head', 'view', 'end']);
});

test.each([['nothing', () => {}], ['something else', () => 'merged']])('a head function that returns %s still has the view\'s scripts run', async (_, merge) => {
  start({ head: merge, runViewScripts: true });
  await core.redirect('/about');

  expect(location.pathname).toBe('/about');
  expect(window.__ran).toBe(1);
});
