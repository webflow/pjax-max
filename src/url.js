/**
 * A snapshot of a URL: `{ href, origin, pathname, anchor }`. `anchor` is the
 * `#fragment` or null. Relative input resolves against the current page.
 */
export function toLocation(input, base = location.href) {
  const url = new URL(input, base);

  return {
    href: url.href,
    origin: url.origin,
    pathname: url.pathname,
    anchor: url.hash || null
  };
}

/** A URL without its `#fragment`, which is what the cache is keyed on. */
export function withoutHash(href) {
  const i = href.indexOf('#');
  return i === -1 ? href : href.slice(0, i);
}
