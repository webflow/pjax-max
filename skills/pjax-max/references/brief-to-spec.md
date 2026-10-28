# From a brief to a spec

Before choosing or writing anything, write the transition down in these ten lines. It turns "make it smooth" into decisions, it lets you match a recipe by structure instead of by adjective, and it is short enough to show the user.

## The spec

```
structure:  cover | two views | shared element | persistent element | swap
moves:      the one layer that moves (the mask, the incoming view, a named element)
out:        what happens before the views swap
in:         what happens after
timing:     durations and eases
color:      where each page's color comes from
direction:  the same both ways | reversed on back
scope:      default | a pathname | a link name | back and forward | a view slug
entrance:   what the new page's content does, and when it starts
reduced:    with reduced motion
```

Two filled in, as the recipes do them:

```
structure:  cover                          structure:  two views
moves:      the mask                       moves:      the incoming view; the old one is pushed
out:        mask comes up in the next      out:        the old view is pinned where it is
            page's color                   in:         new view slides in from the side, old one
in:         old view removed, mask cut                 45% the other way under a veil, then is removed
timing:     0.18s sine.out                 timing:     0.85s expo.out
color:      next page's data               color:      each view its own, from its data
direction:  the same both ways             direction:  reversed on back
scope:      default                        scope:      data-transition="slide", and _popstate
entrance:   at the cut                     entrance:   22% of the way in (16% back)
reduced:    views swap, nothing hidden     reduced:    views swap, nothing hidden
```

`structure` decides the recipe. The other lines are settings.

## From words

**A specific description.** Fill the lines from it. The words that fix the structure:

| They say | Structure |
|---|---|
| covers, wipes to a color, fades through a color, a curtain | cover |
| over, on top of, pushes, slides, both pages visible | two views |
| expands from, grows out of, flies to, becomes, shared, continuous | shared element |
| stays, doesn't move, persistent, keeps its place | persistent element |
| instant, immediately, no animation | swap |

**A vague one** ("smooth", "premium", "modern", "like Apple", "nothing flashy"). Don't turn adjectives into new motion. The structure is `cover`, the recipe is Mask with the house entrance, split headlines included (house rule 17: it is what the docs site does), and the durations are the catalog's. Only a brief that says "subtle", "minimal" or "understated" may leave headlines whole (`data-entrance` in place of `data-split`); then say so in the spec's `entrance` line. Say that this is what you chose, and name the alternatives in a line each, with the words that would get each, so the user can redirect you: "say 'make it slide' for Slide: the new page pushes the old one aside, and back goes the other way"; "say 'open like a card' for Overlap".

**Numbers.** If they give durations or eases, those go in `timing`, and later in `timings.js`.

## From a reference site

You need a browser you can drive. Without one, ask for a screen recording or go by the user's description.

1. Open the reference and find a link between two of its own pages.
2. Watch a navigation, slowed down if you can. If GSAP is on the page, `gsap.globalTimeline.timeScale(0.2)` slows everything; otherwise take screenshots as fast as your tool allows across the first second after the click.
3. Answer these, from what you saw, in this order. The first yes is the structure.
   - Does one element travel from the old page into the new? → shared element
   - Does something other than the header stay still while the rest changes? → persistent element
   - Are both pages on screen at the same moment? → two views
   - Does a plain layer cover the page while it changes? → cover
   - Does nothing move? → swap
4. Read the timing instead of guessing it. During the transition, in the page:
   - with GSAP: `gsap.globalTimeline.getChildren(true, true, true).map(a => [a.duration(), a.vars?.ease])`
   - with CSS or Web Animations: `document.getAnimations().map(a => [a.effect.getTiming().duration, a.effect.getTiming().easing])`
5. Fill in the spec. Write "not observed" where you couldn't see something, and use the catalog's value there.

Reproduce the pattern, not the site. Take nothing from the reference: no code, no assets, no copy.

## From a video, screenshots or a design file

The same five questions, answered from the frames. Count frames for durations (a 60 fps recording: frames ÷ 60). A single screenshot shows a layout, not a transition: ask what happens between the two states.

## When to ask

Ask one question when `structure` is still unknown after all of the above, and offer the two or three recipes that could fit, by name, a line each. In every other case proceed without waiting, even when you were asked to show the spec first: write it to `transition-spec.md` at the project's root before you change any other file, all ten lines as above, then build without waiting, and put it in your report too, so the user can correct a line. Keep the file when you're done, and update it when the transition changes.

## Then

Match the spec's `structure` in [`../recipes/index.md`](../recipes/index.md).
