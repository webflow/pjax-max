import './style.css';

// The "more about us" panel on the About page.
for (const button of document.querySelectorAll('.details__toggle')) {
  const panel = document.getElementById(button.getAttribute('aria-controls'));

  button.addEventListener('click', () => {
    const open = button.getAttribute('aria-expanded') === 'true';

    button.setAttribute('aria-expanded', String(!open));
    panel.hidden = open;
  });
}

document.querySelector('.footer__year').textContent = new Date().getFullYear();
