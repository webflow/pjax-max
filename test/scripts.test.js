import { afterEach, expect, test, vi } from 'vitest';
import { Core } from '../src/pjax-max.js';
import { runScripts } from '../src/scripts.js';

// happy-dom 20 doesn't run scripts unless asked. These are our own fixtures.
Object.assign(window.happyDOM.settings, { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true });

const page = (slug, body = '') => `<!doctype html><html><head><title>${slug}</title></head><body>
<main data-router-wrapper><article data-router-view="${slug}">${body}</article></main></body></html>`;

const SCRIPT = '<script data-kind="inline">window.__ran = (window.__ran || 0) + 1</script>';

let core;

function start(options) {
  history.replaceState(null, '', '/');
  document.body.innerHTML = new DOMParser().parseFromString(page('home'), 'text/html').body.innerHTML;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(page('about', SCRIPT), { headers: { 'content-type': 'text/html' } })));
  core = new Core(options);
}

afterEach(() => {
  core?.destroy();
  vi.unstubAllGlobals();
  window.__ran = 0;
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

test('runScripts tolerates a missing container', () => {
  expect(() => runScripts(null)).not.toThrow();
});
