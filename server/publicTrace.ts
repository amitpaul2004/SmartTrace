import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from './db.js';
import { normalizeUid } from './nfc.js';

export const publicTrace = Router();
publicTrace.use(
  (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  },
  rateLimit({
    windowMs: 60000,
    limit: 120,
    message: { error: 'Too many lookups. Try again shortly.' },
  }),
);
const unavailable = () => Object.assign(new Error('Trace record not available'), { status: 404 });
const profile = { businessName: true, location: true } as const;
const party = { name: true, retailer: { select: profile } } as const;
const farm = { name: true, farmer: { select: { farmName: true } } } as const;
const price = { amount: true, currency: true, createdAt: true, stage: true } as const;
const active = { active: true, role: 'RETAILER' } as const;
const snapshot = { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead };
type Tx = Prisma.TransactionClient;

async function retailer(tx: Tx, token: string) {
  if (!z.string().uuid().safeParse(token).success) throw unavailable();
  const result = await tx.retailer.findFirst({
    where: { publicToken: token, user: active },
    select: { userId: true, ...profile, user: { select: { name: true } } },
  });
  if (!result) throw unavailable();
  return result;
}
const available = (retailerId: string) => ({ retailerId, quantity: { gt: 0 } });

// All catalogue joins use the account linked to the URL, independent of crate tags.
publicTrace.get('/retailers/:token', async (req, res) => {
  const data = await prisma.$transaction(async (tx) => {
    const shop = await retailer(tx, req.params.token);
    const rows = await tx.shipment.findMany({
      where: {
        retailerId: shop.userId,
        status: 'DELIVERED',
        crate: { stocks: { some: available(shop.userId) } },
      },
      orderBy: [{ receivedAt: 'desc' }, { shipmentCode: 'asc' }],
      select: {
        receivedAt: true,
        crate: {
          select: {
            crateCode: true,
            quantity: true,
            weightKg: true,
            stocks: { where: available(shop.userId), select: { quantity: true } },
            batch: { select: { batchCode: true, origin: true, farmer: { select: farm } } },
            prices: {
              where: { stage: 'CUSTOMER_SELLING' },
              select: price,
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
            },
          },
        },
      },
    });
    return {
      retailer: { name: shop.user.name, businessName: shop.businessName, location: shop.location },
      crates: rows.map(({ receivedAt, crate: c }) => ({
        crateCode: c.crateCode,
        batchCode: c.batch.batchCode,
        origin: c.batch.origin,
        farmName: c.batch.farmer.farmer?.farmName ?? null,
        farmerName: c.batch.farmer.name,
        quantity: c.quantity,
        weightKg: c.weightKg,
        available: c.stocks[0].quantity,
        receivedAt,
        price: c.prices[0] ?? null,
      })),
    };
  }, snapshot);
  res.json({ data });
});

type Scope = { retailerId: string; crateCode: string } | { crateId: string };
async function detail(tx: Tx, scope: Scope) {
  const byShop = 'retailerId' in scope;
  const shipment = await tx.shipment.findFirst({
    where: {
      status: 'DELIVERED',
      retailer: active,
      ...(byShop
        ? {
            retailerId: scope.retailerId,
            crate: { crateCode: scope.crateCode, stocks: { some: available(scope.retailerId) } },
          }
        : { crateId: scope.crateId }),
    },
    select: {
      shipmentCode: true,
      status: true,
      dispatchedAt: true,
      receivedAt: true,
      retailerId: true,
      retailer: { select: party },
      crate: {
        select: {
          id: true,
          crateCode: true,
          quantity: true,
          weightKg: true,
          createdAt: true,
          batch: { select: { batchCode: true, createdAt: true, origin: true, farmer: { select: farm } } },
          prices: {
            where: { stage: 'CUSTOMER_SELLING' },
            select: price,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
          readings: {
            orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
            select: { temperature: true, humidity: true, recordedAt: true },
          },
        },
      },
    },
  });
  if (!shipment || !shipment.retailer.retailer) throw unavailable();
  const { crate: c, retailerId, retailer, dispatchedAt, receivedAt, shipmentCode, status } = shipment;
  const stock = await tx.stock.findUnique({
    where: { retailerId_crateId: { retailerId, crateId: c.id } },
    select: { quantity: true },
  });
  if (byShop && (!stock || stock.quantity <= 0)) throw unavailable();
  // Missing or reversed journey boundaries must never widen public GPS access.
  const gps =
    dispatchedAt && receivedAt && dispatchedAt <= receivedAt
      ? await tx.gPSLocation.findMany({
          where: { crateId: c.id, recordedAt: { gte: dispatchedAt, lte: receivedAt } },
          select: { latitude: true, longitude: true, recordedAt: true, manual: true },
          orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
        })
      : [];
  return {
    crate: {
      crateCode: c.crateCode,
      quantity: c.quantity,
      available: stock?.quantity ?? null,
      weightKg: c.weightKg,
      createdAt: c.createdAt,
    },
    batch: { batchCode: c.batch.batchCode, origin: c.batch.origin, createdAt: c.batch.createdAt, status },
    farmer: { name: c.batch.farmer.name, farm: c.batch.farmer.farmer },
    shipments: [
      {
        shipmentCode,
        status,
        dispatchedAt,
        receivedAt,
        retailer: { name: retailer.name, business: retailer.retailer },
      },
    ],
    prices: c.prices,
    sensors: c.readings,
    gps,
  };
}
publicTrace.get('/retailers/:token/crates/:code', async (req, res) => {
  const data = await prisma.$transaction(async (tx) => {
    const shop = await retailer(tx, req.params.token);
    return detail(tx, { retailerId: shop.userId, crateCode: req.params.code });
  }, snapshot);
  res.json({ data });
});

publicTrace.get('/trace/:uid', async (req, res) => {
  const uid = normalizeUid(req.params.uid);
  if (!uid || uid.length > 128) throw unavailable();
  const data = await prisma.$transaction(async (tx) => {
    const tag = await tx.nFCTag.findUnique({
      where: { uid, status: 'ASSIGNED' },
      select: {
        id: true,
        tagType: true,
        registeredAt: true,
        crateId: true,
        retailer: { select: { publicToken: true, user: { select: { active: true, role: true } } } },
      },
    });
    if (!tag) throw unavailable();
    let result;
    if (tag.tagType === 'RETAILER') {
      if (!tag.retailer?.user.active || tag.retailer.user.role !== 'RETAILER') throw unavailable();
      result = { publicToken: tag.retailer.publicToken };
    } else {
      if (!tag.crateId) throw unavailable();
      result = {
        tag: { uid, registeredAt: tag.registeredAt },
        ...(await detail(tx, { crateId: tag.crateId })),
      };
    }
    if (req.query.refresh !== '1')
      await tx.scanHistory.create({ data: { tagId: tag.id, crateId: tag.crateId } });
    return result;
  }, snapshot);
  res.json({ data });
});
