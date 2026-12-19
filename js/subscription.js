import { qualifyZip, restoreBookingDraft } from './booking-draft.js';
import store from './store.js';

const menu = document.getElementById('nav-menu');
const toggle = document.querySelector('.nav-toggle');

function setMenuOpen(open) {
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
  menu.classList.toggle('is-open', open);
}

toggle.addEventListener('click', () => setMenuOpen(toggle.getAttribute('aria-expanded') !== 'true'));
menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setMenuOpen(false)));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    setMenuOpen(false);
    toggle.focus();
  }
});

const form = document.getElementById('subscription-zip-form');
const input = document.getElementById('subscription-zip');
const status = document.getElementById('subscription-zip-status');
const inquiry = document.getElementById('subscription-inquiry');
const inquiryHref = inquiry.getAttribute('href');
const messages = {
  invalid: 'Enter a valid 5-digit ZIP code.',
  unserved: 'We don’t serve that ZIP code yet.',
  served: 'Your ZIP is in our service area. Email us to set up weekly pickup.',
};

function showResult(zip, result) {
  status.textContent = messages[result];
  status.dataset.state = result;
  if (result === 'served') {
    input.removeAttribute('aria-invalid');
    inquiry.href = inquiryHref + '&body=' + encodeURIComponent('I’m interested in weekly pickup in ZIP ' + zip + '.');
  } else {
    input.setAttribute('aria-invalid', 'true');
    inquiry.href = inquiryHref;
  }
}

input.addEventListener('input', () => {
  input.removeAttribute('aria-invalid');
  status.textContent = '';
  delete status.dataset.state;
  inquiry.href = inquiryHref;
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const zip = input.value.trim();
  const result = qualifyZip(zip);
  showResult(zip, result);
  if (result === 'served') {
    const draft = restoreBookingDraft('', store.get('sc_booking'));
    store.set('sc_booking', { ...draft, zip });
  }
});

const draft = restoreBookingDraft('', store.get('sc_booking'));
if (qualifyZip(draft.zip) === 'served') {
  input.value = draft.zip;
  showResult(draft.zip, 'served');
}
form.hidden = false;
