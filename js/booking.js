import store from './store.js';
import { createOnsiteScheduler } from './onsite-scheduler.js';
import { localPreviewActive } from './booking-api.js';
import { createEmbeddedScheduler } from './embedded-scheduler.js';
import { isBookingPlan, qualifyZip, restoreBookingDraft } from './booking-draft.js';

if (globalThis.document?.body.dataset.page === 'schedule') {
  initScheduleNav();
  const apiPreview = localPreviewActive || ['127.0.0.1', 'localhost'].includes(window.location.hostname);
  const scheduler = apiPreview ? createOnsiteScheduler(document, store) : createEmbeddedScheduler(document);
  initBooking(document, window.location.search, store, scheduler, apiPreview);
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

export function initBooking(doc, search, draftStore, scheduler = createOnsiteScheduler(doc, draftStore), resumeAttempt = true) {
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
    get('step3-title').textContent = plan === 'subscription' ? 'Subscription' :
      button.closest('.plan-card').getAttribute('aria-label') + ' pickup';
    goToStep(3);
    scheduler.open(plan, draft.zip);
  }));

  back.addEventListener('click', () => {
    if (activeStep > 1) goToStep(activeStep - 1);
  });

  const pendingAttempt = resumeAttempt && draftStore.get('sc_pickup_attempt');
  if (pendingAttempt) {
    goToStep(3, false);
    scheduler.resume(pendingAttempt);
  } else {
    goToStep(qualifyZip(draft.zip) === 'served' ? 2 : 1, false);
  }
}
