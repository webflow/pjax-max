# What other routers taught you

pjax-max shares its markup and class names with Highway.js, and most page-transition tutorials are written for Barba. Code written from memory of either will run and quietly do the wrong thing. Read the types (`node_modules/@webflow/pjax-max/dist/pjax-max.d.ts`) instead of trusting recall, and check this table when porting.

## From Highway.js

The markup is the same (`data-router-wrapper`, `data-router-view`, `data-transition`, `data-router-disabled`), and so are the class names. These are not:

| Highway | pjax-max |
|---|---|
| `transitions: { default: A, contextual: { slide: B } }` | One flat map: `transitions: { default: A, slide: B }`. A nested `contextual` object is ignored. |
| Transitions keyed only by view name | Also by destination pathname (`about`, `work/project`, `_home` for `/`), and `_popstate: { back, forward }`. Order of precedence is in the types. |
| A half finishes only by calling `done()` | By `done()` or by returning a promise or a GSAP tween. Return the tween and skip `done`. |
| `H.on('NAVIGATE_END', ({ to, from, trigger, location }) => …)` | `core.addEventListener('NAVIGATE_END', e => e.detail)`. `Core` is an `EventTarget`; there is no `on()`. |
| `attach(links)` after adding links to the page, `detach(links)` to opt them out | Not needed, and neither exists. One delegated listener handles links added at any time. To opt a link out, give it or an ancestor `data-router-disabled`, at any time. |
| A click while a navigation is running is dropped | If the page is still loading, the navigation goes to the new one instead. Otherwise the last one is followed as the navigation ends. `NAVIGATE_TO` says where each leads, at the click: move the header's current-page mark from it. |
| Hard reload on a failed fetch | Also for a non-HTML response and a page without a view. |
| No knowledge of the next page in `out` | `next`, a promise for the parsed incoming page, and `data` from each view's `data-router-data`. |
| No back/forward direction | `_popstate: { back, forward }`, and each half gets `direction`: `'back'`, `'forward'`, or null for a link, whatever key picked the transition. |

The same in both: the transition removes the old view (`from.remove()`), and the Renderer hooks have the same four names. Unlike Highway, views carry no `data-transition-in` / `data-transition-out` while a half runs: a transition that styles by them sets its own attribute or class in `out` and `in`.

New here, with nothing to port from: `pageEntrance`, `onEnter` / `onLeave` arrays, `head` merging (`@webflow/pjax-max/head`), `prefetch()` / `precache()` and `data-prefetch`, `runViewScripts`, `manualScrollRestoration`, `cleanAnchors`, state kept on history entries (`core.state` / `setState()`), and the diagnostics in `@webflow/pjax-max/debug`.

## From Barba

| Barba | pjax-max |
|---|---|
| `data-barba="wrapper"` | `data-router-wrapper` |
| `data-barba="container"` with `data-barba-namespace="home"` | `data-router-view="home"` |
| `barba.init({ transitions: [{ name, leave, enter }] })` | `new Core({ transitions: { default: class extends Transition { out() {} in() {} } } })` |
| `leave({ current, next, trigger })` | `out({ from, next, trigger, data })`. `from` is the element; `next` is a promise for the parsed page, not a container. |
| `enter({ current, next })` | `in({ from, to, data })` |
| `this.async()` or a returned promise | `done()` or a returned promise |
| `once()` | `pageEntrance`, which also runs for the first page |
| `sync: true` | Nothing to set. Both views are on screen for as long as the transition leaves `from` in the document. |
| Barba removes the old container | The transition does: `from.remove()`. Forget it and both pages stay. |
| Rules: `from` / `to` with `namespace`, `route`, `custom` | A rule on both sides is `choose({ from, to, direction, trigger })`, returning a key of the map: `slug` is the namespace and `location.pathname` the route, and `to.slug` is known on back and forward only. A rule on one side is a key: a view slug, a pathname, or a `data-transition` name. |
| `views: [{ namespace, beforeEnter, afterLeave }]` | `renderers: { home: class extends Renderer { onEnter() {} onLeave() {} } }` |
| `barba.hooks.before(…)` and friends | `onLeave` / `onEnter` arrays, or the `NAVIGATE_*` events |
| `data-barba-prevent` | `data-router-disabled` |
| `preventRunning` | Nothing to set. A link clicked during a navigation is followed: in place of a page still loading, or as the navigation ends, the last one only. |
| `@barba/prefetch` | `data-prefetch="hover"` or `"critical"`, `core.prefetch()` |

A Barba tutorial's animation usually fades or moves the containers themselves. Port the wiring, not the motion: see [`taste.md`](taste.md).

## Not the View Transitions API

pjax-max doesn't call `document.startViewTransition()`, and CSS `@view-transition` for cross-document navigations is a separate browser feature that needs no router. If the user asks for that by name, say they are different tools before going further. Don't mix the two on one site.
