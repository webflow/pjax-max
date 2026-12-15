import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Core, Renderer, Transition } from '../src/pjax-max.js';
import { head } from '../src/head.js';

const ORIGIN = 'http://localhost:3000';

const html = (slug, title, body = '', head = '') => `<!doctype html>
<html><head><title>${title}</title>${head}</head><body>
<nav>
  <a id="home" href="/">Home</a>
  <a id="about" href="/about">About</a>
  <a id="work" href="/work" data-transition="wipe">Work</a>
  <a id="team" href="/about#team">Team</a>
</nav>
<main data-router-wrapper><article data-router-view="${slug}">${body}</article></main>
</body></html>`;

const PAGES = {
  '/': html('home', 'Home'),
  '/about': html('about', 'About', '<h2 id="team">Team</h2>'),
  '/work': html('work', 'Work')
};

let core;
let fetchMock;
let assign;
let reload;

const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const ended = () => new Promise(resolve => core.addEventListener('NAVIGATE_END', e => resolve(e.detail), { once: true }));
const wrap = () => document.querySelector('[data-router-wrapper]');
const views = () => [...document.querySelectorAll('[data-router-view]')];
const click = selector => document.querySelector(selector).click();

function htmlResponse(body, init = {}) {
  return new Response(body, { ...init, headers: { 'content-type': 'text/html; charset=utf-8', ...init.headers } });
}

function serve(routes = PAGES) {
  fetchMock = vi.fn(async url => {
    const route = routes[new URL(url).pathname];

    if (typeof route === 'function') return route(url);
    if (route === undefined) return htmlResponse('missing', { status: 404 });

    return htmlResponse(route);
  });

  vi.stubGlobal('fetch', fetchMock);
}

function mount(source) {
  const doc = new DOMParser().parseFromString(source, 'text/html');

  document.title = doc.title;
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
}

function start(options = {}, path = '/', source = PAGES[path]) {
  history.replaceState(null, '', path);
  mount(source);
  core = new Core(options);

  return core;
}

// Record whether pjax-max took a click, then stop happy-dom from
// following links the router left alone.
let lastClickPrevented;

window.addEventListener('click', e => {
  lastClickPrevented = e.defaultPrevented;
  e.preventDefault();
});

beforeEach(() => {
  serve();
  assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
  reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  lastClickPrevented = undefined;
});

afterEach(() => {
  core?.destroy();
  core = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('navigation', () => {
  test('swaps the view, updates the title and pushes history', async () => {
    start();
    const done = ended();

    click('#about');
    await done;

    expect(views().map(v => v.dataset.routerView)).toEqual(['about']);
    expect(document.title).toBe('About');
    expect(location.pathname).toBe('/about');
    expect(core.namespace).toBe('about');
    expect(core.location.pathname).toBe('/about');
    expect(history.state.pjaxMax.index).toBe(1);
    expect(core.transitioning).toBe(false);
  });

  test('runs every hook and event in order, with context', async () => {
    const log = [];

    class Recorder extends Transition {
      async out() { log.push('transition.out'); }
      async in({ from }) { log.push('transition.in'); from.remove(); }
    }

    const hooks = name => class extends Renderer {
      update() { log.push(`${name}.update`); super.update(); }
      onEnter() { log.push(`${name}.onEnter`); }
      onEnterCompleted() { log.push(`${name}.onEnterCompleted`); }
      onLeave() { log.push(`${name}.onLeave`); }
      onLeaveCompleted() { log.push(`${name}.onLeaveCompleted`); }
    };

    start({
      transitions: { default: Recorder },
      renderers: { home: hooks('home'), about: hooks('about') },
      onLeave: [detail => log.push(`onLeave:${detail.location.pathname}`)],
      onEnter: [detail => log.push(`onEnter:${detail.to.view.dataset.routerView}`)],
      pageEntrance: { default: ({ view }) => log.push(`entrance:${view.dataset.routerView}`) }
    });

    for (const type of ['NAVIGATE_OUT', 'NAVIGATE_IN', 'NAVIGATE_END']) {
      core.addEventListener(type, () => log.push(type));
    }

    await tick();
    expect(log).toEqual(['home.onEnter', 'home.onEnterCompleted', 'entrance:home']);
    log.length = 0;

    const done = ended();

    click('#about');
    await done;

    expect(log).toEqual([
      'onLeave:/about',
      'NAVIGATE_OUT',
      'home.onLeave',
      'transition.out',
      'home.onLeaveCompleted',
      'about.update',
      'NAVIGATE_IN',
      'onEnter:about',
      'about.onEnter',
      'transition.in',
      'about.onEnterCompleted',
      'entrance:about',
      'NAVIGATE_END'
    ]);
  });

  test('the title is the new page\'s by NAVIGATE_IN, so analytics sent from it or onEnter report the right page', async () => {
    const titles = [];

    start({ onEnter: [() => titles.push(`onEnter:${document.title}`)] });
    core.addEventListener('NAVIGATE_IN', () => titles.push(`NAVIGATE_IN:${document.title}`));

    await core.redirect('/about');

    expect(titles).toEqual(['NAVIGATE_IN:About', 'onEnter:About']);
  });

  test('hands transitions, events and entrances the live elements', async () => {
    const seen = {};

    class Check extends Transition {
      async out({ from }) {
        seen.outFrom = from;
      }

      async in({ from, to }) {
        seen.inFrom = from;
        seen.inTo = to;
        seen.toConnected = to.isConnected;
        from.remove();
      }
    }

    start({
      transitions: { default: Check },
      pageEntrance: { about: ({ view, from }) => Object.assign(seen, { entranceView: view, entranceFrom: from }) }
    });

    const initial = views()[0];
    let outView;

    core.addEventListener('NAVIGATE_OUT', e => { outView = e.detail.from.view; });

    const done = ended();

    click('#about');
    const detail = await done;
    const live = views()[0];

    expect(seen.outFrom).toBe(initial);
    expect(seen.inFrom).toBe(initial);
    expect(seen.inTo).toBe(live);
    expect(seen.toConnected).toBe(true);
    expect(outView).toBe(initial);
    expect(detail.to.view).toBe(live);
    expect(detail.from.view).toBe(initial);
    expect(seen.entranceView).toBe(live);
    expect(seen.entranceFrom).toBe(initial);
  });

  test('redirect() resolves relative URLs and resolves when the navigation ends', async () => {
    start();
    await core.redirect('about');

    expect(location.pathname).toBe('/about');
    expect(views()).toHaveLength(1);
  });

  test('redirect() does nothing while a navigation is running', async () => {
    let release;

    class Slow extends Transition {
      out() { return new Promise(resolve => { release = resolve; }); }
    }

    start({ transitions: { default: Slow } });
    const first = core.redirect('/about');

    await tick();
    await core.redirect('/work');
    release();
    await first;

    expect(location.pathname).toBe('/about');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('the event mask takes input while a navigation runs, and lets go after', async () => {
    let release;

    class Slow extends Transition {
      out() { return new Promise(resolve => { release = resolve; }); }
    }

    start({ transitions: { default: Slow } });

    const mask = document.querySelector('[data-pjax-mask]');
    const wheel = new Event('wheel', { cancelable: true });
    const navigation = core.redirect('/about');

    await tick();
    mask.dispatchEvent(wheel);

    expect(mask.style.pointerEvents).toBe('auto');
    expect(wheel.defaultPrevented).toBe(true);

    release();
    await navigation;

    expect(mask.style.pointerEvents).toBe('none');
  });

  test('waits for a lazily-loaded first renderer instead of throwing', async () => {
    const left = vi.fn();

    class Home extends Renderer {
      onLeave() { left(); }
    }

    start({
      renderers: { home: () => new Promise(resolve => setTimeout(() => resolve({ default: Home }), 20)) }
    });

    const done = ended();

    click('#about');
    await done;

    expect(left).toHaveBeenCalledOnce();
    expect(location.pathname).toBe('/about');
  });
});

describe('transitions', () => {
  test('without any transitions the view swaps instantly', async () => {
    start();
    await core.redirect('/about');

    expect(views()).toHaveLength(1);
  });

  test('an instant swap runs every hook and event, so teardown kept in them runs whatever transition plays', async () => {
    const log = [];

    class Home extends Renderer {
      onLeave() { log.push('home.onLeave'); }
      onLeaveCompleted() { log.push('home.onLeaveCompleted'); }
    }

    start({
      transitions: { work: Transition },
      renderers: { home: Home },
      onLeave: [() => log.push('onLeave')],
      onEnter: [() => log.push('onEnter')]
    });

    for (const type of ['NAVIGATE_OUT', 'NAVIGATE_IN', 'NAVIGATE_END']) {
      core.addEventListener(type, () => log.push(type));
    }

    await core.redirect('/about');

    expect(log).toEqual(['onLeave', 'NAVIGATE_OUT', 'home.onLeave', 'home.onLeaveCompleted', 'NAVIGATE_IN', 'onEnter', 'NAVIGATE_END']);
  });

  test('a bare Transition swaps instantly', async () => {
    start({ transitions: { default: Transition } });
    await core.redirect('/about');

    expect(views()).toHaveLength(1);
  });

  test('done() and returned promises both finish a half', async () => {
    class Mixed extends Transition {
      out({ done }) { setTimeout(done, 5); }
      in({ from }) { return new Promise(resolve => setTimeout(() => { from.remove(); resolve(); }, 5)); }
    }

    start({ transitions: { default: Mixed } });
    await core.redirect('/about');

    expect(views()).toHaveLength(1);
  });

  test('done() finishes the half at once, whatever it is called with', async () => {
    // A callback can be handed a thenable, its animation, say: a half given
    // `onStart: done` mustn't wait for the animation to end.
    const unfinished = { then() {} };

    class Started extends Transition {
      out({ done }) { done(unfinished); }
      in({ from, done }) {
        from.remove();
        done(unfinished);
      }
    }

    start({ transitions: { default: Started } });
    await core.redirect('/about');

    expect(views()).toHaveLength(1);
    expect(core.transitioning).toBe(false);
  });

  test('a contextual transition drives both halves on one instance', async () => {
    const instances = new Set();

    class Wipe extends Transition {
      async out() { instances.add(this); this.handoff = 'from out'; }
      async in({ from }) { instances.add(this); from.remove(); this.received = this.handoff; }
    }

    const Default = class extends Transition {};

    start({ transitions: { default: Default, wipe: Wipe } });
    const done = ended();

    click('#work');
    await done;

    expect(instances.size).toBe(1);
    expect([...instances][0].received).toBe('from out');
  });

  test('view-slug transitions use the outgoing slug for out and the incoming slug for in', async () => {
    const log = [];

    class HomeT extends Transition {
      async out() { log.push('home.out'); }
      async in({ from }) { log.push('home.in'); from.remove(); }
    }

    class AboutT extends Transition {
      async out() { log.push('about.out'); }
      async in({ from }) { log.push('about.in'); from.remove(); }
    }

    // Pathname keys would win over view slugs, so serve the about view at /company.
    serve({ ...PAGES, '/company': PAGES['/about'] });
    start({ transitions: { home: HomeT, about: AboutT } });
    await core.redirect('/company');

    expect(log).toEqual(['home.out', 'about.in']);
  });

  test('the entrance gets the instance that played in, and null on the first page', async () => {
    const played = {};
    const entered = [];

    class HomeT extends Transition {
      async out() { played.out = this; }
    }

    class AboutT extends Transition {
      async in({ from }) {
        played.in = this;
        this.side = 'left';
        from.remove();
      }
    }

    serve({ ...PAGES, '/company': PAGES['/about'] });
    start({
      transitions: { home: HomeT, about: AboutT },
      pageEntrance: { default: ({ transition }) => entered.push(transition) }
    });
    await core.redirect('/company');

    expect(entered).toHaveLength(2);
    expect(entered[0]).toBeNull();
    expect(entered[1]).toBe(played.in);
    expect(entered[1]).not.toBe(played.out);
    expect(entered[1].side).toBe('left');
  });

  test('an instant swap hands the entrance a bare Transition, named default', async () => {
    let entered;

    start({ pageEntrance: { about: ({ transition }) => { entered = transition; } } });
    await core.redirect('/about');

    expect(entered.constructor).toBe(Transition);
    expect(entered.name).toBe('default');
  });

  test('new instances each navigation, so no state leaks between them', async () => {
    const instances = [];

    class Track extends Transition {
      async out() { instances.push(this); }
    }

    start({ transitions: { default: Track } });
    await core.redirect('/about');
    await core.redirect('/work');

    expect(instances).toHaveLength(2);
    expect(instances[0]).not.toBe(instances[1]);
  });
});

describe('view data', () => {
  const HOME = { backgroundColor: '#ffffff', maskText: 'Home' };
  const ABOUT = { backgroundColor: '#146ef5', maskText: 'About' };

  const withData = (path, data) => PAGES[path].replace(/data-router-view="\w+"/, match => `${match} data-router-data='${JSON.stringify(data)}'`);
  const DATA_PAGES = { ...PAGES, '/': withData('/', HOME), '/about': withData('/about', ABOUT) };

  test('reaches transitions, events, renderers and the entrance', async () => {
    const seen = {};

    class Check extends Transition {
      async out({ data }) { seen.out = data; }
      async in({ from, data }) { seen.in = data; from.remove(); }
    }

    class About extends Renderer {
      onEnter() { seen.renderer = this.properties.data; }
    }

    serve(DATA_PAGES);
    start({
      transitions: { default: Check },
      renderers: { about: About },
      pageEntrance: { default: ({ data }) => { seen.entrance = data; } }
    }, '/', DATA_PAGES['/']);

    await tick();
    expect(seen.entrance).toEqual(HOME);

    core.addEventListener('NAVIGATE_OUT', e => { seen.navigateOut = e.detail.from.data; });
    core.addEventListener('NAVIGATE_IN', e => { seen.navigateIn = e.detail.to.data; });

    const done = ended();

    click('#about');
    const detail = await done;

    expect(seen.out).toEqual({ from: HOME });
    expect(seen.in).toEqual({ from: HOME, to: ABOUT });
    expect(seen.navigateOut).toEqual(HOME);
    expect(seen.navigateIn).toEqual(ABOUT);
    expect(detail.from.data).toEqual(HOME);
    expect(detail.to.data).toEqual(ABOUT);
    expect(seen.renderer).toEqual(ABOUT);
    expect(seen.entrance).toEqual(ABOUT);
  });

  test('out can wait on the incoming page', async () => {
    let incoming;

    class Ahead extends Transition {
      async out({ next }) { incoming = await next; }
    }

    serve(DATA_PAGES);
    start({ transitions: { default: Ahead } }, '/', DATA_PAGES['/']);
    await core.redirect('/about');

    expect(incoming.slug).toBe('about');
    expect(incoming.data).toEqual(ABOUT);
    expect(incoming.view.ownerDocument).not.toBe(document);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('a cached page is in hand before anything else runs', async () => {
    const order = [];

    class Ahead extends Transition {
      async out({ next }) {
        setTimeout(() => order.push('timer'));
        next.then(() => order.push('next'));
        await tick(5);
      }
    }

    serve(DATA_PAGES);
    start({ transitions: { default: Ahead } }, '/', DATA_PAGES['/']);
    core.precache('/about', DATA_PAGES['/about']);
    await core.redirect('/about');

    expect(order).toEqual(['next', 'timer']);
  });

  test('next never settles when the browser has to load the page', async () => {
    const settled = vi.fn();

    class Ahead extends Transition {
      out({ next }) { next.then(settled, settled); }
    }

    serve({ ...PAGES, '/about': () => htmlResponse('gone', { status: 500 }) });
    start({ transitions: { default: Ahead } });
    await core.redirect('/about');
    await tick(10);

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about`);
    expect(settled).not.toHaveBeenCalled();
  });
});

describe('back and forward', () => {
  const directional = () => {
    const log = [];
    const make = name => class extends Transition {
      async out() { log.push(name); }
    };

    return { log, map: { default: make('default'), about: make('about'), _popstate: { back: make('back'), forward: make('forward') } } };
  };

  test('detects direction and uses _popstate transitions', async () => {
    const { log, map } = directional();
    const entered = [];

    start({ transitions: map, pageEntrance: { default: ({ transition }) => entered.push(transition?.name ?? null) } });
    await core.redirect('/work');
    await core.redirect('/');

    let done = ended();

    history.back();
    let detail = await done;

    expect(location.pathname).toBe('/work');
    expect(detail.trigger).toBe('popstate');

    done = ended();
    history.forward();
    await done;

    expect(location.pathname).toBe('/');
    expect(log).toEqual(['default', 'default', 'back', 'forward']);
    expect(entered).toEqual([null, 'default', 'default', '_popstate_back', '_popstate_forward']);
  });

  test('each half gets the direction, whichever key picked the transition', async () => {
    const seen = [];

    class Log extends Transition {
      async out({ direction }) { seen.push(['out', this.name, direction]); }
      async in({ from, direction }) { seen.push(['in', this.name, direction]); from.remove(); }
    }

    start({ transitions: { default: Log } });
    await core.redirect('/about');

    let done = ended();

    history.back();
    await done;

    done = ended();
    history.forward();
    await done;

    expect(seen).toEqual([
      ['out', 'default', null], ['in', 'default', null],
      ['out', 'default', 'back'], ['in', 'default', 'back'],
      ['out', 'default', 'forward'], ['in', 'default', 'forward']
    ]);
  });

  test('pathname beats popstate unless priority is set', async () => {
    const { log, map } = directional();

    start({ transitions: map });
    await core.redirect('/about');
    await core.redirect('/work');

    let done = ended();

    history.back();
    await done;
    expect(log.at(-1)).toBe('about');

    core.destroy();
    log.length = 0;

    start({ transitions: { ...map, _popstate: { ...map._popstate, priority: true } } });
    await core.redirect('/about');
    await core.redirect('/work');

    done = ended();
    history.back();
    await done;
    expect(log.at(-1)).toBe('back');
  });

  test('keeps the direction right after a reload', async () => {
    const { log, map } = directional();

    // Two entries from an earlier session, then a reload of the second.
    history.replaceState({ pjaxMax: { index: 0 } }, '', '/');
    history.pushState({ pjaxMax: { index: 1 } }, '', '/work');
    mount(PAGES['/work']);
    core = new Core({ transitions: map });

    const done = ended();

    history.back();
    await done;

    expect(log).toEqual(['back']);
  });

  test('queues a back press made mid-navigation', async () => {
    let release;

    class Slow extends Transition {
      out() { return release ? Promise.resolve() : new Promise(resolve => { release = resolve; }); }
    }

    start({ transitions: { default: Slow } });
    const first = core.redirect('/about');

    await tick();
    history.back();
    await tick(10);
    expect(core.transitioning).toBe(true);

    const ends = [];

    core.addEventListener('NAVIGATE_END', e => ends.push(e.detail.location.pathname));
    release();
    await first;
    await vi.waitFor(() => expect(ends).toEqual(['/about', '/']));

    expect(location.pathname).toBe('/');
    expect(views().map(v => v.dataset.routerView)).toEqual(['home']);
  });

  test('in-page anchors get a history index', async () => {
    start({}, '/about');
    const before = history.state.pjaxMax.index;

    // What browsers do for an in-page anchor: a new entry with no state,
    // then popstate and hashchange. Both listeners see it; it's stamped once.
    history.pushState(null, '', '/about#team');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await tick();

    expect(history.state.pjaxMax.index).toBe(before + 1);
    expect(core.location.anchor).toBe('#team');
  });
});

describe('choose', () => {
  // A transition that records each half: the key it was picked by, and the instance.
  const recorder = () => {
    const ran = [];

    class Record extends Transition {
      async out() { ran.push(['out', this.name, this]); }
      async in({ from }) { ran.push(['in', this.name, this]); from.remove(); }
    }

    return { ran, Record };
  };

  test('the key it returns drives both halves on one instance, named by the key', async () => {
    const { ran, Record } = recorder();

    start({ transitions: { default: Transition, pair: Record }, choose: () => 'pair' });
    await core.redirect('/about');

    expect(ran.map(([half, name]) => [half, name])).toEqual([['out', 'pair'], ['in', 'pair']]);
    expect(ran[0][2]).toBe(ran[1][2]);
  });

  test('a link whose data-transition names a transition decides without it', async () => {
    const choose = vi.fn();

    start({ transitions: { default: Transition, wipe: Transition }, choose });

    let done = ended();

    click('#work');
    await done;
    expect(choose).not.toHaveBeenCalled();

    // A name that matches nothing leaves it to choose, with the link as the trigger.
    core.destroy();
    start({ transitions: { default: Transition }, choose });
    done = ended();
    click('#work');
    await done;

    expect(choose).toHaveBeenCalledOnce();
    expect(choose.mock.calls[0][0].trigger).toBe(document.querySelector('#work'));
  });

  test('on a link, from is the page being left, and to has its location but no slug yet', async () => {
    const choose = vi.fn();

    start({ transitions: { default: Transition }, choose });
    await core.redirect('/about#team');

    expect(choose).toHaveBeenCalledOnce();

    const [{ from, to, direction, trigger }] = choose.mock.calls[0];

    expect(from).toEqual({ slug: 'home', location: expect.objectContaining({ pathname: '/', anchor: null }) });
    expect(to).toEqual({ slug: null, location: expect.objectContaining({ pathname: '/about', anchor: '#team' }) });
    expect(direction).toBeNull();
    expect(trigger).toBe('script');
  });

  test('on back and forward, to.slug is the view shown at that history entry', async () => {
    const seen = [];

    start({ transitions: { default: Transition }, choose: ({ from, to, direction }) => { seen.push([from.slug, to.slug, direction]); } });
    await core.redirect('/about');
    await core.redirect('/work');

    let done = ended();

    history.go(-2);
    await done;

    done = ended();
    history.forward();
    await done;

    expect(seen).toEqual([
      ['home', null, null],
      ['about', null, null],
      ['work', 'home', 'back'],
      ['home', 'about', 'forward']
    ]);
  });

  test('between two kinds of page, its key beats _popstate, priority and all', async () => {
    const entered = [];

    start({
      transitions: { default: Transition, pair: Transition, _popstate: { back: Transition, forward: Transition, priority: true } },
      choose: ({ from, to, direction }) => (direction && from.slug === 'about' && to.slug === 'home' ? 'pair' : undefined),
      pageEntrance: { default: ({ transition }) => entered.push(transition?.name ?? null) }
    });
    await core.redirect('/about');

    let done = ended();

    history.back();
    await done;

    done = ended();
    history.forward();
    await done;

    expect(entered).toEqual([null, 'default', 'pair', '_popstate_forward']);
  });

  test('an in-page anchor entry has its page\'s view', async () => {
    const seen = [];

    start({ transitions: { default: Transition }, choose: ({ to }) => { seen.push(to.slug); } }, '/about');

    // What browsers do for an in-page anchor, as above; then a link away.
    history.pushState(null, '', '/about#team');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await tick();
    await core.redirect('/work');

    const done = ended();

    history.back();
    await done;

    expect(location.href).toBe(`${ORIGIN}/about#team`);
    expect(seen).toEqual([null, 'about']);
  });

  test('an entry from before a reload keeps its view', async () => {
    const choose = vi.fn();

    // Two entries from an earlier session, then a reload of the second.
    history.replaceState({ pjaxMax: { index: 0, view: 'home' } }, '', '/');
    history.pushState({ pjaxMax: { index: 1, view: 'work' } }, '', '/work');
    mount(PAGES['/work']);
    core = new Core({ transitions: { default: Transition }, choose });

    const done = ended();

    history.back();
    await done;

    expect(choose).toHaveBeenCalledWith(expect.objectContaining({
      from: expect.objectContaining({ slug: 'work' }),
      to: expect.objectContaining({ slug: 'home' }),
      direction: 'back'
    }));
  });

  test('an entry the browser has already left has no slug: two back presses before the first page is ready', async () => {
    const choose = vi.fn();
    let ready;

    // Three entries from an earlier session, a reload of the last, and its renderer still loading.
    history.replaceState({ pjaxMax: { index: 0, view: 'home' } }, '', '/');
    history.pushState({ pjaxMax: { index: 1, view: 'about' } }, '', '/about');
    history.pushState({ pjaxMax: { index: 2, view: 'work' } }, '', '/work');
    mount(PAGES['/work']);
    core = new Core({
      renderers: { work: () => new Promise(resolve => { ready = () => resolve({ default: Renderer }); }) },
      transitions: { default: Transition },
      choose
    });

    const ends = [];

    core.addEventListener('NAVIGATE_END', e => ends.push(e.detail.location.pathname));
    history.back();
    await tick(10);
    history.back();
    await tick(10);
    ready();
    await vi.waitFor(() => expect(ends).toEqual(['/about', '/']));

    expect(choose.mock.calls.map(([{ to }]) => [to.location.pathname, to.slug])).toEqual([['/about', null], ['/', 'home']]);
  });

  test('an entry another script pushed has no slug', async () => {
    const choose = vi.fn();

    start({ transitions: { default: Transition }, choose });
    history.pushState({ app: true }, '', '/work');
    await core.redirect('/about');

    const done = ended();

    history.back();
    await done;

    expect(location.pathname).toBe('/work');
    expect(choose).toHaveBeenLastCalledWith(expect.objectContaining({ to: expect.objectContaining({ slug: null }), direction: 'back' }));
    expect(history.state).toEqual({ app: true });
  });

  test('the view is kept only on the entry the navigation is at', async () => {
    let hold = true;
    let release;

    class Slow extends Transition {
      out() { return hold ? new Promise(resolve => { release = resolve; }) : Promise.resolve(); }
    }

    start({ transitions: { default: Slow } });

    const states = [];

    core.addEventListener('NAVIGATE_END', () => states.push(history.state.pjaxMax));

    const first = core.redirect('/about');

    await tick();
    hold = false;
    history.back();
    await tick(10);
    release();
    await first;
    await vi.waitFor(() => expect(states).toHaveLength(2));

    // About came in with the browser back on Home's entry, which keeps Home.
    expect(states).toEqual([{ index: 0, view: 'home' }, { index: 0, view: 'home' }]);
  });

  test('if it throws, the page loads normally', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    start({ transitions: { default: Transition }, choose: () => { throw new Error('choose'); } });
    await core.redirect('/about');

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about`);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'choose' }));
  });

  test('an emptied map still swaps instantly', async () => {
    const { ran, Record } = recorder();
    const transitions = { default: Record, pair: Record };

    start({
      transitions,
      // As a site does for reduced motion.
      onLeave: [() => { for (const key of Object.keys(transitions)) delete transitions[key]; }],
      choose: () => 'pair'
    });
    await core.redirect('/about');

    expect(ran).toEqual([]);
    expect(views().map(view => view.dataset.routerView)).toEqual(['about']);
  });
});

describe('entry state', () => {
  test('a new entry starts with none, and back and forward bring each entry back with its own', async () => {
    start({ transitions: { default: Transition } });

    expect(core.state).toEqual({});
    expect(core.setState({ tab: 'reviews' })).toBe(true);
    expect(core.state).toEqual({ tab: 'reviews' });

    const arrived = [];

    core.addEventListener('NAVIGATE_IN', () => arrived.push(core.state));
    await core.redirect('/about');
    core.setState({ tab: 'team' });

    let done = ended();

    history.back();
    await done;

    done = ended();
    history.forward();
    await done;

    expect(arrived).toEqual([{}, { tab: 'reviews' }, { tab: 'team' }]);
  });

  test('a reload brings the entry back with its state', () => {
    // An entry from an earlier session, loaded again.
    history.replaceState({ pjaxMax: { index: 3, view: 'work', state: { tab: 'reviews' } } }, '', '/work');
    mount(PAGES['/work']);
    core = new Core();

    expect(core.state).toEqual({ tab: 'reviews' });
    expect(history.state.pjaxMax).toEqual({ index: 3, view: 'work', state: { tab: 'reviews' } });
  });

  test('rewriting the entry, for its view and its anchor, keeps the state', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    start({ manualScrollRestoration: true, cleanAnchors: true });
    // During the out half, on the entry the navigation is going to.
    core.addEventListener('NAVIGATE_OUT', () => core.setState({ tab: 'team' }), { once: true });
    await core.redirect('/about#team');

    expect(location.href).toBe(`${ORIGIN}/about`);
    expect(history.state.pjaxMax).toEqual({ index: 1, anchor: '#team', view: 'about', state: { tab: 'team' } });
    expect(core.state).toEqual({ tab: 'team' });
  });

  test('is read and kept only on the entry the navigation is at', async () => {
    let hold = true;
    let release;

    class Slow extends Transition {
      out() { return hold ? new Promise(resolve => { release = resolve; }) : Promise.resolve(); }
    }

    start({ transitions: { default: Slow } });
    core.setState({ tab: 'reviews' });

    const arrived = [];

    core.addEventListener('NAVIGATE_IN', e => {
      const { pathname } = e.detail.location;

      arrived.push([pathname, core.state, core.setState({ seen: pathname })]);
    });

    const first = core.redirect('/about');

    await tick();
    hold = false;
    history.back();
    await tick(10);
    release();
    await first;
    await vi.waitFor(() => expect(arrived).toHaveLength(2));

    // About came in with the browser back on Home's entry: it read nothing there, and kept nothing.
    expect(arrived).toEqual([['/about', {}, false], ['/', { tab: 'reviews' }, true]]);
    expect(history.state.pjaxMax.state).toEqual({ tab: 'reviews', seen: '/' });
  });

  test('the entry the browser adds for an in-page anchor starts with none', async () => {
    start({}, '/about');
    core.setState({ tab: 'reviews' });

    // What browsers do for an in-page anchor: a new entry with no state, then popstate and hashchange.
    history.pushState(null, '', '/about#team');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await tick();

    expect(core.state).toEqual({});
    expect(core.setState({ tab: 'team' })).toBe(true);
    expect(core.state).toEqual({ tab: 'team' });
  });

  test('an entry whose state another script replaced has none, and keeps none', () => {
    start();
    core.setState({ tab: 'reviews' });
    history.replaceState({}, '');

    expect(core.state).toEqual({});
    expect(core.setState({ tab: 'team' })).toBe(false);
    expect(history.state).toEqual({});
  });

  test('merges, and writes the entry only when a value changes', () => {
    start();

    const write = vi.spyOn(history, 'replaceState');

    core.setState({ tab: 'reviews' });
    core.setState({ tab: 'reviews' });
    core.setState({ open: true });

    expect(write).toHaveBeenCalledTimes(2);
    expect(core.state).toEqual({ tab: 'reviews', open: true });
  });

  test('is a copy', () => {
    start();
    core.setState({ tab: 'reviews' });
    core.state.tab = 'team';

    expect(core.state).toEqual({ tab: 'reviews' });
  });
});

describe('links the browser keeps', () => {
  test.each([
    ['a modifier click', '<a id="x" href="/about">x</a>', { metaKey: true }],
    ['target=_blank', '<a id="x" href="/about" target="_blank">x</a>'],
    ['download', '<a id="x" href="/about" download>x</a>'],
    ['a file, by its extension', '<a id="x" href="/files/report.pdf">x</a>'],
    ['a disabled region', '<div data-router-disabled><a id="x" href="/about">x</a></div>'],
    ['another origin', '<a id="x" href="https://example.com/about">x</a>'],
    ['an in-page anchor', '<a id="x" href="#team">x</a>'],
    ['mailto:', '<a id="x" href="mailto:hi@example.com">x</a>']
  ])('%s', async (_, link, init = {}) => {
    start({}, '/about');
    document.querySelector('nav').insertAdjacentHTML('beforeend', link);
    document.querySelector('#x').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));
    await tick();

    expect(lastClickPrevented).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('links added after load are routed without attach()', async () => {
    start();
    document.querySelector('nav').insertAdjacentHTML('beforeend', '<a id="late" href="/work">late</a>');
    const done = ended();

    click('#late');
    await done;

    expect(location.pathname).toBe('/work');
  });

  test('data-router-disabled is read at click time, so it opts a link out and back in', async () => {
    start();
    const link = document.querySelector('#about');

    link.setAttribute('data-router-disabled', '');
    click('#about');
    await tick();
    expect(lastClickPrevented).toBe(false);

    link.removeAttribute('data-router-disabled');
    const done = ended();

    click('#about');
    await done;
    expect(location.pathname).toBe('/about');
  });

  test('destroy() hands every link back to the browser', async () => {
    start();
    core.destroy();
    click('#about');
    await tick();

    expect(lastClickPrevented).toBe(false);
    expect(document.querySelector('[data-pjax-mask]')).toBeNull();
    expect(document.querySelector('[data-pjax-announcer]')).toBeNull();
  });
});

describe('accessibility', () => {
  const PAGES_WITH_LINKS = {
    ...PAGES,
    '/': html('home', 'Home', '<a id="inside" href="/about">About, from the view</a>'),
    '/about': html('about', 'About', '<a id="kept" href="/">Home, from the view</a>')
  };

  const announcer = () => document.querySelector('[data-pjax-announcer]');

  test('a live region reads each new page\'s title, and nothing for the first', async () => {
    start();

    expect(announcer().getAttribute('aria-live')).toBe('assertive');
    expect(announcer().getAttribute('aria-atomic')).toBe('true');
    expect(announcer().textContent).toBe('');

    let heard;

    core.addEventListener('NAVIGATE_IN', () => { heard = announcer().textContent; });
    await core.redirect('/about');

    expect(heard).toBe('About');

    await core.redirect('/work');

    expect(announcer().textContent).toBe('Work');
  });

  test('focus left in the outgoing view moves to the start of the document once the in half has finished', async () => {
    serve(PAGES_WITH_LINKS);

    let during;

    class Keep extends Transition {
      async in({ from }) {
        during = document.activeElement;
        from.remove();
      }
    }

    start({ transitions: { default: Keep } }, '/', PAGES_WITH_LINKS['/']);

    const link = document.querySelector('#inside');
    let entered;

    core.addEventListener('NAVIGATE_END', () => { entered = document.activeElement; });
    link.focus();
    await core.redirect('/about');

    expect(during).toBe(link);
    expect(entered).toBe(document.body);
    expect(document.body.hasAttribute('tabindex')).toBe(false);
  });

  test('focus a transition hands to the new view stays there, as a kept element\'s link does', async () => {
    serve(PAGES_WITH_LINKS);

    class HandOver extends Transition {
      async in({ from, to }) {
        if (from.contains(document.activeElement)) to.querySelector('a').focus();
        from.remove();
      }
    }

    start({ transitions: { default: HandOver } }, '/', PAGES_WITH_LINKS['/']);
    document.querySelector('#inside').focus();
    await core.redirect('/about');

    expect(document.activeElement.id).toBe('kept');
  });

  test('focus nowhere moves to the start of the document too', async () => {
    start();

    const focus = vi.spyOn(document.body, 'focus');

    await core.redirect('/about');

    expect(focus).toHaveBeenCalledOnce();
  });

  test('focus outside the wrapper stays, so a field that navigates as you type keeps it', async () => {
    start();

    const link = document.querySelector('#about');
    const done = ended();

    link.focus();
    link.click();
    await done;

    expect(document.activeElement).toBe(link);
  });

  test('a tabindex the site gave the body is kept', async () => {
    start();
    document.body.setAttribute('tabindex', '-1');
    await core.redirect('/about');

    expect(document.body.getAttribute('tabindex')).toBe('-1');
  });

  test('onEnter can move focus on, as it runs after', async () => {
    const heading = view => Object.assign(view.querySelector('h2'), { tabIndex: -1 });

    start({ onEnter: [({ to }) => heading(to.view).focus()] });
    await core.redirect('/about');

    expect(document.activeElement.id).toBe('team');
  });
});

describe('falling back to a normal page load', () => {
  test.each([
    ['an error status', () => htmlResponse('gone', { status: 500 })],
    ['a non-HTML response', () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })],
    ['a page without a view', () => htmlResponse('<p>plain page</p>')]
  ])('%s', async (_, route) => {
    serve({ ...PAGES, '/about': route });
    start();
    await core.redirect('/about');

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about`);
    // The browser has the page now, and the navigation isn't over until it takes it.
    expect(core.transitioning).toBe(true);
    expect(document.querySelector('[data-pjax-mask]').style.pointerEvents).toBe('auto');
  });

  test('a network error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    serve({ ...PAGES, '/about': () => Promise.reject(new TypeError('offline')) });
    start();
    await core.redirect('/about');

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about`);
    expect(error).toHaveBeenCalled();
  });

  test('a cancelled animation, whose promise rejects with an AbortError', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let animation;

    class Fade extends Transition {
      out({ from }) {
        animation = from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1000 });

        return animation.finished;
      }
    }

    start({ transitions: { default: Fade } });
    const navigation = core.redirect('/about');

    await tick();
    animation.cancel();
    await navigation;

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about`);
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
  });

  test.each(['/about#team', '/about#'])('a #fragment URL is reloaded, as assign() would only jump within the page: %s', async path => {
    serve({ ...PAGES, '/about': () => htmlResponse('gone', { status: 500 }) });
    start();
    await core.redirect(path);

    expect(location.href).toBe(`${ORIGIN}${path}`);
    expect(reload).toHaveBeenCalledOnce();
    expect(assign).not.toHaveBeenCalled();
  });

  test('back to a #fragment URL is reloaded too', async () => {
    // Two entries from an earlier session, then a reload of the second.
    history.replaceState({ pjaxMax: { index: 0 } }, '', '/about#team');
    history.pushState({ pjaxMax: { index: 1 } }, '', '/work');
    mount(PAGES['/work']);
    serve({ ...PAGES, '/about': () => htmlResponse('gone', { status: 500 }) });
    core = new Core();

    history.back();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());

    expect(location.href).toBe(`${ORIGIN}/about#team`);
    expect(assign).not.toHaveBeenCalled();
  });

  test('a #fragment URL the address bar is not on yet is assigned', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // The first renderer never loads, so the navigation fails before it pushes history.
    start({ renderers: { home: () => Promise.reject(new Error('chunk failed')) } });
    await core.redirect('/about#team');

    expect(location.pathname).toBe('/');
    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about#team`);
    expect(reload).not.toHaveBeenCalled();
  });

  test('not after destroy(): the fetch it aborts', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.stubGlobal('fetch', (url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));

    start();
    const navigation = core.redirect('/about');

    await tick();
    core.destroy();
    await navigation;

    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  test('not after destroy(): a transition that fails later', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail;

    class Slow extends Transition {
      out() { return new Promise((resolve, reject) => { fail = reject; }); }
    }

    start({ transitions: { default: Slow } });
    const navigation = core.redirect('/about');

    await tick();
    core.destroy();
    fail(new TypeError('torn down'));
    await navigation;

    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  test('another origin', async () => {
    start();
    await core.redirect('https://example.com/elsewhere');

    expect(assign).toHaveBeenCalledWith('https://example.com/elsewhere');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('a page without router markup leaves links alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    start({}, '/', '<!doctype html><html><body><a id="about" href="/about">x</a></body></html>');
    click('#about');
    await tick();

    expect(lastClickPrevented).toBe(false);
  });
});

// location.assign() and reload() are spies here, so the document outlives
// every fallback: what a browser does with a 204, a download, or a
// beforeunload prompt the visitor cancels.
describe('a fallback the browser starts and then drops', () => {
  const GRACE = 1000;
  const mask = () => document.querySelector('[data-pjax-mask]');
  const slugs = () => views().map(view => view.dataset.routerView);
  const dropped = () => new Response(null, { status: 204 });
  const wait = (ms = GRACE) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('the page that was left comes back: unblocked, on its URL, with its view in', async () => {
    class Fade extends Transition {
      async out({ from }) {
        from.style.opacity = '0';
      }

      async in({ from }) {
        from.remove();
      }
    }

    serve({ ...PAGES, '/about': dropped });
    start({ transitions: { default: Fade } });
    await core.redirect('/about');

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/about`);
    expect(mask().style.pointerEvents).toBe('auto');

    await wait();

    expect(mask().style.pointerEvents).toBe('none');
    expect(location.pathname).toBe('/');
    expect(core.location.pathname).toBe('/');
    expect(views().map(view => [view.dataset.routerView, view.style.opacity])).toEqual([['home', '']]);
    expect(core.transitioning).toBe(false);
  });

  test('the entry starts its state over as it is given back the page that was left', async () => {
    serve({ ...PAGES, '/about': dropped });
    start();
    core.setState({ tab: 'reviews' });
    // Kept on the failed navigation's entry, during its out half.
    core.addEventListener('NAVIGATE_OUT', () => core.setState({ tab: 'team' }), { once: true });
    await core.redirect('/about');
    await wait();

    expect(location.pathname).toBe('/');
    expect(history.state.pjaxMax).toEqual({ index: 1, view: 'home' });
    expect(core.state).toEqual({});
  });

  test('the browser gets a second first, and the navigation is still running for it', async () => {
    serve({ ...PAGES, '/about': dropped });
    start();
    await core.redirect('/about');
    await wait(GRACE - 1);

    expect(location.pathname).toBe('/about');
    expect(mask().style.pointerEvents).toBe('auto');
    expect(core.transitioning).toBe(true);

    await wait(1);

    expect(location.pathname).toBe('/');
    expect(core.transitioning).toBe(false);
  });

  test('the URL is put back in place: history is never traversed, which would cancel a load that is only slow', async () => {
    const back = vi.spyOn(history, 'back');
    const go = vi.spyOn(history, 'go');

    serve({ ...PAGES, '/about': dropped });
    start();
    await core.redirect('/about');

    const { length, state } = history;

    await wait();

    expect(location.pathname).toBe('/');
    expect(history.length).toBe(length);
    // The same entry, which now shows Home.
    expect(history.state).toEqual({ pjaxMax: { ...state.pjaxMax, view: 'home' } });
    expect(back).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  test('the transition that played out plays in, on the same instance, once out has finished', async () => {
    const calls = [];
    let finishOut;

    class Cover extends Transition {
      out() {
        calls.push('out');
        this.cover = 'up';

        return new Promise(resolve => { finishOut = resolve; });
      }

      async in({ from, to }) {
        calls.push(`in, cover ${this.cover}, onto ${to.dataset.routerView}`);
        from.remove();
      }
    }

    class Other extends Transition {
      async out() {
        calls.push('other out');
      }

      async in({ from }) {
        calls.push('other in');
        from.remove();
      }
    }

    serve({ ...PAGES, '/work': dropped });
    // The link's data-transition="wipe" picked Cover. Coming back to the
    // home view would pick Other, if it were looked up again.
    start({ transitions: { wipe: Cover, default: Other } });
    click('#work');
    await wait(GRACE + 500);

    // Still out: the undo waits for the half rather than run in over it.
    expect(calls).toEqual(['out']);
    expect(core.transitioning).toBe(true);

    finishOut();
    await wait(0);

    expect(calls).toEqual(['out', 'in, cover up, onto home']);
    expect(slugs()).toEqual(['home']);
    expect(mask().style.pointerEvents).toBe('none');
    expect(location.pathname).toBe('/');
  });

  test('that instance plays in whatever a new lookup would pick, as only it can undo its out', async () => {
    const calls = [];

    class Cover extends Transition {
      async out() {
        this.cover = 'up';
      }

      async in({ from, to }) {
        calls.push(`in, cover ${this.cover}, onto ${to.dataset.routerView}`);
        from.remove();
      }
    }

    class Other extends Transition {
      async in({ from }) {
        calls.push('other in');
        from.remove();
      }
    }

    const entered = [];

    serve({ ...PAGES, '/about': dropped });
    start({ transitions: { home: Cover, landing: Other }, pageEntrance: { default: ({ transition }) => entered.push(transition) } });
    await core.redirect('/about');

    // The page that was left has to be fetched again, and has a new slug by now.
    core.cache.clear();
    serve({ ...PAGES, '/': html('landing', 'Landing') });
    await wait();

    expect(calls).toEqual(['in, cover up, onto landing']);
    expect(slugs()).toEqual(['landing']);

    // Its entrance follows the instance that brought it back.
    expect(entered).toHaveLength(2);
    expect(entered[1]).toBeInstanceOf(Cover);
    expect(entered[1].cover).toBe('up');
  });

  test('an out that waits on next gets the page that comes back', async () => {
    let got;

    class Wait extends Transition {
      async out({ next }) {
        got = await next;
      }

      async in({ from }) {
        from.remove();
      }
    }

    serve({ ...PAGES, '/about': () => new Response('PK', { headers: { 'content-type': 'application/zip' } }) });
    start({ transitions: { default: Wait } });
    await core.redirect('/about');

    expect(got).toBeUndefined();

    await wait();

    expect(got.slug).toBe('home');
    expect(slugs()).toEqual(['home']);
    expect(mask().style.pointerEvents).toBe('none');
  });

  test('it is a navigation for events, hooks and the entrance, and the view that was left is not left again', async () => {
    const seen = [];
    const note = name => e => seen.push(`${name} ${(e.detail ?? e).location.pathname}`);

    class Home extends Renderer {
      onEnter() { seen.push('renderer onEnter'); }
      onEnterCompleted() { seen.push('renderer onEnterCompleted'); }
      onLeave() { seen.push('renderer onLeave'); }
      onLeaveCompleted() { seen.push('renderer onLeaveCompleted'); }
    }

    serve({ ...PAGES, '/about': dropped });
    start({
      renderers: { home: Home },
      onLeave: [note('onLeave')],
      onEnter: [note('onEnter')],
      pageEntrance: { default: ({ location }) => seen.push(`entrance ${location.pathname}`) }
    });

    for (const type of ['NAVIGATE_OUT', 'NAVIGATE_IN', 'NAVIGATE_END']) core.addEventListener(type, note(type));

    await wait(0);
    seen.length = 0;

    await core.redirect('/about');
    await wait();

    expect(seen).toEqual([
      'onLeave /about', 'NAVIGATE_OUT /about', 'renderer onLeave', 'renderer onLeaveCompleted',
      'onLeave /', 'NAVIGATE_OUT /', 'NAVIGATE_IN /', 'onEnter /', 'renderer onEnter', 'renderer onEnterCompleted', 'entrance /', 'NAVIGATE_END /'
    ]);
  });

  test('a navigation that failed before its out half leaves once, when it is undone', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = [];
    let fail = true;

    class Home extends Renderer {
      onLeave() { calls.push('renderer onLeave'); }
    }

    class Fade extends Transition {
      async out() {
        calls.push('out');
      }

      async in({ from }) {
        calls.push('in');
        from.remove();
      }
    }

    start({
      renderers: { home: Home },
      transitions: { default: Fade },
      onLeave: [() => {
        if (!fail) return;

        fail = false;
        throw new Error('onLeave failed');
      }]
    });
    await core.redirect('/about');

    expect(calls).toEqual([]);

    await wait();

    expect(calls).toEqual(['renderer onLeave', 'out', 'in']);
    expect(slugs()).toEqual(['home']);
    expect(location.pathname).toBe('/');
  });

  test('a view the failed navigation had already added goes with it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail = true;

    class Once extends Transition {
      async in({ from }) {
        if (fail) {
          fail = false;
          throw new Error('in failed');
        }

        from.remove();
      }
    }

    start({ transitions: { default: Once } });
    await core.redirect('/about');

    expect(slugs()).toEqual(['home', 'about']);

    await wait();

    expect(slugs()).toEqual(['home']);
    expect(document.title).toBe('Home');
    expect(core.namespace).toBe('home');
    expect(location.pathname).toBe('/');
  });

  test('nothing else starts while the browser has the page', async () => {
    serve({ ...PAGES, '/work': dropped });
    start();
    await core.redirect('/about');
    await core.redirect('/work');

    // Ignored, like any navigation asked for while one is running.
    await core.redirect('/');

    expect(location.pathname).toBe('/work');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['one step, to the page that was left', -1, '/about', 'about'],
    ['two steps, past it', -2, '/', 'home']
  ])('a back press made meanwhile keeps its URL, and is followed once the page is back: %s', async (_, delta, path, slug) => {
    serve({ ...PAGES, '/work': dropped });
    start();
    await core.redirect('/about');
    await core.redirect('/work');

    history.go(delta);
    await wait();

    expect(location.pathname).toBe(path);
    expect(core.location.pathname).toBe(path);
    expect(slugs()).toEqual([slug]);
    expect(core.transitioning).toBe(false);
    expect(mask().style.pointerEvents).toBe('none');
  });

  test('back to a URL the browser then drops: the page that was left takes that entry', async () => {
    start();
    await core.redirect('/about');

    // Home is no longer in the cache, nor a page on the server.
    core.cache.delete(`${ORIGIN}/`);
    serve({ ...PAGES, '/': dropped });
    history.back();
    await wait(0);

    expect(assign).toHaveBeenCalledWith(`${ORIGIN}/`);

    await wait();

    expect(location.pathname).toBe('/about');
    expect(history.state.pjaxMax.index).toBe(0);
    expect(slugs()).toEqual(['about']);
    expect(mask().style.pointerEvents).toBe('none');
  });

  test('the instance that played out plays in with the direction out had', async () => {
    const seen = [];

    class Log extends Transition {
      async out({ direction }) { seen.push(['out', direction]); }
      async in({ from, direction }) { seen.push(['in', direction]); from.remove(); }
    }

    start({ transitions: { default: Log } });
    await core.redirect('/about');
    seen.length = 0;

    core.cache.delete(`${ORIGIN}/`);
    serve({ ...PAGES, '/': dropped });
    history.back();
    await wait(0);
    await wait();

    expect(slugs()).toEqual(['about']);
    expect(seen).toEqual([['out', 'back'], ['in', 'back']]);
  });

  test('an undo doesn\'t ask choose again', async () => {
    const choose = vi.fn();

    serve({ ...PAGES, '/about': dropped });
    start({ transitions: { default: Transition }, choose });
    await core.redirect('/about');
    await wait();

    expect(slugs()).toEqual(['home']);
    expect(choose).toHaveBeenCalledOnce();
  });

  test('a push starts its entry over: it never has the view of the forward entry it took the place of', async () => {
    const forward = [];

    start({ transitions: { default: Transition }, choose: ({ to, direction }) => { if (direction === 'forward') forward.push(to.slug); } });
    await core.redirect('/about');

    let done = ended();

    history.back();
    await wait(0);
    await done;

    // Entry 1 was About's. A link to a page the browser then drops takes
    // its place, and the visitor goes back before the page that was left is.
    serve({ ...PAGES, '/work': dropped });
    await core.redirect('/work');
    history.back();
    await wait(0);
    await wait();
    await vi.waitFor(() => expect(core.transitioning).toBe(false));

    serve();
    done = ended();
    history.forward();
    await wait(0);
    await done;

    expect(location.pathname).toBe('/work');
    expect(forward).toEqual([null]);
  });

  test('a #fragment URL that was reloaded, not assigned', async () => {
    serve({ ...PAGES, '/about': dropped });
    start();
    await core.redirect('/about#team');

    expect(reload).toHaveBeenCalledOnce();

    await wait();

    expect(location.href).toBe(`${ORIGIN}/`);
    expect(slugs()).toEqual(['home']);
    expect(mask().style.pointerEvents).toBe('none');
  });

  test('manual scroll: the page comes back where it was left', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    serve({ ...PAGES, '/about': dropped });
    start({ manualScrollRestoration: true });

    Object.defineProperty(window, 'scrollY', { value: 420, configurable: true });
    await core.redirect('/about');
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    await wait();

    expect(scrollTo).toHaveBeenLastCalledWith(0, 420);
    delete window.scrollY;
  });

  test('the next navigation starts from the page that came back', async () => {
    serve({ ...PAGES, '/work': dropped });
    start();
    await core.redirect('/work');
    await wait();
    await core.redirect('/about');

    expect(location.pathname).toBe('/about');
    expect(slugs()).toEqual(['about']);
    expect(history.state.pjaxMax.index).toBe(2);
  });

  test('destroy() calls it off', async () => {
    serve({ ...PAGES, '/about': dropped });
    start();
    await core.redirect('/about');
    core.destroy();

    expect(core.transitioning).toBe(false);

    await wait(5 * GRACE);

    expect(location.pathname).toBe('/about');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('an out half that failed is not played in over: the browser is asked for the page that was left', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const calls = [];

    class Broken extends Transition {
      async out() {
        throw new Error('out failed');
      }

      async in({ from }) {
        calls.push('in');
        from.remove();
      }
    }

    start({ transitions: { default: Broken } });
    await core.redirect('/about');
    await wait();

    expect(calls).toEqual([]);
    expect(assign.mock.calls).toEqual([[`${ORIGIN}/about`], [`${ORIGIN}/`]]);
    expect(location.pathname).toBe('/');
    expect(mask().style.pointerEvents).toBe('none');
  });

  test('an undo that fails asks the browser for the page it left, once, and unblocks this one', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    class Broken extends Transition {
      async in() {
        throw new Error('in failed');
      }
    }

    serve({ ...PAGES, '/about': dropped });
    start({ transitions: { default: Broken } });
    await core.redirect('/about');
    await wait();

    expect(assign.mock.calls).toEqual([[`${ORIGIN}/about`], [`${ORIGIN}/`]]);
    expect(mask().style.pointerEvents).toBe('none');
    expect(core.transitioning).toBe(false);
    expect(error).toHaveBeenCalledOnce();

    await wait(5 * GRACE);

    expect(assign).toHaveBeenCalledTimes(2);
  });
});

describe('cache, prefetch and precache', () => {
  test('revisits come from the cache', async () => {
    start();
    await core.redirect('/about');
    await core.redirect('/');
    await core.redirect('/about');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect([...core.cache.keys()]).toEqual([`${ORIGIN}/`, `${ORIGIN}/about`]);
  });

  test('a site can delete entries to bound the cache further, even past the page on screen', async () => {
    const bound = limit => core.addEventListener('NAVIGATE_END', () => {
      for (const url of core.cache.keys()) {
        if (core.cache.size <= limit) break;
        core.cache.delete(url);
      }
    });

    start();
    bound(1);
    await core.redirect('/about');
    await core.redirect('/work');

    expect([...core.cache.keys()]).toEqual([`${ORIGIN}/work`]);

    bound(0);
    await core.redirect('/about');

    expect(core.cache.size).toBe(0);

    const done = ended();

    history.back();
    await done;

    expect(location.pathname).toBe('/work');
    expect(views().map(v => v.dataset.routerView)).toEqual(['work']);
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/about', '/work', '/about', '/work']);
  });

  test('the first page is cached as it was when the router started', () => {
    start();
    views()[0].append(document.createElement('hr'));

    expect(core.cache.get(`${ORIGIN}/`).view.querySelector('hr')).toBeNull();
  });

  test('pages are fetched same-origin, with no headers of their own', async () => {
    start();
    await core.redirect('/about');

    expect(fetchMock).toHaveBeenCalledWith(`${ORIGIN}/about`, expect.objectContaining({ mode: 'same-origin' }));
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('headers');
  });

  test('cache keys ignore the fragment', async () => {
    start();
    await core.redirect('/about#team');
    await core.redirect('/');
    await core.redirect('/about');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('a prefetched page is parsed once the page is idle, or at once for a navigation waiting on it', async () => {
    const idles = [];

    window.requestIdleCallback = fn => idles.push(fn);
    try {
      start();
      core.prefetch('/about');
      await tick();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(core.cache.has(`${ORIGIN}/about`)).toBe(false);

      idles.splice(0).forEach(fn => fn());
      await tick();

      expect(core.cache.has(`${ORIGIN}/about`)).toBe(true);

      core.prefetch('/work');
      await core.redirect('/work');

      expect(location.pathname).toBe('/work');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      delete window.requestIdleCallback;
    }
  });

  test('navigating during a prefetch reuses the request', async () => {
    start();
    core.prefetch(['/about']);
    await core.redirect('/about');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('prefetch() takes one URL or element as well as a list', async () => {
    start();
    core.prefetch('/about');
    core.prefetch(document.querySelector('#work'));
    core.prefetch(null);
    await tick();

    expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual(['/about', '/work']);
  });

  test('hover and focus prefetch through one delegated listener', async () => {
    start();
    document.querySelector('nav').insertAdjacentHTML('beforeend', '<a id="hover" href="/work" data-prefetch="hover"><span>w</span></a>');
    document.querySelector('#hover span').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    document.querySelector('#hover').dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await tick(5);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(core.cache.has(`${ORIGIN}/work`)).toBe(true);
    // An intent: at the browser's priority.
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('priority');
  });

  test('critical links prefetch once the page is idle', async () => {
    const source = PAGES['/'].replace('id="about"', 'id="about" data-prefetch="critical"');

    start({}, '/', source);
    expect(fetchMock).not.toHaveBeenCalled();
    await tick(10);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('a prefetch nobody reached for asks at low priority; a navigation at the default', async () => {
    start();
    core.prefetch('/about');
    await tick();
    await core.redirect('/work');

    const init = path => fetchMock.mock.calls.find(call => call[0] === `${ORIGIN}${path}`)[1];
    expect(init('/about')).toEqual(expect.objectContaining({ priority: 'low' }));
    expect(init('/work')).not.toHaveProperty('priority');
  });

  test('precache seeds the cache without a request', async () => {
    start();

    expect(core.precache('/about', PAGES['/about'])).toBe(true);
    expect(core.precache('/about', PAGES['/about'])).toBe(false);
    expect(core.precache('https://example.com/x', PAGES['/about'])).toBe(false);
    expect(core.precache('/plain', '<p>no view</p>')).toBe(false);
    expect(core.precache(42, 'x')).toBe(false);

    await core.redirect('/about');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('precache() wins over a prefetch still in flight', async () => {
    let land;

    serve({ ...PAGES, '/about': () => new Promise(resolve => { land = resolve; }) });
    start();
    core.prefetch('/about');

    expect(core.precache('/about', html('about', 'Posted'))).toBe(true);

    land(htmlResponse(PAGES['/about']));
    await tick();

    expect(core.cache.get(`${ORIGIN}/about`).page.title).toBe('Posted');

    await core.redirect('/about');

    expect(document.title).toBe('Posted');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  test.each([
    ['a prefetch it joined', true],
    ['its own fetch', false]
  ])('a navigation waiting on %s shows a page precached meanwhile', async (_, prefetched) => {
    let land;

    serve({ ...PAGES, '/about': () => new Promise(resolve => { land = resolve; }) });
    start();

    if (prefetched) core.prefetch('/about');

    const navigation = core.redirect('/about');

    await tick();
    core.precache('/about', html('about', 'Posted'));
    land(htmlResponse(PAGES['/about']));
    await navigation;

    expect(document.title).toBe('Posted');
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  test('a redirected fetch leaves the page cached at its final URL', async () => {
    serve({
      ...PAGES,
      '/old': () => {
        const response = htmlResponse(PAGES['/about']);

        Object.defineProperty(response, 'url', { value: `${ORIGIN}/about` });
        return response;
      }
    });

    start();
    core.precache('/about', html('about', 'Posted'));
    core.prefetch('/old');
    await tick(5);

    expect(core.cache.get(`${ORIGIN}/about`).page.title).toBe('Posted');
    expect(core.cache.get(`${ORIGIN}/old`).page.title).toBe('About');
  });

  test('follows server redirects', async () => {
    serve({
      ...PAGES,
      '/old': () => {
        const response = htmlResponse(PAGES['/about']);

        Object.defineProperty(response, 'url', { value: `${ORIGIN}/about/` });
        return response;
      }
    });

    start();
    await core.redirect('/old#team');

    expect(location.href).toBe(`${ORIGIN}/about/#team`);
    expect(core.location.pathname).toBe('/about/');
    expect(core.cache.get(`${ORIGIN}/old`).url).toBe(`${ORIGIN}/about/`);
  });

  test('a server redirect that lands after a back press leaves the entry the browser went to as it was', async () => {
    let hold = true;
    let release;

    class Slow extends Transition {
      out() { return hold ? new Promise(resolve => { release = resolve; }) : Promise.resolve(); }
    }

    serve({
      ...PAGES,
      '/old': () => {
        const response = htmlResponse(PAGES['/about']);

        Object.defineProperty(response, 'url', { value: `${ORIGIN}/about` });
        return response;
      }
    });

    start({ transitions: { default: Slow } });

    const ends = [];

    core.addEventListener('NAVIGATE_END', e => ends.push(e.detail.location.pathname));

    const first = core.redirect('/old');

    await tick();
    hold = false;
    history.back();
    await tick(10);
    release();
    await first;
    await vi.waitFor(() => expect(ends).toEqual(['/about', '/']));

    expect(location.pathname).toBe('/');
    expect(views().map(v => v.dataset.routerView)).toEqual(['home']);
  });
});

describe('cache bound and prefetch limits', () => {
  const MORE = { ...PAGES, '/a': html('a', 'A'), '/b': html('b', 'B'), '/c': html('c', 'C'), '/d': html('d', 'D') };
  const paths = () => [...core.cache.keys()].map(url => new URL(url).pathname);
  const fetched = () => fetchMock.mock.calls.map(([url]) => new URL(url).pathname);

  // Requests that never land, and reject when aborted, as fetch does.
  const hang = () => {
    fetchMock = vi.fn((url, { signal } = {}) => new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetchMock);
  };
  const aborted = path => fetchMock.mock.calls.find(([url]) => new URL(url).pathname === path)[1].signal.aborted;

  test('holds the pages used last, up to cache.size', async () => {
    serve(MORE);
    start({ cache: { size: 2 } });
    await core.redirect('/a');
    await core.redirect('/b');
    await core.redirect('/c');

    expect(paths()).toEqual(['/b', '/c']);

    await core.redirect('/b');
    await core.redirect('/d');

    expect(paths()).toEqual(['/b', '/d']);
  });

  test('keeps the page on screen however small the cache', async () => {
    serve(MORE);
    start({ cache: { size: 0 } });

    core.prefetch('/a');
    await tick();

    expect(paths()).toEqual(['/']);

    await core.redirect('/b');

    expect(document.title).toBe('B');
    expect(paths()).toEqual(['/b']);
  });

  test('a page cached at two URLs goes with both', async () => {
    serve({
      ...MORE,
      '/old': () => {
        const response = htmlResponse(MORE['/a']);

        Object.defineProperty(response, 'url', { value: `${ORIGIN}/a` });
        return response;
      }
    });
    start({ cache: { size: 2 } });
    core.prefetch('/old');
    await tick(5);

    expect(paths()).toEqual(['/', '/a', '/old']);

    core.prefetch('/b');
    await tick(5);

    expect(paths()).toEqual(['/', '/b']);
  });

  test('precached pages stay', async () => {
    serve(MORE);
    start({ cache: { size: 1, ttl: 0 } });
    core.precache('/a', html('a', 'Posted'));
    await core.redirect('/b');
    await core.redirect('/c');

    expect(paths()).toEqual(['/a', '/c']);
  });

  test('a prefetched page nobody visits expires after cache.ttl', async () => {
    serve(MORE);
    start({ cache: { ttl: 30 } });
    core.prefetch(['/a', '/b']);
    await tick();
    await core.redirect('/b');
    await core.redirect('/');
    await tick(40);

    expect(core.cache.has(`${ORIGIN}/a`)).toBe(false);
    expect(paths()).toEqual(['/b', '/']);

    await core.redirect('/a');

    expect(fetched()).toEqual(['/a', '/b', '/a']);
  });

  test('intent prefetches run at most prefetch.concurrency at a time, the oldest aborted', async () => {
    hang();
    start({ prefetch: { concurrency: 2 } });
    core.prefetch('/a', { intent: true });
    core.prefetch('/b', { intent: true });

    expect(aborted('/a')).toBe(false);

    core.prefetch('/c', { intent: true });

    expect(aborted('/a')).toBe(true);
    expect(aborted('/b')).toBe(false);
    expect(aborted('/c')).toBe(false);
  });

  test('other prefetches have no limit', () => {
    hang();
    start();
    core.prefetch(['/a', '/b', '/c', '/d']);

    expect(['/a', '/b', '/c', '/d'].map(aborted)).toEqual([false, false, false, false]);
  });

  test('a prefetch a navigation is waiting on is never aborted', async () => {
    let land;

    serve({ ...MORE, '/a': () => new Promise(resolve => { land = resolve; }) });
    start({ prefetch: { concurrency: 1 } });
    core.prefetch('/a', { intent: true });

    const navigation = core.redirect('/a');

    await tick();
    hang();
    core.prefetch('/b', { intent: true });
    core.prefetch('/c', { intent: true });

    expect(aborted('/b')).toBe(true);

    land(htmlResponse(MORE['/a']));
    await navigation;

    expect(document.title).toBe('A');
  });

  test('hover prefetch is an intent prefetch', () => {
    hang();
    start({ prefetch: { concurrency: 1 } });
    document.querySelector('nav').insertAdjacentHTML(
      'beforeend',
      '<a id="ha" href="/a" data-prefetch="hover">a</a><a id="hb" href="/b" data-prefetch="hover">b</a>'
    );
    document.querySelector('#ha').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    document.querySelector('#hb').dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));

    expect(aborted('/a')).toBe(true);
    expect(aborted('/b')).toBe(false);
  });

  test('destroy() aborts prefetches in flight', () => {
    hang();
    start();
    core.prefetch('/a');
    core.prefetch('/b', { intent: true });
    core.destroy();

    expect(aborted('/a')).toBe(true);
    expect(aborted('/b')).toBe(true);
  });
});

describe('scroll restoration', () => {
  test('manual: top on push, the anchor when there is one, the saved spot on back', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const intoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});

    start({ manualScrollRestoration: true });
    expect(history.scrollRestoration).toBe('manual');

    await core.redirect('/work');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);

    Object.defineProperty(window, 'scrollY', { value: 420, configurable: true });
    await core.redirect('/about#team');
    expect(intoView.mock.contexts.at(-1).id).toBe('team');

    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    const done = ended();

    history.back();
    await done;

    expect(location.pathname).toBe('/work');
    expect(scrollTo).toHaveBeenLastCalledWith(0, 420);
    delete window.scrollY;
  });

  test('manual: scrolls again once the outgoing view leaves the flow', async () => {
    const calls = [];
    let outgoing;

    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function () {
      calls.push({ id: this.id, outgoingInFlow: outgoing.isConnected });
    });

    // A sequential transition: the old view stays in the flow until `in` removes it.
    class Sequential extends Transition {
      async out({ from }) { outgoing = from; }
      async in({ from }) { await tick(); from.remove(); await tick(); }
    }

    start({ manualScrollRestoration: true, transitions: { default: Sequential } });
    await core.redirect('/about#team');

    expect(calls).toEqual([
      { id: 'team', outgoingInFlow: true },
      { id: 'team', outgoingInFlow: false }
    ]);
  });

  test('destroy() hands scroll restoration back to the browser', () => {
    start({ manualScrollRestoration: true });
    core.destroy();

    expect(history.scrollRestoration).toBe('auto');
  });
});

describe('clean anchors', () => {
  const options = { manualScrollRestoration: true, cleanAnchors: true };

  // The address bar as each half starts.
  let seen;

  class Record extends Transition {
    async out() { seen.push(['out', location.href]); }
    async in({ from }) { seen.push(['in', location.href]); from.remove(); }
  }

  beforeEach(() => {
    seen = [];
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  test('the address drops the anchor once the view is at it; the entry, the events and core.location keep it', async () => {
    let scrolled;
    let entered;

    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function () {
      scrolled ??= [this.id, location.href];
    });
    start({ ...options, transitions: { default: Record } });
    core.addEventListener('NAVIGATE_IN', () => { entered = location.href; }, { once: true });

    const done = ended();

    await core.redirect('/about#team');

    expect(scrolled).toEqual(['team', `${ORIGIN}/about#team`]);
    expect(entered).toBe(`${ORIGIN}/about`);
    expect(seen).toEqual([['out', `${ORIGIN}/about#team`], ['in', `${ORIGIN}/about`]]);
    expect(location.href).toBe(`${ORIGIN}/about`);
    expect(history.state.pjaxMax).toEqual({ index: 1, anchor: '#team', view: 'about' });
    expect(core.location.anchor).toBe('#team');
    expect((await done).location.anchor).toBe('#team');
  });

  test('off by default: the address keeps the anchor', async () => {
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    start({ manualScrollRestoration: true });
    await core.redirect('/about#team');

    expect(location.href).toBe(`${ORIGIN}/about#team`);
    expect(history.state.pjaxMax).toEqual({ index: 1, view: 'about' });
  });

  test('back and forward have the anchor in the address until the view is in place', async () => {
    // Registered before the router's, so it sees each step's address as the browser left it.
    const stepped = [];
    const step = () => stepped.push(location.href);
    const go = async direction => {
      const done = ended();

      history[direction]();
      await done;
    };

    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    window.addEventListener('popstate', step);

    try {
      start({ ...options, transitions: { default: Record } });
      await core.redirect('/about#team');
      seen = [];

      // Left by back, the entry is as it was: the router puts the anchor
      // back from its state as forward returns to it.
      await go('back');
      await go('forward');

      // Left by a link, the entry has its anchor back already.
      await core.redirect('/work');
      await go('back');
    } finally {
      window.removeEventListener('popstate', step);
    }

    expect(stepped).toEqual([`${ORIGIN}/`, `${ORIGIN}/about`, `${ORIGIN}/about#team`]);
    expect(seen).toEqual([
      ['out', `${ORIGIN}/`], ['in', `${ORIGIN}/`],
      ['out', `${ORIGIN}/about#team`], ['in', `${ORIGIN}/about`],
      ['out', `${ORIGIN}/work`], ['in', `${ORIGIN}/work`],
      ['out', `${ORIGIN}/about#team`], ['in', `${ORIGIN}/about`]
    ]);
    expect(history.state.pjaxMax).toEqual({ index: 1, anchor: '#team', view: 'about' });
  });

  test('back after a reload, with no place kept, starts at the anchor', async () => {
    const intoView = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});

    start(options);
    await core.redirect('/about#team');
    await core.redirect('/work');

    // A reload of /work: a new router on the same history.
    core.destroy();
    mount(PAGES['/work']);
    core = new Core(options);
    intoView.mockClear();

    const done = ended();

    history.back();
    await done;

    expect(intoView.mock.contexts[0].id).toBe('team');
    expect(location.href).toBe(`${ORIGIN}/about`);
  });

  test('an anchor on the page on screen is the browser\'s, and keeps its anchor', async () => {
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    start(options);
    await core.redirect('/about#team');

    // What browsers do for an in-page anchor: a new entry with no state, then popstate and hashchange.
    history.pushState(null, '', '/about#faq');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await tick();

    expect(location.href).toBe(`${ORIGIN}/about#faq`);
    expect(core.location.anchor).toBe('#faq');

    // Back on the same page, the address stays as the entry has it.
    history.back();
    await vi.waitFor(() => expect(core.location.anchor).toBe('#team'));

    expect(location.href).toBe(`${ORIGIN}/about`);
  });

  test('a back press mid-navigation keeps its own address', async () => {
    let hold = false;
    let release;

    class Slow extends Transition {
      out() { return hold ? new Promise(resolve => { release = resolve; }) : Promise.resolve(); }
    }

    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    start({ ...options, transitions: { default: Slow } }, '/work');
    await core.redirect('/');

    hold = true;
    const first = core.redirect('/about#team');

    await tick();
    hold = false;
    history.back();
    await tick(10);
    release();
    await first;
    await vi.waitFor(() => expect(core.transitioning).toBe(false));

    expect(location.href).toBe(`${ORIGIN}/`);
    expect(history.state.pjaxMax).toEqual({ index: 1, view: 'home' });
  });

  test('a navigation that fails once the anchor is dropped reloads the URL with it', async () => {
    const reloaded = [];

    class Broken extends Transition {
      async in() { throw new Error('in failed'); }
    }

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {});
    reload.mockImplementation(() => reloaded.push(location.href));
    start({ ...options, transitions: { default: Broken } });
    await core.redirect('/about#team');

    expect(reloaded).toEqual([`${ORIGIN}/about#team`]);
  });
});

describe('head merging', () => {
  test('keyed head elements follow the page', async () => {
    const about = html('about', 'About', '', '<meta name="description" content="About us" data-pjax-head="description">');
    const home = html('home', 'Home', '', '<meta name="description" content="Home page" data-pjax-head="description">');

    serve({ ...PAGES, '/about': about });
    start({ head }, '/', home);
    await core.redirect('/about');

    expect(document.querySelector('meta[name="description"]').content).toBe('About us');
  });

  test('head: true is ignored: the merge is imported from @webflow/pjax-max/head', async () => {
    const about = html('about', 'About', '', '<meta name="description" content="About us" data-pjax-head="description">');
    const home = html('home', 'Home', '', '<meta name="description" content="Home page" data-pjax-head="description">');

    serve({ ...PAGES, '/about': about });
    start({ head: true }, '/', home);
    await core.redirect('/about');

    expect(location.pathname).toBe('/about');
    expect(document.querySelector('meta[name="description"]').content).toBe('Home page');
  });
});
