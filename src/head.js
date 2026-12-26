/**
 * Keeps marked elements outside the wrapper in step with each incoming
 * page, in `<head>` and in `<body>` (anything inside `[data-router-wrapper]`
 * is the view's). Hand it to Core as its `head` option:
 *
 *   import { head } from '@webflow/pjax-max/head';
 *   new Core({ transitions, head });
 *
 * Elements carrying the key attribute (`attribute`, default
 * `data-pjax-head`) are matched across pages by its value: the same markup
 * is left alone, different markup is replaced in place, a key only in the
 * old page is removed, and a key only in the new page is appended.
 *
 * `<!-- pjax-zone:NAME -->` … `<!-- /pjax-zone:NAME -->` brackets sibling
 * nodes that are replaced as one block, by the same rules.
 *
 * Added or replaced `<script>`s go in inert, and the merge returns them
 * for Core to run as a page load would: in the page's order, with
 * `viewScripts` (the view's, when Core runs those too) where the view is.
 * With `rerunScripts` false they're copied as they are, and don't run.
 */
export function createHead({ attribute = 'data-pjax-head', rerunScripts = true } = {}) {
  let added;

  const copy = node => {
    if (node.tagName !== 'SCRIPT' || !rerunScripts) return document.importNode(node, true);

    const parsed = document.createElement('div');

    parsed.innerHTML = node.outerHTML;
    added.set(node, parsed.firstChild);

    return parsed.firstChild;
  };

  const between = zone => {
    const nodes = [];

    for (let node = zone.start.nextSibling; node && node !== zone.end; node = node.nextSibling) nodes.push(node);

    return nodes;
  };

  const html = zone => between(zone).map(node => node.outerHTML || node.textContent).join('');

  const keyed = (container, exclude) => {
    const found = new Map();

    for (const el of container.querySelectorAll(`[${attribute}]`)) {
      if (!exclude || !el.closest(exclude)) found.set(el.getAttribute(attribute), el);
    }

    return found;
  };

  const zones = (container, exclude) => {
    const found = new Map();
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_COMMENT);

    for (let node; (node = walker.nextNode());) {
      if (exclude && node.parentElement?.closest(exclude)) continue;

      const name = node.textContent.trim().match(/^pjax-zone:(.+)$/)?.[1];

      for (let end = name && node.nextSibling; end; end = end.nextSibling) {
        if (end.nodeType === Node.COMMENT_NODE && end.textContent.trim() === `/pjax-zone:${name}`) {
          found.set(name, { start: node, end });
          break;
        }
      }
    }

    return found;
  };

  const sync = (live, incoming, exclude) => {
    const before = keyed(live, exclude);
    const after = keyed(incoming, exclude);

    for (const [key, el] of before) if (!after.has(key)) el.remove();

    for (const [key, el] of after) {
      const old = before.get(key);

      if (!old) live.append(copy(el));
      else if (old.outerHTML !== el.outerHTML) old.replaceWith(copy(el));
    }

    const oldZones = zones(live, exclude);
    const newZones = zones(incoming, exclude);

    for (const [name, zone] of oldZones) {
      if (!newZones.has(name)) {
        for (const node of between(zone)) node.remove();
        zone.start.remove();
        zone.end.remove();
      }
    }

    for (const [name, zone] of newZones) {
      const old = oldZones.get(name);

      if (!old) {
        live.append(document.createComment(zone.start.textContent));
        for (const node of between(zone)) live.append(copy(node));
        live.append(document.createComment(zone.end.textContent));
      } else if (html(old) !== html(zone)) {
        for (const node of between(old)) node.remove();
        for (const node of between(zone)) old.end.before(copy(node));
      }
    }
  };

  return (incoming, viewScripts = []) => {
    const view = incoming.querySelector('[data-router-view]');

    added = new Map();
    sync(document.head, incoming.head);
    sync(document.body, incoming.body, '[data-router-wrapper]');

    return [...incoming.querySelectorAll('script, [data-router-view]')].flatMap(el => (el === view ? viewScripts : added.get(el) ?? []));
  };
}

/** The merge with the default settings. */
export const head = /* @__PURE__ */ createHead();
