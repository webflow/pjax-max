/**
 * Webflow: pjax-max on a site Webflow publishes. A Webflow page starts
 * webflow.js once, as it loads. Its modules (the navbar, dropdowns, tabs,
 * sliders, the lightbox, forms, the current link's mark) bind to the page,
 * and the page's interactions (IX2, and IX3, Webflow's interactions with
 * GSAP) are registered by the page's own bundle. pjax-max swaps the view and
 * keeps the rest, so none of that happens again by itself.
 *
 * This starts them again for each page that comes in, once the page it
 * replaces has left the document: Mask removes it as its in half starts,
 * Slide and Overlap at the end of their tails. Before that, Webflow would
 * bind to both. Wire it first in Core's `onLeave` and `onEnter`, and give
 * the page your own setup in `restarted` (webflow.md has the whole script).
 *
 * It isn't part of pjax-max and adds nothing to it: copy it into a Webflow
 * site's code, and leave it out everywhere else.
 *
 * Webflow documents no way to restart its runtime, so this works with
 * webflow.js as Webflow publishes it. Each page names its own bundle, which
 * holds its interactions and can hold modules the first page's didn't, and
 * running the whole bundle again breaks on a site with code components (a
 * custom element can be defined once). So it takes from the page's bundle
 * only what the running one lacks, through the runtime it was built for, and
 * runs the page's interactions module, as a load of the page does. A bundle
 * it can't read gets the classic restart instead, with the interactions the
 * last page had, and a warning in the console.
 */
export function webflow({ restarted } = {}) {
  // What each page's bundle runs, read once.
  const bundles = new Map();
  let leaving = null;
  let turn = 0;
  let warned = false;

  // Said once: a site whose webflow.js isn't in the form this reads would
  // otherwise say it at every navigation.
  const unread = () => {
    if (warned) return;

    warned = true;
    console.warn('webflow.js (the pjax-max recipe): a page\'s webflow.js couldn\'t be read, so its interactions were restarted from the last page\'s.');
  };

  return {
    // As a navigation sets off. A restart still waiting for an older one
    // gives way.
    leave({ from }) {
      turn += 1;
      leaving = from.view;
    },

    // As the new view goes in. Its page's bundle is read while the
    // transition plays, and used once the old view has gone.
    enter({ to }) {
      const mine = turn;
      const prepared = prepare(to.page, bundles).catch(() => null);

      gone(leaving)
        .then(async () => {
          if (mine !== turn) return;

          await restart(to.page.documentElement, to.view, await prepared, unread);

          if (mine === turn) restarted?.({ view: to.view });
        })
        .catch(error => console.warn('webflow.js (the pjax-max recipe):', error));
    }
  };
}

/** Resolves once the view has left the document. */
function gone(view) {
  return new Promise(resolve => {
    if (!view?.isConnected) return resolve();

    const observer = new MutationObserver(() => {
      if (view.isConnected) return;

      observer.disconnect();
      resolve();
    });

    observer.observe(view.parentNode, { childList: true });
  });
}

async function restart(html, view, prepared, unread) {
  const { Webflow } = window;

  if (typeof Webflow?.require !== 'function') return;

  // The page's id picks its IX2 interactions. A CMS item's slug, its
  // collection and the language come with it.
  sync(html);

  const kept = prepared?.run ? null : definitions(Webflow);

  // Every module lets go of the old page and binds to the new one. IX3
  // comes back empty: its interactions are registered by the page's bundle.
  Webflow.destroy();
  Webflow.ready();

  // The modules the page's bundle runs. One the running bundle has run
  // already is cached; one it hasn't (a page with tabs, after a first page
  // without) runs now, and binds to the new page as it's defined.
  for (const id of prepared?.modules ?? []) {
    try {
      prepared.require(id);
    } catch (error) {
      console.warn(`webflow.js (the pjax-max recipe): module ${id} of this page's webflow.js failed.`, error);
    }
  }

  await instance(Webflow);

  if (prepared?.run) prepared.run();
  else if (!prepared?.read) {
    unread();
    classic(Webflow, kept);
  }

  current(view);
}

/** <html>'s Webflow attributes and language, as the incoming page has them. */
function sync(next) {
  const root = document.documentElement;

  for (const { name } of [...root.attributes]) {
    if (name.startsWith('data-wf-') && !next.hasAttribute(name)) root.removeAttribute(name);
  }

  for (const { name, value } of next.attributes) {
    if (name.startsWith('data-wf-') || name === 'lang') root.setAttribute(name, value);
  }
}

/**
 * The header outlives every page. Webflow moves its `w--current` mark on
 * `ready()`; the `aria-current` Webflow publishes beside it is moved here.
 * The new view's links came with their page.
 */
function current(view) {
  for (const link of document.querySelectorAll('a[href]')) {
    if (view.contains(link) || link.getAttribute('href').startsWith('#')) continue;

    if (link.classList.contains('w--current')) link.setAttribute('aria-current', 'page');
    else if (link.getAttribute('aria-current') === 'page') link.removeAttribute('aria-current');
  }
}

/** Waits for IX3's new instance, where the site has IX3. */
async function instance(Webflow) {
  const ix3 = Webflow.require('ix3');

  for (let waited = 0; ix3?.getInstance && !ix3.getInstance() && waited < 2000; waited += 10) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

/** IX3's interactions as registered, for a bundle that can't be read. */
function definitions(Webflow) {
  const running = Webflow.require('ix3')?.getInstance?.();

  if (!running?.interactions?.values) return null;

  return {
    interactions: [...running.interactions.values()],
    timelines: [...(running.timelineDefs?.values() ?? [])],
    features: { ...running.features }
  };
}

/** The restart from before per-page bundles: one bundle had every page's interactions. */
function classic(Webflow, kept) {
  Webflow.require('ix2')?.init();

  const fresh = Webflow.require('ix3')?.getInstance?.();

  if (!fresh || !kept) return;

  fresh.setFeatures?.(kept.features);
  fresh.register(kept.interactions, kept.timelines);
  window.dispatchEvent(new CustomEvent('__wf_ix3_ready'));
}

/**
 * What it takes to start a page as its own bundle would: the modules the
 * running bundle lacks, and the page's interactions module. `read` is false
 * for a bundle in another form.
 */
function prepare(page, bundles) {
  const src = page.querySelector('script[src*="/js/webflow."]')?.getAttribute('src');

  if (!src) return Promise.resolve(null);

  const url = new URL(src, location.href).href;

  // A bundle that didn't load is tried again next time.
  if (!bundles.has(url)) bundles.set(url, read(url).catch(error => { bundles.delete(url); throw error; }));

  return bundles.get(url);
}

async function read(url) {
  const text = await (await fetch(url)).text();

  // The chunks' file names by id, the global they're pushed onto, and each
  // module the bundle runs with the chunks it needs, the page's own last.
  const files = text.match(/\.u=(\w+)=>"([\w.-]+)"\+\((\{[^}]*\})\)\[\1\]\+"\.js"/);
  const global = text.match(/self\.(\w+)=self\.\1\|\|\[\]/)?.[1];
  const runs = [...text.matchAll(/(?:Promise\.all\(\[((?:\w\.e\("\w+"\),?)+)\]\)|\w\.e\("(\w+)"\))\.then\(\w\.t\.bind\(\w,(\d+),\d+\)\)/g)]
    .map(([, all, one, module]) => ({ chunks: all ? [...all.matchAll(/"(\w+)"/g)].map(([, id]) => id) : [one], module }));

  const require = global && runtime(global);

  if (!files || !require || !runs.length) return { read: false };

  const names = Object.fromEntries([...files[3].matchAll(/"?(\w+)"?:"(\w+)"/g)].map(([, id, hash]) => [id, hash]));
  const chunk = id => new URL(`${files[2]}${names[id]}.js`, url).href;
  const own = runs.at(-1);

  // The page's own module runs every time its page comes in, so it's kept
  // as it arrives, not run through the running bundle, which would run it
  // once and cache it (and another page's can have the same id).
  const factory = await watch(global, own.module, own.chunks.map(chunk));

  if (typeof factory !== 'function') return { read: false };

  const interactions = /\.require\("ix[23]"\)/.test(String(factory));
  const modules = (interactions ? runs.slice(0, -1) : runs).map(({ module }) => module);

  // The running bundle installs the chunks of what it hasn't got. Nothing
  // runs until the restart.
  for (const { chunks, module } of runs) {
    if (!require.m[module]) for (const id of chunks) await load(chunk(id));
  }

  return {
    read: true,
    require,
    modules,
    run: interactions && (() => {
      const module = { exports: {} };

      factory.call(module.exports, module, module.exports, require);
    })
  };
}

/**
 * The `require` of the bundle that's running: a chunk pushed with a third
 * element is handed it. There's none where no runtime is listening.
 */
function runtime(global) {
  const queue = self[global];
  let require = null;

  if (!Array.isArray(queue) || queue.push === Array.prototype.push) return null;

  queue.push([[`pjax-max-${Math.random().toString(36).slice(2)}`], {}, found => { require = found; }]);

  return typeof require?.m === 'object' ? require : null;
}

function load(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const nonce = document.querySelector('script[src*="/js/webflow."]')?.nonce;

    if (nonce) script.nonce = nonce;
    script.src = src;
    script.onload = () => { script.remove(); resolve(); };
    script.onerror = () => { script.remove(); reject(new Error(`${src} didn't load`)); };
    document.head.append(script);
  });
}

// One watch at a time, as each borrows the queue's push while it lasts.
let watching = Promise.resolve();

/**
 * Loads chunks, as the running bundle would, and keeps the factory of one
 * module as it goes by. The bundle still installs every chunk, so whatever
 * the module needs from them is there.
 */
function watch(global, module, srcs) {
  const kept = watching.then(async () => {
    const queue = self[global];
    const { push } = queue;
    let factory = null;

    queue.push = (...chunks) => {
      for (const chunk of chunks) {
        if (typeof chunk?.[1]?.[module] === 'function') factory = chunk[1][module];
        push.call(queue, chunk);
      }

      return queue.length;
    };

    try {
      for (const src of srcs) await load(src);
    } finally {
      queue.push = push;
    }

    return factory;
  });

  watching = kept.catch(() => {});

  return kept;
}
