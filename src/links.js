const FILE = /\.(?:7z|aac|apk|avi|avif|bmp|bz2|css|csv|dmg|docx?|epub|exe|gif|gz|ico|ics|iso|jpe?g|js|json|m4[av]|md|mjs|mkv|mov|mp[34]|msi|ogg|pdf|pkg|png|pptx?|rar|rtf|svg|tar|tgz|tiff?|ts|txt|vcf|wav|web[mp]|xlsx?|xml|zip)$/i;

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

  if (event.type === 'click' && (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
    return null;
  }

  const link = event.composedPath().find(node => node instanceof HTMLAnchorElement);

  if (!link?.hasAttribute('href')) return null;
  if (link.target && link.target !== '_self') return null;
  if (link.hasAttribute('download') || FILE.test(link.pathname)) return null;
  if (link.closest('[data-router-disabled]')) return null;

  return link;
}
