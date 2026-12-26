// Compiled, never run: `npm test` type-checks this file against
// src/pjax-max.d.ts. What should compile is written plainly; what shouldn't
// is marked @ts-expect-error, which fails the check if it starts compiling.

import { Core, Renderer, Transition } from '../../src/pjax-max.js';
import type { EntranceContext, InContext, OutContext } from '../../src/pjax-max.js';
import { createDebug, debug } from '../../src/debug.js';
import { createHead, head } from '../../src/head.js';

type Data = { backgroundColor: string };

const mask = document.querySelector<HTMLElement>('.mask')!;
const DOCS = new Set(['docs', 'examples']);

class Mask extends Transition<Data> {
  async out({ next }: OutContext<Data>) {
    const { data, slug, url } = await next;

    mask.style.backgroundColor = data.backgroundColor;
    mask.dataset.to = `${slug} ${url}`;

    return mask.animate({ opacity: [0, 1] }, 200).finished;
  }

  in({ from, data }: InContext<Data>) {
    from.remove();
    document.documentElement.style.backgroundColor = data.to.backgroundColor;
  }
}

class Slide extends Transition {
  direction = 1;

  in({ from, to, direction, done }: InContext) {
    this.direction = direction === 'back' ? -1 : 1;

    const slide = to.animate({ transform: [`translateX(${100 * this.direction}%)`, 'none'] }, 900);

    setTimeout(done, 150);
    slide.finished.then(() => from.remove());
  }
}

class Instant extends Transition {
  cached = false;

  out({ next, done }: OutContext) {
    next.then(() => {
      this.cached = true;
      done();
    });
  }
}

class Home extends Renderer<Data> {
  onEnter() {
    this.view.querySelector('.slider');
    this.properties.data.backgroundColor.toUpperCase();
  }

  onLeaveCompleted() {
    this.wrap.contains(this.view);
  }
}

const core = new Core<Data>({
  renderers: {
    home: Home,
    about: () => import('./lazy-renderer.js'),
    work: import('./lazy-renderer.js')
  },
  transitions: {
    default: Mask,
    slide: Slide,
    'work/project': Instant,
    _home: Mask,
    _popstate: { back: Slide, forward: Slide, priority: true }
  },
  choose: ({ from, to, direction, trigger }) => {
    if (direction && DOCS.has(from.slug) && to.slug !== null && DOCS.has(to.slug)) return 'slide';
    if (direction === 'back' && from.location.pathname.startsWith('/work/') && to.location.pathname === '/') return '_home';
    if (trigger instanceof Element && trigger.closest('[data-persist]')) return 'slide';
  },
  onLeave: [({ from, trigger, location }) => {
    from.view.classList.add('leaving');
    from.data.backgroundColor.toUpperCase();
    if (trigger instanceof Element) trigger.getBoundingClientRect();
    location.pathname.startsWith('/');
  }],
  onEnter: [({ to }) => to.view.querySelectorAll('[data-entrance]')],
  pageEntrance: {
    default: ({ view, from, trigger, data, location, transition }) => {
      view.classList.add('entered');
      from?.remove();
      if (trigger === null) location.anchor?.slice(1);
      data.backgroundColor.toUpperCase();
      if (transition instanceof Slide) view.style.setProperty('--lean', String(transition.direction));
      transition?.name.startsWith('_popstate');
    }
  },
  head: createHead({ attribute: 'data-pjax-head', rerunScripts: true }),
  runViewScripts: false,
  manualScrollRestoration: true,
  cleanAnchors: true
});

core.addEventListener('NAVIGATE_TO', ({ detail: { location, trigger } }) => {
  for (const link of document.querySelectorAll<HTMLAnchorElement>('.site-header a')) link.toggleAttribute('data-current', link.pathname === location.pathname);
  if (trigger instanceof Element) trigger.getBoundingClientRect();
});
// @ts-expect-error a press comes before its page: it has no view yet
core.addEventListener('NAVIGATE_TO', e => e.detail.to.view);
core.addEventListener('NAVIGATE_OUT', e => e.detail.from.view, { once: true });
core.addEventListener('NAVIGATE_IN', e => e.detail.to.data.backgroundColor.toUpperCase());
core.addEventListener('NAVIGATE_END', e => [e.detail.from.page.title, e.detail.to.page.title, e.detail.location.href]);

core.redirect('/about', 'slide').then(() => core.transitioning);
core.prefetch('/about');
core.prefetch(document.querySelectorAll('a'));
core.prefetch('/blog', { intent: true });

const seeded: boolean = core.precache('/about', '<main data-router-wrapper></main>');
const cached: string | undefined = core.cache.get('/about')?.data.backgroundColor;
const slug: string | null = core.namespace;

const kept: boolean = core.setState({ open: true });
const anything: unknown = core.state.open;

const tabbed = new Core<Data, { tab: string; open: boolean }>();
const tab: string | undefined = tabbed.state.tab;

tabbed.setState({ tab: 'reviews' });

core.destroy();

new Core();
new Core({ head });
new Core({ head: page => { document.documentElement.lang = page.documentElement.lang; } });
const merged: HTMLScriptElement[] = head(document, [document.createElement('script')]);
new Core({ debug });
new Core({ debug: createDebug({ stall: 5000 }) });
new Core({ debug: location.hostname === 'localhost' && debug });
new Core({ cache: { size: 20, ttl: 60000 }, prefetch: { concurrency: 1 } });

// @ts-expect-error the cache's size is a number of pages
new Core({ cache: { size: '10' } });

// @ts-expect-error debug takes the diagnostics from @webflow/pjax-max/debug, not true
new Core({ debug: true });

// @ts-expect-error head takes the merge from @webflow/pjax-max/head, not true
new Core({ head: true });

// @ts-expect-error unknown option
new Core({ transition: { default: Mask } });

// @ts-expect-error a transition is a class, not its name
new Core({ transitions: { default: 'Mask' } });

// @ts-expect-error the map is flat: no nested contextual map, as Highway.js had
new Core({ transitions: { contextual: { slide: Slide } } });

// @ts-expect-error onLeave is an array of functions
new Core({ onLeave: () => {} });

// @ts-expect-error choose returns the key, not the class
new Core({ choose: () => Slide });

// @ts-expect-error choose answers at once, not with a promise
new Core({ choose: async () => 'slide' });

// @ts-expect-error to.slug is null on a link: check it first
new Core({ choose: ({ to }) => (DOCS.has(to.slug) ? 'slide' : null) });

// @ts-expect-error pageEntrance is keyed by view slug
new Core({ pageEntrance: () => {} });

// @ts-expect-error there is no detach(): data-router-disabled opts a link out
core.detach(document.links);

// @ts-expect-error the location has no params: new URL(core.location.href).searchParams
core.location.params;

// @ts-expect-error transitioning is read-only
core.transitioning = true;

// @ts-expect-error state is read-only: setState() changes it
core.state = {};

// @ts-expect-error a value of the wrong type
tabbed.setState({ tab: 1 });

// @ts-expect-error a key the state doesn't have
tabbed.setState({ colour: 'red' });

// @ts-expect-error NAVIGATE_IN has no `from`
core.addEventListener('NAVIGATE_IN', e => e.detail.from);

// @ts-expect-error `to` is only in `in`
(context: OutContext) => context.to;

// @ts-expect-error `next` is only in `out`
(context: InContext) => context.next;

// @ts-expect-error the direction is 'back', 'forward' or null, not a sign
(context: OutContext) => 100 * context.direction;

// @ts-expect-error `transition` is null on the first page
(context: EntranceContext) => context.transition.name;

export { cached, seeded, slug };
