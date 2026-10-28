// Watches a page that runs pjax-max, frame by frame, from inside it. check.mjs
// injects this before the page's own scripts; any browser tool that can
// evaluate JavaScript in the page can do the same and read window.__pjaxMaxCheck.
(() => {
  if (window.__pjaxMaxCheck) return;

  // What a transition or an entrance sets inline, and has to hand back. Not
  // will-change, which stays (house rule 28).
  const SET = /(^|;)\s*(position|top|left|right|bottom|inset|width|height|transform|translate|rotate|scale|opacity|visibility|z-index|clip-path|pointer-events)\s*:/;
  const LIMIT = 6000;
  const frames = [];
  const tracked = new Map();
  let nextId = 0;
  let last = '';
  let changedAt = performance.now();

  const style = el => el?.getAttribute('style') || '';
  const views = () => document.querySelectorAll('[data-router-view]');
  const blocked = () => document.querySelector('[data-pjax-mask]')?.style.pointerEvents === 'auto';
  const showing = el => {
    const computed = getComputedStyle(el);

    return computed.visibility !== 'hidden' && computed.display !== 'none' && parseFloat(computed.opacity) > 0.01;
  };
  // Well inside the window. What waits below the fold, or at its edge, to enter on scroll is not on screen yet.
  const onScreen = el => {
    const box = el.getBoundingClientRect();

    return box.bottom > 0 && box.top < window.innerHeight * 0.85 && box.right > 0 && box.left < window.innerWidth;
  };

  function sample() {
    const root = document.documentElement;
    const all = views();
    const view = all[all.length - 1];
    const entering = {};

    if (view) {
      for (const el of view.querySelectorAll('[data-entrance]')) {
        if (!tracked.has(el)) tracked.set(el, nextId++);
        entering[tracked.get(el)] = showing(el);
      }
    }

    // Every inline style in the document: when none has changed for a while, nothing is animating.
    const styled = document.querySelectorAll('[style]');
    let signature = `${all.length}|${blocked()}|${styled.length}`;

    for (const el of styled) signature += `|${el.getAttribute('style')}`;

    const now = performance.now();

    if (signature !== last) {
      last = signature;
      changedAt = now;
    }

    frames.push({
      t: Math.round(now),
      views: all.length,
      blocked: blocked(),
      wide: root.scrollWidth - root.clientWidth,
      y: Math.round(window.scrollY),
      opacity: Math.min(1, ...[...all].map(el => parseFloat(getComputedStyle(el).opacity))),
      entering
    });

    if (frames.length > LIMIT) frames.shift();

    requestAnimationFrame(sample);
  }

  window.__pjaxMaxCheck = {
    /** Forget the frames so far: call before the action you want to look at. */
    reset() {
      frames.length = 0;
      changedAt = performance.now();
    },

    /** Milliseconds since anything last moved: an inline style, the number of views, the event mask. */
    still: () => performance.now() - changedAt,

    /** One view, clicks let through, and nothing has moved for `quiet` ms. */
    settled: (quiet = 400) => views().length === 1 && !blocked() && performance.now() - changedAt >= quiet,

    /** What the frames since reset() showed. */
    summary() {
      const flashed = new Set();
      const seen = {};

      // An element that showed, hid, and showed again was on screen before its entrance.
      for (const frame of frames) {
        for (const [id, on] of Object.entries(frame.entering)) {
          const state = (seen[id] ??= { shown: false, hidden: false });

          if (on && state.hidden && state.shown) flashed.add(id);
          if (on) state.shown = true;
          else if (state.shown) state.hidden = true;
        }
      }

      const busy = frames.filter(frame => frame.blocked || frame.views > 1);

      return {
        frames: frames.length,
        ms: frames.length ? frames[frames.length - 1].t - frames[0].t : 0,
        // From the first frame of the navigation to the last: clicks blocked, or two views in the document.
        busy: busy.length ? busy[busy.length - 1].t - busy[0].t : 0,
        maxViews: Math.max(0, ...frames.map(frame => frame.views)),
        framesWithTwoViews: frames.filter(frame => frame.views > 1).length,
        widest: Math.max(0, ...frames.map(frame => frame.wide)),
        lowestViewOpacity: Math.min(1, ...frames.map(frame => frame.opacity)),
        flashed: flashed.size,
        scrolled: [...new Set(frames.map(frame => frame.y))].slice(0, 12)
      };
    },

    /** The page as it stands: verify.md's "the page at rest". */
    atRest() {
      const root = document.documentElement;
      const all = views();
      const view = all[all.length - 1];
      const entering = view ? [...view.querySelectorAll('[data-entrance]')].filter(onScreen) : [];

      return {
        views: all.length,
        slug: view?.getAttribute('data-router-view') ?? null,
        transitioning: window.core?.transitioning ?? null,
        blocked: blocked(),
        viewStyle: style(view),
        leftOnView: SET.test(style(view)),
        entering: entering.length,
        hidden: entering.filter(el => !showing(el)).length,
        leftOnEntering: [...new Set(entering.filter(showing).map(style).filter(text => SET.test(text)))].slice(0, 3),
        widerThanScreen: root.scrollWidth > root.clientWidth,
        scrollY: Math.round(window.scrollY),
        path: location.pathname + location.search,
        title: document.title
      };
    }
  };

  requestAnimationFrame(sample);
})();
