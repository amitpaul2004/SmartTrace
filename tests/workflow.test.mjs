import { checkStageOne } from './retailer-nfc.mjs';
import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { router } from '../dist-server/server/routes.js';
import { errors } from '../dist-server/server/middleware/errors.js';
import { prisma as db } from '../dist-server/server/db.js';
import { normalizeUid } from '../dist-server/server/nfc.js';
import { signToken } from '../dist-server/server/middleware/auth.js';

test('manual and reader UIDs preserve leading zeros', () => {
  assert.equal(normalizeUid('  00aabb01 '), '00AABB01');
  assert.equal(normalizeUid(Uint8Array.of(0, 170, 187, 1)), '00AABB01');
  assert.throws(() => normalizeUid(Uint8Array.of(1, 2)));
});

test('private routes deny anonymous requests without querying storage', async (t) => {
  const server = express().use('/api', router).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  for (const path of ['/stock', '/admin/summary', '/shipments', '/batches', '/nfc']) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path);
    assert.equal(response.status, 401);
  }
});

// Opt in explicitly. This leaves a labelled sample batch and disabled test accounts.
test(
  'crate lifecycle and access boundaries',
  { skip: process.env.SMARTTRACE_WRITE_TEST !== '1' },
  async (t) => {
    const app = express().use(express.json()).use('/api', router).use(errors);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const accounts = [];
    t.after(async () => {
      server.close();
      try {
        await db.user.updateMany({ where: { id: { in: accounts } }, data: { active: false } });
      } finally {
        await db.$disconnect();
      }
    });
    const uid = 'QA-' + randomUUID().slice(0, 12).toUpperCase();
    async function call(session, path, body, status = body ? 201 : 200, method = body ? 'POST' : 'GET', key) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
        method,
        headers: {
          ...(key ? { 'Idempotency-Key': key } : {}),
          cookie: session?.cookie ?? '',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
      const json = await response.json();
      assert.equal(
        Array.isArray(status) ? status.includes(response.status) : response.status,
        Array.isArray(status) ? true : status,
        method + ' ' + path + ' returned ' + response.status + ' ' + (json.error ?? ''),
      );
      if (path === '/auth/login')
        return { ...json.user, cookie: response.headers.get('set-cookie').split(';')[0] };
      return json.data ?? json;
    }
    async function account(role, name) {
      const password = randomUUID();
      const { user } = await call(null, '/auth/register', {
        role,
        name,
        email: randomUUID() + '@example.invalid',
        password,
        confirmPassword: password,
        phone: '0000000000',
        location: 'QA district',
        farmName: name,
        businessName: name,
      });
      accounts.push(user.id);
      return call(null, '/auth/login', { identifier: user.loginId, password }, 200);
    }
    await call(null, '/batches', undefined, 401);
    const farmer = await account('FARMER', 'QA farm'),
      shop = await account('RETAILER', 'QA market'),
      other = await account('RETAILER', 'QA second');
    assert.equal(farmer.farmer.farmName, 'QA farm');
    await call(shop, '/admin/summary', undefined, 403);
    const form = {
      origin: 'QA sample',
      quantity: 10,
      totalWeightKg: 20,
      crateQuantity: 6,
      crateWeightKg: 12,
      farmerPurchasePrice: 110,
      retailerLoginId: shop.loginId,
      destination: 'QA market',
      nfcUid: uid,
    };
    await call(farmer, '/batches', { ...form, retailerLoginId: farmer.loginId }, 404);
    const batch = await call(farmer, '/batches', form);
    const crate = batch.crates[0],
      shipment = crate.shipments[0];
    const live = '/crates/' + crate.crateCode + '/live';
    const device = { crateId: crate.id, deviceId: 'qa-node' };
    const token = randomUUID();
    process.env.IOT_DEVICES = JSON.stringify([{ ...device, token }]);
    async function send(path, body, status = 200, key = token) {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/iot/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-device-token': key },
        body: JSON.stringify({ ...device, ...body }),
      });
      const json = await response.json();
      assert.equal(response.status, status, JSON.stringify(json));
      return json;
    }
    await call(null, live, {}, 401);
    await call(other, live, {}, 404);
    await call(farmer, live, {}, 503);
    const poll = { nextInMs: 900000 };
    await send('poll', poll, 401, 'wrong');
    await send('poll', { ...poll, deviceId: 'other' }, 401);
    assert.equal((await send('poll', poll)).requestId, null);
    const fix = { latitude: 23.1234567, longitude: 88.1234567, recordedAt: new Date().toISOString() };
    for (const bad of [
      { latitude: 91 },
      { longitude: undefined },
      { recordedAt: undefined },
      { recordedAt: new Date(0).toISOString() },
      { latitude: 0, longitude: 0 },
    ])
      await send('readings', { ...fix, ...bad }, 400);
    const auto = await send('readings', { ...fix, temperature: 24, humidity: 70 }, 201);
    assert.equal(auto.data.gps.manual, false);
    assert.equal(Number(auto.data.sensor.humidity), 70);
    const results = await Promise.all(
      [farmer, shop].map(
        async (user) =>
          (
            await fetch('http://127.0.0.1:' + server.address().port + '/api' + live, {
              method: 'POST',
              headers: { cookie: user.cookie },
            })
          ).status,
      ),
    );
    assert.deepEqual(results.sort(), [202, 429]);
    const { requestId } = await send('poll', poll);
    assert.ok(requestId);
    await send('readings', { ...fix, requestId }, 409);
    const fresh = { ...fix, requestId, recordedAt: new Date().toISOString() };
    await send('readings', fresh, 201);
    await send('readings', fresh, 409);
    const status = await call(shop, live);
    assert.equal(status.state, 'success');
    assert.equal(status.locations.length, 2);
    assert.equal(status.locations[0].manual, true);
    assert.equal(status.locations[0].requestId, requestId);
    assert.equal((await send('poll', poll)).requestId, null);
    const expire = () =>
      db.tracking.update({
        where: { crateId: crate.id },
        data: { requested: new Date(0), state: 'pending' },
      });
    await expire();
    assert.equal((await call(shop, live)).state, 'timeout');
    const again = await call(shop, live, {}, 202);
    await send('poll', { ...poll, unavailable: again.requestId });
    assert.equal((await call(shop, live)).state, 'unavailable');
    await db.tracking.update({ where: { crateId: crate.id }, data: { seen: new Date(0) } });
    assert.equal((await call(shop, live)).connected, false);
    console.log(batch.batchCode, crate.crateCode, shipment.shipmentCode, uid);
    const state = async () => (await db.shipment.findUniqueOrThrow({ where: { id: shipment.id } })).status;
    const stock = async () =>
      (await db.stock.findFirstOrThrow({ where: { crateId: crate.id, retailerId: shop.id } })).quantity;
    const path = '/shipments/' + shipment.id;
    assert.equal(await state(), 'READY');
    assert.equal(
      Number(
        (await db.priceHistory.findFirstOrThrow({ where: { batchId: batch.id, stage: 'FARMER_PURCHASE' } }))
          .amount,
      ),
      110,
    );
    const sibling = await call(farmer, '/crates', {
      batchId: batch.id,
      crateCode: uid + '-B',
      quantity: 4,
      weightKg: 8,
    });
    await call(farmer, '/nfc', { uid: uid.toLowerCase(), crateId: sibling.id }, 409);
    await call(farmer, '/nfc', { uid: uid + 'B', crateId: sibling.id });
    const second = await call(farmer, '/shipments', {
      crateId: sibling.id,
      retailerLoginId: other.loginId,
      destination: 'QA second',
    });
    await call(shop, path + '/receive', {}, 404);
    await call(shop, path + '/dispatch', {}, 403);
    await call(farmer, path + '/dispatch', {}, 200);
    assert.equal(await state(), 'IN_TRANSIT');
    assert.ok(
      (await call(shop, '/shipments')).some((s) => s.id === shipment.id && s.status === 'IN_TRANSIT'),
    );
    await call(farmer, path + '/dispatch', {}, 404);
    await call(other, path + '/receive', {}, 404);
    const catalogue = '/public/retailers/' + (await call(shop, '/retailer/card')).publicToken;
    const otherCatalogue = '/public/retailers/' + (await call(other, '/retailer/card')).publicToken;
    const publicCrate = '/crates/' + crate.crateCode;
    await call(null, '/public/trace/' + uid, undefined, 404);
    assert.equal((await call(null, catalogue)).crates.length, 0);
    await call(null, catalogue + publicCrate, undefined, 404);
    const journey = { ...device, latitude: 23.1234567, longitude: 88.7654321 };
    await db.gPSLocation.createMany({
      data: [
        { ...journey, recordedAt: new Date() },
        { ...journey, manual: true, recordedAt: new Date(Date.now() + 1) },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    await call(shop, path + '/receive', {}, 200);
    await db.gPSLocation.create({
      data: { ...journey, latitude: 55, recordedAt: new Date(Date.now() + 1000) },
    });
    await t.test('Retailer catalogue restricts stock, ownership, GPS bounds and private fields', async () => {
      const listing = await call(null, catalogue);
      assert.deepEqual(
        listing.crates.map((c) => c.crateCode),
        [crate.crateCode],
      );
      assert.equal(listing.crates[0].available, 6);
      const detail = await call(null, catalogue + publicCrate);
      assert.deepEqual(
        detail.gps.map((g) => g.manual),
        [false, true],
      );
      assert.equal(detail.prices.length, 0);
      assert.doesNotMatch(
        JSON.stringify([listing, detail]),
        /deviceId|requestId|email|loginId|phone|password|actorId|FARMER_PURCHASE|RETAILER_PURCHASE|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      await call(null, otherCatalogue + publicCrate, undefined, 404);
      await call(null, '/public/retailers/not-a-token', undefined, 404);
    });
    assert.equal(await state(), 'DELIVERED');
    assert.equal(await stock(), 6);
    await call(shop, path + '/receive', {}, 404);
    const trace = '/public/trace/' + uid;
    assert.deepEqual((await call(null, trace)).prices, []);
    const base = '/crates/' + crate.id;
    await call(other, base + '/prices', { amount: 1 }, 403);
    await call(other, base + '/stock', { quantity: 1 }, 404, 'PATCH');
    await call(shop, base + '/stock', { quantity: 0 }, 200, 'PATCH');
    assert.equal(await stock(), 0);
    assert.equal((await call(null, catalogue)).crates.length, 0);
    await call(null, catalogue + publicCrate, undefined, 404);
    for (const amount of [180, 190]) {
      const price = await call(shop, base + '/prices', { amount });
      assert.equal(
        Number(
          (await db.priceHistory.findFirstOrThrow({ where: { id: price.id, crateId: crate.id } })).amount,
        ),
        amount,
      );
    }
    await call(farmer, '/shipments/' + second.id + '/dispatch', {}, 200);
    await call(other, '/shipments/' + second.id + '/receive', {}, 200);
    await call(other, '/crates/' + sibling.id + '/prices', { amount: 220 });
    const siblingDetail = await call(null, otherCatalogue + '/crates/' + sibling.crateCode);
    assert.deepEqual(siblingDetail.sensors, []);
    assert.deepEqual(siblingDetail.gps, []);
    assert.deepEqual(
      siblingDetail.prices.map((p) => Number(p.amount)),
      [220],
    );
    await call(null, catalogue + '/crates/' + sibling.crateCode, undefined, 404);
    assert.equal((await db.chickenBatch.findUniqueOrThrow({ where: { id: batch.id } })).status, 'DELIVERED');
    const saved = (await call(farmer, '/batches')).find((row) => row.id === batch.id);
    assert.ok(saved.crates.every((c) => c.shipments[0].status === 'DELIVERED'));
    const record = await db.user.create({
      data: {
        loginId: randomUUID(),
        email: randomUUID() + '@example.invalid',
        passwordHash: 'disabled',
        role: 'ADMIN',
        name: 'QA admin',
      },
    });
    accounts.push(record.id);
    const admin = { id: record.id, cookie: 'smarttrace_session=' + signToken(record) };
    await checkStageOne({ db, call, admin, shop, farmer, other, form, t });
    const { counts } = await call(admin, '/admin/summary');
    assert.equal(counts.Delivered, await db.shipment.count({ where: { status: 'DELIVERED' } }));
    assert.equal(
      counts['Selling prices'],
      await db.priceHistory.count({ where: { stage: 'CUSTOMER_SELLING' } }),
    );
    assert.equal((await call(shop, '/batches/' + batch.id)).crates.length, 1);
    const result = await call(null, trace + '?refresh=1');
    assert.equal(await db.scanHistory.count({ where: { crateId: crate.id } }), 1);
    assert.deepEqual(
      result.shipments.map((s) => s.shipmentCode),
      [shipment.shipmentCode],
    );
    assert.equal(result.shipments[0].retailer.business.businessName, 'QA market');
    assert.deepEqual(
      result.prices.map((p) => Number(p.amount)),
      [180, 190],
    );
    assert.deepEqual(
      (await call(null, trace + 'B')).prices.map((p) => Number(p.amount)),
      [220],
    );
    assert.equal(Number(result.sensors[0].temperature), 24);
    assert.deepEqual(
      result.gps.map((g) => g.manual),
      [false, true],
    );
    assert.equal(result.gps[1].latitude, '23.1234567');
    assert.doesNotMatch(
      JSON.stringify(result),
      /deviceId|requestId|email|phone|password|actorId|loginId|userId|farmerId|retailerId/i,
    );
  },
);
