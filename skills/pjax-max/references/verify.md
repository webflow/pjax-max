# Verify

A transition is done when a real browser has shown that it comes to rest clean. Tests and reading the code don't show that: layout, frames and the back button only exist in a browser.

Contents: [Turn the diagnostics on](#turn-the-diagnostics-on) · [Definition of done](#definition-of-done) · [Run the checks](#run-the-checks) · [The page at rest](#the-page-at-rest) · [In an automated browser](#in-an-automated-browser) · [When something is wrong](#when-something-is-wrong)

## Turn the diagnostics on

```js
import { debug } from '@webflow/pjax-max/debug';

const core = new Core({ transitions, debug });
window.core = core; // while you work, for the checks below
```

They report in the console what otherwise fails silently, and each warning names the section of this file that covers it. One `info` line per navigation names the transitions that ran:

```
pjax-max: /work → /about in 0.2s. out: "slide", in: "slide".
```

That line is how you confirm your transition was the one picked. It names the key each half was looked up by (`"default"`, `"slide"`, `"_popstate_back"`, or one `choose` returned), not a class: report what it prints, and which recipe your `transitions` map gives that key, rather than that it shows the recipe ran. Read the console after every navigation you test. Take `debug` (and `window.core`) out of the production build when you finish.

## Definition of done

Run each of these in the browser, on the real site, and note what you saw. Report what you checked, and anything you couldn't.

1. **Every transition you added, by clicking a real link.** After it: the page is [at rest](#the-page-at-rest), the URL and title are the new page's, and the console has no warnings.
2. **Back, then forward.** Both complete. If back and forward have a direction (Slide), back comes from the other side, and so does a split headline, the last glyph of each line first, turned the same way.
3. **A second click before the first has finished playing out**, on a link in the header. It isn't lost: the first page comes in, and then the second. The header marks each at its click, and the next navigation starts clean.
4. **A page that isn't cached.** Reload, then click without hovering first. Nothing flashes while it loads. Then again on a slow connection, with a second click on a link in the header while the first page is still loading: it goes straight to the second.
5. **Each kind of page, loaded directly.** Its entrance plays, and nothing shows before it.
6. **From a scrolled position.** The new page starts at the top (or its `#anchor`), and back returns to where the old one was.
7. **Reduced motion** (`prefers-reduced-motion: reduce`). Views swap at once, nothing is hidden, nothing animates.
8. **A narrow screen.** No horizontal scrollbar appears while two views share the screen.

## Run the checks

[`scripts/check.mjs`](../scripts/check.mjs) does the list above in a real browser, in about a minute, and prints what it saw for each item. Run it first, before reading code or writing checks of your own: a FAIL names what it saw, and the third note below says which section of [When something is wrong](#when-something-is-wrong) to read for it. Start the site's dev server, then, from the project:

```bash
node node_modules/@webflow/pjax-max/skills/pjax-max/scripts/check.mjs http://localhost:5173/ --out .pjax-max-check
```

It follows the links on that page (each named `data-transition` first), by real clicks, and reports PASS or FAIL with the evidence: whether each navigation happened in place and came to rest with one view, what was left inline, whether anything showed before its entrance, back and forward, a second click mid-navigation and whether it was followed, an uncached page on a slow connection and a second click while it loads, a scrolled start, reduced motion, a narrow screen, and the console. With the diagnostics on it also lists which transition ran for each navigation. Write your own checks only for what it doesn't cover: things specific to the site, like a menu or a form that has to keep working.

- It needs `playwright-core` (or `playwright`) in the project, and Chrome: `npm i -D playwright-core` uses the Chrome already installed. Don't add it to a project without asking; without it, do the list by hand with whatever browser tool you have. [`scripts/recorder.js`](../scripts/recorder.js) is the part that watches the page frame by frame, and can be evaluated in any page: `window.__pjaxMaxCheck.atRest()` is the snippet below, and `summary()` says what the frames since `reset()` showed.
- **It can't see what a transition looks like.** `--out` saves a strip of frames for each link. Look at them: the cover's color, what is on screen at the cut, whether anything jumps. That part is yours.
- A FAIL names what it saw, and the sections under [When something is wrong](#when-something-is-wrong) say what causes it. "Never came to rest" with clicks still blocked is [a half that never finishes](#a-half-never-finishes); two views is [the old page still there](#the-old-page-is-still-there); "a page load" is [a reload instead of a transition](#the-page-reloads-instead-of-transitioning).
- Entrances that wait for the visitor to scroll to them are fine: only what is on screen has to have entered.
- **Stop every server you started** (the dev server, a static server for the checks) before you finish, and say in the report that you did. One left running holds its port, and the next server started there, the user's or a check's, fails or serves the wrong site.

## The page at rest

After a navigation, wait for it to end and for any tail to play out (about a second for Slide), then run this in the page:

```js
(() => {
  const views = document.querySelectorAll('[data-router-view]');
  const view = views[views.length - 1];
  const style = el => el?.getAttribute('style') || '';

  return {
    views: views.length,
    transitioning: window.core?.transitioning,
    eventMask: document.querySelector('[data-pjax-mask]')?.style.pointerEvents,
    viewStyle: style(view),
    entranceStyles: [...new Set([...view.querySelectorAll('[data-entrance]')].map(style))],
    backdrop: style(document.querySelector('.backdrop')),
    header: style(document.querySelector('.site-header')),
    widerThanScreen: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    scrollY: Math.round(scrollY),
    title: document.title
  };
})()
```

Clean is: `views: 1`, `transitioning: false`, `eventMask: "none"`, `viewStyle` and each of `entranceStyles` empty but for a `will-change`, which stays (house rule 28), `backdrop: ""`, `header` with nothing a transition set, `widerThanScreen: false`. Anything else is a transition that left something behind; find it below.

To wait for a navigation from a script: `await core.redirect('/about', 'slide')` resolves when it ends, as does a `NAVIGATE_END` listener after a click.

## In an automated browser

- **A hidden or background tab never finishes a transition.** The browser pauses `requestAnimationFrame` there, GSAP stops ticking, and the half's promise never settles. The diagnostics say so: "a promise that hasn't settled". Use a visible tab, or headless Chrome, which renders frames. If neither is possible, tick GSAP by hand from the page's own instance for the length of the check: `setInterval(() => gsap.ticker.tick(), 16)`. Reach that instance by importing GSAP in the page from the same URL the site's script does.
- **A hidden tab can have no height.** Anything measured then is wrong. Reload once the tab is visible.
- **To see a transition mid-way,** slow GSAP down rather than pausing it: `gsap.globalTimeline.timeScale(0.125)`, take screenshots, then set it back to `1`. Pausing the global timeline and stepping it by hand can leave a half unfinished.
- **A scripted click doesn't hover,** so `data-prefetch="hover"` hasn't fetched anything. The first navigation waits on the network, and Instant falls back to Mask. That is correct behavior, not a bug.
- **Back and forward** are `history.back()` and `history.forward()`.

## When something is wrong

**If the code came from a recipe, compare it with the shipped one before changing anything:** `diff` the project's copy against `node_modules/@webflow/pjax-max/skills/pjax-max/recipes/`. A recipe's body is what was proven, and the copy should differ only where [`page.md`](../recipes/page.md) says to adapt it (`SELECTORS` and `INK` in `layers.js`, the numbers in `timings.js`). Any other difference is the first suspect: restore that part of the file, then look further only if the fault remains.

### A half never finishes

The page stops responding to clicks after a navigation starts, and the URL has already changed.

A half ends when it calls `done()` or when the promise it returns settles. Until then pjax-max keeps an invisible layer over the page that takes every click and scroll.

| Cause | Fix |
|---|---|
| A recipe's `in` (Slide's, Overlap's) ends part-way, by `doneAt(tl, …, done)` at its end, and that call is missing or changed. | Diff the file against the shipped recipe in `node_modules/@webflow/pjax-max/skills/pjax-max/recipes/` and restore it. Don't return the timeline instead: the half then ends late, and the page's entrance waits for the whole transition. |
| The method starts an animation and returns nothing. | Return the tween or timeline, or call `done()` in its `onComplete`. |
| The method is `async` and awaits something that never resolves. | `next` is the exception: if the page can't be loaded it stays pending while the browser loads it, and resolves with the page that was left if that one [comes back](#the-page-comes-back-a-second-after-a-click). Anything else you await must resolve. |
| The animation was killed, or its target isn't in the document. | Don't `kill()` a tween a half returned. Check the selector. |
| The tab is hidden. | See [In an automated browser](#in-an-automated-browser). |

### The page reloads instead of transitioning

The link works, but as a normal page load. With the diagnostics on, the reason is in the console, and again on the next page (it survives the reload).

| Reason given | Fix |
|---|---|
| An error and its stack | Something threw in a transition, a renderer or a hook. Fix it; the stack names the line. |
| "a promise in it was rejected with an AbortError" | A half returned an animation's promise, such as `element.animate().finished`, and the animation was cancelled. A rejection is an error like any other. Don't cancel an animation a half returned, or catch the rejection. |
| "the server answered 404" (or another status) | The link is wrong, or the dev server doesn't serve that path. A 204 has no page in it: see [the next section](#the-page-comes-back-a-second-after-a-click). |
| "the response is …, not HTML" | The link goes to a file whose URL doesn't end in a known extension. Add `download` or `data-router-disabled` to it. |
| "the response has no [data-router-view]" | That page lacks the wrapper and view. Every page that should transition needs them. |

Without any reason logged: the link is one pjax-max leaves to the browser. That is every link to another origin (an absolute URL to the production domain, on a dev host, counts), a `target` other than `_self`, `download`, a path ending in a file extension (`.pdf`, `.zip`, `.jpg`, and a site's own `.js`, `.css`, `.json` and `.md`, which makes a page like `/blog/moving-to-next.js` a page load too; the README has the list), and anything inside `[data-router-disabled]`. A path ending in `.html` or `.htm` is a page, and is routed like any other, as is one with an extension that isn't on the list.

### The page comes back a second after a click

The out half plays, the URL changes, and a second later the page that was left returns, through the `in` of the same transition. That is the library undoing a navigation: it fell back to a page load, and the browser didn't replace the page. The diagnostics say both, with the reason for the fallback.

| Cause | Fix |
|---|---|
| The link is a download, or answers 204. | Add `download` or `data-router-disabled` to it, so it never starts a navigation. |
| The server took longer than a second to answer a page that can't be swapped in (an error page, a page without a view). | Fix the reason for the fallback, above. The slow page still arrives and replaces this one. |
| A `beforeunload` prompt was cancelled. | Nothing: that is the visitor staying. |

The undo is a navigation: `onLeave`, `onEnter`, the events and `pageEntrance` run again for the page that comes back, so they have to cope with a page they have already set up once. A transition's `in` has to work with a `to` of the same slug as its `from`.

### An option or a transition is ignored

The diagnostics name the option. The mistakes behind most of these:

| Written | Should be |
|---|---|
| `transitions: { contextual: { slide: Slide } }` | `transitions: { slide: Slide }`. The map is flat; that nesting is Highway.js. |
| `transitions: { '/about': Slide }` | `transitions: { about: Slide }`. Pathname keys have no outer slashes, and `/` is `_home`. |
| `transitions: { default: () => import('./slide.js') }` | The class itself. Only renderers load lazily. |
| `_popstate: Slide` | `_popstate: { back: Slide, forward: Slide }` |
| `onLeave: fn`, `onEnter: fn` | Arrays: `onLeave: [fn]` |
| `pageEntrance: fn` | `pageEntrance: { default: fn }` |
| `data-transition="slide"` with no `slide` key | Add the key, or fix the name. |
| `debug: true` | `debug` from `@webflow/pjax-max/debug` |

### Markup the router can't use

One `[data-router-wrapper]`, with one `[data-router-view="slug"]` as its direct child, on every page. Incoming views are appended to the wrapper itself, so a view nested deeper, or outside it, ends up in the wrong place. What stays between pages goes outside the wrapper.

### The old page is still there

After a navigation both pages are in the document, one above the other, or the new one seems not to have arrived.

pjax-max never removes the old view: the transition does, which is what lets two views share the screen. In `in`, call `from.remove()` when the old view is no longer needed. In a timeline, that is a `.call()` at its end, as in `slide.js`. If `in` calls `done()` early, the remove still has to happen when the timeline finishes, and `finishTail` has to be in Core's `onLeave` so a tail cut short by the next click still runs it.

### Two routers on one page

Every link is handled twice, or by a router with old options. A hot reload ran the module again and created a second `Core`. Destroy the old one first:

```js
window.core?.destroy();
window.core = new Core({ … });
```

### The new page shows for a moment before it animates

Its start state was set too late. Set it synchronously at the top of `in` (a `gsap.set()`, or a `fromTo()`, which renders its from-state at once), before any `await`. For entrances, the hiding is `prepare()` in Core's `onEnter`, which runs before `in`, and the critical CSS in `<head>` for the first page.

### The wrong color flashes

The view has a background of its own, or the page's color was taken from the old page. Views have none; `<html>` paints `--bg`, which `paint()` sets from the incoming view's `data-router-data` in `onEnter`. A view that shares the screen with another is given its color inline, from its data, and loses it at the end.

To tween a color, give the tween both ends as resolved colors from `getComputedStyle()`. GSAP reads an element's inline value first and can't start from a `var()`.

### Something fixed in the page moves with the view

A view with a transform, or with a `will-change: transform` (page.css gives every view one), is the box anything `position: fixed` inside it is placed in: a modal or a bar that keeps to the screen rides with the view while it moves, and stays out of place at rest, as the hint stays (house rule 28). An element that has to keep to the screen goes outside the wrapper, or is made sticky. And remove the inline properties that moved the view by hand at the end, as the recipes do: `transform`, `translate`, `rotate`, `scale`, and whatever else the transition set, but not `will-change`.

### A slide covers the whole screen in one color

The header's mask was scaled by a viewport height of zero (a hidden tab), which GSAP keeps. Reload in a visible tab. `headerMask()` in `layers.js` guards against it; a hand-written equivalent must too.

### The entrance starts late

`done()` is only called when the timeline ends. Call it part-way with `doneAt(tl, fraction, done)`, from an `in` that is not `async` and returns nothing.

### The next click glitches

A tail was still playing when the next navigation started. Put `finishTail` in Core's `onLeave`.

### Scripts in the new page don't run

By design: `<script>`s inside a view are inert when it is swapped in. Initialize from a Renderer's `onEnter`, from `onEnter`, or from `pageEntrance`. `runViewScripts: true` executes them, on every visit including returns.

### Something on the page was set up twice, or stopped working after a navigation

It was initialized on elements inside the view, which are replaced. Tear it down in `onLeave` (or a Renderer's `onLeave`) and set it up in `onEnter`, or attach its listeners to something outside the wrapper.

### The scroll position is wrong after a navigation

Set `manualScrollRestoration: true`. While the old view is pinned, the browser's own restoration scrolls a page that is about to change height.
