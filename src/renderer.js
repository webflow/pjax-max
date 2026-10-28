/**
 * Page-specific setup and teardown. Subclass it, implement any of
 * `onEnter`, `onEnterCompleted`, `onLeave` and `onLeaveCompleted`, and map
 * the subclass to a view slug with Core's `renderers` option.
 *
 * `onEnter` runs once the view is in the document, before the in half, and
 * `onEnterCompleted` after it. `onLeave` runs before the out half, and
 * `onLeaveCompleted` after it. On the first page, `onEnter` and
 * `onEnterCompleted` run as the router starts.
 */
export default class Renderer {

  /**
   * The parsed page: `{ url, page, view, slug, data }`. Its `view` is the
   * detached copy the cache holds, not the one on screen, and its `data`
   * is the view's `data-router-data`.
   */
  properties;

  /** The `[data-router-wrapper]` element. */
  wrap;

  /** The view element in the document, from `onEnter` on. */
  view = null;

  constructor(properties, wrap = document.querySelector('[data-router-wrapper]')) {
    this.properties = properties;
    this.wrap = wrap;
  }

  /**
   * Append the incoming view and set `this.view`. The outgoing view stays
   * in the document for the transition to remove. `<script>`s in the view
   * don't run (see Core's `runViewScripts`).
   */
  add() {
    const { view } = this.properties;
    let copy;

    if (view.querySelector('script, noscript, template')) {
      const parsed = document.createElement('div');

      parsed.innerHTML = view.outerHTML;
      copy = parsed.firstElementChild;
    } else {
      copy = document.importNode(view, true);
    }

    this.view = this.wrap.appendChild(copy);
  }

  /** Set `document.title` to the incoming page's. Runs right after `add()`, before `NAVIGATE_IN`. */
  update() {
    const { title } = this.properties.page;

    if (document.title !== title) document.title = title;
  }
}
