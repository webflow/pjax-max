const CLASSIC = /^((text|application)\/(x-)?(java|ecma)script)?$/i;
const INLINE = 1;
const BLOCK = 2;
const DEFER = 3;

const line = [];

const timing = script => {
  const type = script.getAttribute('type')?.trim() ?? '';
  const has = name => script.hasAttribute(name);

  if (/^module$/i.test(type)) return has('async') ? 0 : DEFER;
  if (!CLASSIC.test(type) || has('nomodule')) return 0;
  if (!has('src')) return INLINE;

  return has('async') ? 0 : has('defer') ? DEFER : BLOCK;
};

const flush = () => {
  while (typeof line[0] === 'function') line.shift()();
};

const insert = (stand, block) => {
  if (!stand.isConnected) return;

  const el = document.createElement('script');

  for (const { name, value } of stand.attributes) el.setAttribute(name, value);

  el.textContent = stand.textContent;
  el.async = el.hasAttribute('async');

  if (block) {
    const done = () => {
      line.splice(line.indexOf(el), 1);
      flush();
    };

    line.push(el);
    el.addEventListener('load', done);
    el.addEventListener('error', done);
  }

  stand.replaceWith(el);
};

const wait = stand => {
  line.push(() => insert(stand));
  flush();
};

/**
 * Run `<script>`s that are in the document but inert, each in its place,
 * in the order given, as a page load runs them: an external script holds
 * back the scripts after it until it has loaded or failed, `defer` and
 * module scripts run after the rest, and `async` ones whenever they load.
 * One that has left the document by its turn doesn't run.
 */
export function runScripts(scripts) {
  const deferred = [];

  for (const stand of scripts) {
    const when = timing(stand);

    if (when === DEFER) deferred.push(stand);
    else if (when === INLINE) wait(stand);
    else insert(stand, when === BLOCK);
  }

  deferred.forEach(wait);
}
