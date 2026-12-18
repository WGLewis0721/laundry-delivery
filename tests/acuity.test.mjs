import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { acuityConfig } from '../js/acuity-config.js';
import { appointmentTypeFor, buildSchedulerUrl, isBookingPlan } from '../js/acuity.js';
import { qualifyZip, restoreBookingDraft } from '../js/booking-draft.js';
import { createScheduler, initBooking } from '../js/booking.js';

const fixture = {
  ...acuityConfig,
  enabled: true,
  schedulerUrl: 'https://acuityscheduling.com/schedule.php?owner=100&calendarID=%32%30',
  schedulerOrigin: 'https://acuityscheduling.com',
  embedUrl: 'https://app.acuityscheduling.com/schedule.php?owner=100&ref=embedded_csp',
  embedOrigin: 'https://app.acuityscheduling.com',
  appointmentTypeIds: { small: 101, medium: '102', large: 103, subscription: 104 },
};
const disabledConfig = { ...acuityConfig, enabled: false };

for (const [plan, id] of Object.entries(fixture.appointmentTypeIds)) {
  test('maps ' + plan + ' to its own appointment type and retains scheduler parameters', () => {
    assert.equal(isBookingPlan(plan), true);
    assert.equal(appointmentTypeFor(plan, fixture), String(id));
    const url = new URL(buildSchedulerUrl(plan, fixture));
    assert.deepEqual([...url.searchParams], [
      ['owner', '100'], ['calendarID', '20'], ['appointmentType', String(id)],
    ]);
    const embed = new URL(buildSchedulerUrl(plan, fixture, { embedded: true }));
    assert.deepEqual([...embed.searchParams], [
      ['owner', '100'], ['ref', 'embedded_csp'], ['appointmentType', String(id)],
    ]);
  });
}

test('validates the independently configured native embed URL', () => {
  for (const embedUrl of [null, 'http://app.acuityscheduling.com/schedule.php?owner=100&ref=embedded_csp',
    'https://app.acuityscheduling.com/schedule.php?owner=100&ref=bad',
    'https://app.acuityscheduling.com/schedule.php?owner=100&ref=embedded_csp&ref=embedded_csp',
    'https://app.acuityscheduling.com/schedule.php?owner=100&ref=embedded_csp&field%3A20=test',
    'https://app.acuityscheduling.com/login.php?owner=100&ref=embedded_csp']) {
    assert.equal(buildSchedulerUrl('small', { ...fixture, embedUrl }, { embedded: true }), null);
  }
  assert.equal(buildSchedulerUrl('small', { ...fixture, embedOrigin: 'https://example.test' }, { embedded: true }), null);
  assert.equal(buildSchedulerUrl('small', disabledConfig, { embedded: true }), null);
});

test('verified account configuration resolves distinct public and embedded URLs', () => {
  const preview = { ...acuityConfig, enabled: true };
  for (const [plan, id] of Object.entries(preview.appointmentTypeIds)) {
    const direct = buildSchedulerUrl(plan, preview);
    const embed = buildSchedulerUrl(plan, preview, { embedded: true });
    if (id === null) {
      assert.equal(direct, null);
      assert.equal(embed, null);
    } else {
      assert.equal(new URL(direct).searchParams.get('appointmentType'), String(id));
      assert.equal(new URL(embed).searchParams.get('appointmentType'), String(id));
      assert.notEqual(new URL(direct).origin, new URL(embed).origin);
    }
  }
});

test('accepts only the configured Acuity origin and scheduler path', () => {
  const branded = {
    ...fixture, schedulerUrl: 'https://fixture.as.me/', schedulerOrigin: 'https://fixture.as.me',
  };
  assert.equal(buildSchedulerUrl('small', branded), 'https://fixture.as.me/?appointmentType=101');
  for (const [url, origin] of [
    ['not a URL', ''],
    ['http://fixture.as.me/', 'http://fixture.as.me'],
    ['https://fixture.as.me/', 'https://different.as.me'],
    ['https://fixture.as.me.evil.test/', 'https://fixture.as.me.evil.test'],
    ['https://fixture.as.me:8080/', 'https://fixture.as.me:8080'],
    ['https://test@fixture.as.me/', 'https://fixture.as.me'],
    ['https://fixture.as.me/#test', 'https://fixture.as.me'],
    ['https://fixture.as.me/login', 'https://fixture.as.me'],
    ['https://acuityscheduling.com/schedule.php', fixture.schedulerOrigin],
    ['https://acuityscheduling.com/login.php?owner=100', fixture.schedulerOrigin],
  ]) {
    assert.equal(buildSchedulerUrl('small', { ...fixture, schedulerUrl: url, schedulerOrigin: origin }), null, url);
  }
});

test('fails closed for disabled or incomplete config, inherited keys, duplicate and malformed IDs', () => {
  assert.equal(buildSchedulerUrl('small', disabledConfig), null);
  assert.equal(buildSchedulerUrl('small', { ...fixture, enabled: false }), null);
  assert.equal(buildSchedulerUrl('small', { ...fixture, timezone: 'UTC' }), null);
  for (const plan of ['extra', 'toString', 'constructor', '__proto__', '', null]) {
    assert.equal(appointmentTypeFor(plan, fixture), null);
    assert.equal(buildSchedulerUrl(plan, fixture), null);
  }
  for (const value of [null, undefined, '', '0', -1, 1.5, true, [], Number.MAX_SAFE_INTEGER + 1, '101&email=x']) {
    assert.equal(buildSchedulerUrl('small', { ...fixture, appointmentTypeIds: { small: value } }), null);
  }
  assert.equal(buildSchedulerUrl('small', { ...fixture, appointmentTypeIds: { small: 101, medium: '101' } }), null);
  const partial = { ...fixture, appointmentTypeIds: { ...fixture.appointmentTypeIds, subscription: null } };
  assert.ok(buildSchedulerUrl('small', partial));
  assert.equal(buildSchedulerUrl('subscription', partial), null);
});

test('rejects PII, unsupported parameters and ambiguous base queries', () => {
  for (const parameter of ['email=test%40example.test', 'zip=36106', 'field%3A123=address',
    'firstName=Test', 'coupon=TEST', 'appointmentType=1', 'owner=2', 'extra=yes']) {
    assert.equal(buildSchedulerUrl('small', { ...fixture, schedulerUrl: fixture.schedulerUrl + '&' + parameter }), null);
  }
});

test('qualifies only the existing served ZIP range', () => {
  for (const zip of ['36101', '36106', '36120', ' 36120 ']) assert.equal(qualifyZip(zip), 'served');
  for (const zip of ['36100', '36121', '01234', '99999']) assert.equal(qualifyZip(zip), 'unserved');
  for (const zip of [36106, '3610', '361060', '361-6', 'ABC12', null]) assert.equal(qualifyZip(zip), 'invalid');
});

test('restores eligible draft fields and handles both plan handoff parameters', () => {
  const previous = { zip: '36106', plan: 'small', step: 5, orderId: 'old', email: 'sample@example.test' };
  assert.deepEqual(restoreBookingDraft('', previous), { zip: '36106', plan: 'small' });
  assert.deepEqual(restoreBookingDraft('?bag=medium&plan=large&zip=36120', previous), { zip: '36120', plan: 'medium' });
  assert.deepEqual(restoreBookingDraft('?bag=bad&plan=subscription', previous), { zip: '36106', plan: 'subscription' });
  assert.deepEqual(restoreBookingDraft('?bag=bad&zip=bad', previous), { zip: '', plan: null });
  assert.deepEqual(restoreBookingDraft('?zip=99999', previous), { zip: '99999', plan: 'small' });
  assert.deepEqual(restoreBookingDraft('', { plan: 'retired' }, 'large'), { zip: '', plan: 'large' });
});

class Element extends EventTarget {
  dataset = {};
  attributes = new Map();
  classes = new Set();
  classList = { toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name) };
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name); }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'href') delete this.href; }
  closest() { return this.card; }
  focus() { this.focused = true; }
  remove() { this.removed = true; }
  append(child) { this.frame = child; }
  fire(name) { this.dispatchEvent(new Event(name, { cancelable: true })); }
}

function bookingFixture(search, config = fixture, previous = {}, narrow = false) {
  const ids = new Map();
  const get = id => {
    if (!ids.has(id)) ids.set(id, new Element());
    return ids.get(id);
  };
  get('acuity-link').parentElement = new Element();
  const buttons = Object.keys(fixture.appointmentTypeIds).map(plan => {
    const button = new Element();
    button.dataset.plan = plan;
    button.card = new Element();
    button.card.setAttribute('aria-label', plan);
    return button;
  });
  const panels = [1, 2, 3].map(step => get('step-' + step));
  const elements = {
    '.booking-step': panels,
    '.js-select-plan': buttons,
    '.progress-step': panels.map(() => new Element()),
    '.progress-connector': [new Element(), new Element()],
  };
  const values = new Map(Object.entries(previous));
  const doc = {
    getElementById: get,
    querySelectorAll: selector => elements[selector],
    createElement: () => new Element(),
    defaultView: { matchMedia: () => ({ matches: narrow }) },
  };
  initBooking(doc, search, {
    get: key => values.get(key),
    set: (key, value) => values.set(key, { ...value }),
    remove: key => values.delete(key),
  }, config);
  return {
    get, buttons, values,
    step: () => panels.findIndex(panel => panel.classes.has('is-active')) + 1,
  };
}

test('requires a served ZIP, restores the selected bag, and returns focus to the next section', () => {
  const ui = bookingFixture('?zip=99999&bag=large');
  const input = ui.get('booking-zip');
  const form = ui.get('zip-check-form');
  assert.equal(ui.step(), 1);
  ui.buttons[2].fire('click');
  assert.equal(ui.step(), 1);
  form.fire('submit');
  assert.match(ui.get('booking-zip-msg').textContent, /don’t serve/);
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  input.value = 'abc';
  form.fire('submit');
  assert.match(ui.get('booking-zip-msg').textContent, /valid 5-digit/);
  input.value = '36106';
  form.fire('submit');
  assert.equal(ui.step(), 2);
  assert.equal(input.getAttribute('aria-invalid'), undefined);
  assert.equal(ui.buttons[2].getAttribute('aria-pressed'), 'true');
  assert.equal(ui.get('step2-title').focused, true);
});

test('opens one native iframe and fallback, clears them on back, then changes plan', () => {
  const ui = bookingFixture('?zip=36106&bag=small');
  const frame = ui.get('acuity-frame');
  const link = ui.get('acuity-link');
  const message = ui.get('acuity-message');
  assert.equal(ui.step(), 2);
  ui.buttons[0].fire('click');
  const first = frame.frame;
  ui.buttons[0].fire('click');
  assert.equal(ui.step(), 3);
  assert.equal(frame.frame, first);
  assert.equal(link.href, buildSchedulerUrl('small', fixture));
  assert.equal(first.src, buildSchedulerUrl('small', fixture, { embedded: true }));
  assert.equal(link.parentElement.hidden, false);
  assert.equal(first.referrerPolicy, 'no-referrer');
  assert.equal(first.allow, 'payment');
  assert.match(message.textContent, /Loading/);
  first.fire('load');
  assert.equal(message.textContent, '');
  assert.equal(link.parentElement.hidden, false);

  ui.get('btn-back').fire('click');
  assert.equal(ui.step(), 2);
  assert.equal(first.removed, true);
  assert.equal(link.parentElement.hidden, true);
  assert.equal(link.href, undefined);
  ui.buttons[2].fire('click');
  assert.match(frame.frame.src, /appointmentType=103$/);
  frame.frame.fire('error');
  assert.match(message.textContent, /open Acuity/);
  assert.equal(link.parentElement.hidden, false);
  assert.deepEqual(ui.values.get('sc_booking'), { zip: '36106', plan: 'large' });
  assert.equal(ui.values.has('sc_booking_confirmed'), false);
  ui.get('btn-back').fire('click');
});

test('slow embed leaves the fallback reachable and ignores stale events', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const container = new Element();
  const link = new Element();
  link.parentElement = new Element();
  const message = new Element();
  const scheduler = createScheduler({ createElement: () => new Element() }, container, link, message);
  scheduler.show(buildSchedulerUrl('medium', fixture), buildSchedulerUrl('medium', fixture, { embedded: true }));
  const first = container.frame;
  t.mock.timers.tick(12000);
  assert.match(message.textContent, /open Acuity/);
  assert.equal(link.parentElement.hidden, false);
  scheduler.show(buildSchedulerUrl('large', fixture), buildSchedulerUrl('large', fixture, { embedded: true }));
  first.fire('load');
  assert.match(message.textContent, /Loading/);
  scheduler.clear();
  assert.equal(message.textContent, '');
});

test('continues to offer the direct link if the configured embed cannot be used', () => {
  const ui = bookingFixture('?zip=36106', { ...fixture, embedUrl: null });
  ui.buttons[0].fire('click');
  assert.equal(ui.get('acuity-frame').frame, undefined);
  assert.equal(ui.get('acuity-link').href, buildSchedulerUrl('small', fixture));
  assert.match(ui.get('acuity-message').textContent, /Open Acuity/);
});

test('narrow viewports open the native scheduler without creating an iframe', () => {
  const ui = bookingFixture('?zip=36106', fixture, {}, true);
  ui.buttons[1].fire('click');
  assert.equal(ui.get('acuity-frame').frame, undefined);
  assert.equal(ui.get('acuity-link').href, buildSchedulerUrl('medium', fixture));
  assert.match(ui.get('acuity-message').textContent, /Open Acuity/);
});

test('disabled scheduler and legacy confirmed draft cannot yield confirmation after reload', () => {
  const ui = bookingFixture('?order=SC-FORGED&confirmed=true', disabledConfig, {
    sc_booking: { zip: '36106', plan: 'small', step: 5, name: 'Test' },
    sc_booking_confirmed: { orderId: 'SC-OLD' },
  });
  assert.equal(ui.step(), 2);
  assert.deepEqual(ui.values.get('sc_booking'), { zip: '36106', plan: 'small' });
  assert.equal(ui.values.has('sc_booking_confirmed'), false);
  ui.buttons[0].fire('click');
  assert.match(ui.get('acuity-message').textContent, /currently unavailable/);
  assert.equal(ui.get('acuity-link').parentElement.hidden, true);
  assert.equal(ui.get('acuity-frame').frame, undefined);
  assert.equal(ui.values.has('sc_booking_confirmed'), false);
});

test('public pages retain relative paths and contain no simulated confirmation or checkout', () => {
  const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  const schedule = read('schedule.html');
  assert.match(schedule, /src="js\/booking\.js"/);
  assert.doesNotMatch(schedule, /id="(?:account-form|btn-next|field-email)"|confirm my|send my request/i);
  assert.doesNotMatch(read('js/booking.js'), /Math\.random|confirmation\.html/);
  for (const page of ['schedule.html', 'confirmation.html', 'status.html']) {
    const html = read(page);
    assert.doesNotMatch(html, /(?:href|src)="\/(?!\/)|SC-DEMO|order-id-display|status-order-id/);
    assert.doesNotMatch(html, /sessionStorage\.getItem|params\.get\('order'\)/);
  }
  const home = read('index.html');
  for (const bag of ['small', 'medium', 'large']) assert.ok(home.includes('schedule.html?bag=' + bag));
  assert.ok(home.includes('schedule.html?plan=subscription'));
});
