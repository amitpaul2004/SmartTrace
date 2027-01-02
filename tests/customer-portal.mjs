import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

// Uses only the loopback QA fixtures and simulated serial port from stage2-browser.
export async function checkPortal({
  db,
  page,
  base,
  url,
  shop,
  farmer,
  stock,
  replacement,
  connect,
  scan,
  uid,
}) {
  assert.match(process.env.DATABASE_URL, /^postgresql:\/\/postgres@127\.0\.0\.1:(55439|55448)\/stage2_ui\d*$/);
  const dir = process.env.PORTAL_SCREENSHOTS || 'dist-server/stage3-screenshots';
  mkdirSync(dir, { recursive: true });
  const legacy = uid();
  const at = (m) => new Date(Date.UTC(2026, 10, 23, 3, m));
  const batch = await db.chickenBatch.create({
    data: {
      batchCode: 'BAT-' + uid(),
      createdAt: at(-60),
      origin: 'Nadia',
      farmerId: farmer.id,
      quantity: 32,
      totalWeightKg: 65,
    },
  });
  const code = 'CRT-' + uid();
  for (const [i, crateCode] of [code, 'CRT-' + uid()].entries()) {
    const crate = await db.crate.create({
      data: {
        batchId: batch.id,
        crateCode,
        createdAt: at(-55),
        quantity: 16,
        weightKg: 32.5,
        ...(!i ? { nfcTag: { create: { uid: legacy, status: 'ASSIGNED' } } } : {}),
      },
    });
    const crateId = crate.id,
      retailerId = shop.id,
      batchId = batch.id;
    await db.shipment.create({
      data: {
        crateId,
        retailerId,
        batchId,
        shipmentCode: 'SHP-' + uid(),
        farmerId: farmer.id,
        destination: 'Kolkata',
        status: 'DELIVERED',
        dispatchedAt: at(0),
        receivedAt: at(110 + i),
      },
    });
    await db.stock.create({ data: { crateId, retailerId, quantity: 12 + i } });
    if (i) continue;
    const deviceId = 'QA-only';
    await db.sensorReading.createMany({
      data: [22, 23, 22.5, 24, 23, 22, 21, 22].map((temperature, j) => ({
        crateId,
        deviceId,
        temperature,
        humidity: [61, 60, 62, 64, 65, 61, 63, 62][j],
        recordedAt: at(j * 15),
      })),
    });
    await db.gPSLocation.createMany({
      data: [23.1234567, 22.9876543, 22.6102034].map((latitude, j) => ({
        crateId,
        deviceId,
        latitude,
        longitude: 88.4567891,
        manual: j === 1,
        recordedAt: at(50 * j),
      })),
    });
    await db.priceHistory.createMany({
      data: [195, 200, 198, 205].map((amount, j) => ({
        crateId,
        batchId,
        actorId: retailerId,
        amount,
        stage: 'CUSTOMER_SELLING',
        createdAt: at(120 + j * 60),
      })),
    });
  }
  async function shot(name, width = 1366) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.waitForTimeout(400);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + ' overflow',
    );
    await page.screenshot({ path: dir + '/' + name + '.png', fullPage: true });
    console.log('Verified', name);
  }
  const privateRequests = [];
  page.on('request', (r) => {
    if (r.url().startsWith(base + '/api/') && !r.url().startsWith(base + '/api/public/'))
      privateRequests.push(r.url());
  });
  await page.goto(base + '/trace-search');
  await page.locator('#customer-uid').waitFor();
  await shot('lookup');
  await connect();
  await scan(replacement);
  await page.waitForURL(url);
  const cards = page.locator('.cp-card');
  await cards.nth(2).waitFor();
  assert.deepEqual(await page.locator('.cp-stats b').allTextContents(), ['2', '3', '32']);
  await shot('catalogue');
  await shot('mobile', 390);
  assert.ok(await page.locator('.cp-filters label span').evaluate(el=>el.offsetHeight<25));
  const search = page.getByLabel('Search stock');
  await search.fill(batch.batchCode.toLowerCase());
  assert.equal(await cards.count(), 2);
  await page.getByLabel('Farm', { exact: true }).selectOption('Meadow Poultry');
  await page.getByLabel('Delivery date').fill('2026-11-22');
  await page.getByText(/No crates match/).waitFor();
  await page.getByLabel('Delivery date').fill('2026-11-23');
  assert.equal(await cards.count(), 2);
  await search.fill(code);
  assert.equal(await cards.count(), 1);
  await cards.locator('a').click();
  await page.waitForURL(url + '/crate/' + code);
  await page.getByText('Manual', { exact: true }).waitFor();
  assert.equal(await page.getByText('Automatic', { exact: true }).count(), 2);
  assert.equal((await page.locator('.recharts-surface').count()) >= 3, true);
  assert.ok(await page.locator('a[href*="23.1234567,88.4567891"]').count());
  await page.getByText('Recorded history (4)').waitFor();
  await shot('mobile-detail', 390);
  await shot('crate');
  await page.goto(url + '/crate/' + stock.crate.crateCode);
  await page.getByText(/No GPS locations/).waitFor();
  await page.getByText(/No temperature/).waitFor();
  await page.getByText(/No humidity/).waitFor();
  await shot('missing');
  await page.goto(base + '/trace-search');
  await page.locator('#customer-uid').fill(legacy);
  await page.getByRole('button', { name: 'Look up' }).click();
  await page.getByRole('heading', { name: code }).waitFor();
  assert.equal(page.url(), base + '/trace/' + legacy);
  await page.goto(base + '/trace-search');
  await page.locator('#customer-uid').fill(replacement.toLowerCase());
  await page.getByRole('button', { name: 'Look up' }).click();
  await page.waitForURL(url);
  await cards.nth(2).waitFor();
  await page.goto(base + '/trace-search/' + replacement);
  await page.waitForURL(url);
  assert.deepEqual(privateRequests, []);
  console.log('Stage 3 browser checks passed');
}
