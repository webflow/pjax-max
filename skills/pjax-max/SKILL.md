---
name: pjax-max
description: Page transitions with pjax-max on multi-page sites (static HTML, Astro, Eleventy, WordPress, Rails, any server-rendered pages). Use this whenever a project has pjax-max installed, or the user asks for page transitions, animated navigation between pages, a mask, slide or fade between pages, a transition "like this site" or "like this video", or help with a navigation that freezes, reloads, or leaves the old page on screen, even if they never name pjax-max. It covers the page setup the router needs, turning a description or a reference into a proven transition recipe, wiring it, and verifying it in a browser. Read it before writing any transition. Code written from memory of Highway.js or Barba runs and quietly does the wrong thing.
license: MIT
metadata:
  library: "@webflow/pjax-max"
  library-version: "5.0.1"
---

# pjax-max

pjax-max swaps one element (the view) between server-rendered pages and leaves the animation to a `Transition` class. It is small and does little by itself: the quality of a transition is in how the page is set up around it and in what the transition moves. This skill carries both, as recipes that run on the pjax-max docs site, so you are choosing and adapting something proven, not inventing.

Paths below are relative to this file. In a project that has the package installed, this folder is `node_modules/@webflow/pjax-max/skills/pjax-max/`.

## First

1. **Check the fit.** pjax-max is for multi-page sites: static HTML, Astro without its client router, Eleventy, Hugo, WordPress, Rails, Django, Laravel, and sites Webflow publishes (read [`recipes/webflow.md`](recipes/webflow.md) too). It is not for an app that already has a client-side router (React Router, Next, Vue Router, SvelteKit navigation): two routers fight over `history`. If that is the project, say so and stop.
2. **Read the types.** `node_modules/@webflow/pjax-max/dist/pjax-max.d.ts` is the whole API in one file, with the contract of every option. Trust it over what you remember of similar libraries. If you are porting from Highway.js or Barba, read [`references/other-routers.md`](references/other-routers.md).
3. **Turn the diagnostics on** while you work: `import { debug } from '@webflow/pjax-max/debug'` and pass `debug` to `Core`. They put in the console the mistakes that otherwise fail silently, and each warning names the section of [`references/verify.md`](references/verify.md) that fixes it.
4. **Check for GSAP.** The recipes are written for GSAP 3 (`gsap@^3`). If the project doesn't have it, or has an older GSAP, ask before adding or upgrading a dependency.

## The workflow

1. **Set up the page**, once per site: [`recipes/page.md`](recipes/page.md). The wrapper and view, the mask layer, the page's color from view data, and an entrance on every page. Most of what makes a transition look right is here, and every recipe depends on it.
2. **Write the spec.** Whatever the user gave you (a precise description, one adjective, a URL, a video), turn it into the ten-line spec in [`references/brief-to-spec.md`](references/brief-to-spec.md). Then write it to `transition-spec.md` at the project's root before you change any other file, and say it's there: the user sees a file you write as you write it, where a spec that only reaches them in the report comes too late to correct, and the next agent to change the transition reads what was decided. Go on without waiting unless its "When to ask" says to ask. Skip this only when they named a recipe.
3. **Pick the recipe** that has the spec's structure: [`recipes/index.md`](recipes/index.md). For a vague brief the answer is Mask with an entrance. Don't invent a transition when a recipe fits, and say so plainly when none does.
4. **Copy it into the project**, with `layers.js`, `timings.js` and `entrance.js` beside it. Adapt the two things at the top of `layers.js`, `SELECTORS` (the header, the backdrop and the mask) and `INK` (the header's ink, `[]` when the header has a background of its own), and the numbers in `timings.js`. Leave the bodies of the transitions alone unless [`recipes/page.md`](recipes/page.md) says how to adapt them: the order of operations in them is what was proven. Whenever a copied recipe later misbehaves, diff it against the shipped file before changing anything.
5. **Wire it** into `Core`, as the script in [`recipes/page.md`](recipes/page.md) does, under the key the scope calls for.
6. **Verify it in a browser** against [`references/verify.md`](references/verify.md). [`scripts/check.mjs`](scripts/check.mjs) runs its checklist against the dev server in about a minute and saves frames of each transition: run it before writing checks of your own, and look at the frames. Stop every server you started before you finish.
7. **Report.** First, anything a visitor will see that isn't the transition: a header that lost its background or became fixed, a footer that sits or looks different, a headline no longer split, a color changed. Then the spec, its ten lines again as `transition-spec.md` has them, the recipe and the key it is registered under, and, when they didn't name a recipe, the alternatives with the words that would get each ("say 'make it slide'"), what else you changed, what you checked and saw, and what you could not check. The diagnostics' summary line names keys (`"default"`), not classes: quote it as it is. Write it for someone who doesn't read code, in about 400 words besides the spec: name files, keys and options only where the user has to act on them.

## What breaks a navigation

These hold for every transition, recipe or not. Each one is a way a page ends up frozen, doubled or flashing.

- **Every half has to finish.** A half ends when it calls `done()` or when the promise or tween it returns settles. One that does neither leaves the page blocked: pjax-max holds an invisible layer over the page for the length of a navigation, and it takes every click.
- **An `in` that calls `done()` early is not `async` and returns nothing.** Otherwise the half ends when that promise settles instead. Use `doneAt()` from `layers.js`, and put `finishTail` in Core's `onLeave` so a tail still playing is finished before the next navigation touches the same elements.
- **The page that comes in may not be the one the click was for.** Another press while it's still loading sends the navigation to its own page: `out` has played once and isn't played again, `next` is the page that comes, and `in` gets it on the same instance, with that press's `trigger` and `direction`. So `out` shows nothing of the next page before `await next`, what `onLeave` does is safe to do twice, and a transition that flies something from the link checks in `in` that `trigger` is still that link.
- **`in` removes the old view.** pjax-max never does. Without `from.remove()` both pages stay in the document.
- **Set the start state before anything is seen:** synchronously at the top of `in`, before any `await`.
- **A page's color comes from its view's `data-router-data`,** not from its styles. `out` can read the next page's with `(await next).data`.
- **Move the mask, or transforms and opacity. Never fade a whole view, never `clip-path`.** The reasons are in [`references/taste.md`](references/taste.md).
- **Hand back every inline style that moved or placed something at the end,** by removing the properties, but never `will-change`. Whatever moves or fades has its hint from its first paint, in the stylesheet, and keeps it (house rule 28, in `references/taste.md`).
- **With reduced motion, no transitions** and nothing hidden, read as each navigation sets off (`follow` in `recipes/page.md`).
- **Scripts inside a view don't run** when it is swapped in. Set things up in `onEnter`, a Renderer, or `pageEntrance`, and tear them down in `onLeave`, never in a transition: when no transition matches, the views swap without any of yours.
- **One `Core` per page.** Under hot reload, destroy the old one first.
- **A hidden tab pauses animation,** so a navigation never ends there. Verify in a visible tab or headless Chrome.

## What to read when

| When | Read |
|---|---|
| Setting a site up, or the site doesn't match the expected page | [`recipes/page.md`](recipes/page.md), with [`recipes/page.css`](recipes/page.css) |
| The user described a transition, or pointed at a site, a video or a design | [`references/brief-to-spec.md`](references/brief-to-spec.md) |
| Choosing a transition, or the key to register it under | [`recipes/index.md`](recipes/index.md) |
| Changing durations or eases, or writing a transition the catalog lacks | [`references/taste.md`](references/taste.md) |
| Before saying it's done, and whenever something misbehaves | [`references/verify.md`](references/verify.md), and run [`scripts/check.mjs`](scripts/check.mjs) |
| Porting Highway.js or Barba code, or following a tutorial written for them | [`references/other-routers.md`](references/other-routers.md) |
| The site is published by Webflow (its pages load `webflow.js`) | [`recipes/webflow.md`](recipes/webflow.md), with [`recipes/webflow.js`](recipes/webflow.js) |
| An exact signature or default | `node_modules/@webflow/pjax-max/dist/pjax-max.d.ts` |

For GSAP's own API (timelines, eases, `quickSetter`), use GSAP's documentation or its official skills if they are installed. This skill only covers how GSAP is used inside a transition.
