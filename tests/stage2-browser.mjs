// Run after building both targets, with Playwright and a dedicated local QA cluster.
// Never load .env or connect to an external service in this test.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import express from 'express';

assert.match(
  process.env.DATABASE_URL ?? '',
  /^postgresql:\/\/postgres@127\.0\.0\.1:(55439|55448)\/stage2_ui\d*$/,
);
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.JWT_SECRET = randomBytes(32).toString('hex');
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const { router } = await import('../dist-server/server/routes.js');
const { errors } = await import('../dist-server/server/middleware/errors.js');
const { prisma: db } = await import('../dist-server/server/db.js');
const { signToken } = await import('../dist-server/server/middleware/auth.js');
// Scope assertions to this run so a populated QA database can be reused without resets.
const populated = (await db.user.count()) > 0;
const dir =
  populated || process.env.STATION_QA ? 'dist-server/stage2-screenshots' : 'docs/stage2-screenshots';
mkdirSync(dir, { recursive: true });
const app = express()
  .use(express.json())
  .use('/api', router)
  .use(errors)
  .use(express.static('dist'))
  .get('/{*path}', (_, res) => res.sendFile(path.resolve('dist/index.html')));
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let page;
try {
  async function user(role, name, shop, location) {
    return db.user.create({
      data: {
        name,
        role,
        email: randomUUID() + '@example.invalid',
        passwordHash: 'disabled',
        loginId: role.slice(0, 3) + '-' + randomBytes(4).toString('hex').toUpperCase(),
        ...(role === 'FARMER'
          ? { farmer: { create: { farmName: shop, location } } }
          : role === 'RETAILER'
            ? { retailer: { create: { businessName: shop, location } } }
            : {}),
      },
    });
  }
  const admin = await user('ADMIN', 'Anita Das');
  const farmer = await user('FARMER', 'Rohan Bose', 'Meadow Poultry', 'Nadia');
  const shop = await user('RETAILER', 'Mira Sen', 'Lake Market Poultry', 'Kolkata');
  const other = await user('RETAILER', 'Arun Roy', 'Park Street Foods', 'Kolkata');
  await user('RETAILER', 'Nila Dey', 'Riverside Market', 'Howrah');
  const uid = () => '00' + randomBytes(6).toString('hex').toUpperCase();
  const card = uid(),
    legacy = uid(),
    replacement = uid();
  await db.chickenBatch.create({
    data: {
      batchCode: randomUUID(),
      origin: 'Nadia',
      farmerId: farmer.id,
      quantity: 5,
      totalWeightKg: 10,
      crates: {
        create: {
          quantity: 5,
          weightKg: 10,
          crateCode: randomUUID(),
          nfcTag: { create: { uid: legacy, status: 'ASSIGNED' } },
        },
      },
    },
  });
  let scans = 0;
  const posts = [];
  const errorsSeen = [];
  async function open(user, route) {
    if (page) await page.context().close();
    const context = await browser.newContext({
      viewport: { width: 1366, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    await context.addCookies([{ name: 'smarttrace_session', url: base, value: signToken(user) }]);
    await context.route('**/*', (r) =>
      r
        .request()
        .url()
        .startsWith(base + '/')
        ? r.continue()
        : r.abort(),
    );
    page = await context.newPage();
    page.setDefaultTimeout(5500);
    page.on('pageerror', (e) => errorsSeen.push(e.message));
    page.on('request', (r) => {
      if (r.url().endsWith('/resolve-nfc')) scans++;
      if (r.url().endsWith('/batches') && r.method() === 'POST') posts.push(r);
    });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'serial', {
        value: {
          requestPort: async () => {
            const port = new EventTarget();
            port.open = async () => {};
            port.close = async () => {};
            port.readable = new ReadableStream({
              start(controller) {
                window.weigh = (kg) =>
                  controller.enqueue(new TextEncoder().encode('WEIGHT_KG: ' + kg + '\n'));
                port.writable = new WritableStream({
                  write(bytes) {
                    if (new TextDecoder().decode(bytes) === 'T')
                      controller.enqueue(new TextEncoder().encode('TARE_OK\n'));
                  },
                });
                window.scanCard = (id) =>
                  controller.enqueue(new TextEncoder().encode('RFID UID: ' + id + '\r\n'));
                window.disconnect = () => port.dispatchEvent(new Event('disconnect'));
              },
            });
            return port;
          },
        },
      });
    });
    await page.goto(base + route);
  }
  const text = (s) => page.getByText(s, { exact: true }).first();
  const button = (s) => page.getByRole('button', { name: s, exact: true }).first();
  const scan = (id) => page.evaluate((x) => window.scanCard(x), id);
  async function connect() {
    await page.getByRole('button', { name: /^Connect (RFID Reader|Registration Station)$/ }).click();
    await text('Reader connected. Scan a tag.').waitFor();
  }
  async function shot(name, width = 1366) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.waitForTimeout(250);
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('dialog')].every((d) => d.scrollWidth <= d.clientWidth + 1),
      ),
      name + ' overflow',
    );
    await page.screenshot({ path: dir + '/' + name + '.png' });
    console.log('Verified', name);
  }
  await open(admin, '/retailer-nfc');
  const row = page.locator('article').filter({ hasText: shop.loginId });
  const search = page.getByLabel('Search retailers');
  await search.fill(shop.loginId);
  await row.getByText('Register Card').click();
  await connect();
  await scan('bad');
  await text('Invalid card data. Scan again.').waitFor();
  await scan(legacy);
  await text('Already registered as a legacy crate tag.').waitFor();
  assert.ok(await button('Confirm registration').isDisabled());
  await scan(card);
  await text('Available for registration').waitFor();
  await shot('registration');
  await button('Confirm registration').click();
  await row.getByText(card).waitFor();
  await row.locator('summary').click();
  await button('Copy').click();
  await text('Copied').waitFor();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(url.startsWith(base + '/trace/retailer/'));
  if (!populated) await search.fill('');
  await shot('admin');
  await shot('admin-mobile', 390);
  await page.getByLabel('Search retailers').fill(other.loginId);
  assert.equal(await row.count(), 0);
  await page.locator('article').getByText('Register Card').click();
  await connect();
  await scan(card);
  await text('Already registered to a retailer, including inactive cards.').waitFor();
  await button('Cancel').click();
  await search.fill(shop.loginId);
  await row.getByText('Deactivate', { exact: true }).click();
  await button('Deactivate card').click();
  await row.getByText('Deactivated', { exact: true }).waitFor();
  if (!(await row.getByText('Activate', { exact: true }).isVisible())) await row.locator('summary').click();
  await row.getByText('Activate', { exact: true }).click();
  await button('Activate card').click();
  await row.getByText('Replace', { exact: true }).click();
  await connect();
  await scan(replacement);
  await button('Replace card').click();
  await row.getByText(replacement).first().waitFor();
  await open(farmer, '/batches');
  await button('Register batch').click();
  await page.locator('dialog select').selectOption(other.id);
  await page.locator('.ret-details').getByText(other.loginId).waitFor();
  await button('Scan Retailer NFC Card').click();
  await connect();
  await scan(card);
  await text('Unknown or inactive retailer card. Scan again or select digitally.').waitFor();
  await scan(replacement);
  await scan(replacement);
  await text('Retailer identified').waitFor();
  assert.equal(scans, 2);
  await page.evaluate(() => window.disconnect());
  await text('Reader connection lost. Check the USB cable and reconnect.').waitFor();
  assert.ok(await button('Create batch').isDisabled());
  await connect();
  await scan(replacement);
  await text('Retailer identified').waitFor();
  await page.getByLabel('Chicken origin').fill('Nadia');
  await page.getByLabel('Delivery destination').fill('Lake Market, Kolkata');
  await page.getByLabel(/Farmer purchase/).fill('145');
  await button('Add Another Crate').click();
  await button('Add Another Crate').click();
  await button('Remove Crate 2').click();
  await page.getByLabel(/Platform \+/).fill('1');
  await button('Tare / Zero').click();
  await page.getByText(/Tare confirmed/).waitFor();
  for (const n of [1, 2]) {
    for (let i = 0; i < 3; i++) {
      await page.evaluate((value) => window.weigh(value), n);
      await page.waitForTimeout(850);
    }
    await button('Capture Weight for Crate ' + n).click();
  }
  assert.equal(await page.getByLabel('Crate 1 weight').inputValue(), '1.000');
  assert.equal(await page.getByLabel('Crate 2 weight').inputValue(), '2.000');
  for (const [n, q, w] of [
    [1, 15, 31.125],
    [2, 22, 44.2],
  ]) {
    await page.getByLabel('Crate ' + n + ' quantity').fill(String(q));
    await page.getByLabel('Crate ' + n + ' weight').fill(String(w));
  }
  await text('2 crates · 37 birds · 75.325 kg').waitFor();
  await shot('farmer');
  await shot('farmer-mobile', 390);
  await button('Create batch').scrollIntoViewIfNeeded();
  await shot('farmer-mobile-totals', 390);
  await page.route(
    '**/api/batches',
    async (r) => (r.request().method() === 'POST' ? r.abort() : r.fallback()),
    { times: 1 },
  );
  await button('Create batch').click();
  await page.locator('dialog [role=alert]').waitFor();
  await button('Create batch').click();
  await page.waitForURL('**/shipments');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].headers()['idempotency-key'], posts[1].headers()['idempotency-key']);
  assert.ok(posts[0].headers()['idempotency-key']);
  assert.equal(posts[0].postDataJSON().retailerLoginId, shop.loginId);
  assert.equal(await db.shipment.count({ where: { farmerId: farmer.id } }), 2);
  assert.equal(await db.nFCTag.count({ where: { uid: { in: [card, replacement, legacy] } } }), 3);
  for (let i = 0; i < 2; i++) {
    const response = page.waitForResponse((r) => r.url().endsWith('/dispatch'));
    await button('Dispatch crate').click();
    assert.ok((await response).ok());
  }
  await open(other, '/incoming');
  await page.getByText(/No incoming deliveries/).waitFor();
  assert.equal(await page.locator('.incoming').count(), 0);
  await open(shop, '/incoming');
  await page.locator('.incoming').nth(1).waitFor();
  await shot('incoming', 390);
  await page.getByText('Shipment details').first().click();
  await button('Confirm physical receipt').click();
  await text('Delivered').waitFor();
  assert.equal(await db.stock.count({ where: { retailerId: shop.id } }), 1);
  assert.equal(await db.shipment.count({ where: { status: 'IN_TRANSIT', retailerId: shop.id } }), 1);
  await page.goto(base + '/inventory');
  await page.locator('input[aria-label^="Stock"]').fill('7');
  await page.locator('input[aria-label^="Selling price"]').fill('199');
  await page.locator('input[aria-label^="Selling price"]').blur();
  await page.locator('.toast').filter({ hasText: 'Selling price saved' }).waitFor();
  assert.equal((await db.stock.findFirstOrThrow({ where: { retailerId: shop.id } })).quantity, 7);
  const stock = await db.stock.findFirstOrThrow({ where: { retailerId: shop.id }, include: { crate: true } });
  await page
    .getByText(stock.crate.quantity + ' birds', { exact: false })
    .first()
    .waitFor();
  await shot('inventory');
  await page.goto(base + '/analytics');
  await text(stock.crate.crateCode).waitFor();
  await page.getByText(/199/).first().waitFor();
  await page.goto(base);
  await page.getByText('UID ' + replacement).waitFor();
  assert.equal(await page.getByLabel('Public traceability URL').inputValue(), url);
  await shot('retailer');
  await shot('retailer-mobile', 390);
  await open(farmer, '/batches');
  await button('Register batch').click();
  await page.locator('dialog select').selectOption(other.id);
  await page.getByLabel('Chicken origin').fill('Nadia');
  await page.getByLabel('Delivery destination').fill('Park Street');
  await page.getByLabel('Crate 1 quantity').fill('6');
  await page.getByLabel('Crate 1 weight').fill('12.5');
  await button('Create batch').click();
  await page.waitForURL('**/shipments');
  assert.equal(await db.shipment.count({ where: { retailerId: other.id } }), 1);
  assert.notEqual(posts.at(-1).headers()['idempotency-key'], posts[0].headers()['idempotency-key']);
  await open(shop, '/');
  await button('Show QR code').click();
  await page.locator('.retailer-qr svg').waitFor();
  await page.context().clearCookies();
  const { checkPortal } = await import('./customer-portal.mjs');
  await checkPortal({ db, page, base, url, shop, farmer, stock, replacement, connect, scan, uid });
  assert.deepEqual(errorsSeen, []);
  console.log('Stage 2 browser checks passed');
} catch (e) {
  if (page) {
    console.log((await page.locator('body').innerText()).slice(-600));
    await page.screenshot({ path: 'dist-server/stage2-error.png' });
  }
  throw e;
} finally {
  await browser.close();
  server.close();
  await db.$disconnect();
}
