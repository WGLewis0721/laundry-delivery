import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createBookingServer } from '../server/http.mjs';
import { createBookingService } from '../server/booking.mjs';
import { createAttemptStore } from '../server/attempts.mjs';
import { centralDate } from '../js/booking-draft.js';
import { previewHeader, previewOrigin } from '../js/booking-preview.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.SOAPBOX_PLAYWRIGHT_LIBRARY || 'playwright');
const nextDay = centralDate(new Date(Date.now() + 86400000));
const slot = nextDay + 'T14:00:00.000Z';
const email = 'sample@example.test';
let browser;

before(async () => {
  browser = await chromium.launch({ channel: process.env.SOAPBOX_BROWSER_CHANNEL || undefined });
});
after(async () => browser?.close());

async function fixture(t, { width = 1440, enabled = true, failure = false, square = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'soapbox-browser-test-'));
  const origins = [];
  let creates = 0;
  const payments = [];
  const acuity = {
    dates: async () => [{ date: nextDay }],
    times: async () => [{ time: slot, slotsAvailable: 1 }],
    create: async () => {
      creates++;
      if (failure) throw new Error('Upstream timeout');
      return { id: 124 };
    },
    get: async () => ({ id: 124 }),
    matches: () => true,
  };
  const dispatch = createBookingService({
    acuity, attempts: createAttemptStore(directory),
    checkout: enabled ? { email, plan: 'small', time: slot, certificate: 'test', publicSettings: square
      ? { mode: 'square-sandbox', appId: 'sandbox-fixture', locationId: 'fixture-location' }
      : { mode: 'coupon-test' } } : null,
    square: square ? {
      authorize: async (_key, token, cents) => { payments.push({ token, cents }); return 'fixture-id'; },
      capture: async () => payments.push('captured'),
      void: async () => payments.push('voided'),
    } : null,
  });
  const server = createBookingServer({ dispatch, origins });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  origins.push(origin);
  const site = origin + '/laundry-delivery/';
  const context = await browser.newContext({ viewport: { width, height: 870 } });
  t.after(async () => {
    await context.close();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const page = await context.newPage();
  const thrown = [];
  page.on('pageerror', error => thrown.push(error.message));
  t.after(() => assert.deepEqual(thrown, []));
  return { page, site, creates: () => creates, payments };
}

async function chooseTime(page) {
  const month = page.getByRole('textbox', { name: 'Pickup month' });
  if (nextDay.slice(0, 7) !== centralDate().slice(0, 7)) await month.fill(nextDay.slice(0, 7));
  const date = page.getByRole('combobox', { name: 'Pickup date' });
  await date.selectOption(nextDay);
  await page.getByRole('combobox', { name: 'Pickup time (Central)' }).selectOption(slot);
}

async function fillTestDetails(page) {
  for (const [label, value] of [
    ['First name', 'Sample'], ['Last name', 'Customer'], ['Email', email],
    ['Phone', '334-555-0142'], ['Pickup address', 'Example Way, Montgomery, AL'],
    ['Drop-off address', 'Example Way, Montgomery, AL 36106'], ['First bag drop-off address', 'Already have a bag'],
  ]) await page.getByRole('textbox', { name: label, exact: true }).fill(value);
}

for (const width of [360, 1440]) {
  test(width + 'px on-site ZIP, bag, availability, intake and verified receipt', async t => {
    const { page, site, creates } = await fixture(t, { width });
    await page.goto(site + 'index.html');
    const zipCheck = page.getByRole('search').first();
    await zipCheck.getByRole('textbox', { name: 'ZIP code' }).fill('36106');
    await zipCheck.getByRole('button', { name: 'Check ZIP' }).click();
    await zipCheck.getByRole('link', { name: 'Book a pickup' }).click();
    await page.getByRole('button', { name: 'Choose Small Bag' }).click();
    await chooseTime(page);
    await fillTestDetails(page);
    await page.getByRole('button', { name: 'Confirm pickup' }).click();
    const card = page.getByRole('article', { name: 'Pickup confirmed.' });
    await card.getByText('Test appointment · $0.00 due').waitFor();
    assert.equal(await card.getByRole('img', { name: 'Small Caddie Bag Pickup' }).count(), 1);
    assert.equal(await page.locator('iframe').count(), 0);
    assert.equal(await page.getByRole('link', { name: /Open Acuity/ }).count(), 0);
    assert.equal(new URL(page.url()).pathname, '/laundry-delivery/schedule.html');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(creates(), 1);
    await page.reload();
    await page.getByRole('heading', { name: 'Choose your bag' }).waitFor();
    assert.equal(await card.isVisible(), false);
  });
}

test('read-only checkout fails closed and subscription links to the weekly plan', async t => {
  const { page, site, creates } = await fixture(t, { enabled: false });
  await page.goto(site + 'schedule.html?zip=36106&confirmed=true&order=12345');
  await page.getByRole('button', { name: 'Choose Medium Bag' }).click();
  await chooseTime(page);
  await page.getByText('Online checkout is not available yet.').waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Email' }).count(), 0);
  await page.getByRole('button', { name: /Back/ }).click();
  await page.getByRole('link', { name: 'View Weekly Plan' }).click();
  await page.getByRole('heading', { name: 'Take laundry off your weekly list.' }).waitFor();
  await page.getByText('Online subscription checkout is coming soon.').waitFor();
  assert.equal(await page.getByRole('article', { name: 'Pickup confirmed.' }).count(), 0);
  assert.equal(creates(), 0);
});

test('weekly plan shares ZIP eligibility and links to an inquiry without starting checkout', async t => {
  const { page, site, creates } = await fixture(t, { width: 360 });
  await page.goto(site + 'index.html');
  await page.locator('#subscriptions').getByRole('link', { name: 'View Weekly Plan' }).click();
  await page.getByRole('link', { name: 'Check availability', exact: true }).click();
  const zip = page.getByRole('textbox', { name: 'Pickup ZIP code' });
  const check = page.getByRole('button', { name: 'Check ZIP' });
  const inquiry = page.getByRole('link', { name: 'Ask about the weekly plan' });
  const result = page.getByRole('status');

  await zip.fill('12');
  await check.click();
  assert.equal(await result.textContent(), 'Enter a valid 5-digit ZIP code.');
  await zip.fill('36121');
  await check.click();
  assert.equal(await result.textContent(), 'We don’t serve that ZIP code yet.');
  assert.doesNotMatch(await inquiry.getAttribute('href'), /body=/);
  await zip.fill('36106');
  await check.click();
  assert.match(await result.textContent(), /Your ZIP is in our service area/);
  assert.match(decodeURIComponent(await inquiry.getAttribute('href')), /mailto:soapboxcaddie@gmail\.com.*ZIP 36106/);
  await page.reload();
  assert.equal(await zip.inputValue(), '36106');
  await page.getByText('Can I pause, skip, or cancel?', { exact: true }).click();
  assert.equal(await page.getByRole('link', { name: 'Email us', exact: true }).isVisible(), true);
  await page.getByRole('link', { name: 'Book a one-time pickup' }).click();
  await page.getByRole('heading', { name: 'Choose your bag' }).waitFor();
  assert.equal(creates(), 0);
});

test('an uncertain Acuity response can be checked after reload without a second submission', async t => {
  const { page, site, creates } = await fixture(t, { failure: true });
  await page.goto(site + 'schedule.html?zip=36106');
  await page.getByRole('button', { name: 'Choose Small Bag' }).click();
  await chooseTime(page);
  await fillTestDetails(page);
  await page.getByRole('button', { name: 'Confirm pickup' }).click();
  await page.getByRole('button', { name: 'Check booking status' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Check booking status' }).click();
  await page.getByText('We haven’t verified this booking. Check its status before trying again.').waitFor();
  assert.equal(await page.getByRole('article', { name: 'Pickup confirmed.' }).count(), 0);
  assert.equal(creates(), 1);
});

test('bridge allows only the site origin and refuses direct secret and server paths', async t => {
  const { site } = await fixture(t);
  const origin = new URL(site).origin;
  const action = site + 'api/booking/dates';
  const data = JSON.stringify({ plan: 'small', zip: '36106', month: nextDay.slice(0, 7) });
  const denied = await fetch(action, {
    method: 'POST', body: data, headers: { Origin: 'https://other.example', 'Content-Type': 'application/json' },
  });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.has('access-control-allow-origin'), false);
  const allowed = await fetch(action, {
    method: 'POST', body: data, headers: { Origin: origin, 'Content-Type': 'application/json' },
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('cache-control'), 'no-store');
  for (const path of ['.env', 'server/acuity.mjs', 'assets/.env']) assert.equal((await fetch(site + path)).status, 404);
});

test('inline Square Sandbox tokenization stays on-site without exposing a card number', async t => {
  const { page, site, payments } = await fixture(t, { square: true });
  await page.route('https://sandbox.web.squarecdn.com/v1/square.js', route => route.fulfill({
    contentType: 'text/javascript',
    body: 'window.Square = { payments: () => ({ card: async () => ({ ' +
      'attach: async node => { node.textContent = "Square Sandbox card fixture"; }, destroy: async () => {}, ' +
      'tokenize: async details => { if (details.amount !== "45.00" || details.billingContact.countryCode !== "US") ' +
      'throw new Error("Wrong tokenization details"); return { status: "OK", token: "fixture-token" }; } }) }) };',
  }));
  await page.goto(site + 'schedule.html?zip=36106');
  await page.getByRole('button', { name: 'Choose Small Bag' }).click();
  await chooseTime(page);
  await page.getByText('Square Sandbox card fixture').waitFor();
  await fillTestDetails(page);
  await page.getByRole('button', { name: 'Confirm pickup' }).click();
  await page.getByText('Square Sandbox payment verified. No real charge.').waitFor();
  assert.deepEqual(payments, [{ token: 'fixture-token', cents: 4500 }, 'captured']);
  assert.equal(new URL(page.url()).pathname, '/laundry-delivery/schedule.html');
});

test('live-site loopback CORS allows only the configured origin and requires the per-run key', async t => {
  const key = '12'.repeat(24);
  const server = createBookingServer({ previewKey: key, origins: [previewOrigin], dispatch: async () => ({ status: 200, body: { ready: true } }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/laundry-delivery/api/booking/status';
  const preflight = await fetch(url, { method: 'OPTIONS', headers: {
    Origin: previewOrigin, 'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type, ' + previewHeader.toLowerCase(),
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), previewOrigin);
  assert.equal(preflight.headers.get('access-control-allow-headers'), 'Content-Type, ' + previewHeader);

  for (const [origin, provided, status] of [
    ['https://elsewhere.example', key, 403], [previewOrigin, '', 403],
    [previewOrigin, 'ab'.repeat(24), 403], [previewOrigin, key, 200],
  ]) {
    const result = await fetch(url, { method: 'POST', body: '{}', headers: {
      Origin: origin, 'Content-Type': 'application/json', [previewHeader]: provided,
    } });
    assert.equal(result.status, status);
    assert.doesNotMatch(await result.text(), new RegExp(key));
  }
});
