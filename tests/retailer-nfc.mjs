import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';

export async function checkStageOne({ db, call, admin, shop, farmer, other, form, t }) {
  const registry = '/admin/retailer-cards';
  const lookup = '/retailers/resolve-nfc';
  const uid = '00' + randomBytes(6).toString('hex').toUpperCase();
  const replacement = randomBytes(10).toString('hex').toUpperCase();
  const body = { retailerId: shop.id, uid: uid.toLowerCase() };
  const mine = () => call(shop, '/retailer/card');
  const patch = (id, action) => call(admin, registry + '/' + id + '/' + action, {}, 200, 'PATCH');
  await t.test('Card authorization, physical UID and active account checks', async () => {
    await call(null, registry, body, 401);
    await call(farmer, registry, body, 403);
    await call(shop, registry, body, 403);
    await call(shop, lookup, { uid }, 403);
    await call(admin, registry, { ...body, uid: 'FF-123' }, 400);
    await call(admin, registry, { ...body, retailerId: farmer.id }, 404);
    await call(farmer, lookup, { uid }, 404);
    await db.user.update({ where: { id: other.id }, data: { active: false } });
    await call(other, '/retailer/card', undefined, 401);
    await call(admin, registry, { ...body, retailerId: other.id }, 404);
    await db.user.update({ where: { id: other.id }, data: { active: true } });
  });
  await t.test('Registration, global uniqueness, replacement rollback and token stability', async () => {
    const before = await mine();
    assert.equal(before.card, null);
    const card = await call(admin, registry, body);
    assert.equal(card.uid, uid);
    assert.equal((await call(farmer, lookup, { uid }, 200)).loginId, shop.loginId);
    assert.ok(
      (await call(admin, '/admin/retailers')).some((x) => x.id === shop.id && x.retailer.cards.length === 1),
    );
    await call(admin, registry, { retailerId: other.id, uid }, 409);
    await call(admin, registry, { ...body, uid: replacement }, 409);
    await call(admin, '/nfc/' + uid, { uid: replacement }, 404, 'PATCH');
    await patch(card.id, 'deactivate');
    await call(farmer, lookup, { uid }, 404);
    await patch(card.id, 'activate');
    const path = registry + '/' + card.id + '/replace';
    await call(admin, path, { uid }, 409);
    assert.equal((await mine()).card.id, card.id);
    await call(admin, path, { uid: replacement });
    await call(farmer, lookup, { uid }, 404);
    await call(admin, registry + '/' + card.id + '/activate', {}, 409, 'PATCH');
    const after = await mine();
    assert.equal(after.card.uid, replacement);
    assert.equal(after.publicToken, before.publicToken);
    assert.ok(before.publicToken);
    const history = (await call(admin, registry)).find((x) => x.id === card.id);
    assert.equal(history.registeredById, admin.id);
    assert.equal(history.events.length, 4);
    assert.equal((await call(farmer, lookup, { uid: replacement }, 200)).id, shop.id);
    assert.deepEqual(await call(null, '/public/trace/' + replacement.toLowerCase()), {
      publicToken: before.publicToken,
    });
    await call(null, '/public/trace/' + uid, undefined, 404);
  });
  const multi = {
    origin: 'Multi',
    quantity: 6,
    totalWeightKg: 1.2,
    retailerLoginId: shop.loginId,
    destination: 'QA',
    crates: [
      { quantity: 1, weightKg: 0.1 },
      { quantity: 2, weightKg: 0.2 },
      { quantity: 3, weightKg: 0.9 },
    ],
  };
  await t.test('Atomic multi-crate creation and concurrent duplicate protection', async () => {
    await call(farmer, '/batches', { ...multi, quantity: 5 }, 400);
    await call(farmer, '/batches', { ...multi, totalWeightKg: 1.199 }, 400);
    await call(farmer, '/batches', { ...multi, crates: [] }, 400);
    const key = randomUUID();
    const requests = await Promise.all(
      [1, 2].map(() => call(farmer, '/batches', multi, [201, 409], 'POST', key)),
    );
    const batch = requests.find((x) => x.crates);
    assert.ok(!('submissionHash' in batch) && !('submissionKey' in batch));
    assert.equal(requests.filter((x) => x.crates).length, 1);
    assert.equal(new Set(batch.crates.map((x) => x.crateCode)).size, 3);
    assert.equal(new Set(batch.crates.map((x) => x.shipments[0].shipmentCode)).size, 3);
    assert.ok(batch.crates.every((x) => x.nfcTag === null && x.shipments[0].retailerId === shop.id));
    await call(farmer, '/batches', multi, 409);
    const crate = batch.crates[0];
    await call(
      farmer,
      '/crates',
      { batchId: batch.id, crateCode: randomUUID(), quantity: 1, weightKg: 1 },
      400,
    );
    await call(
      farmer,
      '/shipments',
      { crateId: crate.id, retailerLoginId: shop.loginId, destination: 'duplicate' },
      404,
    );
    const { batchId, crateId, farmerId, retailerId, destination } = crate.shipments[0];
    await assert.rejects(
      db.shipment.create({
        data: { batchId, crateId, farmerId, retailerId, destination, shipmentCode: randomUUID() },
      }),
      { code: 'P2002' },
    );
    for (const row of batch.crates) {
      const expected = multi.crates.find((c) => c.quantity === row.quantity).weightKg;
      assert.equal(Number(row.weightKg), expected);
      const path = '/shipments/' + row.shipments[0].id;
      await call(farmer, path + '/dispatch', {}, 200);
      await call(shop, path + '/receive', {}, 200);
      const stock = await db.stock.findFirstOrThrow({ where: { crateId: row.id }, include: { crate: true } });
      assert.equal(Number(stock.crate.weightKg), expected);
    }
    const catalogue = await call(null, '/public/retailers/' + (await mine()).publicToken + '?refresh=1');
    for (const row of batch.crates) {
      assert.equal(
        Number(catalogue.crates.find((c) => c.crateCode === row.crateCode).weightKg),
        Number(row.weightKg),
      );
    }
  });
  await t.test('Database rejects mixed ownership and concurrent card registrations', async () => {
    await assert.rejects(
      db.nFCTag.create({ data: { uid: randomBytes(4).toString('hex').toUpperCase(), retailerId: other.id } }),
      /NFCTag_owner_check/,
    );
    const attempts = await Promise.all(
      [1, 2].map(() =>
        call(admin, registry, { uid: randomBytes(4).toString('hex'), retailerId: other.id }, [201, 409]),
      ),
    );
    assert.equal(attempts.filter((x) => x.id).length, 1);
    assert.equal(await db.nFCTag.count({ where: { retailerId: other.id, status: 'ASSIGNED' } }), 1);
  });
  await t.test('Conflicting physical UID rolls back batch, price, crate and shipment', async () => {
    const counts = () =>
      Promise.all([db.chickenBatch.count(), db.shipment.count(), db.crate.count(), db.priceHistory.count()]);
    const before = await counts();
    await call(farmer, '/batches', { ...form, nfcUid: replacement.match(/../g).join(':') }, 409);
    assert.deepEqual(await counts(), before);
  });
}
