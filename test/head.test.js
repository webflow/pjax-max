import { afterEach, describe, expect, test, vi } from 'vitest';
import { createHead } from '../src/head.js';

// happy-dom 20 doesn't run scripts unless asked. These are our own fixtures.
Object.assign(window.happyDOM.settings, { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true });

const page = (head, body = '') => new DOMParser().parseFromString(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`, 'text/html');
const merge = (incoming, options) => createHead(options)(incoming);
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
