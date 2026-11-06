import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Core, Transition } from '../src/pjax-max.js';
import { webflow } from '../skills/pjax-max/recipes/webflow.js';
import { mount, serve, tick } from './helpers.js';

// The Webflow recipe against a stand-in for webflow.js as Webflow publishes
// it: a core with modules, IX2 and IX3, under an rspack runtime whose page
// bundles name their chunks by id. What's checked here is the order a
// restart keeps, and what it takes from the page's bundle. That it works on
// a published site was checked in a browser, on webflow.com: across pages
// with bundles of their own, IX2 and IX3, and code components.

const CDN = 'https://cdn.example.com/site/js/';

// The bundle's <script> has a type no browser runs: happy-dom would try to
// load it as the first page is mounted. The recipe finds it by its src.
const page = (slug, id, bundle) => `<!doctype html>
<html data-wf-page="${id}" data-wf-site="site" lang="en"><head><title>${slug}</title></head><body>
<nav>
  <a id="home" href="/"${slug === 'home' ? ' class="w--current" aria-current="page"' : ''}>Home</a>
  <a id="about" href="/about"${slug === 'about' ? ' class="w--current" aria-current="page"' : ''}>About</a>
</nav>
<main data-router-wrapper><article data-router-view="${slug}"><a href="/">Back home</a></article></main>
<script type="text/plain" src="${CDN}webflow.${bundle}.js"></script>
</body></html>`;

const HOME = page('home', 'a', 'a');
const ABOUT = page('about', 'b', 'b');

// Each bundle's modules. The page's own registers its interactions, as a
// published one does.
const FACTORIES = {
  10() { log.push('module 10'); },
  20() {
    Webflow.require("ix2").init({ page: 'a' });
    Webflow.require("ix3").ready().then(() => Webflow.require("ix3").getInstance().register([{ id: 'i-a' }], []));
  },
  30() { Webflow.define('tabs', () => ({ ready: () => log.push('tabs ready') })); },
  40() {
    Webflow.require("ix2").init({ page: 'b' });
    Webflow.require("ix3").ready().then(() => Webflow.require("ix3").getInstance().register([{ id: 'i-b' }], []));
  }
};

const CHUNKS = {
  'webflow.achunk.c1.js': [['1'], { 10: FACTORIES[10] }],
  'webflow.achunk.c2.js': [['2'], { 20: FACTORIES[20] }],
  'webflow.achunk.c3.js': [['3'], { 30: FACTORIES[30] }],
  'webflow.achunk.c4.js': [['4'], { 40: FACTORIES[40] }]
};

// An entry as rspack writes it, cut down to what the recipe reads: the
// chunks' names, the global, and each module it runs, the page's own last.
const entry = (names, runs, own) => `(()=>{var e={},t={};function r(n){}r.m=e,r.u=e=>"webflow.achunk."+(${names})[e]+".js";var n=self.webpackChunk=self.webpackChunk||[];Promise.all([${runs}]).then(()=>${own})})();`;

const BUNDLES = {
  a: entry('{1:"c1",2:"c2"}', 'Promise.all([r.e("1")]).then(r.t.bind(r,10,23))', 'r.e("2").then(r.t.bind(r,20,23))'),
  b: entry('{1:"c1",3:"c3",4:"c4"}', 'Promise.all([r.e("1")]).then(r.t.bind(r,10,23)),Promise.all([r.e("1"),r.e("3")]).then(r.t.bind(r,30,23))', 'r.e("4").then(r.t.bind(r,40,23))')
};

const script = text => () => new Response(text, { headers: { 'content-type': 'text/javascript' } });

let log;
let core;

/**
 * The home page, with its <html> as Webflow publishes it, and a router on
 * it: the router keeps a copy of the first page as it starts.
 */
function open(options) {
  history.replaceState(null, '', '/');
  mount(HOME);

  for (const { name, value } of new DOMParser().parseFromString(HOME, 'text/html').documentElement.attributes) {
    document.documentElement.setAttribute(name, value);
  }

  return new Core(options);
}

/** webflow.js as the first page (home) started it, its interactions registered. */
async function boot() {
  const modules = {};
  let instance = null;

  log = [];

  window.Webflow = {
    // The core runs a module's ready() as it's defined, once the DOM is.
    define(name, factory) {
      const module = (modules[name] = factory() ?? {});

      module.ready?.();
      return module;
    },
    require: name => modules[name],
    destroy() {
      log.push('destroy');
      for (const module of Object.values(modules)) module.destroy?.();
    },
    ready() {
      log.push('ready');
      for (const module of Object.values(modules)) module.ready?.();
    }
  };

  Webflow.define('links', () => ({
    ready() {
      for (const link of document.querySelectorAll('nav a')) link.classList.toggle('w--current', new URL(link.href).pathname === location.pathname);
    }
  }));

  Webflow.define('ix2', () => ({ init: data => log.push(`ix2 ${data?.page ?? 'again'} on ${document.documentElement.dataset.wfPage}`) }));

  Webflow.define('ix3', () => ({
    // As IX3's is: an instance is made a moment later, and only if there's none.
    async ready() {
      await tick();
      instance ??= {
        interactions: new Map(),
        timelineDefs: new Map(),
        features: {},
        setFeatures(features) { this.features = { ...this.features, ...features }; },
        register(interactions) {
          for (const one of interactions) this.interactions.set(one.id, one);
          log.push(`ix3 ${interactions.map(one => one.id).join(' ')}`);
        }
      };
    },
    getInstance: () => instance,
    destroy: () => { instance = null; }
  }));

  // The runtime the home page's bundle started, with what it ran.
  const installed = { 1: 0, 2: 0 };
  const cache = {};
  const require = id => {
    if (!(id in cache)) {
      cache[id] = { exports: {} };
      require.m[id].call(cache[id].exports, cache[id], cache[id].exports, require);
    }

    return cache[id].exports;
  };

  require.m = { 10: FACTORIES[10], 20: FACTORIES[20] };

  const queue = (self.webpackChunk = []);
  const push = queue.push.bind(queue);

  queue.push = chunk => {
    const [ids, more, run] = chunk;

    if (ids.some(id => installed[id] !== 0)) {
      Object.assign(require.m, more);
      run?.(require);
    }

    for (const id of ids) installed[id] = 0;
    return push(chunk);
  };

  require(10);
  require(20);
  await until(() => instance?.interactions.size);
  log = [];
}

/** Waits until `check` holds, a few milliseconds at a time. */
async function until(check, ms = 1000) {
  for (let waited = 0; !check() && waited < ms; waited += 5) await tick(5);
}

beforeEach(() => {
  serve({ '/': HOME, '/about': ABOUT, '/site/js/webflow.a.js': script(BUNDLES.a), '/site/js/webflow.b.js': script(BUNDLES.b) });

  // A chunk's <script> runs as a browser runs it: it pushes its chunk, then
  // loads. happy-dom runs no script, and says each one failed, so the
  // chunks never reach it.
  const append = document.head.append.bind(document.head);

  vi.spyOn(document.head, 'append').mockImplementation((...nodes) => {
    for (const node of nodes) {
      if (node.localName !== 'script' || !node.src.startsWith(CDN)) {
        append(node);
        continue;
      }

      const chunk = CHUNKS[node.src.slice(CDN.length)];

      queueMicrotask(() => {
        if (chunk) self.webpackChunk.push(chunk);
        node.dispatchEvent(new Event(chunk ? 'load' : 'error'));
      });
    }
  });
});

afterEach(() => {
  core?.destroy();
  core = null;
  delete window.Webflow;
  delete self.webpackChunk;

  for (const { name } of [...document.documentElement.attributes]) {
    if (name.startsWith('data-wf-') || name === 'lang') document.documentElement.removeAttribute(name);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the Webflow recipe', () => {
  test('restarts webflow.js for the page that came in, once the old view has gone', async () => {
    const restarted = vi.fn();
    const hooks = webflow({ restarted });

    // The old view stays on screen a while, as it does under Slide or Overlap.
    class Lingers extends Transition {
      async in({ from }) {
        await tick(40);
        from.remove();
      }
    }

    core = open({ transitions: { default: Lingers }, onLeave: [hooks.leave], onEnter: [hooks.enter] });
    await boot();

    const navigation = core.redirect('/about');

    await tick(20);
    expect(document.querySelectorAll('[data-router-view]')).toHaveLength(2);
    expect(log).toEqual([]);

    await navigation;
    await until(() => restarted.mock.calls.length && log.includes('ix3 i-b'));

    // The page's id before IX2 starts, the module home's bundle hadn't, and
    // the page's own interactions, as its bundle registers them on a load.
    expect(log).toEqual(['destroy', 'ready', 'tabs ready', 'ix2 b on b', 'ix3 i-b']);
    expect(restarted).toHaveBeenCalledWith({ view: document.querySelector('[data-router-view="about"]') });
    expect(document.documentElement.dataset.wfPage).toBe('b');

    // The header's mark followed Webflow's.
    expect(document.getElementById('about').getAttribute('aria-current')).toBe('page');
    expect(document.getElementById('home').hasAttribute('aria-current')).toBe(false);
  });

  test('runs a page\'s own interactions again each time it comes back', async () => {
    const hooks = webflow();

    core = open({ onLeave: [hooks.leave], onEnter: [hooks.enter] });
    await boot();

    await core.redirect('/about');
    await until(() => log.includes('ix3 i-b'));
    await core.redirect('/');
    await until(() => log.includes('ix3 i-a'));

    expect(log.filter(entry => entry.startsWith('ix'))).toEqual(['ix2 b on b', 'ix3 i-b', 'ix2 a on a', 'ix3 i-a']);
    expect(log.filter(entry => entry === 'tabs ready')).toHaveLength(2);
  });

  test('gives way to a newer navigation while it waits', async () => {
    const restarted = vi.fn();
    const hooks = webflow({ restarted });
    const parse = source => new DOMParser().parseFromString(source, 'text/html');

    core = open({});
    await boot();

    const wrapper = document.querySelector('[data-router-wrapper]');
    const [first] = wrapper.children;
    const second = document.createElement('article');
    const third = document.createElement('article');

    hooks.leave({ from: { view: first } });
    wrapper.append(second);
    hooks.enter({ to: { page: parse(ABOUT), view: second } });

    hooks.leave({ from: { view: second } });
    wrapper.append(third);
    hooks.enter({ to: { page: parse(HOME), view: third } });

    first.remove();
    second.remove();
    await until(() => restarted.mock.calls.length);
    await tick(20);

    expect(restarted.mock.calls).toEqual([[{ view: third }]]);
    expect(log.filter(entry => entry === 'destroy')).toHaveLength(1);
  });

  test('a page whose webflow.js it can\'t read gets the classic restart, with the last page\'s IX3 interactions', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hooks = webflow();

    serve({ '/': HOME, '/about': ABOUT, '/site/js/webflow.a.js': script(BUNDLES.a), '/site/js/webflow.b.js': script('/* webflow.js in a form it doesn\'t know */') });
    core = open({ onLeave: [hooks.leave], onEnter: [hooks.enter] });
    await boot();

    await core.redirect('/about');
    await until(() => log.includes('ix3 i-a'));

    expect(log).toEqual(['destroy', 'ready', 'ix2 again on b', 'ix3 i-a']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('leaves a page without webflow.js alone, and still says it has restarted', async () => {
    const restarted = vi.fn();
    const hooks = webflow({ restarted });

    core = open({ onLeave: [hooks.leave], onEnter: [hooks.enter] });

    await core.redirect('/about');
    await until(() => restarted.mock.calls.length);

    expect(restarted).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.wfPage).toBe('a');
  });
});
