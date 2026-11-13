# The catalog

Six transitions, each one running on the pjax-max docs site. Five are here as files to copy; one, Persist, is described so you can recognize it, and is not written yet.

Pick by **structure** first: what is on screen while the pages change. Timing and direction are adjusted afterwards, in `timings.js`.

| Recipe | Structure | What you see | File |
|---|---|---|---|
| **Mask** | Cover | A screen-sized layer in the next page's color comes up over the page (0.18 s, `sine.out`). The views swap under it. It is cut, not faded, as the new page's entrance starts. | [`mask.js`](mask.js) |
| **Slide** | Two views, by direction | The new view slides in from the side over 0.85 s (`expo.out`) while the old one is pushed 45% the other way, under a veil that comes up over it in 0.18 s (`sine.out`). Back comes from the left, forward from the right. The entrance starts 22% of the way in (16% going back), a split headline coming in from the side the view did. | [`slide.js`](slide.js) |
| **Instant** | Swap | Nothing animates. The views swap at the click if the page is already in hand (prefetched or visited); otherwise it is Mask. The entrance still plays. Only between pages of one color: from one color to another, use Mask. | [`instant.js`](instant.js) |
| **Overlap** | Two views, as a card | The old view blurs. The new one opens out of a line across the middle of the screen as a card 0.57 of its size (1.2 s, `expo.out`), then grows to fill it. The entrance starts 55% of the way in, and a rule and a shadow round the card fade in with it. The card is the screenful at the page's place: its top, an #anchor, or where back and forward left it. | [`overlap.js`](overlap.js) |
| **Morph** | Shared element | The element the link names becomes an element of the next page: what is around it fades (0.2 s, `sine.out`), and the new element flies from the old one's box (0.8 s, `expo.inOut`) as the next page's color comes in under it. An image flies in its frame, which clips it; a title flies by itself. The entrance starts 60% of the way in, round it. Nothing is cloned. With no element to fly from, it is Mask. | [`morph.js`](morph.js) |
| **Persist** | Persistent element | One marked element (a sidebar) stays on screen while everything around it fades out and the new page fades in around it. | not written yet |

All of them need the page in [`page.md`](page.md), and share [`layers.js`](layers.js), [`timings.js`](timings.js) and [`entrance.js`](entrance.js). On a site Webflow publishes, add [`webflow.js`](webflow.js): it starts webflow.js and the page's interactions again for each page ([`webflow.md`](webflow.md)).

## Which one

**Mask is the default.** Use it when the brief doesn't call for something else, and for every navigation nothing more specific claims. It is the cheapest thing that looks finished: one composited layer, no view ever animated.

**Links the user didn't name get `default`, which is Mask,** unless they said otherwise ("only those links", "leave the rest instant"). Asked for Slide on the cards, wire Slide to the cards and `_popstate`, and Mask as `default` for the header's links and the rest. Say in the report which links get what.

| The user says | Recipe | Wire it as |
|---|---|---|
| "smooth", "clean", "subtle", "a fade", "premium", nothing in particular | Mask | `default` |
| "fade between pages", "crossfade" | Mask. Say why: fading a whole view composites the whole page, most of it off screen. The mask gives the same read for one layer. | `default` |
| "slide", "push", "swipe", "like a native app", "back should go the other way" | Slide | a `data-transition` name, and `_popstate` |
| "instant", "snappy", "no animation but keep the reveal", "as fast as possible" | Instant. A cut from one color to another jars ([house rules](../references/taste.md)), so if the user wants it everywhere, do it and say what it costs. | `default` where every page shares a color, or a name on links between pages of one color; Mask elsewhere |
| "the page opens like a card", "grows from the middle", "zooms open over the old one" | Overlap | a `data-transition` name on links. It can be `_popstate` too, and a link to an `#anchor` can have it: the card is the screenful at the page's place. It has no direction, so for a back that goes the other way, `_popstate` is Slide. |
| "the image expands into the next page", "the thumbnail becomes the hero", "shared element", "the title flies across" | Morph. One element per link: an image (`<img>`, an inline `<svg>`, a `<video>`) that fills its parent, or a title. Put `data-morph` on every page a Morph link leads to: where the next page has none, the faded page is cut to it. | a `data-transition` name on links, each with `data-morph-from`, the `id` of the element it flies from, and `data-morph` on the element of the next page it becomes ([`page.md`](page.md#markup)). Not `_popstate`: back and forward have no link to fly from, and get Mask. |
| "keep the sidebar in place", "the nav shouldn't move" | Persist. First check whether the element can simply live outside the wrapper, which needs no transition at all. | not written |
| "wipe", "curtain", "reveal with a shape", anything using `clip-path` | Not in the catalog: transitions here move transforms and opacity only. A Mask is the nearest; a clipped reveal is built as an `overflow: clip` frame that is scaled, never a `clip-path`. Say it's a new transition and that it will need review. | |

## Choosing the key

| Scope | Key in `transitions` |
|---|---|
| Every navigation | `default` |
| Every way into one page | its pathname without outer slashes (`about`, `work/project`, `_home` for `/`) |
| One link | any name, with `data-transition="name"` on the link |
| Back and forward | `_popstate: { back, forward }`; add `priority: true` to beat pathname keys |
| Leaving or entering one kind of page | the view's `data-router-view` slug |
| Between two kinds of page, or one way between them ("back from a project to home", "between docs pages") | any name, returned by `choose({ from, to, direction })` from `from.slug` and `to.slug`. `to.slug` is known on back and forward only; on a link, use `to.location` or the link (`trigger`) |

A name in `data-transition`, a key `choose` returns, a pathname, and `_popstate` each drive both halves with one instance. View-slug keys and `default` are looked up per half.

## A transition that isn't here

If the brief can only be met by something outside the five written recipes:

1. Say so before writing it, and name the nearest recipe that is proven.
2. If the user wants it anyway, build it from the same parts, in a new file beside the recipes: `pin()` to hold the old view (`{ cut: true }` if it moves), `screenful()` for a new view that moves, `headerMask()` and `settle()` if the header is see-through, `doneAt()` to start the entrance early, timings in `timings.js`, and the clean-up by hand at the end. `slide.js` is the model for two views on screen, `morph.js` for one element that travels.
3. Hold it to [`../references/taste.md`](../references/taste.md) and run all of [`../references/verify.md`](../references/verify.md). Tell the user it is new work, not one of the proven recipes.
