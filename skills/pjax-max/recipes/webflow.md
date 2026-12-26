# On a site Webflow publishes

A page Webflow publishes starts webflow.js once, as it loads. That binds Webflow's components to the page and registers the page's interactions. pjax-max swaps the view and keeps the rest, so none of that happens again by itself: after the first navigation, menus, sliders, tabs and forms in the new view are dead, and so are its interactions. [`webflow.js`](webflow.js) starts them again for each page that comes in.

It's a recipe, like the transitions: copy it into the site's code. It isn't part of pjax-max, and a site that isn't Webflow's never loads it.

Set the page up as [`page.md`](page.md) says, in the Designer, then wire the recipe into the script.

## The page, in the Designer

- **The wrapper and the view** are two Div Blocks, each with a custom attribute: `data-router-wrapper` on the outer one, and `data-router-view` on the one inside it, set to the page's slug (`home`, `about`). Everything that scrolls with the page goes in the view, the footer included. The navbar stays outside the wrapper, on every page: make it a component.
- **`data-router-data`** is a custom attribute on the view, with the JSON as page.md has it: `{"theme":"ink","backgroundColor":"#080808"}`.
- **The backdrop and the mask** are two Div Blocks after the wrapper, with the classes `backdrop` and `mask`, the mask inside the backdrop.
- **page.md's inline script and style** go in Site settings, Custom code, Head code. Put [`page.css`](page.css) there too, inside a `<style>`, or in an Embed on every page.
- **`data-prefetch="hover"`** is a custom attribute on the links, the navbar's included.

## The script

The script goes in Site settings, Custom code, Footer code, which Webflow puts after its own scripts.

How it gets there depends on the site:

- **With a build** (Vite, say): bundle pjax-max, GSAP, the recipes and this script into one file. Host it where the site can load it, and add one `<script type="module" src="…">` to the footer code.
- **Without a build:** add an import map, with exact versions, and put the recipes inline in a `<script type="module">`. Custom code has a size limit, so inline what fits and host the rest.

A site with Webflow interactions also loads GSAP, as a global, for its own use. The recipes import GSAP themselves, and the two copies run side by side.

The script is page.md's, with two changes:
- **`webflow()`'s hooks** go in `onLeave` and `onEnter`.
- **No `current()`:** Webflow marks the current link itself, and the recipe moves `aria-current` to match.

```js
import { Core } from '@webflow/pjax-max';
import { Mask } from './transitions/mask.js';
import { finishTail } from './transitions/layers.js';
import { enter, firstPage, motion, paint, prepare } from './transitions/entrance.js';
import { webflow } from './transitions/webflow.js';

const all = { default: Mask };
const transitions = {};
const follow = () => {
  for (const key of Object.keys(transitions)) delete transitions[key];
  if (motion()) Object.assign(transitions, all);
};

follow();

// webflow.js starts again on each page that comes in, once the page it
// replaces has left the document. Give the page your own setup here.
const site = webflow({
  restarted({ view }) {
    // A ScrollTrigger of your own, say: Webflow's restart kills every
    // ScrollTrigger on the page, so make yours after it.
  }
});

const core = new Core({
  transitions,
  onLeave: [site.leave, follow, finishTail],
  onEnter: [site.enter, ({ to, location, trigger }) => {
    paint(to.data);
    prepare(to.view, trigger === 'popstate' ? null : location.anchor);
  }],
  pageEntrance: { default: enter },
  manualScrollRestoration: true
});

firstPage();
```

## What it starts again

- **Webflow's components:** the navbar (an open menu closes), dropdowns, tabs, sliders, the lightbox and forms, everywhere on the page.
- **The current link's mark:** `w--current`, which Webflow moves, and `aria-current`, which the recipe moves to match, outside the view. The new view's links come with their page.
- **The page's interactions, IX2 and IX3:** registered from the page's own webflow.js, as a load of the page registers them.
- **A component the first page didn't have:** each page's webflow.js holds only the components that page uses. Tabs on a page after a first page with none are defined as that page comes in.
- **`<html>`'s attributes:**
  - `data-wf-page`, which picks the page's IX2 interactions
  - a CMS item's `data-wf-item-slug` and `data-wf-collection`
  - `lang`

It does this once the old view has left the document: at once under Mask, and at the end of the tail under Slide and Overlap. Until then Webflow would bind to both pages. So an element that a page-load interaction starts hidden stays hidden until then, as it does on a load until webflow.js runs.

## What it doesn't

- **Page custom code** is outside the view, so it doesn't run again. Hand the page's head and before-`</body>` code to the head merge (`head`, from `@webflow/pjax-max/head`, in Core's options), and wrap each in a zone: `<!-- pjax-zone:page --> … <!-- /pjax-zone:page -->`. Custom code takes HTML comments.
- **An Embed's `<script>` in the view** runs only with `runViewScripts: true` (README, View Scripts).
- **Analytics** get a page view only if you send one, from `NAVIGATE_IN`.
- **Checkout** loads in full. Put `data-router-disabled` on the Cart element, around its checkout button. Do the same on any link to the checkout, the PayPal checkout or the order confirmation.

## What to know

- **ScrollTriggers.** IX3's restart kills every GSAP ScrollTrigger on the page, the site's own included. Make yours in `restarted`.
- **Page-load interactions outside the view.** A page-load interaction on something outside the view (the navbar) plays again at every navigation. Give it none, or move it into the view.
- **Entrances.** Let either a page-load interaction or entrance.js bring an element in, not both.
- **How webflow.js is read.** Webflow documents no way to start webflow.js again, so the recipe works with webflow.js as Webflow publishes it: each page's bundle, split into chunks, runs that page's interactions module last. It takes from the page's bundle only what the running one lacks. It doesn't run the bundle again whole: that defines a code component's custom element twice, which throws, and stops the bundle before the page's interactions.

  This was checked on webflow.com, across pages with bundles of their own, with IX2, IX3, code components, and a page whose bundle has a component the first page's lacked.

  If Webflow publishes webflow.js another way, the recipe says so once in the console, and restarts the interactions from those the last page had. That's right for a site whose pages share one bundle. Everything else still starts again.
