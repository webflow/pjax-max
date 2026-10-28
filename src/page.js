import Renderer from './renderer';

let parser;

/**
 * Parse an HTML string or a Document into `{ url, page, view, slug, data }`,
 * or null when it has no `[data-router-view]`.
 */
export function parsePage(source, url) {
  const page = typeof source === 'string'
    ? (parser ??= new DOMParser()).parseFromString(source, 'text/html')
    : source;

  const view = page.querySelector('[data-router-view]');

  if (!view) return null;

  return { url, page, view, slug: view.dataset.routerView, data: readData(view, url) };
}

/**
 * A view's `data-router-data` as an object: `{}` when it's absent, and,
 * with a warning, when it isn't a JSON object.
 */
function readData(view, url) {
  const json = view.getAttribute('data-router-data');
  let data;

  if (!json) return {};

  try {
    data = JSON.parse(json);
  } catch {}

  if (data && typeof data === 'object') return data;

  console.warn(`pjax-max: data-router-data isn't a JSON object (${url})`);

  return {};
}

/**
 * The Renderer class for a view slug. A `renderers` entry may be a Renderer
 * subclass, a function returning `import()`, or an `import()` promise; the
 * latter two resolve to the module's default export. A slug without an
 * entry gets the base Renderer.
 */
export async function loadRenderer(renderers, slug) {
  if (!renderers || !Object.hasOwn(renderers, slug)) return Renderer;

  const entry = renderers[slug];

  if (entry === Renderer || entry.prototype instanceof Renderer) return entry;

  const mod = await (typeof entry === 'function' ? entry() : entry);

  return mod.default ?? mod;
}
