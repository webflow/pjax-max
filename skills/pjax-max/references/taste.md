# House rules

How transitions are built here, and why. The reasons matter more than the rules: when a site doesn't fit a rule, keep the reason.

These are the rules the pjax-max docs site follows and the recipes embody. A rule marked *(proposed)* isn't written down there yet; treat it as a sensible default.

## What moves

1. **Animate a mask, not the view.** A view is the whole page, most of it off screen. Fading or moving it for its own sake composites all of it, and the next page has to come in the same way. Cover the page instead, with one fixed layer the size of the screen, in the next page's color, and swap the views beneath it. Where two pages must share the screen and a view moves (Slide, Overlap), cut it to what of it is seen first: `overflow: hidden`, as tall as the screen or as far as its move shows, scrolled within itself to the page's place, with the page's scroll held until it's let go.
2. **Cut the mask; don't fade it out.** When it is switched off, nothing beneath it differs from it: the new page is the same color and everything on it is hidden, waiting to enter. A fade-out would only delay the entrance.
3. **When two views do share the screen, each keeps its own page's color.** Views have no background of their own, so a view on screen with another is given its color inline, from its data, and loses it at the end.
4. **A view brought in over its own color has an edge.** With few page colors, a card often opens over a page of its own color, and then only its edge says where it ends: a rule round it, and the shadow a card throws. Put the edge on a layer of its own, fixed, the card's size and scaled with it frame by frame, and fade it in by opacity alone with the page's entrance, whole by the time the card is all but full size. It goes when the card fills the screen. On the view itself, every change to the edge would paint the whole view again.
5. **Transforms and opacity only. Never `clip-path`.** To clip, scale a frame that has a rectangular `overflow: clip`, and counter-scale what's inside it.
6. **The header stays put.** It has no background and no CSS transition; the page's color changes behind it, and its ink is tweened in step with that color.
7. **A kept element glides; it doesn't ride the scroll.** To take the page back to the top while one element stays (a sidebar), fade what's around it, move the element by transform to where it will sit with the page at the top, then jump the scroll while nothing else shows. The next page's copy starts where it stopped. Riding a scroll back, a sticky one wouldn't move until the page was nearly there. Where it wouldn't be on screen at the top of the page (a one-column layout), it goes with the rest: Mask.

## Color

8. **A page's color comes from its view's data** (`data-router-data`), not from its styles, a class, or a link's text. A transition has to know the next page's color before that page is in the document, and it shouldn't depend on markup it doesn't own.
9. **The page's color is `<html>`'s.** `paint()` sets it as the views swap, while the mask covers them. The server renders it for the first page.
10. **To tween a color, give the tween both ends, resolved** with `getComputedStyle()`. GSAP reads an element's inline value before its computed one, and can't start from a `var()`.
11. **A cut only between pages of one color.** Instant animates nothing, so the page's color changes at the click. Between two pages of one color that is as fast as a page can be; from one color to another it jars. Use Instant where both sides share a color, and Mask where they don't. If the user wants it everywhere, do it, and say what it costs.

## The entrance

12. **Every page has an entrance,** and everything that could be on a first screen is part of it. Otherwise it pops in at the cut. A page that opens at an `#anchor` is at it when the cover is cut: what the anchor names fades in where it is, and doesn't rise to it, or the page would seem to scroll on after the cut.
13. **What enters is hidden before any script runs,** in critical CSS in `<head>`, behind a class that a script adds and removes after 3 seconds in case the main script never arrives, and only when motion is welcome. Then it is hidden from script in one `gsap.set()` (GSAP reads every element before writing any), and the class is lifted.
14. **Hidden with `visibility`,** so nothing waiting to enter can be focused or clicked.
15. **If the 3 seconds ran out first, the page has been seen.** Show it as it is; don't hide it again to play its entrance.
16. **Start the entrance before a long transition ends.** Call `done()` part-way through `in` (`doneAt`), so the page's entrance plays over the rest of the timeline instead of waiting for it. Not from the start, though: Overlap's card opens in its page's color with little on it, and its content rises in from 55% of the way, as the card grows. That is the docs site's motion, not a defect to report or fix.
17. **A headline can enter a glyph at a time** (`data-split`, in `entrance.js`). The docs site splits each headline into its glyphs, and each comes into place from above its line and in front of the page, turned back on a horizontal axis near its foot and seen in the headline's perspective, fading in just behind, a beat after the one before. The rest of the page's entrance plays alongside. The glyphs come in from the side the view did: after Slide back, from the left, the last of each line first, turned the same way about a point as far in from the other edge of the glyph (the x of `transformOrigin` mirrored, `rotationX` as it is); after anything else, from the right, the first first. Each line runs its own stagger and sets off a beat after the line above did, not once its last glyph has, so every line moves at once. Split it so it still reads as one: its text as the heading's `aria-label`, its words hidden from assistive technology, and each word kept whole on one line. Hide the headline with everything else that enters, in the critical CSS, then split it, measure its lines, and give its glyphs their start in one `gsap.set()` before the view is seen. Measure the lines rather than wrapping each in an element, so the headline still rewraps when the window changes size. Set it without kerning or ligatures from the start, as its glyphs will be: otherwise splitting it can rewrap it, and the page moves under a scroll that has just been restored. Everything else enters whole.

## Timing

All in `timings.js`, never as literals in a transition, so every page moves the same. In the CSS, the short fade a change of state takes is a custom property, for the same reason.

| Motion | Duration and ease | In the recipes |
|---|---|---|
| A cover coming up | 0.18 s, `sine.out` | Mask |
| A view crossing the screen | 0.85 s, `expo.out` (the view it displaces: 0.95 s) | Slide |
| A veil over the view it covers | 0.18 s, `sine.out`, from the start of the slide | Slide |
| Something opening or landing | 0.8–1.2 s, `expo.out` or `expo.inOut` | Overlap, Morph |
| A card's edge | fading in from the entrance's start, `sine.inOut`, whole 70% of the way through the grow | Overlap |
| The rule round what flies | flying in with it, and where it lands with none, fading from 30% of the way through the flight, `sine.inOut`, gone 68.75% of the way | Morph |
| Surroundings fading away | 0.2–0.3 s, `sine.out` | Morph, Persist |
| A kept element gliding into place | 0.4 s, `power4.inOut` (the next page's copy settling, if its head moved it: 0.8 s, `expo.out`) | Persist |
| An entrance | 1 s, `expo.out`, rising 48 px, fading in over 0.7 s, `expo.out`, 0.08 s apart (what an `#anchor` names only fades) | every page |
| A headline's glyphs | each coming from 55% of its height above its line, 180 px in front of the page and 120 px across, turned 150° on an axis near its foot, over 0.8 s, `expo.out`, in a perspective of 900 px; fading in from 0.05 s over 0.2 s, `sine.inOut`; 0.026 s apart along a line, and each line 0.08 s after the one above | every `data-split` headline |
| A change of state in CSS | 0.18 s, ease-out sine | the docs site's hovers, not the recipes |
| `done()` within `in` | 0.22 of the way for Slide (0.16 going back, from the left), 0.55 for Overlap: about half for a view that opens; 0.6 for Morph, as what flies slows into place | Slide, Overlap, Morph |

18. **Short covers, long travel.** A cover is over before it's noticed. A view that travels gets close to a second and an ease that arrives early and settles (`expo.out`), so it is nearly home when the entrance starts.
19. **A change of state that doesn't move is a short fade.** A hover, a pressed state, a color or an opacity changing on its own is a CSS transition of 0.18 s on an ease-out sine (`cubic-bezier(0.61, 1, 0.88, 1)`), the same everywhere. What moves (an arrow nudged, an underline drawn, a menu dropped in) keeps its own timing.
20. **If the user gives numbers, use them** and put them in `timings.js`. If they are far from the table (a 3 s slide), do it and say what the catalog uses. *(proposed)*
21. **Pass GSAP a copy** of a timing (`{ ...timings.mask.out }`). `gsap.set()` writes into the object it's given.

## Motion as an option

22. **With reduced motion there are no transitions and no entrances.** Hand Core no `transitions` at all while it's asked for, read as each navigation sets off, so views swap instantly, and leave everything visible. Not a shorter animation: none.
23. **Prefetch on hover** (`data-prefetch="hover"`). A mask that takes its color from the next page waits for that page; prefetched, it is in hand by the click.
24. **Back and forward can have a direction of their own.** The docs site slides them (`_popstate`, with `priority: true`) whatever the link would have used. A site choice, not a requirement.

## Cost

25. **Measure once, at the click.** Nothing reads layout per frame or per scroll. Read everything you need together, before the first write.
26. **Give many elements their start state in one `gsap.set()`.** A `fromTo()` on each reads and writes in turn.
27. **Set `transform-origin` as a plain style.** Through GSAP it reads the computed one first.
28. **Give whatever moves or fades its `will-change` from its first paint, and never take it off.** A hint isn't a texture: off the screen it costs nothing, and one that comes late costs a layer and a raster on the motion's first frame. GSAP writes none, whether it tweens, sets or moves something with `quickSetter()`, and a CSS transition gets none either, so give every one in the stylesheet: `transform` for what moves, `opacity` for what only fades. `force3D: true` is no stand-in: it puts an element on a layer only as its tween first renders. At the end, hand back by hand only what the transition set to move or place things (`transform`, `translate`, `rotate`, `scale`, and the rest), never `will-change`. `clearProps` takes off only what it is told to. A view with its hint is the box anything `position: fixed` inside it is placed in: what keeps to the screen in a view is sticky instead, or outside the wrapper.
29. **Write shared state only when it changes** (the theme, the page color): every element inherits it.
30. **No idle `requestAnimationFrame` loops.** Ask for a frame from the event that needs one.

## Where these come from

- pjax-max's README, "Best Practices" and "View Data": 1, 2, 3, 6, 8, 9, 10, 12, 13, 14, 15, 23.
- The docs site's written rules for its own motion and performance: 1, 3, 4, 5, 6, 7, 9, 11, 16, 17, 19, 21, 22, 24, 25–30.
- The docs site's `timings.js`: the table, and 4, 16 and 17; and 18, which is the table read aloud.
- The docs site's stylesheet: 4 (the edge's rule and shadow) and 19.
- Proposed here: 20.
