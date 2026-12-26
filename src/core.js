import Renderer from './renderer';
import Transition, { play } from './transition';
import { findLink, passThrough } from './links';
import { loadRenderer, parsePage } from './page';
import { resolveForView, resolveOverride } from './resolve';
import { runScripts } from './scripts';
import { toLocation, withoutHash } from './url';

const STATE_KEY = 'pjaxMax';

const SWAP = { Transition, name: 'default' };

const HARD = Symbol();

const GRACE = 1000;

const idle = fn => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 1));

const each = items => (items instanceof Element || typeof items === 'string' ? [items] : items ?? []);

const stateFor = (index, current = null, anchor = null, view = null, state = null) => ({ ...(current && typeof current === 'object' ? current : {}), [STATE_KEY]: { index, ...(anchor && { anchor }), ...(view != null && { view }), ...(state && { state }) } });

const cacheKey = href => {
  try {
    const url = new URL(href, location.href);

    return url.origin === location.origin ? withoutHash(url.href) : null;
  } catch {
    return null;
  }
};

const createMask = () => {
  const mask = document.createElement('div');
  const swallow = e => {
    e.preventDefault();
    e.stopPropagation();
  };

  mask.setAttribute('aria-hidden', 'true');
  mask.setAttribute('data-pjax-mask', '');
  mask.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  mask.addEventListener('wheel', swallow);
  mask.addEventListener('touchmove', swallow);
  document.body.append(mask);

  return mask;
};

const createAnnouncer = () => {
  const announcer = document.createElement('div');

  announcer.setAttribute('aria-live', 'assertive');
  announcer.setAttribute('aria-atomic', 'true');
  announcer.setAttribute('data-pjax-announcer', '');
  announcer.style.cssText = 'position:fixed;top:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  document.body.append(announcer);

  return announcer;
};

/**
 * The router: `new Core(options)`, once, in client-only code. The page
 * needs a `[data-router-wrapper]` holding one `[data-router-view="slug"]`;
 * without them it warns and leaves every link to the browser.
 *
 * Options, all optional:
 * - `renderers`: view slug → Renderer subclass, `() => import()`, or an
 *   `import()` promise.
 * - `transitions`: key → Transition subclass. The keys, and which one wins,
 *   are in resolve.js.
 * - `choose`: a function that picks the transition from both pages, called
 *   with `{ from, to, direction, trigger }` once `onLeave` has run, unless a
 *   link's `data-transition` names one. It returns a key of `transitions`,
 *   which drives both halves, or nothing for the usual lookup. `from` and
 *   `to` are `{ slug, location }`: `to.slug` is the view shown at that
 *   history entry on back and forward, and null on a link, whose page isn't
 *   fetched yet. It isn't called again for a page that comes back.
 * - `onLeave`, `onEnter`: arrays of functions run on every navigation,
 *   with the detail of `NAVIGATE_OUT` and `NAVIGATE_IN`.
 * - `pageEntrance`: view slug or `default` → function run after the in
 *   half, and for the first page, with
 *   `{ view, from, trigger, location, data, transition }`. `transition` is
 *   the Transition instance whose `in` brought the view in. `from`,
 *   `trigger` and `transition` are null on the first page.
 * - `head`: the merge from `@webflow/pjax-max/head`, which keeps marked elements
 *   outside the wrapper in step with each page. Called once the incoming
 *   view and its title are in, before `NAVIGATE_IN`; the scripts it adds
 *   run then, as a page load runs them. Anything else is ignored.
 * - `runViewScripts`: execute the `<script>`s in each incoming view, as a
 *   page load runs them, before the in half. Default false.
 * - `manualScrollRestoration`: a link or `redirect()` starts at the URL's
 *   `#anchor` or the top, and back and forward return to where the page
 *   was left. A reload starts at the top. Default false, which leaves
 *   scrolling to the browser.
 * - `cleanAnchors`: a navigation to a URL with an `#anchor` drops it from
 *   the address bar once the new view is in place (with
 *   `manualScrollRestoration`, at the anchor). The history entry keeps it:
 *   back and forward return to the URL with the anchor, and drop it again
 *   once the view is in place. Event details and `core.location` keep it.
 *   A link to an anchor on the page on screen is the browser's, and keeps
 *   its anchor. Default false.
 * - `debug`: the diagnostics exported by `@webflow/pjax-max/debug`, while you build.
 *   They say in the console what would otherwise fail silently.
 *
 * Events, with their payload in `event.detail`:
 * - `NAVIGATE_TO` `{ trigger, location }`, at each press: a link clicked,
 *   back or forward, or a `redirect()`, whether its navigation starts there
 *   and then or waits for one that is running. What isn't part of a
 *   transition, a menu's mark on the current page say, follows this one.
 * - `NAVIGATE_OUT` `{ from, trigger, location }`, as a navigation starts,
 *   and again if a press sends it to another page (below).
 * - `NAVIGATE_IN` `{ to, trigger, location }`, once the new view is in the
 *   document and `document.title` is its page's, before the in half.
 * - `NAVIGATE_END` `{ from, to, trigger, location }`, after the in half.
 * `from` and `to` are `{ page, view, data }`: the parsed Document, the live
 * view element, and its `data-router-data`. `trigger` is the clicked link,
 * `'popstate'` or `'script'`.
 *
 * During a navigation a `[data-pjax-mask]` layer takes pointer, wheel and
 * touch input. A press made meanwhile isn't lost: a link clicked outside the
 * views (the header's, a menu's, under the layer too), a `redirect()`, back
 * or forward. While the page the navigation goes to is still loading, it
 * goes to the new one instead, through the transition under way. Once that
 * page is in hand it comes in, and the last press is followed as the
 * navigation ends. A link in the page being left isn't followed.
 *
 * As each new view goes in, before `NAVIGATE_IN`, a live region
 * (`[data-pjax-announcer]`) reads its page's title to screen readers. Once
 * the in half has finished, focus left in the outgoing view, or nowhere,
 * moves to the start of the document, where a page load puts it. Focus
 * anywhere else stays: outside the wrapper, or in the new view, where
 * `onEnter` or the transition can put it.
 *
 * A page that can't be swapped in (an error status, a non-HTML response, no
 * view, an error or a rejected promise in a transition) is loaded normally
 * instead. If the browser hasn't replaced the page a second later (a 204, a
 * download, a cancelled leave prompt), the navigation is undone: the page
 * that was left comes back in, through the `in` of the transition instance
 * whose `out` ran. A link pressed since is the page the browser is given
 * instead. After `destroy()` a navigation that fails stops silently.
 *
 * The methods and `transitioning` are the instance's own: everything else
 * lives in the constructor's scope.
 */
export default class Core extends EventTarget {

  /**
   * Parsed pages, keyed by absolute URL without the fragment. The first
   * page's entry is a copy taken at construction. It holds the `cache.size`
   * pages used last (see the option), and a prefetched page nobody has
   * visited for `cache.ttl` ms; the page on screen and precached pages stay.
   * pjax-max never replaces a page here: delete its entry to have it
   * fetched, or precached, again.
   */
  cache = new Map();

  /**
   * Where the router is, or is going during a navigation:
   * `{ href, origin, pathname, anchor }`.
   */
  location;

  /** The `data-router-view` slug of the page on screen. Set before `onEnter` runs. */
  namespace = null;

  constructor(options = {}) {
    super();

    const {
      renderers,
      transitions,
      onLeave = [],
      onEnter = [],
      pageEntrance = {},
      head,
      runViewScripts,
      manualScrollRestoration,
      cleanAnchors,
      choose,
      cache: { size = 10, ttl = 300000 } = {},
      prefetch: { concurrency = 2 } = {},
      debug
    } = options;

    const { cache } = this;
    const merge = typeof head === 'function' ? head : null;
    const wrap = document.querySelector('[data-router-wrapper]');
    const loaded = new Map();
    const positions = new Map();
    const inflight = new Map();
    const aborts = new Map();
    const intents = [];
    const hurries = new Map();
    // Pages the cache keeps whatever its size: on screen or in a navigation,
    // and precached ones, which may not be fetchable again.
    const held = new Set();
    const kept = new WeakSet();
    // Prefetched pages nobody has visited yet: they expire.
    const fresh = new WeakSet();
    const listeners = new AbortController();
    const { signal } = listeners;

    let enabled = false;
    let current = null;
    let ready = Promise.resolve();
    let running = false;
    // The last press made during a navigation, followed as it ends.
    let waiting = null;
    // While the page a navigation waits for is still to come: has it look at that press now.
    let turn = null;
    let cause = null;
    let index = 0;
    let scrollWatch = null;
    let controller = null;
    let mask = null;
    let announcer = null;
    let undoing = null;
    let hooks = null;

    const transitioning = () => running || undoing !== null;

    const emit = (type, detail) => this.dispatchEvent(new CustomEvent(type, { detail }));

    const drop = page => {
      for (const [key, value] of cache) if (value === page) cache.delete(key);
    };

    // Least recently used first: a page moves to the end when it's fetched
    // or navigated to.
    const trim = () => {
      const pages = new Set(cache.values());

      for (const page of cache.values()) {
        if (pages.size <= size) break;
        if (!held.has(page) && !kept.has(page) && pages.delete(page)) drop(page);
      }
    };

    const touch = page => {
      let found = false;

      for (const [key, value] of [...cache]) if (value === page) found = cache.delete(key) && cache.set(key, page);

      if (!found && !cache.has(page.url)) cache.set(page.url, page);
    };

    const rememberScroll = () => {
      if (manualScrollRestoration) positions.set(index, { x: window.scrollX, y: window.scrollY });
    };

    const restoreScroll = () => {
      const saved = positions.get(index);

      if (manualScrollRestoration && saved) window.scrollTo(saved.x, saved.y);
    };

    // The #anchor the current entry's address dropped, which its state keeps.
    const dropped = () => (cleanAnchors && !location.href.includes('#') && history.state?.[STATE_KEY]?.anchor) || '';

    const putBack = anchor => {
      if (anchor) history.replaceState(history.state, '', location.href + anchor);
    };

    // Whether a URL is the page the router is at, or is going to.
    const here = ({ href }) => withoutHash(href) === withoutHash(this.location.href);

    // The index of the entry the browser is on, if it's one of the router's.
    const at = () => history.state?.[STATE_KEY]?.index;

    // Whether the browser is still on the entry this navigation is at.
    const own = () => at() === index;

    // The entry this navigation is at keeps the slug of the view now in, and
    // drops the #anchor from its address while that address is this navigation's.
    const settle = ({ href }, view) => {
      const hash = cleanAnchors && location.href === href ? href.indexOf('#') : -1;

      if (own() && (hash >= 0 || history.state[STATE_KEY].view !== view)) {
        history.replaceState(stateFor(index, history.state, hash < 0 ? null : href.slice(hash), view, history.state[STATE_KEY].state), '', hash < 0 ? location.href : href.slice(0, hash));
      }
    };

    const stopScrollWatch = () => {
      scrollWatch?.disconnect();
      scrollWatch = null;
    };

    const scrollAfterSwap = (view, outgoing, where, saved) => {
      if (!manualScrollRestoration) return;

      const id = where.anchor ? decodeURIComponent(where.anchor.slice(1)) : null;

      const apply = () => {
        const target = !saved && id && (view.querySelector(`#${CSS.escape(id)}`) ?? document.getElementById(id));

        if (saved) window.scrollTo(saved.x, saved.y);
        else if (target) target.scrollIntoView();
        else window.scrollTo(0, 0);
      };

      apply();

      stopScrollWatch();

      if (!outgoing?.isConnected) return;

      scrollWatch = new MutationObserver(() => {
        if (outgoing.isConnected) return;

        stopScrollWatch();
        apply();
      });

      scrollWatch.observe(outgoing.parentNode, { childList: true });
    };

    const startOver = left => {
      const { body, activeElement } = document;

      if (activeElement !== body && !left.contains(activeElement)) return;

      const focusable = body.hasAttribute('tabindex');

      if (!focusable) body.tabIndex = -1;
      body.focus({ preventScroll: true, focusVisible: false });
      body.toggleAttribute('tabindex', focusable);
    };

    const renderer = slug => {
      if (!loaded.has(slug)) {
        const load = loadRenderer(renderers, slug);

        load.catch(() => loaded.delete(slug));
        loaded.set(slug, load);
      }

      return loaded.get(slug);
    };

    const runEntrance = (view, from, data, transition = null) => {
      const fn = Object.hasOwn(pageEntrance, this.namespace) ? pageEntrance[this.namespace] : pageEntrance.default;

      fn?.({ view, from, trigger: cause, location: this.location, data, transition });
    };

    // `priority`: a prefetch nobody has reached for yet asks for 'low', so it never takes the
    // link from what the page on screen is loading; a navigation, or an intent's, the default.
    const fetchPage = async (url, abort, prefetched, priority) => {
      const hurried = prefetched && new Promise(resolve => hurries.set(url, resolve));
      const response = await fetch(url, priority ? { mode: 'same-origin', signal: abort, priority } : { mode: 'same-origin', signal: abort });

      const type = response.headers.get('content-type');

      if (!response.ok || (type && !/html/i.test(type))) {
        hooks?.miss(url, response);
        response.body?.cancel().catch(() => {});
        return null;
      }

      const finalUrl = withoutHash(response.url || url);
      const html = await response.text();

      if (prefetched) {
        const at = intents.indexOf(url);

        if (at >= 0) intents.splice(at, 1);
        await Promise.race([hurried, new Promise(idle)]);
        if (abort.aborted) return null;
      }

      const page = parsePage(html, finalUrl);

      if (page) {
        if (!cache.has(finalUrl)) cache.set(finalUrl, page);
        if (!cache.has(url)) cache.set(url, page);
        if (prefetched) {
          fresh.add(page);
          if (ttl < 2 ** 31) setTimeout(() => fresh.has(page) && drop(page), ttl);
        }
        trim();
      } else {
        hooks?.miss(url, response);
      }

      return page;
    };

    const load = async href => {
      const key = withoutHash(href);
      const at = intents.indexOf(key);

      if (at >= 0) intents.splice(at, 1);
      hurries.get(key)?.();

      let page = null;

      if (!cache.has(key) && !(page = await inflight.get(key))) {
        controller = new AbortController();
        page = await fetchPage(key, controller.signal);
      }

      // The page can already be out of a small cache: use the one in hand.
      return cache.get(key) ?? page ?? Promise.reject(HARD);
    };

    const prefetch = (href, intent) => {
      const key = cacheKey(href);

      if (!key || cache.has(key) || inflight.has(key)) return;

      const abort = new AbortController();
      const request = fetchPage(key, abort.signal, true, intent ? undefined : 'low').catch(() => null);

      inflight.set(key, request);
      aborts.set(key, abort);
      request.then(() => {
        const at = intents.indexOf(key);

        if (at >= 0) intents.splice(at, 1);
        inflight.delete(key);
        aborts.delete(key);
        hurries.delete(key);
      });

      if (intent && intents.push(key) > concurrency) aborts.get(intents.shift()).abort();
    };

    const prefetchCritical = () => {
      const links = document.querySelectorAll('[data-prefetch="critical"]');

      if (links.length) idle(() => this.prefetch(links));
    };

    const leave = async (from, transition, trigger, direction, next) => {
      from.onLeave?.();
      await play(transition, 'out', { from: from.view, trigger, direction, data: { from: from.properties.data }, next }, hooks?.watch);
      from.onLeaveCompleted?.();
    };

    const stampFragment = () => {
      if (transitioning() || history.state?.[STATE_KEY]) return;

      rememberScroll();
      index += 1;
      history.replaceState(stateFor(index, history.state, null, this.namespace), '');
      this.location = toLocation(location.href);
    };

    const keep = (where, trigger, run, resolve) => {
      if (!turn) hooks?.keep(where, waiting?.where);
      waiting?.resolve?.();
      waiting = { where, run, resolve };
      emit('NAVIGATE_TO', { trigger, location: where });
      turn?.();
    };

    const letGo = () => {
      const press = waiting;

      waiting = null;

      return press;
    };

    const follow = left => {
      if (!waiting || transitioning()) return;

      const { run, resolve } = letGo();

      run(left)?.then(resolve);
    };

    // `left` is the record of an out half that has already played: the navigation goes on from it, to
    // the page that was left (`undo`) or to the one a press turned it to.
    const navigate = async (where, { trigger, contextual, direction = null, undo, told, left = null }) => {
      const turned = Boolean(left) && !undo;

      running = true;
      cause = trigger;

      if (!told) emit('NAVIGATE_TO', { trigger, location: where });

      try {
        await ready;

        // Another press before this one could set off takes its place.
        if (!left && waiting?.where) {
          running = false;
          follow();
          return;
        }

        const from = current;

        left ??= { location: this.location, scroll: { x: window.scrollX, y: window.scrollY } };

        if (undo) {
          if (location.href === left.failed) history.replaceState(stateFor(index, history.state), '', where.href);
        } else if (!direction && left.pushed === index && own()) {
          // The entry it pushed is for a page nobody has seen.
          history.replaceState(stateFor(index), '', where.href);
        } else if (!direction) {
          if (!turned) rememberScroll();
          putBack(dropped());
          // After a back press the browser is on another entry than the page on screen.
          index = (at() ?? index) + 1;
          history.pushState(stateFor(index), '', where.href);
          left.pushed = index;
        }

        this.location = where;
        mask.style.pointerEvents = 'auto';

        let inHand = false;

        // Until its page is in hand, a press takes this navigation's place, and goes on from its out half.
        const superseded = () => {
          if (undo || inHand || !waiting?.where || here(waiting.where)) return false;

          left.loading = turn = null;
          controller?.abort();
          running = false;
          follow(left);

          return true;
        };

        const outDetail = { from: { page: from.properties.page, view: from.view, data: from.properties.data }, trigger, location: where };

        for (const fn of onLeave) fn(outDetail);

        emit('NAVIGATE_OUT', outDetail);

        if (superseded()) return;

        let chosen;

        if (!left.transition) {
          const override = resolveOverride(transitions, {
            contextual,
            choose: !undo && choose && (() => (chosen = choose({
              from: { slug: from.properties.slug, location: left.location },
              to: { slug: direction && own() ? history.state[STATE_KEY].view ?? null : null, location: where },
              direction,
              trigger
            }))),
            pathname: where.pathname,
            direction
          });
          const outgoing = override ?? resolveForView(transitions, from.properties.slug) ?? SWAP;

          Object.assign(left, { override, outgoing, transition: new outgoing.Transition(wrap, outgoing.name) });
        }

        const { override, outgoing, transition: outTransition } = left;
        const loading = load(where.href).then(async page => [page, await renderer(page.slug)]);
        const next = left.next ??= new Promise(resolve => { left.land = resolve; });

        left.loading = loading;
        loading.then(([page]) => {
          if (left.loading !== loading) return;

          inHand = true;
          turn = null;
          left.land(page);
        }, () => {});

        hooks?.start({ location: where, contextual, chosen, load: loading, undone: undo && left.failed, turned: Boolean(turned && left.leaving) });

        const both = Promise.all([
          loading,
          left.leaving ??= leave(from, outTransition, trigger, direction, next)
        ]);
        let arrival;

        both.catch(() => {});

        while (!arrival) {
          if (superseded()) return;

          arrival = await Promise.race([both, new Promise(resolve => { if (!inHand) turn = resolve; })]);
        }

        const [[page, Incoming]] = arrival;

        held.add(page);
        fresh.delete(page);
        touch(page);

        if (page.url !== withoutHash(where.href)) {
          where = toLocation(page.url + (where.anchor ?? ''));
          this.location = where;
          if (own()) history.replaceState(history.state, '', where.href);
        }

        const to = new Incoming(page, wrap);

        left.added?.remove();
        to.add();
        left.added = to.view;
        to.update();

        const viewScripts = runViewScripts ? [...to.view.querySelectorAll('script')] : [];
        const scripts = merge?.(page.page, viewScripts);

        runScripts(Array.isArray(scripts) ? scripts : viewScripts);
        announcer.textContent = document.title;

        this.namespace = page.slug;
        scrollAfterSwap(to.view, from.view, where, undo ? left.scroll : direction ? positions.get(index) : null);
        settle(where, page.slug);

        const inDetail = { to: { page: page.page, view: to.view, data: page.data }, trigger, location: where };

        emit('NAVIGATE_IN', inDetail);

        for (const fn of onEnter) fn(inDetail);

        const incoming = override ?? resolveForView(transitions, page.slug) ?? SWAP;
        const sameTransition = incoming.Transition === outgoing.Transition && incoming.name === outgoing.name;
        const inTransition = undo || sameTransition ? outTransition : new incoming.Transition(wrap, incoming.name);
        const data = { from: from.properties.data, to: page.data };

        to.onEnter?.();
        await play(inTransition, 'in', { from: from.view, to: to.view, trigger, direction, data }, hooks?.watch);
        stopScrollWatch();
        startOver(from.view);
        to.onEnterCompleted?.();

        runEntrance(to.view, from.view, page.data, inTransition);

        current = to;
        held.clear();
        held.add(page);
        trim();
        running = false;
        cause = null;
        mask.style.pointerEvents = 'none';
        prefetchCritical();

        emit('NAVIGATE_END', {
          to: inDetail.to,
          from: outDetail.from,
          trigger,
          location: where
        });
      } catch (error) {
        running = false;
        cause = turn = null;

        if (signal.aborted) return;

        hooks?.fail(error, where, Boolean(undo), waiting?.where);

        if (error !== HARD) console.error(error);

        // The browser loads the last page asked for.
        const { href } = waiting?.where ?? where;

        // A back press is still to be followed if the browser stays: its entry is where history is.
        if (waiting?.resolve) letGo().resolve();

        if (href.includes('#') && withoutHash(href) === withoutHash(location.href)) {
          putBack(dropped());
          location.reload();
        } else {
          location.assign(href);
        }

        if (undo) {
          mask.style.pointerEvents = 'none';
        } else if (left) {
          left.failed = where.href;
          undoing = setTimeout(() => {
            undoing = null;
            navigate(left.location, { trigger, direction, undo: true, left, told: Boolean(waiting?.where) });
          }, GRACE);
        }

        return;
      }

      follow();
    };

    const go = (to, options) => {
      if (options.left || !here(to)) return navigate(to, options);

      // The page is on screen, but a back press made before this one took the browser off its entry.
      if (options.told && !own()) {
        index = (at() ?? index) + 1;
        history.pushState(stateFor(index, null, null, this.namespace), '', withoutHash(to.href));
      }

      if (to.anchor) location.assign(to.href);

      return Promise.resolve();
    };

    const traverse = (told, left) => {
      const anchor = dropped();
      const where = toLocation(location.href + anchor);
      const sameDocument = !left && here(where);

      if (!history.state?.[STATE_KEY] && sameDocument) {
        stampFragment();
        this.location = where;
        return;
      }

      const entry = at() ?? 0;
      const direction = entry < index ? 'back' : 'forward';

      // The page on screen was left at another entry than the one a turned navigation is at.
      if (!left) rememberScroll();
      index = entry;

      if (sameDocument) {
        this.location = where;
        restoreScroll();
        return;
      }

      putBack(anchor);
      navigate(where, { trigger: 'popstate', direction, told, left });
    };

    const onPopState = () => {
      if (!transitioning()) {
        traverse();
        return;
      }

      const where = toLocation(location.href + dropped());

      // An #anchor set on the page coming in is no press, only an entry to stamp.
      if (at() === undefined && here(where)) waiting ??= { run: () => traverse() };
      else keep(where, 'popstate', left => traverse(true, left));
    };

    const onClick = event => {
      if (event.target === mask) {
        passThrough(event, mask);
        return;
      }

      const link = findLink(event);

      if (!link) return;

      let url;

      try {
        url = new URL(link.href);
      } catch {
        return;
      }

      if (url.origin !== location.origin) return;

      const busy = transitioning();
      const inPage = withoutHash(url.href) === withoutHash(location.href);

      if (inPage && url.hash && !busy) return;

      event.preventDefault();

      // A link of the page being left, or a bare #.
      if (busy && ((inPage && url.href.endsWith('#')) || event.composedPath().includes(current?.view))) {
        hooks?.skip(toLocation(url.href));
        return;
      }

      this.redirect(url.href, link.dataset.transition, link);
    };

    const onIntent = event => {
      const link = findLink(event);

      if (link?.dataset.prefetch === 'hover') prefetch(link.href, true);
    };

    /**
     * True while a navigation is in progress. After a fallback to a normal
     * page load it stays true until the browser replaces the page, or, if it
     * doesn't, until the navigation has been undone.
     */
    Object.defineProperty(this, 'transitioning', { get: transitioning });

    /**
     * The history entry's own state: what `setState()` kept on the entry the
     * router is at, or is going to during a navigation; `{}` if nothing.
     * Back, forward and a reload bring an entry back with its state; a link
     * or `redirect()` starts a new entry with none. A copy: change it with
     * `setState()`.
     */
    Object.defineProperty(this, 'state', { get: () => ({ ...(own() && history.state[STATE_KEY].state) }) });

    /**
     * Merge values into the entry's state, which the browser keeps with the
     * entry, through a reload too. Values must survive structured cloning:
     * no functions or elements. Returns false, keeping nothing, when the
     * browser is no longer on the router's entry, as after a back press
     * during a navigation.
     */
    this.setState = values => {
      if (!own()) return false;

      const ours = history.state[STATE_KEY];

      if (Object.keys(values).some(key => !Object.is(ours.state?.[key], values[key]))) {
        history.replaceState({ ...history.state, [STATE_KEY]: { ...ours, state: { ...ours.state, ...values } } }, '');
      }

      return true;
    };

    /**
     * Navigate to a URL. Relative URLs resolve against the current page;
     * other origins load normally. `contextual` names a transition for both
     * halves, as a link's `data-transition` does. `trigger` is handed to
     * transitions and events. A navigation that is running goes to this page
     * instead if its own is still loading. Otherwise this one waits for its
     * end, its page fetched meanwhile, and a later press or `redirect()`
     * takes its place. Resolves when its own navigation ends,
     * or at once if the URL is the current page (one that differs only by
     * its `#anchor` is left to the browser) or as another takes its place.
     */
    this.redirect = (href, contextual, trigger = 'script') => {
      const to = toLocation(href);

      if (!enabled || to.origin !== location.origin) {
        location.assign(to.href);
        return Promise.resolve();
      }

      // The browser is loading a page in full: this one takes its place there.
      if (undoing !== null) {
        hooks?.keep(to, null, true);
        emit('NAVIGATE_TO', { trigger, location: to });
        location.assign(to.href);
        return Promise.resolve();
      }

      if (running) {
        if (!turn && !here(to)) prefetch(to.href, true);

        return new Promise(resolve => {
          keep(to, trigger, left => go(to, { trigger, contextual, told: true, left }), resolve);
        });
      }

      // From a NAVIGATE_END listener, with a press still to be followed: this one is later.
      letGo()?.resolve?.();

      return go(to, { trigger, contextual });
    };

    /**
     * Fetch pages into the cache ahead of time. Takes a link element or a
     * URL string, or any iterable of them. URLs already cached or in flight
     * are skipped. With `intent`, as hover prefetch does, at most
     * `prefetch.concurrency` such fetches run: the oldest is aborted for a
     * new one, unless a navigation is waiting on it. A page that has come in
     * is parsed when the main thread is next idle (2s at most), or at once
     * if a navigation is waiting on it.
     */
    this.prefetch = (links, { intent } = {}) => {
      for (const link of each(links)) {
        const href = typeof link === 'string' ? link : link?.href;

        if (href) prefetch(href, intent);
      }
    };

    /**
     * Seed the cache with HTML you already have, without fetching. Returns
     * true when the cache was populated; false for a URL on another origin,
     * one already cached, or HTML without a view. To replace a cached page,
     * delete its entry first. A fetch of the URL still in flight doesn't
     * replace the precached page when it lands, and a navigation waiting
     * on that fetch shows the precached page.
     */
    this.precache = (url, html) => {
      if (typeof url !== 'string' || typeof html !== 'string') return false;

      const key = cacheKey(url);

      if (!key || cache.has(key)) return false;

      const page = parsePage(html, key);

      if (!page) return false;

      kept.add(page);
      cache.set(key, page);
      trim();

      return true;
    };

    /** Remove every listener, the event mask and the announcer. Links load normally after. */
    this.destroy = () => {
      listeners.abort();
      controller?.abort();
      for (const abort of aborts.values()) abort.abort();
      stopScrollWatch();
      mask?.remove();
      announcer?.remove();
      clearTimeout(undoing);
      undoing = null;
      letGo()?.resolve?.();

      if (manualScrollRestoration) history.scrollRestoration = 'auto';

      enabled = false;
    };

    this.location = toLocation(location.href);

    if (debug === true) console.warn("pjax-max: debug takes { debug } from '@webflow/pjax-max/debug', not true.");
    else if (debug) hooks = debug(this, options, { Transition, Renderer, signal });

    const page = parsePage(document.cloneNode(true), withoutHash(this.location.href));

    if (!wrap || !page) {
      console.warn('pjax-max: no [data-router-wrapper] or [data-router-view], so links load normally.');
      return;
    }

    enabled = true;
    this.namespace = page.slug;
    held.add(page);
    cache.set(page.url, page);

    index = history.state?.[STATE_KEY]?.index ?? 0;
    history.replaceState(stateFor(index, history.state, null, page.slug, history.state?.[STATE_KEY]?.state), '');

    if (manualScrollRestoration) history.scrollRestoration = 'manual';

    ready = renderer(page.slug).then(First => {
      const first = new First(page, wrap);

      first.view = wrap.querySelector('[data-router-view]');
      current = first;

      first.onEnter?.();
      first.onEnterCompleted?.();
      runEntrance(first.view, null, page.data);
    });

    ready.catch(error => console.error(error));

    document.addEventListener('click', onClick, { signal });
    document.addEventListener('pointerover', onIntent, { signal });
    document.addEventListener('focusin', onIntent, { signal });
    addEventListener('popstate', onPopState, { signal });
    addEventListener('hashchange', stampFragment, { signal });

    mask = createMask();
    announcer = createAnnouncer();
    prefetchCritical();
  }
}
