/** A copy of a `<script>` that the browser executes when it's inserted. */
export function executableScript(source) {
  const el = document.createElement('script');

  for (const { name, value } of source.attributes) {
    el.setAttribute(name, value);
  }

  el.textContent = source.textContent;

  return el;
}

/**
 * Execute every `<script>` in a container, in document order. External
 * scripts load asynchronously, as usual.
 */
export function runScripts(container) {
  if (!container) return;

  for (const script of container.querySelectorAll('script')) {
    script.replaceWith(executableScript(script));
  }
}
