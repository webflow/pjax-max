/**
 * Diagnostics for development, as Core's `debug` option:
 *
 *   import { Core } from '@webflow/pjax-max';
 *   import { debug } from '@webflow/pjax-max/debug';
 *   new Core({ transitions, debug });
 *
 * They say, in the console, what would otherwise go wrong silently:
 * - an option, a transition, a `data-transition` name or a key `choose`
 *   returned that is ignored
 * - a half that hasn't finished, and whether it returned nothing or a
 *   promise that hasn't settled
 * - why a navigation became a normal page load; kept across that load and
 *   said again as the next page starts
 * - a page load the browser didn't follow, so that the navigation was undone
 * - a previous view that was never removed
 * - a second router on the page
 * One `console.info` line per navigation names the transitions that ran.
 * Every warning names the section of the guide that covers it. Leave the
 * option out of production builds: the module is only loaded if you import it.
 */

/** What Core's `debug` option takes. */
export type Debug = (...args: any[]) => unknown;

export interface DebugOptions {
  /**
   * How long, in ms, a half or a page load may take before it's reported,
   * and how long after a navigation a leftover view is looked for.
   * Default 3000.
   */
  stall?: number;
}

/** The diagnostics, with the default settings. */
export const debug: Debug;

/** The diagnostics, with settings of your own. */
export function createDebug(options?: DebugOptions): Debug;

/** The global the `<script>` build defines. */
export as namespace PjaxMaxDebug;
