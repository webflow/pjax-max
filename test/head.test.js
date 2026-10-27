import { afterEach, describe, expect, test, vi } from 'vitest';
import { createHead } from '../src/head.js';
import { runScripts } from '../src/scripts.js';

// happy-dom 20 doesn't run scripts unless asked. These are our own fixtures.
Object.assign(window.happyDOM.settings, { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true });

const page = (head, body = '') => new DOMParser().parseFromString(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`, 'text/html');
// The merge returns the scripts it added, which Core runs.
const merge = (incoming, options) => runScripts(createHead(options)(incoming));
const keys = parent => [...parent.children].map(el => el.getAttribute('data-pjax-head'));
const comments = parent => [...parent.childNodes].filter(node => node.nodeType === Node.COMMENT_NODE).map(node => node.textContent.trim());

function live(head, body = '') {
  document.head.innerHTML = head;
  document.body.innerHTML = body;
}

afterEach(() => {
  vi.restoreAllMocks();
  live('');
  window.__ran = 0;
  window.__order = [];
});

describe('keyed elements', () => {
  test('the same markup stays, new markup replaces it in place, an old key goes and a new one is appended', () => {
    live('<title>A</title><meta name="description" content="A" data-pjax-head="description"><link rel="canonical" href="/a" data-pjax-head="canonical"><meta name="robots" content="noindex" data-pjax-head="robots">');
    const description = document.querySelector('[data-pjax-head="description"]');
    const canonical = document.querySelector('[data-pjax-head="canonical"]');

    merge(page('<meta name="description" content="A" data-pjax-head="description"><link rel="canonical" href="/b" data-pjax-head="canonical"><meta property="og:title" content="B" data-pjax-head="og:title">'));

    expect(document.querySelector('[data-pjax-head="description"]')).toBe(description);
    expect(document.querySelector('[data-pjax-head="canonical"]')).not.toBe(canonical);
    expect(document.querySelector('[data-pjax-head="canonical"]').getAttribute('href')).toBe('/b');
    expect(keys(document.head)).toEqual([null, 'description', 'canonical', 'og:title']);
  });

  test('in the body too, but nothing inside the wrapper, which is the view\'s', () => {
    live('', '<nav data-pjax-head="nav"><a aria-current="page" href="/">Home</a><a href="/about">About</a></nav><main data-router-wrapper><article data-router-view="home"><p data-pjax-head="inside">old</p></article></main>');

    merge(page('', '<nav data-pjax-head="nav"><a href="/">Home</a><a aria-current="page" href="/about">About</a></nav><main data-router-wrapper><article data-router-view="about"><p data-pjax-head="inside">new</p></article></main>'));

    expect(document.querySelector('nav [aria-current]').getAttribute('href')).toBe('/about');
    expect([...document.querySelectorAll('[data-pjax-head="inside"]')].map(el => el.textContent)).toEqual(['old']);
  });

  test('by another attribute, when told', () => {
    live('<meta name="theme-color" content="red" data-keep="theme"><meta name="x" content="1" data-pjax-head="x">');

    merge(page('<meta name="theme-color" content="blue" data-keep="theme">'), { attribute: 'data-keep' });

    expect(document.querySelector('[data-keep="theme"]').content).toBe('blue');
    expect(document.querySelector('[data-pjax-head="x"]')).not.toBeNull();
  });
});

describe('zones', () => {
  test('a zone with the same content stays, new content replaces it, an old zone goes and a new one is appended', () => {
    live('<title>A</title><!-- pjax-zone:styles --><style>a{}</style><!-- /pjax-zone:styles --><!-- pjax-zone:same --><meta name="same"><!-- /pjax-zone:same --><!-- pjax-zone:old --><meta name="old"><!-- /pjax-zone:old -->');
    const same = document.querySelector('meta[name="same"]');

    merge(page('<!-- pjax-zone:styles --><style>b{}</style><link rel="preload" href="/b.css" as="style"><!-- /pjax-zone:styles --><!-- pjax-zone:same --><meta name="same"><!-- /pjax-zone:same --><!-- pjax-zone:new --><meta name="new"><!-- /pjax-zone:new -->'));

    expect(document.querySelector('style').textContent).toBe('b{}');
    expect(document.querySelector('link[rel="preload"]').nextSibling.textContent.trim()).toBe('/pjax-zone:styles');
    expect(document.querySelector('meta[name="same"]')).toBe(same);
    expect(document.querySelector('meta[name="old"]')).toBeNull();
    expect(document.querySelector('meta[name="new"]')).not.toBeNull();
    expect(comments(document.head)).toEqual(['pjax-zone:styles', '/pjax-zone:styles', 'pjax-zone:same', '/pjax-zone:same', 'pjax-zone:new', '/pjax-zone:new']);
  });

  test('in the body too, but not inside the wrapper', () => {
    live('', '<!-- pjax-zone:promo --><p class="promo">Spring</p><!-- /pjax-zone:promo --><main data-router-wrapper><article data-router-view="home"><!-- pjax-zone:inner --><p class="inner">old</p><!-- /pjax-zone:inner --></article></main>');

    merge(page('', '<!-- pjax-zone:promo --><p class="promo">Summer</p><!-- /pjax-zone:promo --><main data-router-wrapper><article data-router-view="about"><!-- pjax-zone:inner --><p class="inner">new</p><!-- /pjax-zone:inner --></article></main>'));

    expect(document.querySelector('.promo').textContent).toBe('Summer');
    expect(document.body.firstElementChild.className).toBe('promo');
    expect([...document.querySelectorAll('.inner')].map(el => el.textContent)).toEqual(['old']);
  });
});

describe('scripts', () => {
  const tag = n => `<script data-pjax-head="tag">window.__ran = (window.__ran || 0) + ${n}</script>`;

  test('an added or replaced script runs', () => {
    live('');

    merge(page(tag(1)));
    expect(window.__ran).toBe(1);

    merge(page(tag(10)));
    expect(window.__ran).toBe(11);
  });

  // A browser doesn't run a copy of a parsed script: the copy keeps the
  // parser's "already started" flag. happy-dom runs it, so this checks that
  // the script is copied rather than re-created.
  test('unless rerunScripts is false', () => {
    live('');
    const create = vi.spyOn(document, 'createElement');

    merge(page(tag(1)), { rerunScripts: false });

    expect(create).not.toHaveBeenCalledWith('script');
    expect(document.querySelector('[data-pjax-head="tag"]').textContent).toContain('+ 1');
  });
});

describe('script order', () => {
  // happy-dom loads an external script without async or defer as it's
  // inserted, and fires nothing for one whose URL it can't parse. That one
  // stays pending, and each test says when it has loaded.
  const PENDING = 'http://[';
  const push = (n, attributes = '') => `<script${attributes}>window.__order.push(${n})</script>`;
  const zone = (name, content) => `<!-- pjax-zone:${name} -->${content}<!-- /pjax-zone:${name} -->`;
  const pending = () => document.querySelector('script[src]');

  test('the merge returns the scripts it added, inert and in the page\'s order, with the view\'s where the view is', () => {
    const view = document.createElement('script');
    const scripts = createHead()(page(
      `${push(2, ' data-pjax-head="b"')}${zone('a', push(1))}`,
      `${zone('c', push(3))}<main data-router-wrapper><article data-router-view="home">${push(9)}</article></main>${zone('d', push(4))}`
    ), [view]);

    expect(scripts.map(script => (script === view ? 'view' : script.textContent.match(/\d/)[0]))).toEqual(['2', '1', '3', 'view', '4']);
    expect(scripts.filter(script => script !== view).every(script => script.isConnected)).toBe(true);
    expect(window.__order).toEqual([]);
  });

  test('is the page\'s document order, head first, keyed or in a zone', () => {
    merge(page(
      `${zone('a', push(1))}${push(2, ' data-pjax-head="b"')}`,
      `${push(3, ' data-pjax-head="c"')}${zone('d', push(4))}`
    ));

    expect(window.__order).toEqual([1, 2, 3, 4]);
  });

  test.each([['loaded', 'load'], ['failed', 'error']])('an external script holds back the scripts after it until it has %s, which wait in place', (_, event) => {
    merge(page('', zone('z', `<script src="${PENDING}"></script>${push(1)}${push(2)}`)));

    expect(window.__order).toEqual([]);
    expect(pending().nextSibling.outerHTML).toBe(push(1));

    pending().dispatchEvent(new Event(event));

    expect(window.__order).toEqual([1, 2]);
  });

  test('defer and module scripts run after the rest', () => {
    merge(page('', zone('z', `<script type="module">window.__order.push(1)</script><script src="${PENDING}" defer></script><script src="${PENDING}"></script>${push(2)}`)));

    expect(window.__order).toEqual([]);

    document.querySelector('script[src]:not([defer])').dispatchEvent(new Event('load'));

    expect(window.__order).toEqual([2, 1]);
  });

  test('a script that runs whenever it loads, or not at all, holds nothing back', () => {
    merge(page('', zone('z', `<script src="${PENDING}" async></script><script src="${PENDING}" nomodule></script><script type="text/plain" src="${PENDING}"></script><script type="application/ld+json">{}</script>${push(1)}`)));

    expect(window.__order).toEqual([1]);
  });

  test('a waiting script the next page keeps is left in place, and runs once', () => {
    const head = createHead();
    const incoming = zone('z', `<script src="${PENDING}"></script>${push(1)}`);

    runScripts(head(page('', incoming)));
    const external = pending();
    const waiting = external.nextSibling;

    runScripts(head(page('', incoming)));

    expect(pending()).toBe(external);
    expect(external.nextSibling).toBe(waiting);
    expect(window.__order).toEqual([]);

    external.dispatchEvent(new Event('load'));

    expect(window.__order).toEqual([1]);
  });

  test('a waiting script the next page drops never runs', () => {
    const head = createHead();

    runScripts(head(page('', zone('z', `<script src="${PENDING}"></script>${push(1)}`))));
    const external = pending();

    runScripts(head(page('', zone('y', push(2)))));

    expect(window.__order).toEqual([]);

    external.dispatchEvent(new Event('load'));

    expect(window.__order).toEqual([2]);
  });
});
