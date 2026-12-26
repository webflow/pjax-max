/**
 * Head and body merging, as Core's `head` option:
 *
 *   import { Core } from '@webflow/pjax-max';
 *   import { head } from '@webflow/pjax-max/head';
 *   new Core({ transitions, head });
 *
 * Keeps marked elements outside `[data-router-wrapper]` in step with each
 * incoming page, in `<head>` and in `<body>`:
 * - elements carrying the key attribute (default `data-pjax-head`), matched
 *   across pages by its value: the same markup is left alone, different
 *   markup is replaced in place, a key only in the old page is removed, and
 *   a key only in the new page is appended
 * - `<!-- pjax-zone:NAME -->` … `<!-- /pjax-zone:NAME -->` blocks of sibling
 *   nodes, replaced as one block by the same rules
 * Added or replaced `<script>`s execute, unless `rerunScripts` is false,
 * in the order a page load runs them: in document order, an external
 * script holding back the scripts after it until it has loaded or failed,
 * `defer` and module scripts after the rest, and `async` ones whenever
 * they load. A script waiting its turn is in place, inert, until then.
 */

export interface HeadOptions {
  /** The key attribute elements are matched by. Default `data-pjax-head`. */
  attribute?: string;
  /** Execute `<script>`s that are added or replaced. Default true. */
  rerunScripts?: boolean;
}

/**
 * What Core's `head` option takes: merges an incoming page's marked
 * elements into the document, and returns the `<script>`s it added, inert,
 * for Core to run: in the page's order, with `viewScripts` where the view is.
 */
export type Head = (page: Document, viewScripts?: HTMLScriptElement[]) => HTMLScriptElement[];

/** The merge, with the default settings. */
export const head: Head;

/** The merge, with settings of your own. */
export function createHead(options?: HeadOptions): Head;

/** The global the `<script>` build defines. */
export as namespace PjaxMaxHead;
