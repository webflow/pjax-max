import { afterEach, expect, test } from 'vitest';
import { parsePage } from '../src/page.js';
import Renderer from '../src/renderer.js';

const page = (view, title = 'Next') => parsePage(`<title>${title}</title><main data-router-wrapper>${view}</main>`, 'http://localhost:3000/next');

afterEach(() => {
  document.body.innerHTML = '';
});

test('add() appends the view and points this.view at it', () => {
  document.body.innerHTML = '<main data-router-wrapper><div data-router-view="home"></div></main>';

  const wrap = document.querySelector('[data-router-wrapper]');
  const renderer = new Renderer(page('<div data-router-view="next"><p>hi</p></div>'), wrap);

  renderer.add();

  expect(wrap.children).toHaveLength(2);
  expect(renderer.view).toBe(wrap.lastElementChild);
  expect(renderer.view.dataset.routerView).toBe('next');
  expect(renderer.view).not.toBe(renderer.properties.view);
});

test('add() imports the parsed view, node for node', () => {
  document.body.innerHTML = '<main data-router-wrapper></main>';

  const renderer = new Renderer(page('<div data-router-view="next"><p>a</p></div>'));

  renderer.properties.view.querySelector('p').append('b');
  renderer.add();

  expect(renderer.view.querySelector('p').childNodes).toHaveLength(2);
});

test.each(['script', 'noscript', 'template'])('add() copies a view with a <%s> by parsing its HTML, where an import would differ', tag => {
  document.body.innerHTML = '<main data-router-wrapper></main>';

  const renderer = new Renderer(page(`<div data-router-view="next"><p>a</p><${tag}></${tag}></div>`));

  renderer.properties.view.querySelector('p').append('b');
  renderer.add();

  expect(renderer.view.querySelector('p').childNodes).toHaveLength(1);
  expect(renderer.view.querySelector(tag)).not.toBeNull();
});

test('add() keeps the view it appended, whatever the view adds on connecting', () => {
  customElements.define('adds-sibling', class extends HTMLElement {
    connectedCallback() {
      this.closest('[data-router-wrapper]').append(document.createElement('aside'));
    }
  });

  document.body.innerHTML = '<main data-router-wrapper></main>';

  const renderer = new Renderer(page('<div data-router-view="next"><adds-sibling></adds-sibling></div>'));

  renderer.add();

  expect(renderer.view.dataset.routerView).toBe('next');
});

test('update() takes the incoming title, and leaves an unchanged one alone', () => {
  document.title = 'Same';

  const writes = new MutationObserver(() => {});

  writes.observe(document.head, { subtree: true, childList: true, characterData: true });

  new Renderer(page('<div data-router-view="next"></div>', 'Same')).update();
  expect(writes.takeRecords()).toHaveLength(0);

  new Renderer(page('<div data-router-view="next"></div>', 'Next')).update();
  expect(document.title).toBe('Next');
  writes.disconnect();
});
