import { describe, expect, test, vi } from 'vitest';
import { loadRenderer, parsePage } from '../src/page.js';
import Renderer from '../src/renderer.js';

class Home extends Renderer {}

describe('parsePage', () => {
  test('reads the view and slug from HTML', () => {
    const page = parsePage('<title>Hi</title><main data-router-wrapper><div data-router-view="home">x</div></main>', 'http://localhost:3000/');

    expect(page.url).toBe('http://localhost:3000/');
    expect(page.slug).toBe('home');
    expect(page.page.title).toBe('Hi');
    expect(page.view.textContent).toBe('x');
    expect(page.data).toEqual({});
  });

  test('returns null for a page without a view', () => {
    expect(parsePage('<p>not ours</p>', '/')).toBeNull();
  });

  test('reads the view data from data-router-data', () => {
    const page = parsePage(`<div data-router-view="home" data-router-data='{"backgroundColor": "#146ef5", "maskText": "Home", "tags": ["a"]}'></div>`, '/');

    expect(page.data).toEqual({ backgroundColor: '#146ef5', maskText: 'Home', tags: ['a'] });
  });

  test('view data that isn\'t a JSON object is left out, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const data = attr => parsePage(`<div data-router-view="home" data-router-data='${attr}'></div>`, '/').data;

    expect(data('')).toEqual({});
    expect(warn).not.toHaveBeenCalled();

    expect(data('{oops')).toEqual({});
    expect(data('null')).toEqual({});
    expect(data('"blue"')).toEqual({});
    expect(warn).toHaveBeenCalledTimes(3);

    warn.mockRestore();
  });
});

describe('loadRenderer', () => {
  test('defaults to the base Renderer', async () => {
    expect(await loadRenderer(undefined, 'home')).toBe(Renderer);
    expect(await loadRenderer({}, 'home')).toBe(Renderer);
  });

  test('accepts a class, a factory and a promise', async () => {
    expect(await loadRenderer({ home: Home }, 'home')).toBe(Home);
    expect(await loadRenderer({ home: () => Promise.resolve({ default: Home }) }, 'home')).toBe(Home);
    expect(await loadRenderer({ home: Promise.resolve({ default: Home }) }, 'home')).toBe(Home);
  });

  test('a factory may resolve to the class itself', async () => {
    expect(await loadRenderer({ home: async () => Home }, 'home')).toBe(Home);
  });

  test('inherited object keys are not renderers', async () => {
    expect(await loadRenderer({}, 'constructor')).toBe(Renderer);
  });
});
