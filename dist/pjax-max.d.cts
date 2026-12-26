/**
 * pjax-max: page transitions for multi-page sites. The page needs a
 * `[data-router-wrapper]` holding one `[data-router-view="slug"]`.
 *
 *   import { Core, Transition } from '@webflow/pjax-max';
 *   new Core({ transitions: { default: MyTransition } });
 *
 * `D` throughout is the shape of your views' `data-router-data`, and `S`
 * the shape of the state you keep on history entries.
 */

/** A view's `data-router-data`, parsed: any JSON object. `{}` without the attribute. */
export type ViewData = Record<string, any>;

/** What `Core#setState()` keeps on a history entry: values structured cloning can copy. */
export type EntryState = Record<string, any>;

/**
 * What started a navigation: the clicked link element, `'popstate'` for
 * back and forward, or `redirect()`'s third argument (`'script'` by default).
 */
export type Trigger = Element | string;

/** Which way the visitor went in history. */
export type Direction = 'back' | 'forward';

/** Anything with a `then` method: a Promise, a GSAP tween or timeline, `animation.finished`. */
export interface Thenable {
  then(...args: any[]): unknown;
}

/** A snapshot of a URL. */
export interface RouterLocation {
  href: string;
  /** Scheme, host and port, as `window.location.origin` gives them. */
  origin: string;
  pathname: string;
  /** The `#fragment`, with its `#`, or null. */
  anchor: string | null;
}

/** A parsed page, as the cache holds it. */
export interface Page<D extends ViewData = ViewData> {
  /** Absolute URL without the fragment. After a server redirect, the final URL. */
  url: string;
  /** The parsed Document. */
  page: Document;
  /** The parsed `[data-router-view]`: a detached copy, not the element on screen. */
  view: HTMLElement;
  /** The view's `data-router-view` value. */
  slug: string;
  /** The view's `data-router-data`. */
  data: D;
}

/** One side of a navigation, as events and `onLeave` / `onEnter` see it. */
export interface ViewRef<D extends ViewData = ViewData> {
  /** The parsed Document of that page. */
  page: Document;
  /** The view element, live in the document. */
  view: HTMLElement;
  data: D;
}

/** A press, and where it leads: its page may not have been fetched yet. */
export interface NavigateToDetail {
  trigger: Trigger;
  location: RouterLocation;
}

export interface NavigateOutDetail<D extends ViewData = ViewData> {
  from: ViewRef<D>;
  trigger: Trigger;
  location: RouterLocation;
}

export interface NavigateInDetail<D extends ViewData = ViewData> {
  to: ViewRef<D>;
  trigger: Trigger;
  location: RouterLocation;
}

export interface NavigateEndDetail<D extends ViewData = ViewData> {
  /** The outgoing view may already be detached by now. */
  from: ViewRef<D>;
  to: ViewRef<D>;
  trigger: Trigger;
  location: RouterLocation;
}

export interface CoreEventMap<D extends ViewData = ViewData> {
  /**
   * A press, as it's made: a link clicked, back or forward, or a
   * `redirect()`, whether its navigation starts there and then or waits for
   * one that is running. The last one says where the visitor is going, so
   * what isn't part of a transition (a menu's mark on the current page)
   * follows this event. When a navigation is undone it comes with the page
   * that was left.
   */
  NAVIGATE_TO: CustomEvent<NavigateToDetail>;
  /**
   * A navigation started; the out half is about to run. It comes again, with
   * the new `location` and `trigger`, when a press sends the navigation to
   * another page while the first is still loading: the out half doesn't run
   * again.
   */
  NAVIGATE_OUT: CustomEvent<NavigateOutDetail<D>>;
  /** The new view is in the document and `document.title` is its page's; the in half is about to run. */
  NAVIGATE_IN: CustomEvent<NavigateInDetail<D>>;
  /** The in half finished. */
  NAVIGATE_END: CustomEvent<NavigateEndDetail<D>>;
}

/** What `out` receives. */
export interface OutContext<D extends ViewData = ViewData> {
  /** The outgoing view, live in the document. */
  from: HTMLElement;
  trigger: Trigger;
  /**
   * `'back'` or `'forward'` when the visitor went back or forward, null for
   * a link or `redirect()`, whichever key picked the transition: its `name`
   * says only which key that was.
   */
  direction: Direction | null;
  data: { from: D };
  /**
   * The incoming page, parsed but not yet in the document. Resolves as soon
   * as it is in hand, its Renderer's code with it (at once from the cache or
   * a finished prefetch), and the page it names is the one that comes in: a
   * press made while a page is still loading sends the navigation to
   * another, and `next` is then that one. If the page can't be loaded it
   * stays pending while the browser loads it instead. Should the browser not
   * replace the page either, it resolves with the page the navigation left,
   * which then comes back in through this instance's `in`.
   */
  next: Promise<Page<D>>;
  /** Finish this half. What it's called with is ignored, so it can be a GSAP callback: `onComplete: done`. */
  done: () => void;
}

/** What `in` receives. */
export interface InContext<D extends ViewData = ViewData> {
  /** The outgoing view. Still in the document unless `out` removed it; removing it is the transition's job. */
  from: HTMLElement;
  /** The incoming view, live in the document. */
  to: HTMLElement;
  /**
   * What the page coming in was asked for with, as `direction` is. As `out`
   * had them, unless another press sent the navigation to its own page while
   * the first was still loading: a transition that ties the page to the link
   * it started from compares the two.
   */
  trigger: Trigger;
  direction: Direction | null;
  data: { from: D; to: D };
  /** Finish this half. What it's called with is ignored, so it can be a GSAP callback: `onComplete: done`. */
  done: () => void;
}

/**
 * Base class for transitions. Implement `out`, `in`, or both. TypeScript
 * doesn't infer an overridden method's parameter, so annotate it:
 * `out({ next }: OutContext<Data>)`.
 *
 * A half finishes when it calls `done()` or when the Thenable it returns
 * settles, whichever comes first. A half that does neither never finishes,
 * and the navigation waits on it with the page blocked. So an `in` that
 * calls `done()` early, to let its animation play on, must not be `async`
 * and must not return that animation.
 *
 * A half you leave out finishes at once, and the base `in` removes the
 * outgoing view, so a bare Transition is an instant swap.
 *
 * One instance is created per navigation. When one transition drives both
 * halves (a `data-transition`, a key `choose` returned, a pathname or
 * `_popstate` match, or the same view-level transition on both sides),
 * `out` and `in` share the instance and can pass state through `this`. The
 * page's entrance gets the instance that played `in`, as `transition`.
 */
export class Transition<D extends ViewData = ViewData> {
  /** The `[data-router-wrapper]` element. */
  wrap: HTMLElement;
  /**
   * The key this transition was picked by: `default`, a pathname, a view
   * slug, a `data-transition` name, a key `choose` returned, or
   * `_popstate_back` / `_popstate_forward`.
   */
  name: string;
  constructor(wrap: HTMLElement, name: string);
  out(context: OutContext<D>): void | Thenable;
  in(context: InContext<D>): void | Thenable;
}

/**
 * Page-specific setup and teardown, mapped to a view slug with the
 * `renderers` option. Implement any of the four hooks.
 */
export class Renderer<D extends ViewData = ViewData> {
  /** The parsed page. Its `view` is the detached copy, not the one on screen. */
  properties: Page<D>;
  /** The `[data-router-wrapper]` element. */
  wrap: HTMLElement;
  /** The view element in the document. Set by the time `onEnter` runs. */
  view: HTMLElement;
  constructor(properties: Page<D>, wrap?: HTMLElement);
  /** The view is in the document; the in half is about to run. Also runs for the first page. */
  onEnter?(): void;
  /** The in half finished. Also runs for the first page. */
  onEnterCompleted?(): void;
  /** A navigation away started; the out half is about to run. */
  onLeave?(): void;
  /** The out half finished. */
  onLeaveCompleted?(): void;
  /** Appends the incoming view and sets `view`. `<script>`s in it don't run unless `runViewScripts` is set. */
  add(): void;
  /** Sets `document.title` to the incoming page's. Runs right after `add()`, before `NAVIGATE_IN`. */
  update(): void;
}

export type TransitionClass = new (wrap: HTMLElement, name: string) => Transition<any>;
export type RendererClass = new (properties: Page<any>, wrap?: HTMLElement) => Renderer<any>;

/** A Renderer subclass, a function returning `import()`, or an `import()` promise (its default export is used). */
export type RendererEntry =
  | RendererClass
  | (() => Promise<{ default: RendererClass } | RendererClass>)
  | Promise<{ default: RendererClass } | RendererClass>;

export interface PopstateTransitions {
  back?: TransitionClass;
  forward?: TransitionClass;
  /** `true` makes these win over pathname keys. Default false. */
  priority?: boolean;
}

/**
 * One flat map. Which entry wins, highest first:
 *   1. the link's `data-transition` (or `redirect()`'s `contextual`)
 *   2. the key the `choose` option returns
 *   3. the destination pathname, matched exactly, without its outer
 *      slashes: `/work/project/` is the key `work/project`, and `/` is `_home`
 *   4. `_popstate.back` / `_popstate.forward`, on back and forward only
 *   5. the view slug: the outgoing view's for `out`, the incoming view's
 *      for `in`
 *   6. `default`
 * `_popstate.priority: true` swaps 3 and 4. A match in 1 to 4 drives both
 * halves. With no match at all the views swap instantly.
 *
 * A value that isn't a class is ignored. There is no nested `contextual`
 * map: a `data-transition` name is a top-level key.
 */
export interface Transitions {
  default?: TransitionClass;
  _popstate?: PopstateTransitions;
  [key: string]: TransitionClass | PopstateTransitions | undefined;
}

/** What `choose` is called with. */
export interface ChooseContext {
  /** The page being left: its view's `data-router-view` slug, and where it is. */
  from: { slug: string; location: RouterLocation };
  /**
   * Where the navigation goes. Its `slug` is known on back and forward
   * only: the view pjax-max showed at that history entry, kept in the
   * entry's state, so it survives a reload. It's null on a link or
   * `redirect()`, whose page isn't fetched yet, and at an entry pjax-max
   * didn't make.
   */
  to: { slug: string | null; location: RouterLocation };
  /** `'back'` or `'forward'` when the visitor went back or forward, null for a link or `redirect()`. */
  direction: Direction | null;
  trigger: Trigger;
}

/** What a `pageEntrance` function receives. */
export interface EntranceContext<D extends ViewData = ViewData> {
  /** The incoming view, live in the document. */
  view: HTMLElement;
  /** The previous view, usually detached by now. Null on the first page. */
  from: HTMLElement | null;
  /** Null on the first page. */
  trigger: Trigger | null;
  location: RouterLocation;
  data: D;
  /**
   * The Transition instance whose `in` brought the view in, for an entrance
   * that follows it: its class, its `name`, and whatever its halves left on
   * `this`. Its animation may still be playing, if `in` called `done()`
   * early. Null on the first page.
   */
  transition: Transition<D> | null;
}

export interface CoreOptions<D extends ViewData = ViewData> {
  /** View slug → renderer. */
  renderers?: Record<string, RendererEntry>;
  transitions?: Transitions;
  /**
   * Pick the transition from both pages: return a key of `transitions`,
   * which drives both halves on one instance named by that key, or nothing
   * for the usual lookup. Return the key at once: not a promise, and not
   * the class. Not called when a link's `data-transition` names a
   * transition. Called once `onLeave` has run, so it sees the map as
   * `onLeave` left it. Not called again for a page that comes back when the
   * browser doesn't load the one it was sent to.
   */
  choose?: (context: ChooseContext) => string | null | undefined | void;
  /**
   * Run at the start of every navigation, before the out half, and again if
   * a press sends it to another page while the first is still loading.
   */
  onLeave?: Array<(detail: NavigateOutDetail<D>) => void>;
  /** Run once the new view is in the document, before the in half. `core.namespace` and `document.title` are already the new page's. */
  onEnter?: Array<(detail: NavigateInDetail<D>) => void>;
  /** View slug, or `default`, → function run after the in half, and once for the first page. */
  pageEntrance?: Record<string, (context: EntranceContext<D>) => void>;
  /**
   * The merge from `@webflow/pjax-max/head`, which keeps marked elements outside the
   * wrapper in step with each page, in `<head>` and `<body>`:
   * `import { head } from '@webflow/pjax-max/head'`. Called once the incoming view
   * and its title are in, before `NAVIGATE_IN`; the scripts it adds run
   * then, as a page load runs them. Anything else is ignored.
   */
  head?: (page: Document, viewScripts: HTMLScriptElement[]) => HTMLScriptElement[] | void;
  /** Execute the `<script>`s in each incoming view, as a page load runs them, before the in half. Default false. */
  runViewScripts?: boolean;
  /**
   * Take over scrolling: a link or `redirect()` starts at the URL's
   * `#anchor` or the top, and back and forward return to where the page was
   * left. A reload starts at the top. Default false, which leaves scrolling
   * to the browser.
   */
  manualScrollRestoration?: boolean;
  /**
   * A navigation to a URL with an `#anchor` drops it from the address bar
   * once the new view is in place (with `manualScrollRestoration`, at the
   * anchor). The history entry keeps it: back and forward return to the URL
   * with the anchor, and drop it again once the view is in place. Event
   * details and `core.location` keep it. A link to an anchor on the page on
   * screen is the browser's, and keeps its anchor. Default false.
   */
  cleanAnchors?: boolean;
  /**
   * The cache's bound. `size`: how many pages it holds, the least recently
   * used going first (default 10). `ttl`: ms a prefetched page nobody has
   * visited stays fresh (default 300000, five minutes). The page on screen
   * and precached pages always stay.
   */
  cache?: { size?: number; ttl?: number };
  /**
   * `concurrency`: how many intent prefetches (hover, or `prefetch()` with
   * `intent`) run at once; a new one aborts the oldest. Default 2.
   */
  prefetch?: { concurrency?: number };
  /**
   * Development diagnostics: `import { debug } from '@webflow/pjax-max/debug'` and
   * pass it. They report, in the console, mistakes that otherwise fail
   * silently: an ignored option or transition, a half that never finishes,
   * why a navigation became a normal page load. Not a boolean: `true` only
   * logs a reminder to import the module.
   */
  debug?: ((...args: any[]) => unknown) | false;
}

/**
 * The router. Create one per page load, in client-only code. Without a
 * `[data-router-wrapper]` and a `[data-router-view]` it warns and leaves
 * every link to the browser.
 *
 * Every same-origin link is routed, including ones added later, except:
 * links with a `target` other than `_self` or with `download`, links whose
 * path ends in a file extension (`.pdf`, `.zip`, `.jpg`, a site's own `.js`,
 * `.css`, `.json` and `.md`, and the like; the README has the list), clicks
 * with a modifier key or a non-primary button, `#anchor` links to the
 * current page, links inside `[data-router-disabled]`, and clicks another
 * handler already prevented.
 *
 * During a navigation a `[data-pjax-mask]` layer takes pointer, wheel and
 * touch input. A press made meanwhile isn't lost: a link clicked outside the
 * views (the header's, a menu's, under the layer too), a `redirect()`, back
 * or forward. While the page the navigation goes to is still loading, it
 * goes to the new one instead, through the transition under way. Once that
 * page is in hand it comes in, and the last press is followed as the
 * navigation ends. A link in the page being left isn't followed.
 *
 * As each new view goes in, before `NAVIGATE_IN`, a live region
 * (`[data-pjax-announcer]`) reads its page's title to screen readers. Once
 * the in half has finished, focus left in the outgoing view, or nowhere,
 * moves to the start of the document, where a page load puts it. Focus
 * anywhere else stays: outside the wrapper, or in the new view, where
 * `onEnter` or the transition can put it.
 *
 * A page that can't be swapped in (an error status, a non-HTML response, no
 * `[data-router-view]`, an error or a rejected promise in a transition or
 * hook) is loaded normally instead. If the browser hasn't replaced the page
 * a second later (the URL answered 204, it is a download, a leave prompt
 * was cancelled), the navigation is undone: the page that was left comes
 * back in, through the `in` of the transition instance whose `out` ran,
 * with every event and hook of a navigation. A link pressed since is the
 * page the browser is given instead. After `destroy()` a navigation that
 * fails stops silently.
 */
export class Core<D extends ViewData = ViewData, S extends EntryState = EntryState> extends EventTarget {
  constructor(options?: CoreOptions<D>);

  /**
   * Parsed pages, keyed by absolute URL without the fragment. The first
   * page's entry is a copy taken at construction. It holds the `cache.size`
   * pages used last (see the option), and a prefetched page nobody has
   * visited for `cache.ttl` ms; the page on screen and precached pages stay.
   * pjax-max never replaces a page here: delete its entry to have it
   * fetched, or precached, again.
   */
  cache: Map<string, Page<D>>;
  /** Where the router is, or is going during a navigation. */
  location: RouterLocation;
  /** The `data-router-view` slug of the page on screen. Null when the router found no view. */
  namespace: string | null;
  /**
   * True while a navigation is in progress. After a fallback to a normal
   * page load it stays true until the browser replaces the page, or, if it
   * doesn't, until the navigation has been undone.
   */
  readonly transitioning: boolean;
  /**
   * The history entry's own state: what `setState()` kept on the entry the
   * router is at, or is going to during a navigation; `{}` if nothing.
   * Back, forward and a reload bring an entry back with its state; a link
   * or `redirect()` starts a new entry with none. A copy: change it with
   * `setState()`.
   */
  readonly state: Partial<S>;

  /**
   * Navigate to a URL. Relative URLs resolve against the current page;
   * other origins load normally. `contextual` names a transition for both
   * halves, as a link's `data-transition` does. A navigation that is
   * running goes to this page instead if its own is still loading.
   * Otherwise this one waits for its end, its page fetched meanwhile, and a
   * later press or `redirect()` takes its place. Resolves when its own
   * navigation ends, or at once, without navigating, if the URL is the
   * current page, or as another takes its place.
   */
  redirect(href: string, contextual?: string, trigger?: Trigger): Promise<void>;
  /**
   * Fetch pages into the cache ahead of time. URLs already cached or in
   * flight are skipped. With `intent`, as hover prefetch does, at most
   * `prefetch.concurrency` such fetches run: the oldest is aborted for a new
   * one, unless a navigation is waiting on it. A page that has come in is
   * parsed when the main thread is next idle (2s at most), or at once if a
   * navigation is waiting on it.
   */
  prefetch(links: string | Element | Iterable<string | Element> | null | undefined, options?: { intent?: boolean }): void;
  /**
   * Seed the cache with HTML you already have, without fetching. Returns
   * true when the cache was populated; false for a URL on another origin,
   * one already cached, or HTML without a view. To replace a cached page,
   * delete its entry first. A fetch of the URL still in flight doesn't
   * replace the precached page when it lands, and a navigation waiting
   * on that fetch shows the precached page.
   */
  precache(url: string, html: string): boolean;
  /**
   * Merge values into the entry's state, which the browser keeps with the
   * entry, through a reload too. Values must survive structured cloning:
   * no functions or elements. Returns false, keeping nothing, when the
   * browser is no longer on the router's entry, as after a back press
   * during a navigation.
   */
  setState(values: Partial<S>): boolean;
  /** Remove every listener, the event mask and the announcer. Links load normally after. */
  destroy(): void;

  addEventListener<K extends keyof CoreEventMap<D>>(type: K, listener: (event: CoreEventMap<D>[K]) => void, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void;
  removeEventListener<K extends keyof CoreEventMap<D>>(type: K, listener: (event: CoreEventMap<D>[K]) => void, options?: boolean | EventListenerOptions): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions): void;
}

/** The global the `<script>` build defines. */
export as namespace PjaxMax;
