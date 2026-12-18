import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createAcuityClient, AcuityError } from '../server/acuity.mjs';
import { createAttemptStore } from '../server/attempts.mjs';
import { createBookingService } from '../server/booking.mjs';
import { createSquareSandbox } from '../server/square-sandbox.mjs';
import { centralDate, pickupPlans, qualifyZip, restoreBookingDraft } from '../js/booking-draft.js';
import { activateBookingPreview, previewOrigin, previewPath, previewPort } from '../js/booking-preview.js';
import { pickupEmbedUrl } from '../js/embedded-scheduler.js';

test('native embed uses verified checkout URLs for exactly the three bag sizes', () => {
  for (const [plan, id] of Object.entries({ small: 71507331, medium: 71534170, large: 71534185 })) {
    const url = new URL(pickupEmbedUrl(plan));
    assert.equal(url.origin, 'https://app.acuityscheduling.com');
    assert.deepEqual([...url.searchParams], [['owner', '34111632'], ['ref', 'embedded_csp'], ['appointmentType', String(id)]]);
  }
  for (const plan of ['subscription', 'constructor', 'small&email=x', null]) assert.equal(pickupEmbedUrl(plan), null);
});

const slot = '2026-12-19T14:00:00.000Z';
const nativeTime = '2026-12-19T08:00:00-0600';
const email = 'synthetic@example.test';
const testCheckout = {
  plan: 'small', time: slot, email, certificate: 'TEST_CERTIFICATE',
  publicSettings: { mode: 'coupon-test' },
};
const now = () => new Date('2026-12-18T16:00:00Z');
const raw = {
  plan: 'small', zip: '36106', time: slot, firstName: 'Sample', lastName: 'Pickup',
  email, phone: '334-555-0142', pickup: 'Example Street, Montgomery AL',
  dropoff: 'Example Street, Montgomery AL 36106', firstBag: 'Already have a bag',
};
const availability = { plan: 'small', zip: '36106', date: '2026-12-19' };

async function setup(t, { overrides = {}, checkout = testCheckout, square } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'soapbox-api-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const events = [];
  const acuity = {
    dates: async () => [{ date: '2026-12-19', notes: email }, { date: '2026-12-19' }, { date: '2026-12-31' }, { date: '2026-12-17' }],
    times: async () => [{ time: nativeTime, slotsAvailable: 1 }, { time: '2026-12-19T08:30:00-0600', slotsAvailable: 0 }],
    create: async (booking, time, options) => {
      events.push({ booking, time, options });
      return { id: 763, email };
    },
    get: async () => ({ id: 763, datetime: nativeTime, privateDetails: email }),
    matches: () => true,
    ...overrides,
  };
  const attempts = createAttemptStore(directory);
  return { directory, events, attempts, dispatch: createBookingService({ acuity, attempts, checkout, square, now }) };
}

test('qualifies ZIPs, strips private draft data, and supports pricing links', () => {
  for (const zip of ['36101', '36106', '36120']) assert.equal(qualifyZip(zip), 'served');
  assert.equal(qualifyZip('36121'), 'unserved');
  assert.equal(qualifyZip('361060'), 'invalid');
  assert.deepEqual(restoreBookingDraft('?bag=large&zip=36106', { email, orderId: 'old' }), { zip: '36106', plan: 'large' });
  assert.deepEqual(restoreBookingDraft('?bag=constructor&plan=subscription', null), { zip: '', plan: 'subscription' });
  assert.deepEqual(Object.values(pickupPlans).map(service => service.cents), [4500, 6000, 8000]);
  assert.equal(centralDate(new Date('2026-12-19T05:59:00Z')), '2026-12-18');
  assert.equal(centralDate(new Date('2026-07-01T05:05:00Z')), '2026-07-01');
});

test('only an explicit fragment on the live schedule enables loopback for that tab', () => {
  const values = new Map();
  const store = { get: k => values.get(k), set: (k, v) => values.set(k, v), remove: k => values.delete(k) };
  const location = { origin: previewOrigin, pathname: previewPath, search: '?zip=36106', hash: '' };
  const history = [];
  const browser = { location, history: { replaceState: (_, __, value) => history.push(value) } };
  assert.equal(activateBookingPreview(browser, store), null);
  const key = 'ab'.repeat(24);
  location.hash = '#local-booking=' + key;
  assert.deepEqual(activateBookingPreview(browser, store), {
    key, base: 'http://127.0.0.1:' + previewPort + '/laundry-delivery/api/booking/',
  });
  assert.deepEqual(history, [previewPath + '?zip=36106']);
  location.hash = '';
  assert.equal(activateBookingPreview(browser, store).key, key);
  location.origin = 'https://elsewhere.example';
  assert.equal(activateBookingPreview(browser, store), null);
  location.origin = previewOrigin;
  location.hash = '#stop-local-booking';
  assert.equal(activateBookingPreview(browser, store), null);
  assert.equal(values.size, 0);
});

test('uses official Acuity endpoints, server auth, known IDs and intake fields', async () => {
  const requests = [];
  const acuity = createAcuityClient({ userId: '123', apiKey: 'test-secret', fetcher: async (url, options) => {
    requests.push({ url, options });
    return Response.json({ id: 763 });
  } });
  await acuity.dates('small', '2026-12');
  await acuity.times('medium', '2026-12-19');
  await acuity.create({ ...raw, plan: 'large', quantity: '1' }, nativeTime, { notify: false, certificate: 'test' });
  await acuity.get(763);
  assert.deepEqual(requests.map(r => r.url.pathname), [
    '/api/v1/availability/dates', '/api/v1/availability/times', '/api/v1/appointments', '/api/v1/appointments/763',
  ]);
  assert.equal(requests[0].url.searchParams.get('appointmentTypeID'), '71507331');
  assert.equal(requests[1].url.searchParams.get('appointmentTypeID'), '71534170');
  assert.equal(requests[1].url.searchParams.get('timezone'), 'America/Chicago');
  assert.equal(requests[2].url.search, '?noEmail=true');
  assert.equal(requests[2].options.headers.Authorization, 'Basic ' + Buffer.from('123:test-secret').toString('base64'));
  const body = JSON.parse(requests[2].options.body);
  assert.equal(body.appointmentTypeID, 71534185);
  assert.equal(body.calendarID, 11149876);
  assert.ok(body.fields.some(field => field.id === 18000701 && field.value === '1'));
  assert.ok(body.fields.some(field => field.id === 18000681 && field.value === raw.pickup));
  assert.equal(acuity.matches({ calendarID: 11149876, appointmentTypeID: 71534185, datetime: nativeTime }, 'large', slot), true);
  assert.equal(acuity.matches({ calendarID: 11149876, appointmentTypeID: 71534185, datetime: nativeTime, canceled: true }, 'large', slot), false);
});

test('serves only valid Acuity dates and times, without upstream details or secrets', async t => {
  const { dispatch } = await setup(t);
  assert.deepEqual(await dispatch('dates', { ...availability, month: '2026-12' }), {
    status: 200, body: { dates: ['2026-12-19', '2026-12-31'], checkout: { mode: 'coupon-test' } },
  });
  assert.deepEqual(await dispatch('times', availability), { status: 200, body: { times: [slot] } });
  for (const [input, code] of [
    [{ ...availability, date: '2026-02-30' }, 'invalid_date'],
    [{ ...availability, zip: '99999' }, 'zip_unavailable'],
    [{ ...availability, plan: 'subscription' }, 'service_unavailable'],
    [{ ...availability, plan: 'constructor' }, 'service_unavailable'],
  ]) assert.equal((await dispatch('times', input)).body.error, code);
});

test('returns a verified receipt, re-reads status and never persists intake', async t => {
  let canceled = false;
  const { dispatch, events, directory } = await setup(t, {
    overrides: { get: async () => ({ id: 763, canceled, email }) },
  });
  const key = randomUUID();
  const first = await dispatch('book', { ...raw, key });
  assert.deepEqual(first.body, { status: 'confirmed', receipt: {
    appointmentId: 763, plan: 'small', time: slot, timezone: 'America/Chicago', payment: 'test_coupon',
  } });
  assert.equal(events.length, 1);
  assert.equal(events[0].time, nativeTime);
  assert.equal(events[0].booking.pickup, raw.pickup + ', 36106');
  assert.deepEqual(events[0].options, { certificate: testCheckout.certificate, notify: true });
  const stored = await readFile(join(directory, key), 'utf8');
  for (const privateValue of [email, raw.phone, raw.pickup, testCheckout.certificate]) assert.ok(!stored.includes(privateValue));
  assert.deepEqual((await dispatch('book', { ...raw, key })).body, first.body);
  assert.equal((await dispatch('status', { key: randomUUID() })).body.status, 'missing');
  canceled = true;
  assert.deepEqual((await dispatch('status', { key })).body, { status: 'canceled' });
});

test('never creates a booking in disabled mode, for conflicting ZIPs or after loss of the slot', async t => {
  const { dispatch, events } = await setup(t, { checkout: null });
  assert.equal((await dispatch('book', { ...raw, key: randomUUID() })).body.error, 'booking_disabled');
  assert.equal(events.length, 0);
  const controlled = await setup(t, { overrides: { times: async () => [] } });
  assert.equal((await controlled.dispatch('book', { ...raw, key: randomUUID(), pickup: 'Example, 99999' })).body.error, 'zip_unavailable');
  assert.equal((await controlled.dispatch('book', { ...raw, key: randomUUID() })).body.error, 'slot_changed');
  assert.equal(controlled.events.length, 0);
  assert.equal((await controlled.dispatch('status', { key: '../record' })).status, 400);
});

test('a fixed test slot cannot be submitted twice, even with concurrent new IDs', async t => {
  const { dispatch, events } = await setup(t);
  const submission = { ...raw, key: randomUUID() };
  const results = await Promise.all([
    dispatch('book', submission), dispatch('book', submission), dispatch('book', { ...raw, key: randomUUID() }),
  ]);
  assert.ok(results.some(r => r.body.status === 'confirmed'));
  assert.equal(events.length, 1);
});

test('a live-site preview checks the coupon and allows at most one choice of slot', async t => {
  const anotherTime = '2026-12-19T14:30:00.000Z';
  const checks = [];
  const { dispatch, events } = await setup(t, {
    checkout: { ...testCheckout, time: null, couponGuard: 'coupon-fixture' },
    overrides: {
      times: async () => [{ time: nativeTime }, { time: anotherTime }],
      checkCertificate: async (plan, code, to) => checks.push({ plan, code, to }),
    },
  });
  assert.equal((await dispatch('book', { ...raw, key: randomUUID(), time: anotherTime })).body.status, 'confirmed');
  assert.equal((await dispatch('book', { ...raw, key: randomUUID() })).body.status, 'rejected');
  assert.equal(events.length, 1);
  assert.strictEqual(checks[0].code, testCheckout.certificate);

  const invalid = await setup(t, {
    checkout: { ...testCheckout, couponGuard: 'coupon-fixture' },
    overrides: { checkCertificate: async () => { throw new AcuityError(400); } },
  });
  assert.equal((await invalid.dispatch('book', { ...raw, key: randomUUID() })).body.error, 'coupon_unavailable');
  assert.equal(invalid.events.length, 0);
});

test('definite Acuity rejection and uncertain responses never confirm or retry automatically', async t => {
  for (const failure of [new AcuityError(400), new Error('provider interrupted')]) {
    let calls = 0;
    const { dispatch } = await setup(t, { overrides: { create: async () => { calls++; throw failure; } } });
    const data = { ...raw, key: randomUUID() };
    const expected = failure instanceof AcuityError ? 'rejected' : 'review';
    assert.equal((await dispatch('book', data)).body.status, expected);
    assert.equal((await dispatch('book', data)).body.status, expected);
    assert.equal(calls, 1);
  }
  const verify = await setup(t, { overrides: { matches: () => false } });
  assert.equal((await verify.dispatch('book', { ...raw, key: randomUUID() })).body.status, 'review');
});

test('Square Sandbox authorizes the server price, verifies Acuity, then captures', async t => {
  const stages = [];
  const square = {
    authorize: async (key, token, cents) => { stages.push('authorize'); assert.equal(cents, 4500); assert.equal(token, 'card-token'); return 'sandbox-123'; },
    capture: async () => stages.push('capture'),
    void: async () => stages.push('void'),
  };
  const verified = await setup(t, { square, overrides: {
    create: async (_booking, _time, options) => { stages.push('create'); assert.equal(options.notify, false); return { id: 763 }; },
    get: async () => { stages.push('verify'); return { id: 763 }; },
  } });
  const body = { ...raw, key: randomUUID(), paymentToken: 'card-token', amount: 1 };
  assert.equal((await verified.dispatch('book', body)).body.receipt.payment, 'sandbox');
  assert.deepEqual(stages, ['authorize', 'create', 'verify', 'capture']);
  stages.length = 0;
  const rejected = await setup(t, { square, overrides: { create: async () => { throw new AcuityError(400); } } });
  assert.equal((await rejected.dispatch('book', { ...body, key: randomUUID() })).body.status, 'rejected');
  assert.deepEqual(stages, ['authorize', 'void']);
});

test('Square adapter stays in Sandbox and verifies authorization and capture amounts', async () => {
  const operations = [];
  const square = createSquareSandbox({ accessToken: 'sandbox-secret', locationId: 'test-location', fetcher: async (url, options) => {
    operations.push({ url, body: JSON.parse(options.body) });
    const status = url.endsWith('/complete') ? 'COMPLETED' : url.endsWith('/cancel') ? 'CANCELED' : 'APPROVED';
    return Response.json({ payment: { id: 'fake-id', amount_money: { amount: 4500, currency: 'USD' }, status } });
  } });
  const key = randomUUID();
  const id = await square.authorize(key, 'nonce', 4500);
  await square.capture(id, 4500);
  await square.void(id);
  assert.equal(operations[0].body.idempotency_key, key);
  assert.equal(operations[0].body.autocomplete, false);
  assert.equal(operations[0].body.delay_action, 'CANCEL');
  assert.ok(operations.every(operation => operation.url.startsWith('https://connect.squareupsandbox.com/')));
  await assert.rejects(square.capture(id, 1), /not verified/);
});
