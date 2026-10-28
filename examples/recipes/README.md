# The recipes, running

Three pages that run the transitions in [`skills/pjax-max/recipes`](../../skills/pjax-max/recipes) exactly as they ship, wired as that folder's `page.md` describes. This is where a recipe is checked in a real browser before it is called proven.

```bash
npm install
npm run build
python3 -m http.server 4173
```

Then open <http://localhost:4173/examples/recipes/>. Any static server works, as long as it serves the repo root: the pages import `/dist/pjax-max.js`, `/dist/debug.js` and `/node_modules/gsap/index.js` through an import map.

The diagnostics are on, so the console names the transition each navigation used. `window.core` is the router, for the checks in [`verify.md`](../../skills/pjax-max/references/verify.md).

`npm run test:browser` does the checking: it builds, serves these pages, and runs the guide's own [`check.mjs`](../../skills/pjax-max/scripts/check.mjs) against them in headless Chrome. Add `-- --out frames` to save a strip of frames per transition.
