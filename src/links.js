const FILE = /\.(?:7z|aac|apk|avi|avif|bmp|bz2|css|csv|dmg|docx?|epub|exe|gif|gz|ico|ics|iso|jpe?g|js|json|m4[av]|md|mjs|mkv|mov|mp[34]|msi|ogg|pdf|pkg|png|pptx?|rar|rtf|svg|tar|tgz|tiff?|ts|txt|vcf|wav|web[mp]|xlsx?|xml|zip)$/i;

const modified = event => event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * The link an event should route through pjax-max, or null when the
 * browser keeps it: a click with a modifier key or a non-primary button, an
 * event something else already `preventDefault()`ed, a `target` other than
 * `_self`, a `download` link, a path ending in a file extension (the list
 * above, which has a site's own scripts, styles, data and Markdown on it:
 * a page whose slug ends in `.js`, `.json` or `.md` is the browser's too),
 * or a link inside `[data-router-disabled]`. Links inside open shadow roots
 * count.
 */
export function findLink(event) {
  if (event.defaultPrevented) return null;

  if (event.type === 'click' && modified(event)) return null;

  const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);

  if (!link?.hasAttribute('href')) return null;
  if (link.target && link.target !== '_self') return null;
  if (link.hasAttribute('download') || FILE.test(link.pathname)) return null;
  if (link.closest('[data-router-disabled]')) return null;

  return link;
}

const under = (root, event, mask) => {
  const el = root.elementsFromPoint(event.clientX, event.clientY).find(el => el !== mask && root.contains(el));

  return (el?.shadowRoot && under(el.shadowRoot, event, mask)) || el;
};

/**
 * Give a press the event mask took to the link under it, as the click it
 * would have been: the link's own listeners run, and it's routed, or not, as
 * any click is. Only to a link outside the views, one that is there before,
 * during and after a navigation, and not for a press with a modifier key.
 */
export function passThrough(event, mask) {
  if (event.defaultPrevented || modified(event)) return;

  const el = under(document, event, mask);
  const path = [];

  for (let node = el; node; node = node.parentNode ?? node.host) path.push(node);

  if (path.some(node => node.matches?.('a[href]')) && !path.some(node => node.matches?.('[data-router-view]'))) {
    el.dispatchEvent(new event.constructor(event.type, event));
  }
}
