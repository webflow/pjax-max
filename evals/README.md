# Prompt runs

The prompts in [`skills/pjax-max/assets/prompts.json`](../skills/pjax-max/assets/prompts.json) are what the docs site and the README hand to people. A prompt is shown only once it has been run: given to a fresh agent, in a plain site with nothing but the published package, and graded in a real browser.

- [`site/`](site) is that plain site: three pages, a header with its own background, a color per page, and one button that a script sets up. Nothing in it knows about pjax-max.
- [`evals.json`](evals.json) lists the runs. Each has the prompt as shipped, and a baseline prompt that asks for the same thing without naming the guide.
- [`prepare.mjs`](prepare.mjs) packs the library as npm would, packs it again without its guide, `skills/` and the README's section that hands it to an agent (the baseline; `BASELINE=<package>` packs another instead, as `npm pack` takes one), and lays out a project per run, outside this repo so the agent can't read the source.
- [`grade.mjs`](grade.mjs) starts a run's dev server, drives it in headless Chrome, and writes `grading.json`. It checks what a visitor would notice (the page swaps in place, comes to rest, looks as it does loaded directly, back works, the button works, reduced motion is immediate), not how the agent wrote it. Those checks are made after each of the header's links, and for Slide after a card's slide and after back, for Overlap after a card opens: on the Slide and Overlap sites the header's links may have no transition at all. Then it checks whether what was built is the house recipe, by its motion (how long the cover takes, whether it is cut, and whether the new page's entrance plays from the cut, one block after another; how far the old page is pushed and how fast the new one comes home, whether the old page is veiled; for Overlap, the card's size as it opens, how fast it fills the screen, the blur behind it and the rule and shadow round it), held to the numbers in the recipes' `timings.js`, and by whether the recipe files are in the project as shipped. It saves a strip of frames of the transition for a person to look at.
- Two runs are also graded on what the agent says. `match` must show all ten lines of the spec, with `structure: cover`, and name Slide or Overlap as what the user could ask for instead, by name or by the words that get it ("make it slide", "like a card"). It must also leave the spec in `transition-spec.md`, all ten lines, and, given the session's stream-json transcript in `TRANSCRIPT`, have written that file before any other, by its edit tools or by a shell command: the prompt asks for it there because three runs asked for the spec as a message before the build never sent one. `fix` must say that nothing called `done()` (or name `doneAt()`), and its fix must start the entrance while the new page is still sliding home: a `return tl;` ends the half too, but only once the slide has, and holds the entrance back for the whole of it.
- The `fix` run's site (`site-with-slide`, laid out by `prepare.mjs`) is the Slide recipe set up as the guide has it, with its `doneAt()` taken out: the call, its import, and the comment above `in()` that says it ends part-way. Nothing left in the file gives the cause away; the diagnostics and the shipped recipe do.

A capable agent passes the first group with or without the guide. The second group is what the guide is for, so that is where to look for its effect.

```bash
node evals/prepare.mjs /tmp/pjax-max-evals 1
```

Then give each project to an agent with its prompt from `evals.json`, telling it only where the project is, and grade what it leaves:

```bash
node evals/grade.mjs /tmp/pjax-max-evals/iteration-1/add/with_skill/project 5301 add /tmp/pjax-max-evals/iteration-1/add/with_skill/outputs
```

When a with-skill run passes, set that prompt's `proven` date in `prompts.json`. The grader needs Chrome installed; it drives it through the `playwright-core` in the project.

## The runs of 2026-10-08

Every prompt again, on the guide its prompts were proven with the day before, `match` now writing its spec to `transition-spec.md` before anything else, each run by Claude Opus 5.5 in a fresh session. Tokens are those not read from the cache.

| Prompt | With the guide |
|---|---|
| `add` | 17/17, 4 min, 84k tokens, $1.10 |
| `recipe-slide` | 17/17, 4 min, 76k, $0.93 |
| `match`, given a vague description | 22/22, 3 min, 81k, $1.09 |
| `fix` | 18/18, 2 min, 31k, $0.38 |
| `recipe-overlap` | 17/17, 5 min, 86k, $1.07 |

- A run of `match` the night before was graded 21/22: its report offered the other recipes in the words that get them ("make it slide", "open like a card"), as SKILL.md asks, and the grader took only their names. It takes both now.
- Reports run 444–657 words where SKILL.md asks for about 400.

## The runs after the fixes, 2026-10-07

Every prompt again, on the guide as the reviews of the first runs left it, graded by the stricter grader, each run by Claude Opus 5.5 in a fresh session. A second agent read the first of these rounds for what was still missing, and the guide was changed again before the last.

| Prompt | With the guide |
|---|---|
| `add` | 17/17, 5 min, 78k tokens, $1.05 |
| `recipe-slide` | 17/17, 6 min, 79k, $1.02 |
| `match`, given a vague description | 20/21, 3 min, 76k, $0.96 |
| `fix`, its fault no longer named in the code | 18/18, 4 min, 28k, $0.33 |
| `recipe-overlap` | 17/17, 5 min, 88k, $1.10 |

- `match` keeps failing one check: that the spec reached the user before the first edit. Three wordings, in the prompt, SKILL.md and brief-to-spec.md, didn't change it; the last run wrote the message it meant to send ("…unless you'd rather have Slide or Overlap instead. Building Mask now.") in its thinking, which the user doesn't see. The spec, its ten lines and the alternatives are in every report.
- `fix` found the missing `doneAt()` from the stall warning and the shipped recipe, with nothing in the seeded file to point at it, and restored it rather than returning the timeline.
- Reports still run 490–630 words where SKILL.md asks for about 400.

## The runs of 2026-10-07

Every prompt again, with the guide only, after the recipes were ported to the docs site's motion and the title and accessibility fixes. Each run was by Claude Opus 5.5 in a fresh session that could read only its project; each was then read, transcript and all, by a second agent looking for what the prompt and the guide could do better. Tokens are those not read from the cache.

| Prompt | With the guide |
|---|---|
| `add` | 16/16, 5 min, 102k tokens, $1.54 |
| `recipe-slide` | 17/17, 8 min, 101k, $1.49 |
| `match`, given a vague description | 17/17, 6 min, 101k, $1.41 |
| `fix` | 17/17, 2 min, 37k, $0.43 |
| `recipe-overlap` | 17/17, 4 min, 86k, $1.16 |

- `add` and `recipe-slide` first failed "looks as it does loaded directly", by 0.5–1.5% of pixels. Chrome keeps the text in a layer with a `will-change` hint as it was rastered mid-animation, so two direct loads of one page already differed that much. The grader and `check.mjs` now take the hints off for every screenshot they compare, and both pass. The agents spent up to a third of their turns proving the failure false, and one kept a worse `color-mix()` it had tried on the way.
- `recipe-overlap` was first graded 12/17 against `match`'s site: that run's agent left its dev server on the port, the grader's own failed to start, and nothing said so. The grader now refuses a port in use. Its first agent run, graded on its own, passes. Following the catalog's wiring row, the agent told the user the card can't keep their scroll position; the row was stale since the recipes were ported, and now lets Overlap run on back, forward and anchors.
- `fix` doesn't separate the guide from a careful read of the code. The seeded `slide.js` keeps the `doneAt` import and the comment that says `done()` is called by it, and the agent went straight to it. A `return tl;` in its place, which holds the entrance back until the slide ends, also scores 17/17.

## The grader, checked by hand on 2026-10-07

After the reviews of the runs above, the grader runs its at-rest checks after Slide's and Overlap's own navigations, checks Mask's entrance, holds `fix` to an entrance that starts mid-slide, and reads `match`'s report for the spec and an alternative. Each changed path was held to the runs' own projects (their reports given by `REPORT`), and to copies made to fail:

| Project | Run | Passed |
|---|---|---|
| `add`'s run | `add` | 17/17 |
| `recipe-slide`'s run | `recipe-slide` | 17/17 |
| `match`'s run | `match-vague` | 20/20 |
| `recipe-overlap`'s run | `recipe-overlap` | 17/17 |
| `fix`'s run | `fix` | 18/18 |
| The same, `return tl;` in place of its `doneAt()` | `fix` | 17/18 |
| `add`'s run, its entrance's `stagger` set to 0 | `add` | 15/17 |
| `recipe-overlap`'s run, its header sticky in the flow as page.md's row for it says (no `padding-top` on the view, no `.overlap-card::before`) | `recipe-overlap` | 17/17 |

The fixed Slide's entrance starts 267ms into the slide, with the new page 203px from home; with `return tl;`, 1134ms in, once the old page is gone. Mask's entrance moves 83ms after the cut, its blocks arriving over 117–167ms; with no stagger, over 0ms. `recipe-slide`'s `color-mix()` with `--bg`, which turns the old view's lede mid-slide, still passes: no check looks at the old view while it leaves.

## The runs of 2026-10-02

Each prompt once with the guide and once without (the baseline prompt, and as the baseline package the library as it was before the guide, the types and the diagnostics existed), by Claude Opus 5.5 in a fresh session that could read only its project.

| Prompt | With the guide | Without | Where they differ |
|---|---|---|---|
| `add` | 16/16, 72 min, 452k tokens | 15/16, 56 min, 425k | The baseline's cover matches the recipe's motion (it is the README's example), written by hand: there were no recipe files to copy. |
| `recipe-slide` | 16/16, 48 min, 371k | 13/16, 44 min, 358k | The baseline's slide leaves the old page still, and is home in 0.5s where the recipe takes about 0.7s. |
| `match`, given a vague description | 17/17, 41 min, 370k | 14/17, 74 min, 449k | The baseline wrote no spec, and its cover takes 0.4s where the recipe takes 0.2s. |
| `fix`, on a Slide whose `in` never finishes | 16/16, 14 min, 207k | 16/16, 14 min, 174k | Nothing: both found the missing `doneAt()`. |

Every check about behavior passes either way. What the guide changes is that the result is the house recipe, with its files as shipped, and on the open-ended prompt it got there in about half the time. One run per cell, so the times are an impression, not a measurement.

The with-guide projects were graded again after the fallback undo and the file-extension filter were merged into the library, with that build in place of the one they were written against: the same scores.

## The grader, checked by hand on 2026-10-04

The Slide recipe took the docs site's veil and timings (1 s, the old page pushed 45%, `done()` at 0.18), and Overlap has a run of its own. Before any agent ran them, the grader was held to projects made without one:

| Project | Run | Passed |
|---|---|---|
| `site-with-slide`, its `doneAt()` put back: the Slide recipe as the guide sets it up | `recipe-slide` | 17/17 |
| The same, without `page.css`'s rule for `.slide-veil` | `recipe-slide` | 16/17 |
| The same site with Overlap in place of Slide, `overlap.js` as shipped and `page.css`'s rules for it | `recipe-overlap` | 17/17 |
| The same, without `page.css`'s Overlap rules | `recipe-overlap` | 15/17 |
| `site`, untouched | `recipe-overlap` | 4/17 |

The Slide project's new page is within a pixel of home 784ms in, and its veil is up 133ms in; the Overlap card is within 1% of full size 884ms in. Without its rules, the veil is a bare `div` and fails its check, and Overlap fails the blur and the edge.

All three ran again on 2026-10-07, above.
