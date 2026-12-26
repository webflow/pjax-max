/**
 * Diagnostics for development, as Core's `debug` option:
 *
 *   import { debug } from '@webflow/pjax-max/debug';
 *   new Core({ transitions, debug });
 *
 * They say, in the console, what would otherwise go wrong silently: an
 * option or a transition that is ignored, a half that never finishes, why a
 * navigation became a normal page load (kept across that load, and said
 * again as the next page starts), a page load the browser didn't follow, a
 * previous view that was never removed, and a second router on the page.
 * One line per navigation says which transitions ran. Leave it out of
 * production builds.
 */

const STORE = 'pjax-max:fallback';
const GUIDE = 'skills/pjax-max/references/verify.md';

const IGNORED = 'An option or a transition is ignored';
const MARKUP = 'Markup the router can\'t use';
const STALLED = 'A half never finishes';
const RELOADS = 'The page reloads instead of transitioning';
const OLD_VIEW = 'The old page is still there';
const TWO = 'Two routers on one page';

const UNDONE = 'The browser hadn\'t replaced the page a second later, so the navigation was undone and the page that was left came back in.';

const OPTIONS = ['renderers', 'transitions', 'choose', 'onLeave', 'onEnter', 'pageEntrance', 'head', 'runViewScripts', 'manualScrollRestoration', 'cleanAnchors', 'cache', 'prefetch', 'debug'];

const live = new Set();

const warn = (text, section) => console.warn(`pjax-max: ${text} Guide: ${GUIDE}, "${section}".`);
const info = text => console.info(`pjax-max: ${text}`);

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isClass = fn => /^class[\s{]/.test(Function.prototype.toString.call(fn));
const seconds = ms => `${(ms / 1000).toFixed(1)}s`;
const pathOf = location => location.pathname + (location.anchor ?? '');
const nameOf = transition => `${transition.constructor?.name || 'a transition'} ("${transition.name}")`;

function checkTransition(label, value, Transition) {
  if (typeof value !== 'function') {
    warn(`${label} isn't a class, so it's ignored.`, IGNORED);
  } else if (!value.prototype) {
    warn(`${label} is a function, not a class, and can't be constructed. Transitions aren't loaded lazily: give the class itself.`, IGNORED);
  } else if (value !== Transition && !(value.prototype instanceof Transition)) {
    warn(`${label} doesn't extend Transition, so it has no default halves: without both an out() and an in() of its own, the navigation fails.`, IGNORED);
  }
}

function checkTransitions(transitions, Transition) {
  if (!isObject(transitions)) return warn('transitions must be an object of Transition classes.', IGNORED);

  for (const [key, value] of Object.entries(transitions)) {
    if (key === '_popstate') {
      if (!isObject(value)) {
        warn('transitions._popstate takes an object: _popstate: { back: A, forward: B, priority: true }.', IGNORED);
        continue;
      }

      for (const [direction, entry] of Object.entries(value)) {
        if (direction === 'priority') continue;
        if (direction === 'back' || direction === 'forward') checkTransition(`transitions._popstate.${direction}`, entry, Transition);
        else warn(`transitions._popstate.${direction} is ignored: its keys are back, forward and priority.`, IGNORED);
      }
    } else if (key === 'contextual' && isObject(value)) {
      warn(`transitions.contextual is an object, as in Highway.js. This map is flat: move its keys (${Object.keys(value).join(', ')}) up a level, next to default, so data-transition can find them.`, IGNORED);
    } else {
      checkTransition(`transitions.${key}`, value, Transition);

      if (/^\/|\/$/.test(key)) {
        warn(`transitions["${key}"] never matches: pathname keys have no outer slashes. Use "${key.replace(/^\/+|\/+$/g, '') || '_home'}".`, IGNORED);
      }
    }
  }
}

function checkOptions(options, { Transition, Renderer }) {
  const { transitions, renderers, pageEntrance } = options;

  for (const key of Object.keys(options)) {
    if (!OPTIONS.includes(key)) warn(`unknown option "${key}" is ignored. The options are ${OPTIONS.join(', ')}.`, IGNORED);
  }

  if (transitions != null) checkTransitions(transitions, Transition);

  if (renderers != null) {
    if (!isObject(renderers)) warn('renderers must be an object keyed by view slug.', IGNORED);
    else {
      for (const [slug, entry] of Object.entries(renderers)) {
        if (typeof entry !== 'function' && typeof entry?.then !== 'function') {
          warn(`renderers.${slug} must be a Renderer subclass, a function returning import(), or an import() promise.`, IGNORED);
        } else if (typeof entry === 'function' && isClass(entry) && entry !== Renderer && !(entry.prototype instanceof Renderer)) {
          warn(`renderers.${slug} is a class that doesn't extend Renderer, so it's called as a function and throws.`, IGNORED);
        }
      }
    }
  }

  for (const name of ['onLeave', 'onEnter']) {
    const list = options[name];

    if (list == null) continue;
    if (!Array.isArray(list)) warn(`${name} must be an array of functions, ${name}: [fn]. Anything else throws on every navigation.`, IGNORED);
    else if (list.some(fn => typeof fn !== 'function')) warn(`${name} holds something that isn't a function, which throws on every navigation.`, IGNORED);
  }

  if (options.choose != null && typeof options.choose !== 'function') {
    warn('choose must be a function that returns a key of transitions, or nothing. Anything else throws on every navigation a link\'s data-transition doesn\'t decide.', IGNORED);
  }

  if (options.head != null && typeof options.head !== 'function') {
    warn('head takes a merge from \'@webflow/pjax-max/head\': import { head } from \'@webflow/pjax-max/head\' and pass it, or createHead({ attribute, rerunScripts }) for other settings. Anything else is ignored, so nothing outside the wrapper changes between pages.', IGNORED);
  }

  if (pageEntrance != null) {
    if (!isObject(pageEntrance)) warn('pageEntrance must be an object keyed by view slug or "default", pageEntrance: { default: fn }. A function on its own never runs.', IGNORED);
    else {
      for (const [slug, fn] of Object.entries(pageEntrance)) {
        if (typeof fn !== 'function') warn(`pageEntrance.${slug} isn't a function, so it never runs.`, IGNORED);
      }
    }
  }
}

function checkPage() {
  const wrap = document.querySelector('[data-router-wrapper]');
  const views = document.querySelectorAll('[data-router-view]');

  if (!wrap || !views.length) return;

  if (views.length > 1) warn(`${views.length} [data-router-view] elements are on the page. A page has one, inside the wrapper.`, MARKUP);

  if (views[0].parentElement !== wrap) {
    warn('the [data-router-view] isn\'t a direct child of [data-router-wrapper]. Incoming views are appended to the wrapper itself, so the view has to be its child.', MARKUP);
  }
}

function recall() {
  let stored;

  try {
    stored = JSON.parse(sessionStorage.getItem(STORE));
    sessionStorage.removeItem(STORE);
  } catch {}

  if (stored) warn(`the last navigation, to ${stored.to}, fell back to a page load: ${stored.why}${stored.undone ? ` ${UNDONE}` : ''}`, RELOADS);
}

function remember(report) {
  try {
    sessionStorage.setItem(STORE, JSON.stringify(report));
  } catch {}
}

function forget() {
  try {
    sessionStorage.removeItem(STORE);
  } catch {}
}

function whyNot(response) {
  const type = response.headers.get('content-type');

  if (!response.ok || response.status === 204 || response.status === 205) return `the server answered ${response.status}.`;
  if (type && !/html/i.test(type)) return `the response is ${type}, not HTML.`;

  return 'the response has no [data-router-view].';
}

/**
 * Make the diagnostics, with a setting of your own. `stall` is how long, in
 * ms, a half or a page load may take before it's reported (3000), and how
 * long after a navigation a leftover view is looked for.
 */
export function createDebug({ stall = 3000 } = {}) {
  return (core, options, { Transition, Renderer, signal }) => {
    const reasons = new Map();
    const timers = new Set();
    let here = pathOf(core.location);
    let nav = null;
    let fallen = null;

    // Kept by the promise it resolves: when the page a navigation waits for is in hand, whichever it turns to.
    const signalled = () => {
      let resolve;
      const promise = new Promise(done => { resolve = done; });

      return Object.assign(promise, { resolve });
    };

    const later = (fn, ms) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);

      timers.add(timer);

      return timer;
    };

    const cancel = timer => {
      clearTimeout(timer);
      timers.delete(timer);
    };

    const guard = fn => (...args) => {
      try {
        fn(...args);
      } catch (error) {
        console.error('pjax-max: the diagnostics failed.', error);
      }
    };

    guard(() => {
      if (live.size) warn('another Core is already running on this page (a hot reload?). The older one still handles clicks: call its destroy() before creating a new one.', TWO);

      live.add(core);
      recall();
      checkOptions(options, { Transition, Renderer });
      checkPage();
    })();

    signal.addEventListener('abort', () => {
      live.delete(core);
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    });

    core.addEventListener('NAVIGATE_END', guard(({ detail: { from, to, location } }) => {
      const ended = nav;
      const there = pathOf(location);

      info(`${ended?.undo ? `back on ${there}` : `${here} → ${there}`} in ${seconds(performance.now() - (ended?.at ?? performance.now()))}. out: "${ended?.out}", in: "${ended?.in}".`);
      here = there;

      later(() => {
        if (nav === ended && from.view.isConnected) {
          warn(`the previous view (data-router-view="${from.view.getAttribute('data-router-view')}") is still in the document ${seconds(stall)} after the navigation to ${there} ended. pjax-max never removes it: call from.remove() in in().`, OLD_VIEW);
        }
      }, stall);
    }), { signal });

    return {
      start: guard(({ location, contextual, chosen, load, undone, turned }) => {
        // An undo, or a navigation a press turned, plays no out half of its own: one has run already.
        const before = undone || turned ? nav : null;
        const started = { to: pathOf(location), at: performance.now(), loaded: false, undo: Boolean(undone), out: before?.out, landed: before?.landed ?? signalled() };
        const map = isObject(options.transitions) ? options.transitions : {};
        const keys = Object.keys(map).filter(key => key !== '_popstate');

        if (turned) info(`the navigation to ${before?.to} turns to ${started.to}, which was pressed while ${before?.to} was still loading.`);

        nav = started;
        load.then(() => {
          started.loaded = true;
          if (nav === started) started.landed.resolve();
        }, () => { started.loaded = true; });

        if (undone) {
          if (fallen) remember({ ...fallen, undone: true });
          warn(`the page load of ${fallen?.to ?? undone} didn't replace the page within a second (a 204, a download, a cancelled leave prompt, or a slow server), so the navigation is undone: ${started.to} comes back in, through the in() of the transition whose out() ran. A link to a file wants download or data-router-disabled.`, RELOADS);
        } else {
          fallen = null;
          forget();
        }

        const names = key => Object.hasOwn(map, key) && typeof map[key] === 'function';
        const known = keys.length ? `: ${keys.join(', ')}` : '';

        if (contextual && Object.keys(map).length && !names(contextual)) {
          warn(`data-transition="${contextual}" names no transition, so the usual lookup applies. It has to be a key of transitions${known}.`, IGNORED);
        }

        if (chosen && Object.keys(map).length) {
          if (typeof chosen !== 'string') {
            const what = typeof chosen === 'function' ? `the class ${chosen.name || '(anonymous)'}` : typeof chosen.then === 'function' ? 'a promise' : String(chosen);

            warn(`choose returned ${what}, so the usual lookup applies. Return a key of transitions, as a string, at once${known}.`, IGNORED);
          } else if (!names(chosen)) {
            warn(`choose returned "${chosen}", which names no transition, so the usual lookup applies. It has to be a key of transitions${known}.`, IGNORED);
          }
        }

        later(() => {
          if (nav === started && !started.loaded) info(`still loading ${started.to} after ${seconds(stall)}. The navigation carries on when it arrives.`);
        }, stall);
      }),

      watch: guard((transition, half, result, playing) => {
        if (nav) nav[half] = transition.name;

        const label = `${half}() of ${nameOf(transition)}`;
        const began = performance.now();
        const ready = half === 'out' && nav ? nav.landed : Promise.resolve();
        let timer = null;
        let late = false;
        let over = false;

        ready.then(() => {
          if (over) return;

          timer = later(() => {
            late = true;
            warn(`${label} hasn't finished after ${seconds(stall)}. ${typeof result?.then === 'function'
              ? 'It returned a promise that hasn\'t settled: an animation that was killed, is paused, or is in a hidden tab never does.'
              : 'It returned nothing, so it has to call done(), or return its animation, or be async. A recipe\'s in() calls done() part-way, by doneAt(): if this one came from a recipe, compare it with the shipped file.'} The page stays blocked until the half finishes.`, STALLED);
          }, stall);
        });

        const settle = () => {
          over = true;
          cancel(timer);
          if (late) info(`${label} finished after ${seconds(performance.now() - began)}.`);
        };

        playing.then(settle, settle);
      }),

      miss: guard((url, response) => reasons.set(url, whyNot(response))),

      fail: guard((error, location, undo, pressed) => {
        const to = pathOf(location);
        const why = typeof error === 'symbol'
          ? reasons.get(location.href.split('#')[0]) ?? 'the page could not be loaded.'
          : `${error?.name === 'AbortError' ? 'a promise in it was rejected with an AbortError, as the finished promise of a cancelled animation is. ' : ''}${String(error?.stack ?? error).split('\n').slice(0, 5).join('\n')}`;

        fallen = { to, why };
        remember(fallen);
        warn(undo
          ? `undoing the navigation failed too, so the browser was asked for ${to} and the page is unblocked as it stands: ${why}`
          : `the navigation to ${to} fell back to a page load${pressed ? `, of ${pathOf(pressed)}, which was pressed since` : ''}: ${why}`, RELOADS);
      }),

      keep: guard((location, instead, handed) => {
        info(handed
          ? `the browser loads ${pathOf(location)} in place of ${fallen?.to}, which the last navigation fell back to.`
          : `${pathOf(location)} is followed once the navigation${nav ? ` to ${nav.to}` : ''} ends${instead ? `, in place of ${pathOf(instead)}` : ''}.`);
      }),

      skip: guard(location => {
        info(`ignored a click on the link to ${pathOf(location)}: the navigation to ${nav?.to} is still running, and the link is in the page it leaves, or leads nowhere.`);
      })
    };
  };
}

export const debug = /* @__PURE__ */ createDebug();
