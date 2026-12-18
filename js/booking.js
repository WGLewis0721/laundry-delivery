import store from './store.js';
import { acuityConfig } from './acuity-config.js';
import { buildSchedulerUrl, isBookingPlan } from './acuity.js';
import { qualifyZip, restoreBookingDraft } from './booking-draft.js';

const narrowSchedulerViewport = '(max-width: 48rem)';

if (globalThis.document?.body.dataset.page === 'schedule') {
  initScheduleNav();
  initBooking(document, window.location.search, store, acuityConfig);
}

function initScheduleNav() {
  const toggle = document.querySelector('.nav-toggle');
  const menu = document.getElementById('nav-menu');

  const setOpen = (open) => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
    menu.classList.toggle('is-open', open);
  };

  toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
  menu.querySelectorAll('a').forEach(link => link.addEventListener('click', () => setOpen(false)));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
      setOpen(false);
      toggle.focus();
    }
  });
}

export function initBooking(doc, search, draftStore, config) {
  const get = id => doc.getElementById(id);
  const form = get('zip-check-form');
  const input = get('booking-zip');
  const zipMessage = get('booking-zip-msg');
  const back = get('btn-back');
  const planButtons = [...doc.querySelectorAll('.js-select-plan')];
  const steps = [...doc.querySelectorAll('.booking-step')];
  const progress = [...doc.querySelectorAll('.progress-step')];
  const connectors = [...doc.querySelectorAll('.progress-connector')];
  const draft = restoreBookingDraft(search, draftStore.get('sc_booking'), draftStore.get('fold_booking')?.plan);
  const scheduler = createScheduler(doc, get('acuity-frame'), get('acuity-link'), get('acuity-message'));
  let activeStep;

  // Remove the old browser-only confirmation, including any personal details.
  draftStore.remove('sc_booking_confirmed');
  input.value = draft.zip;

  function goToStep(step, moveFocus = true) {
    activeStep = step;
    if (step !== 3) scheduler.clear();
    steps.forEach((panel, index) => panel.classList.toggle('is-active', index + 1 === step));
    progress.forEach((item, index) => {
      const current = index + 1 === step;
      item.classList.toggle('progress-step--done', index + 1 < step);
      item.classList.toggle('progress-step--active', current);
      if (current) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    connectors.forEach((item, index) => item.classList.toggle('progress-connector--done', index + 1 < step));
    back.hidden = step === 1;
    planButtons.forEach(button => {
      const selected = button.dataset.plan === draft.plan;
      button.closest('.plan-card').classList.toggle('plan-card--selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    draftStore.set('sc_booking', draft);
    if (moveFocus) get('step' + step + '-title').focus();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (activeStep !== 1) return;
    const zip = input.value.trim();
    const result = qualifyZip(zip);
    if (result !== 'served') {
      input.setAttribute('aria-invalid', 'true');
      input.dataset.state = 'error';
      zipMessage.className = 'zip-message zip-message--error';
      zipMessage.textContent = result === 'invalid'
        ? 'Please enter a valid 5-digit ZIP code.'
        : 'We don’t serve that ZIP code yet.';
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    delete input.dataset.state;
    zipMessage.textContent = '';
    draft.zip = zip;
    goToStep(2);
  });

  planButtons.forEach(button => button.addEventListener('click', () => {
    const plan = button.dataset.plan;
    if (activeStep !== 2 || qualifyZip(draft.zip) !== 'served' || !isBookingPlan(plan)) return;
    draft.plan = plan;
    get('step3-title').textContent = button.closest('.plan-card').getAttribute('aria-label') + ' pickup';
    goToStep(3);
    // The branded Acuity iframe clips content on narrow screens. Open the
    // full-width native scheduler instead, before any appointment data is entered.
    const useDirectLink = doc.defaultView?.matchMedia(narrowSchedulerViewport).matches;
    const embedUrl = useDirectLink ? null : buildSchedulerUrl(plan, config, { embedded: true });
    scheduler.show(buildSchedulerUrl(plan, config), embedUrl);
  }));

  back.addEventListener('click', () => {
    if (activeStep > 1) goToStep(activeStep - 1);
  });

  goToStep(qualifyZip(draft.zip) === 'served' ? 2 : 1, false);
}

export function createScheduler(doc, container, link, message) {
  let frame;
  let timer;

  function clear() {
    clearTimeout(timer);
    frame?.remove();
    frame = undefined;
    link.removeAttribute('href');
    link.parentElement.hidden = true;
    message.textContent = '';
  }

  function show(url, embedUrl) {
    clear();

    if (!url) {
      message.textContent = 'Online scheduling is currently unavailable for this option.';
      return;
    }

    link.href = url;
    link.parentElement.hidden = false;
    if (!embedUrl) {
      message.textContent = 'Open Acuity to view pickup times.';
      return;
    }
    message.textContent = 'Loading pickup times…';

    const pending = doc.createElement('iframe');
    pending.className = 'acuity-frame';
    pending.title = 'Acuity pickup scheduler';
    pending.referrerPolicy = 'no-referrer';
    pending.allow = 'payment';

    function settle(text) {
      if (frame !== pending) return;
      clearTimeout(timer);
      message.textContent = text;
    }

    const fallback = 'If the scheduler doesn’t appear here, open Acuity in a new tab.';
    // A cross-origin iframe load event does not verify that Acuity rendered.
    pending.addEventListener('load', () => settle(''), { once: true });
    pending.addEventListener('error', () => settle(fallback), { once: true });
    pending.src = embedUrl;
    frame = pending;
    timer = setTimeout(() => settle(fallback), 12000);
    container.append(pending);
  }

  return { clear, show };
}
