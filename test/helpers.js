import { vi } from 'vitest';
import { Core } from '../src/pjax-max.js';

export const ORIGIN = 'http://localhost:3000';

export const html = (slug, title, body = '', attrs = '') => `<!doctype html>
<html><head><title>${title}</title></head><body>
<nav>
  <a id="home" href="/">Home</a>
  <a id="about" href="/about">About</a>
  <a id="work" href="/work" data-transition="wipe">Work</a>
</nav>
<main data-router-wrapper><article data-router-view="${slug}"${attrs}>${body}</article></main>
</body></html>`;

export const PAGES = {
  '/': html('home', 'Home'),
  '/about': html('about', 'About'),
  '/work': html('work', 'Work')
};

export const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
export const views = () => [...document.querySelectorAll('[data-router-view]')];

export function htmlResponse(body, init = {}) {
  return new Response(body, { ...init, headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers } });
}

/** Stub fetch with these routes: a page's HTML, or a function of the URL returning a Response. */
export function serve(routes = PAGES) {
  const fetchMock = vi.fn(async url => {
    const route = routes[new URL(url).pathname];

    if (typeof route === 'function') return route(url);
    if (route === undefined) return htmlResponse('missing', { status: 404 });

    return htmlResponse(route);
  });

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

export function mount(source) {
  const doc = new DOMParser().parseFromString(source, 'text/html');

  document.title = doc.title;
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
}

/** Put a page in the document, at its URL, and start a router on it. */
export function start(options = {}, path = '/', source = PAGES[path]) {
  history.replaceState(null, '', path);
  mount(source);

  return new Core(options);
}
