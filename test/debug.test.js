import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Core, Renderer, Transition } from '../src/pjax-max.js';
import { createDebug, debug } from '../src/debug.js';
import { head } from '../src/head.js';
import { PAGES, htmlResponse, serve, start, tick, views } from './helpers.js';

const STORE = 'pjax-max:fallback';

const quick = createDebug({ stall: 30 });
const said = spy => spy.mock.calls.map(args => args.join(' ')).join('\n');
const ended = core => new Promise(resolve => core.addEventListener('NAVIGATE_END', resolve, { once: true }));

let cores;
let warn;
let info;
let error;

function run(...args) {
  const core = start(...args);

  cores.push(core);

  return core;
}

// happy-dom would follow a link the router left alone.
window.addEventListener('click', e => e.preventDefault());

beforeEach(() => {
  cores = [];
  serve();
  sessionStorage.clear();
  vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  info = vi.spyOn(console, 'info').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const core of cores) core.destroy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('off', () => {
  test('without the option nothing is logged and nothing is stored', async () => {
    serve({ ...PAGES, '/about': () => htmlResponse('gone', { status: 500 }) });

    const core = run({ transitions: { contextual: { wipe: Transition } }, transition: {} });

    await core.redirect('/about');

    expect(warn).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STORE)).toBeNull();
  });

  test('`debug: true` says how to turn the diagnostics on', () => {
    run({ debug: true });

    expect(warn).toHaveBeenCalledOnce();
    expect(said(warn)).toContain('@webflow/pjax-max/debug');
  });
});

describe('options and markup', () => {
  test('a valid configuration says nothing', () => {
    class Home extends Renderer {}
    class Fade extends Transition {}

    run({
      debug,
      renderers: { home: Home, about: () => Promise.resolve({ default: Home }) },
      transitions: { default: Fade, about: Fade, 'work/project': Fade, _home: Fade, _popstate: { back: Fade, forward: Fade, priority: true } },
      choose: () => null,
      onLeave: [() => {}],
      onEnter: [],
      pageEntrance: { default: () => {} },
      head,
      runViewScripts: false,
      manualScrollRestoration: false,
      cleanAnchors: false,
      cache: { size: 10, ttl: 300000 },
      prefetch: { concurrency: 2 }
    });

    expect(warn).not.toHaveBeenCalled();
  });

  test.each([
    ['an unknown option', { transition: {} }, 'unknown option "transition" is ignored'],
    ['a transition that isn\'t a class', { transitions: { default: 'Fade' } }, 'transitions.default isn\'t a class'],
    ['Highway\'s nested contextual map', { transitions: { contextual: { wipe: Transition } } }, 'move its keys (wipe) up a level'],
    ['a pathname key with outer slashes', { transitions: { '/about/': Transition } }, 'Use "about"'],
    ['a function where a class belongs', { transitions: { default: () => {} } }, 'can\'t be constructed'],
    ['a class that doesn\'t extend Transition', { transitions: { default: class {} } }, 'transitions.default doesn\'t extend Transition'],
    ['_popstate given a class', { transitions: { _popstate: Transition } }, '_popstate takes an object'],
    ['a misspelt _popstate direction', { transitions: { _popstate: { backward: Transition } } }, '_popstate.backward is ignored'],
    ['onLeave that isn\'t an array', { onLeave: () => {} }, 'onLeave must be an array of functions'],
    ['pageEntrance given a function', { pageEntrance: () => {} }, 'pageEntrance must be an object'],
    ['head given true', { head: true }, 'head takes a merge from \'@webflow/pjax-max/head\''],
    ['choose given a key', { choose: 'slide' }, 'choose must be a function'],
    ['a renderer class that doesn\'t extend Renderer', { renderers: { about: class {} } }, 'renderers.about is a class that doesn\'t extend Renderer']
  ])('%s is reported', (_, options, message) => {
    run({ ...options, debug });

    expect(said(warn)).toContain(message);
  });

  test('a view that isn\'t the wrapper\'s child is reported', () => {
    run({ debug }, '/', '<!doctype html><html><body><main data-router-wrapper><div><article data-router-view="home"></article></div></main></body></html>');

    expect(said(warn)).toContain('isn\'t a direct child of [data-router-wrapper]');
  });

  test('every warning names its section of the guide', () => {
    run({ debug, transition: {}, transitions: { default: 'Fade' }, onLeave: () => {} });

    expect(warn).toHaveBeenCalledTimes(3);

    for (const [message] of warn.mock.calls) {
      expect(message).toMatch(/^pjax-max: .+ Guide: skills\/pjax-max\/references\/verify\.md, ".+"\.$/s);
    }
  });

  test('a second router on the page is reported, until the first is destroyed', () => {
    run({ debug });
    cores.push(new Core({ debug }));

    expect(said(warn)).toContain('another Core is already running on this page');

    for (const core of cores) core.destroy();
    warn.mockClear();
    run({ debug });

    expect(warn).not.toHaveBeenCalled();
  });

  test('a diagnostic that throws is reported, and the router carries on', async () => {
    const core = run({ debug, pageEntrance: new Proxy({}, { ownKeys() { throw new Error('boom'); } }) });

    expect(said(error)).toContain('the diagnostics failed');

    await core.redirect('/about');

    expect(location.pathname).toBe('/about');
    expect(views()).toHaveLength(1);
  });
});

describe('navigations', () => {
  test('each one is summed up in a line', async () => {
    const core = run({ debug });

    await core.redirect('/about');

    expect(info).toHaveBeenCalledOnce();
    expect(said(info)).toMatch(/^pjax-max: \/ → \/about in \d+\.\ds\. out: "default", in: "default"\.$/);
  });

  test('a data-transition that names no key is reported, and the usual lookup applies', async () => {
    const core = run({ debug, transitions: { default: Transition, slide: Transition } });
    const done = ended(core);

    document.querySelector('#work').click();
    await done;

    expect(said(warn)).toContain('data-transition="wipe" names no transition');
    expect(said(warn)).toContain('a key of transitions: default, slide.');
    expect(location.pathname).toBe('/work');
  });

  test('a key choose returns that names no transition is reported, and the usual lookup applies', async () => {
    const core = run({ debug, transitions: { default: Transition, slide: Transition }, choose: () => 'slid' });

    await core.redirect('/about');

    expect(said(warn)).toContain('choose returned "slid", which names no transition');
    expect(said(warn)).toContain('a key of transitions: default, slide.');
    expect(said(info)).toContain('out: "default", in: "default"');
  });

  test.each([
    ['the class', () => Transition, 'choose returned the class Transition'],
    ['a promise', async () => 'slide', 'choose returned a promise']
  ])('choose returning %s is told to return the key, at once', async (_, choose, message) => {
    const core = run({ debug, transitions: { default: Transition, slide: Transition }, choose });

    await core.redirect('/about');

    expect(said(warn)).toContain(message);
    expect(said(warn)).toContain('Return a key of transitions, as a string, at once');
  });

  test('choose is not questioned when no transitions are registered at all, nor asked when data-transition decides', async () => {
    let core = run({ debug, transitions: {}, choose: () => 'slide' });

    await core.redirect('/about');
    expect(warn).not.toHaveBeenCalled();

    core.destroy();
    core = run({ debug, transitions: { default: Transition, wipe: Transition }, choose: () => 'slid' });

    const done = ended(core);

    document.querySelector('#work').click();
    await done;

    expect(warn).not.toHaveBeenCalled();
  });

  test('a data-transition is not questioned when no transitions are registered at all', async () => {
    // What a site does for reduced motion: every navigation is the instant swap.
    const core = run({ debug, transitions: {} });
    const done = ended(core);

    document.querySelector('#work').click();
    await done;

    expect(warn).not.toHaveBeenCalled();
    expect(location.pathname).toBe('/work');
  });

  test('a press during a navigation is reported, with what it waits for and what it takes the place of', async () => {
    let release;

    class Slow extends Transition {
      out() { return new Promise(resolve => { release = resolve; }); }
    }

    const core = run({ debug, transitions: { default: Slow } });
    const first = core.redirect('/about');

    await tick();
    core.redirect('/work');
    core.redirect('/');
    release();
    await first;

    expect(said(info)).toContain('/work is followed once the navigation to /about ends.');
    expect(said(info)).toContain('/ is followed once the navigation to /about ends, in place of /work.');
  });

  test('a press that turns a navigation still loading is reported, and the line at its end is of the page that came', async () => {
    serve({ ...PAGES, '/about': () => new Promise(() => {}) });

    const core = run({ debug, transitions: { default: Transition } });

    core.redirect('/about');
    await tick(5);
    await core.redirect('/work');

    expect(said(info)).toContain('the navigation to /about turns to /work, which was pressed while /about was still loading.');
    expect(said(info)).not.toContain('is followed once');
    expect(said(info)).toMatch(/\/ → \/work in [\d.]+s\. out: "default", in: "default"\./);
    expect(warn).not.toHaveBeenCalled();
  });

  test('an out waiting for the page it turned to isn\'t called stalled, however long that takes', async () => {
    let answer;

    class Waits extends Transition {
      async out({ next }) { await next; }
    }

    serve({ ...PAGES, '/about': () => new Promise(() => {}), '/work': () => new Promise(resolve => { answer = () => resolve(htmlResponse(PAGES['/work'])); }) });

    const core = run({ debug: quick, transitions: { default: Waits } });

    core.redirect('/about');
    await tick(5);

    const work = core.redirect('/work');

    await tick(80);
    expect(said(warn)).not.toContain('hasn\'t finished');

    answer();
    await work;
    expect(warn).not.toHaveBeenCalled();
  });

  test('a click a navigation leaves out is reported: a link in the page being left', async () => {
    let release;

    class Slow extends Transition {
      out() { return new Promise(resolve => { release = resolve; }); }
    }

    const core = run({ debug, transitions: { default: Slow } });
    const first = core.redirect('/about');

    await tick();
    document.querySelector('[data-router-view]').insertAdjacentHTML('beforeend', '<a id="inside" href="/work">Work</a>');
    document.querySelector('#inside').click();
    release();
    await first;

    expect(said(info)).toContain('ignored a click on the link to /work: the navigation to /about is still running, and the link is in the page it leaves, or leads nowhere.');
  });
});

describe('a half that never finishes', () => {
  test('one that returns nothing and never calls done() is reported, and so is its finish', async () => {
    let finish;

    class Forgetful extends Transition {
      out({ done }) { finish = done; }
    }

    const core = run({ debug: quick, transitions: { default: Forgetful } });
    const navigation = core.redirect('/about');

    await tick(80);

    expect(said(warn)).toContain('out() of Forgetful ("default") hasn\'t finished');
    expect(said(warn)).toContain('It returned nothing, so it has to call done()');
    // The recipes end in() part-way, and a copy that lost that call is the likeliest cause.
    expect(said(warn)).toContain('by doneAt(): if this one came from a recipe, compare it with the shipped file');

    finish();
    await navigation;

    expect(said(info)).toContain('out() of Forgetful ("default") finished after');
  });

  test('a returned promise that hasn\'t settled is told apart', async () => {
    class Paused extends Transition {
      in() { return new Promise(() => {}); }
    }

    const core = run({ debug: quick, transitions: { default: Paused } });

    core.redirect('/about');
    await tick(80);

    expect(said(warn)).toContain('in() of Paused ("default") hasn\'t finished');
    expect(said(warn)).toContain('It returned a promise that hasn\'t settled');
  });

  test('an out() waiting on next is not reported while the page loads', async () => {
    serve({ ...PAGES, '/about': async () => {
      await tick(90);
      return htmlResponse(PAGES['/about']);
    } });

    class Waits extends Transition {
      async out({ next }) { await next; }
    }

    const core = run({ debug: quick, transitions: { default: Waits } });
    const navigation = core.redirect('/about');

    await tick(60);

    expect(warn).not.toHaveBeenCalled();
    expect(said(info)).toContain('still loading /about');

    await navigation;

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('a navigation that becomes a page load', () => {
  test.each([
    ['an error status', () => htmlResponse('gone', { status: 500 }), 'the server answered 500.'],
    ['an answer with no content', () => new Response(null, { status: 204 }), 'the server answered 204.'],
    ['a response that isn\'t HTML', () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }), 'the response is application/pdf, not HTML.'],
    ['a page without a view', () => htmlResponse('<p>plain page</p>'), 'the response has no [data-router-view].']
  ])('%s is explained, kept, and said once more as the next page starts', async (_, route, why) => {
    serve({ ...PAGES, '/about': route });

    const core = run({ debug });

    await core.redirect('/about');

    expect(said(warn)).toContain(`the navigation to /about fell back to a page load: ${why}`);
    expect(JSON.parse(sessionStorage.getItem(STORE))).toEqual({ to: '/about', why });

    core.destroy();
    warn.mockClear();
    run({ debug });

    expect(said(warn)).toContain(`the last navigation, to /about, fell back to a page load: ${why}`);
    expect(sessionStorage.getItem(STORE)).toBeNull();

    cores.at(-1).destroy();
    warn.mockClear();
    run({ debug });

    expect(warn).not.toHaveBeenCalled();
  });

  test('an error thrown in a transition is kept with its message', async () => {
    class Broken extends Transition {
      in() { throw new TypeError('no mask element'); }
    }

    const core = run({ debug, transitions: { default: Broken } });

    await core.redirect('/about');

    expect(said(warn)).toContain('the navigation to /about fell back to a page load: TypeError: no mask element');
    expect(JSON.parse(sessionStorage.getItem(STORE)).why).toContain('TypeError: no mask element');
  });

  test('an AbortError falls back like any other error, and is explained', async () => {
    class Cancelled extends Transition {
      out() { return Promise.reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })); }
    }

    const core = run({ debug, transitions: { default: Cancelled } });

    await core.redirect('/about');

    expect(window.location.assign).toHaveBeenCalledOnce();
    expect(said(warn)).toContain('the navigation to /about fell back to a page load: a promise in it was rejected with an AbortError, as the finished promise of a cancelled animation is.');
    expect(JSON.parse(sessionStorage.getItem(STORE)).why).toContain('AbortError: cancelled');
  });

  test('a navigation that fails after destroy() says nothing and keeps nothing', async () => {
    let fail;

    class Late extends Transition {
      out() { return new Promise((_, reject) => { fail = reject; }); }
    }

    const core = run({ debug, transitions: { default: Late } });
    const navigation = core.redirect('/about');

    await tick();
    core.destroy();
    fail(new Error('too late'));
    await navigation;

    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(STORE)).toBeNull();
  });

  test('the next navigation drops the kept reason: it is no longer about the last one', async () => {
    serve({ ...PAGES, '/about': () => htmlResponse('gone', { status: 500 }) });

    const core = run({ debug: quick });

    await core.redirect('/about');
    expect(sessionStorage.getItem(STORE)).not.toBeNull();

    // The page is still here (assign() is a spy), so the navigation is undone.
    await vi.waitFor(() => expect(core.transitioning).toBe(false), { timeout: 2000 });
    expect(JSON.parse(sessionStorage.getItem(STORE)).undone).toBe(true);

    await core.redirect('/work');

    expect(sessionStorage.getItem(STORE)).toBeNull();
  });
});

// location.assign() is a spy here, so the document outlives the fallback,
// as it does when the URL answers 204 or turns out to be a download.
describe('a page load the browser doesn\'t follow', () => {
  const why = 'the response is application/pdf, not HTML.';
  const wait = ms => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    serve({ ...PAGES, '/about': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('the undo is reported, with the page that comes back', async () => {
    const core = run({ debug });

    await core.redirect('/about');
    warn.mockClear();
    await wait(999);

    expect(warn).not.toHaveBeenCalled();

    await wait(1);

    expect(warn).toHaveBeenCalledOnce();
    expect(said(warn)).toContain('the page load of /about didn\'t replace the page within a second');
    expect(said(warn)).toContain('so the navigation is undone: / comes back in, through the in() of the transition whose out() ran.');
    expect(said(warn)).toContain('"The page reloads instead of transitioning"');
    expect(said(info)).toMatch(/^pjax-max: back on \/ in \d+\.\ds\. out: "default", in: "default"\.$/m);
    expect(views().map(view => view.dataset.routerView)).toEqual(['home']);
  });

  test('the kept reason says so on the next page, should the load only have been slow', async () => {
    const core = run({ debug });

    await core.redirect('/about');
    expect(JSON.parse(sessionStorage.getItem(STORE))).toEqual({ to: '/about', why });

    await wait(1000);
    expect(JSON.parse(sessionStorage.getItem(STORE))).toEqual({ to: '/about', why, undone: true });

    core.destroy();
    warn.mockClear();
    run({ debug });

    expect(said(warn)).toContain(`the last navigation, to /about, fell back to a page load: ${why} The browser hadn't replaced the page a second later, so the navigation was undone and the page that was left came back in.`);
    expect(sessionStorage.getItem(STORE)).toBeNull();
  });

  test('a redirect while the browser has the page is reported as given to the browser, with what it takes the place of', async () => {
    const core = run({ debug });

    await core.redirect('/about');
    await core.redirect('/work');

    expect(said(info)).toContain('the browser loads /work in place of /about, which the last navigation fell back to.');
    expect(location.pathname).toBe('/about');
  });

  test('an undo that fails is reported as one, and nothing is undone twice', async () => {
    let calls = 0;

    class Breaks extends Transition {
      async in() {
        calls += 1;
        throw new TypeError('no cover to lift');
      }
    }

    const core = run({ debug, transitions: { default: Breaks } });

    await core.redirect('/about');
    await wait(1000);

    expect(calls).toBe(1);
    expect(said(warn)).toContain('undoing the navigation failed too, so the browser was asked for / and the page is unblocked as it stands: TypeError: no cover to lift');
    expect(core.transitioning).toBe(false);

    warn.mockClear();
    await wait(5000);

    expect(warn).not.toHaveBeenCalled();
    expect(calls).toBe(1);
  });

  test('an out() waiting on next is not reported as stalled: the undo gives it the page that was left', async () => {
    class Waits extends Transition {
      async out({ next }) { this.page = await next; }

      async in({ from }) { from.remove(); }
    }

    const core = run({ debug, transitions: { default: Waits } });

    await core.redirect('/about');
    await wait(1000);
    await wait(5000);

    expect(said(warn)).not.toContain('hasn\'t finished');
    expect(views().map(view => view.dataset.routerView)).toEqual(['home']);
    expect(core.transitioning).toBe(false);
  });
});

describe('the previous view', () => {
  test('one left in the document is reported', async () => {
    class Keeps extends Transition {
      in({ done }) { done(); }
    }

    const core = run({ debug: quick, transitions: { default: Keeps } });

    await core.redirect('/about');
    await tick(80);

    expect(views()).toHaveLength(2);
    expect(said(warn)).toContain('the previous view (data-router-view="home") is still in the document');
    expect(said(warn)).toContain('call from.remove() in in()');
  });

  test('one removed after an early done() is not', async () => {
    class Late extends Transition {
      in({ from, done }) {
        done();
        setTimeout(() => from.remove(), 10);
      }
    }

    const core = run({ debug: quick, transitions: { default: Late } });

    await core.redirect('/about');
    await tick(80);

    expect(views()).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });
});

test('the module imports nothing, so it can\'t bundle a second copy of the base classes', () => {
  // A path Vite can't see as a literal, or it rewrites the URL as an asset's.
  const source = ['..', 'src', 'debug.js'].join('/');

  expect(readFileSync(new URL(source, import.meta.url), 'utf8')).not.toMatch(/^\s*import\s/m);
});
