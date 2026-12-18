import { BookingError, callBookingApi, localPreviewActive } from './booking-api.js';
import { bookingTimeZone, centralDate, pickupPlans } from './booking-draft.js';

const attemptKey = 'sc_pickup_attempt';
const dateLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: bookingTimeZone });
const timeLabel = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: bookingTimeZone });

const errors = {
  slot_changed: 'That pickup time is no longer available. Please choose another time.',
  invalid_details: 'Review your contact and pickup details, then try again.',
  zip_unavailable: 'The pickup address must match the served ZIP code you selected.',
  booking_disabled: 'Online checkout is not available for this appointment.',
  rate_limited: 'You’ve made several requests. Please wait a minute and try again.',
  preview_unreachable: 'The local preview could not connect. Check that the Node server is running and allow loopback access in Chrome.',
  preview_unauthorized: 'Open a fresh preview link from the local setup window.',
  coupon_unavailable: 'Acuity did not accept this test coupon. Check that it is active for this pickup service and test inbox.',
};

let squareScript;

async function buildSandboxCard(settings, container) {
  if (!squareScript) {
    squareScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://sandbox.web.squarecdn.com/v1/square.js';
      script.onload = resolve;
      script.onerror = () => { squareScript = undefined; reject(new Error('Square unavailable')); };
      document.head.append(script);
    });
  }
  await squareScript;
  const payments = window.Square.payments(settings.appId, settings.locationId);
  const card = await payments.card();
  await card.attach(container);
  return card;
}

export function createOnsiteScheduler(doc, store, api = callBookingApi) {
  const get = id => doc.getElementById(id);
  get('pickup-local-preview').hidden = !localPreviewActive;
  const message = get('pickup-message');
  const availability = get('pickup-availability');
  const month = get('pickup-month');
  const date = get('pickup-date');
  const time = get('pickup-time');
  const form = get('pickup-form');
  const review = get('pickup-review');
  const wallet = get('pickup-payment');
  const submit = get('pickup-submit');
  const statusButton = get('pickup-check-status');
  const confirmation = get('pickup-confirmation');
  const back = get('btn-back');
  let plan, zip, checkout, card, request, active = false, booking = false;

  function selectOptions(control, prompt, values, label) {
    control.replaceChildren(new Option(prompt, ''), ...values.map(value => new Option(label(value), value)));
    control.disabled = values.length === 0;
  }

  function setBusy(busy) {
    booking = busy;
    back.disabled = busy;
    submit.disabled = busy;
  }

  function clear() {
    active = false;
    request?.abort();
    card?.destroy().catch(() => {});
    card = undefined;
    checkout = null;
    form.reset();
    form.hidden = availability.hidden = statusButton.hidden = confirmation.hidden = wallet.hidden = true;
    message.textContent = '';
    setBusy(false);
  }

  async function open(selected, servedZip) {
    clear();
    if (!Object.hasOwn(pickupPlans, selected)) {
      message.textContent = 'Online scheduling is currently unavailable for this option.';
      return;
    }
    active = true;
    plan = selected;
    zip = servedZip;
    month.min = month.value = centralDate().slice(0, 7);
    availability.hidden = false;
    await refreshDates();
  }

  async function load(action, value, apply) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    message.textContent = 'Checking pickup availability…';
    try {
      const response = await api(action, { plan, zip, ...value }, controller.signal);
      if (active && !controller.signal.aborted) apply(response);
    } catch (error) {
      if (active && !controller.signal.aborted) {
        message.textContent = errors[error.code] ?? 'Online scheduling is temporarily unavailable. Please try again.';
      }
    }
  }

  async function refreshDates() {
    form.hidden = true;
    selectOptions(date, 'Choose a date', [], value => value);
    selectOptions(time, 'Choose a time', [], value => value);
    if (!month.value) { request?.abort(); message.textContent = ''; return; }
    await load('dates', { month: month.value }, response => {
      checkout = response.checkout;
      selectOptions(date, 'Choose a date', response.dates, value => dateLabel.format(new Date(value + 'T16:00:00Z')));
      message.textContent = response.dates.length ? '' : 'No pickup dates available this month.';
    });
  }

  async function refreshTimes() {
    form.hidden = true;
    selectOptions(time, 'Choose a time', [], value => value);
    if (!date.value) { request?.abort(); message.textContent = ''; return; }
    await load('times', { date: date.value }, response => {
      selectOptions(time, 'Choose a time', response.times, value => timeLabel.format(new Date(value)));
      message.textContent = response.times.length ? '' : 'No pickup times remain for this date.';
    });
  }

  async function showDetails() {
    if (!time.value) { form.hidden = true; return; }
    if (!checkout) { message.textContent = 'Online checkout is not available yet.'; return; }
    form.hidden = false;
    message.textContent = '';
    const selected = new Date(time.value);
    const summary = pickupPlans[plan].label + ' · ' + dateLabel.format(selected) + ' · ' + timeLabel.format(selected) + ' Central';
    wallet.hidden = checkout.mode !== 'square-sandbox';
    if (wallet.hidden) {
      review.textContent = summary + ' · $0.00 due for this test';
      return;
    }
    review.textContent = summary + ' · Square Sandbox test, no real charge';
    if (card) return;
    const selection = checkout;
    submit.disabled = true;
    try {
      const nextCard = await buildSandboxCard(selection, wallet);
      if (!active || selection !== checkout) { await nextCard.destroy(); return; }
      card = nextCard;
      submit.disabled = false;
    } catch {
      if (active && selection === checkout) message.textContent = 'The test payment form is unavailable.';
    }
  }

  function showResult(result) {
    if (result.status === 'confirmed') {
      const { plan: booked, time: bookedTime, payment } = result.receipt;
      const service = pickupPlans[booked];
      const when = new Date(bookedTime);
      get('pickup-confirmation-image').src = 'assets/img/' + service.image;
      get('pickup-confirmation-image').alt = service.label;
      get('pickup-confirmation-service').textContent = service.label;
      get('pickup-confirmation-time').textContent = dateLabel.format(when) + ' · ' + timeLabel.format(when) + ' Central';
      get('pickup-confirmation-payment').textContent = payment === 'sandbox'
        ? 'Square Sandbox payment verified. No real charge.' : 'Test appointment · $0.00 due';
      confirmation.hidden = false;
      availability.hidden = form.hidden = statusButton.hidden = true;
      form.reset();
      message.textContent = '';
      store.remove(attemptKey);
      setBusy(false);
      get('pickup-confirmation-title').focus();
      return;
    }

    availability.hidden = form.hidden = true;
    if (result.status === 'rejected' || result.status === 'canceled') {
      store.remove(attemptKey);
      statusButton.hidden = true;
      setBusy(false);
      message.textContent = result.status === 'canceled' ? 'This appointment was canceled.' : 'Acuity did not book this pickup.';
      return;
    }
    submit.disabled = back.disabled = true;
    statusButton.hidden = false;
    message.textContent = 'We haven’t verified this booking. Check its status before trying again.';
  }

  async function resume(key) {
    statusButton.disabled = true;
    back.disabled = true;
    message.textContent = 'Checking your booking…';
    try { showResult(await api('status', { key })); }
    catch { showResult({ status: 'pending' }); }
    finally { statusButton.disabled = false; }
  }

  month.addEventListener('change', refreshDates);
  date.addEventListener('change', refreshTimes);
  time.addEventListener('change', showDetails);
  statusButton.addEventListener('click', () => resume(store.get(attemptKey)));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!active || booking || !checkout || !time.value) return;
    setBusy(true);
    const key = crypto.randomUUID();
    const details = Object.fromEntries(new FormData(form));
    const selectedTime = time.value;
    try {
      if (checkout.mode === 'square-sandbox') {
        const token = await card.tokenize({
          amount: (pickupPlans[plan].cents / 100).toFixed(2), currencyCode: 'USD',
          intent: 'CHARGE', customerInitiated: true, sellerKeyedIn: false,
          billingContact: { givenName: details.firstName, familyName: details.lastName,
            email: details.email, phone: details.phone, countryCode: 'US' },
        });
        if (token.status !== 'OK') throw new Error('Payment token unavailable');
        details.paymentToken = token.token;
      }
    } catch {
      setBusy(false);
      message.textContent = 'Square couldn’t verify the test payment. Review the card details.';
      return;
    }

    store.set(attemptKey, key);
    availability.hidden = form.hidden = true;
    message.textContent = 'Confirming your pickup…';
    try {
      showResult(await api('book', { ...details, key, plan, zip, time: selectedTime }));
    } catch (error) {
      if (error instanceof BookingError && [400, 409].includes(error.status)) {
        store.remove(attemptKey);
        setBusy(false);
        availability.hidden = false;
        if (error.code === 'slot_changed') await refreshTimes();
        else form.hidden = false;
        message.textContent = errors[error.code] ?? errors.invalid_details;
      } else {
        showResult({ status: 'pending' });
      }
    }
  });

  return { clear, open, resume };
}
