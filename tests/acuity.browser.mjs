import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname } from 'node:path';
import { after, before, test } from 'node:test';
import { acuityConfig } from '../js/acuity-config.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.SOAPBOX_PLAYWRIGHT_LIBRARY || 'playwright');
const projectPath = '/laundry-delivery/';
const fixtureOrigin = 'https://fixture.as.me';
const mediaTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
const fakeSchedulerConfig = {
  enabled: true,
  schedulerOrigin: fixtureOrigin,
  schedulerUrl: fixtureOrigin + '/',
  embedUrl: 'https://app.acuityscheduling.com/schedule.php?owner=100&ref=embedded_csp',
  embedOrigin: 'https://app.acuityscheduling.com',
  appointmentTypeIds: { small: 10, medium: 20, large: 30, subscription: 40 },
  timezone: 'America/Chicago',
};
let server, browser, site;

before(async () => {
  server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const relativePath = pathname.slice(projectPath.length);
    if (!pathname.startsWith(projectPath) || !/^(?:[\w.-]+\/)*[\w.-]+$/.test(relativePath) ||
        relativePath.split('/').some(part => part === '..' || part === '.')) {
      response.writeHead(404).end();
      return;
    }
    try {
      const contents = await readFile(new URL('../' + relativePath, import.meta.url));
      response.writeHead(200, { 'Content-Type': mediaTypes[extname(relativePath)] ?? 'application/octet-stream' })
        .end(contents);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  site = 'http://127.0.0.1:' + server.address().port + projectPath;
  browser = await chromium.launch({ channel: process.env.SOAPBOX_BROWSER_CHANNEL || undefined });
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openPage(t, width, override = { ...acuityConfig, enabled: false }) {
  const context = await browser.newContext({ viewport: { width, height: 820 } });
  t.after(() => context.close());
  if (override) {
    await context.route('**/js/acuity-config.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: 'export const acuityConfig = ' + JSON.stringify(override),
    }));
  }
  const config = override ?? acuityConfig;
  if (config.enabled) {
    const respondWithFixture = route => route.fulfill({
      contentType: 'text/html',
      body: '<title>Scheduler fixture</title><h1>Scheduler fixture</h1><p>Appointment type ' +
        new URL(route.request().url()).searchParams.get('appointmentType') + '</p>',
    });
    await context.route(config.schedulerOrigin + '/**', respondWithFixture);
    await context.route(config.embedOrigin + '/schedule.php?**', respondWithFixture);
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    const url = message.location().url;
    // The repo has no favicon. Ignore only the browser's implicit root request.
    if (message.type() === 'error' && url !== new URL('/favicon.ico', site).href) {
      errors.push(message.text() + ' ' + url);
    }
  });
  t.after(() => assert.deepEqual(errors, []));
  return page;
}

for (const width of [360, 1440]) {
  test(width + 'px homepage ZIP through all four scheduler mappings and direct link', async t => {
    const page = await openPage(t, width, fakeSchedulerConfig);
    await page.goto(site + 'index.html');
    const form = page.locator('.js-zip-form').first();
    await form.locator('.zip-input').fill('36106');
    await form.getByRole('button', { name: /check/i }).click();
    await form.getByRole('link', { name: 'Book a pickup' }).click();
    assert.equal(new URL(page.url()).pathname, projectPath + 'schedule.html');
    await page.getByRole('heading', { name: 'Choose your bag' }).waitFor();

    for (const [name, price, id] of [
      ['Small Bag', '$45', 10], ['Medium Bag', '$60', 20], ['Large Bag', '$80', 30],
      ['the Subscription', '$55', 40],
    ]) {
      const button = page.getByRole('button', { name: 'Choose ' + name, exact: true });
      assert.equal(await button.locator('..').getByText(price, { exact: true }).isVisible(), true);
      await button.click();
      const iframe = page.locator('iframe[title="Acuity pickup scheduler"]');
      if (width > 768) {
        assert.equal(await iframe.count(), 1);
        await iframe.contentFrame().getByText('Appointment type ' + id).waitFor();
      } else {
        assert.equal(await iframe.count(), 0);
        await page.getByText('Open Acuity to view pickup times.').waitFor();
      }
      const link = page.getByRole('link', { name: 'Open Acuity in a new tab' });
      assert.equal(await link.getAttribute('href'), fixtureOrigin + '/?appointmentType=' + id);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (id === 10) {
        const popupPromise = page.waitForEvent('popup');
        await link.click();
        const popup = await popupPromise;
        await popup.getByText('Appointment type ' + id).waitFor();
        await popup.close();
      }
      await page.getByRole('button', { name: /back/i }).click();
      assert.equal(await iframe.count(), 0);
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
    }
    await page.reload();
    await page.getByRole('heading', { name: 'Choose your bag' }).waitFor();
    assert.equal(await page.locator('iframe').count(), 0);
  });
}

test('disabled preview handles unserved ZIP and forged confirmation on project paths', async t => {
  const page = await openPage(t, 390);
  await page.goto(site + 'schedule.html?zip=99999&bag=small');
  const input = page.getByRole('textbox', { name: 'ZIP code' });
  await page.getByRole('button', { name: 'Check availability' }).click();
  await page.getByText('We don’t serve that ZIP code yet.').waitFor();
  await input.fill('36106');
  await page.getByRole('button', { name: 'Check availability' }).click();
  await page.getByRole('button', { name: 'Choose Small Bag' }).click();
  await page.getByText('Online scheduling is currently unavailable for this option.').waitFor();
  assert.equal(await page.locator('iframe').count(), 0);

  for (const [path, text] of [
    ['confirmation.html', 'Pickup confirmation'], ['status.html', 'Order status'],
  ]) {
    await page.goto(site + path + '?order=SC-FORGED&confirmed=true');
    await page.getByRole('heading', { name: text, exact: true }).waitFor();
    assert.equal(await page.getByText('SC-FORGED').count(), 0);
  }
});

test('release configuration hands off only its verified appointment types', async t => {
  const page = await openPage(t, 1440, null);
  await page.goto(site + 'schedule.html?zip=36106');
  for (const [plan, label] of [['small', 'Small Bag'], ['medium', 'Medium Bag'], ['large', 'Large Bag']]) {
    await page.getByRole('button', { name: 'Choose ' + label, exact: true }).click();
    const iframe = page.locator('iframe[title="Acuity pickup scheduler"]');
    const id = String(acuityConfig.appointmentTypeIds[plan]);
    await iframe.contentFrame().getByText('Appointment type ' + id).waitFor();
    const source = new URL(await iframe.getAttribute('src'));
    const direct = new URL(await page.getByRole('link', { name: 'Open Acuity in a new tab' }).getAttribute('href'));
    assert.equal(source.origin, acuityConfig.embedOrigin);
    assert.equal(source.searchParams.get('ref'), 'embedded_csp');
    assert.equal(direct.origin, acuityConfig.schedulerOrigin);
    assert.deepEqual([...direct.searchParams], [['appointmentType', id]]);
    await page.getByRole('button', { name: /back/i }).click();
  }
  await page.getByRole('button', { name: 'Choose the Subscription', exact: true }).click();
  await page.getByText('Online scheduling is currently unavailable for this option.').waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
});
