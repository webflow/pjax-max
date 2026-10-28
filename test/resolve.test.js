import { describe, expect, test, vi } from 'vitest';
import { pathKey, resolveForView, resolveOverride } from '../src/resolve.js';

class Default {}
class About {}
class Wipe {}
class Back {}
class Forward {}
class HomeView {}

const map = {
  default: Default,
  about: About,
  wipe: Wipe,
  home: HomeView,
  _popstate: { back: Back, forward: Forward }
};

describe('pathKey', () => {
  test('trims slashes and names the root _home', () => {
    expect(pathKey('/')).toBe('_home');
    expect(pathKey('/about/')).toBe('about');
    expect(pathKey('/work/project')).toBe('work/project');
    expect(pathKey('//x//')).toBe('x');
  });
});

describe('resolveOverride (tiers 1–4)', () => {
  test('a contextual key beats the pathname', () => {
    expect(resolveOverride(map, { contextual: 'wipe', pathname: '/about' })).toEqual({ Transition: Wipe, name: 'wipe' });
  });

  test('an unknown contextual key falls through to the pathname', () => {
    expect(resolveOverride(map, { contextual: 'nope', pathname: '/about' })).toEqual({ Transition: About, name: 'about' });
  });

  test('pathname beats popstate by default', () => {
    expect(resolveOverride(map, { pathname: '/about', direction: 'back' }).Transition).toBe(About);
  });

  test('priority: true puts popstate first', () => {
    const prioritised = { ...map, _popstate: { ...map._popstate, priority: true } };

    expect(resolveOverride(prioritised, { pathname: '/about', direction: 'back' })).toEqual({ Transition: Back, name: '_popstate_back' });
  });

  test('popstate applies when nothing matches the pathname', () => {
    expect(resolveOverride(map, { pathname: '/elsewhere', direction: 'forward' })).toEqual({ Transition: Forward, name: '_popstate_forward' });
  });

  test('popstate is ignored for push navigations', () => {
    expect(resolveOverride(map, { pathname: '/elsewhere', direction: null })).toBeNull();
  });

  test('the _popstate object itself never matches as a pathname', () => {
    expect(resolveOverride(map, { pathname: '/_popstate' })).toBeNull();
  });

  test('inherited object keys never match', () => {
    expect(resolveOverride(map, { contextual: 'constructor', pathname: '/toString' })).toBeNull();
  });

  test('no map resolves to nothing', () => {
    expect(resolveOverride(undefined, { contextual: 'wipe', pathname: '/about', direction: 'back' })).toBeNull();
  });

  test('choose is asked only when no data-transition names a transition', () => {
    const choose = vi.fn(() => 'about');

    expect(resolveOverride(map, { contextual: 'wipe', choose, pathname: '/' })).toEqual({ Transition: Wipe, name: 'wipe' });
    expect(choose).not.toHaveBeenCalled();

    expect(resolveOverride(map, { contextual: 'nope', choose, pathname: '/' })).toEqual({ Transition: About, name: 'about' });
    expect(choose).toHaveBeenCalledOnce();
  });

  test('the key choose returns beats the pathname and _popstate, priority or not', () => {
    const choose = () => 'wipe';
    const prioritised = { ...map, _popstate: { ...map._popstate, priority: true } };

    expect(resolveOverride(map, { choose, pathname: '/about', direction: 'back' })).toEqual({ Transition: Wipe, name: 'wipe' });
    expect(resolveOverride(prioritised, { choose, pathname: '/about', direction: 'back' })).toEqual({ Transition: Wipe, name: 'wipe' });
  });

  test.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty string', ''],
    ['a name with no transition', 'nope'],
    ['the class itself', Wipe],
    ['a promise', Promise.resolve('wipe')],
    ['the _popstate object', '_popstate'],
    ['an inherited key', 'constructor']
  ])('choose returning %s leaves the usual lookup', (_, value) => {
    expect(resolveOverride(map, { choose: () => value, pathname: '/about', direction: 'back' })).toEqual({ Transition: About, name: 'about' });
  });

  test('no choose, or false for one (an undo), is no tier', () => {
    expect(resolveOverride(map, { choose: false, pathname: '/elsewhere', direction: 'back' })).toEqual({ Transition: Back, name: '_popstate_back' });
    expect(resolveOverride(map, { pathname: '/elsewhere' })).toBeNull();
  });
});

describe('resolveForView (tiers 5–6)', () => {
  test('the view slug beats default', () => {
    expect(resolveForView(map, 'home')).toEqual({ Transition: HomeView, name: 'home' });
  });

  test('falls back to default', () => {
    expect(resolveForView(map, 'unmapped')).toEqual({ Transition: Default, name: 'default' });
    expect(resolveForView(map, null)).toEqual({ Transition: Default, name: 'default' });
  });

  test('reserved _ slugs never match', () => {
    expect(resolveForView({ ...map, _secret: About }, '_secret').Transition).toBe(Default);
  });

  test('nothing to fall back to', () => {
    expect(resolveForView({ about: About }, 'home')).toBeNull();
  });
});
