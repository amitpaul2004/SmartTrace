import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from './db.js';
import { authenticate, authorize } from './middleware/auth.js';

export const retailerCards = Router();
const admin = [authenticate, authorize('ADMIN')];
const path = '/admin/retailer-cards';
const physicalUid = z
  .string()
  .trim()
  .regex(/^(?:[a-fA-F0-9]{8}|[a-fA-F0-9]{14}|[a-fA-F0-9]{20})$/)
  .transform((uid) => uid.toUpperCase());
const cardFields = {
  id: true,
  uid: true,
  status: true,
  assignedAt: true,
  registeredAt: true,
  deactivatedAt: true,
};
const profile = { businessName: true, location: true };
const directory = { id: true, name: true, loginId: true, retailer: { select: profile } };
const active = { role: 'RETAILER', active: true } as const;
const unavailable = { error: 'Active retailer card not found' };

retailerCards.get('/admin/retailers', ...admin, async (_req, res) => {
  const data = await prisma.user.findMany({
    where: { role: 'RETAILER' },
    orderBy: { name: 'asc' },
    select: {
      ...directory,
      active: true,
      retailer: {
        select: {
          ...profile,
          publicToken: true,
          cards: { where: { status: 'ASSIGNED' }, select: cardFields },
        },
      },
    },
  });
  res.json({ data });
});
retailerCards.get(path, ...admin, async (_req, res) => {
  const data = await prisma.nFCTag.findMany({
    where: { tagType: 'RETAILER' },
    orderBy: { registeredAt: 'desc' },
    select: {
      ...cardFields,
      registeredById: true,
      retailerId: true,
      events: { orderBy: { createdAt: 'asc' } },
    },
  });
  res.json({ data });
});

function registration(retailerId: string, uid: string, actorId: string, replacement = false) {
  return {
    retailerId,
    uid,
    tagType: 'RETAILER' as const,
    registeredById: actorId,
    status: 'ASSIGNED' as const,
    assignedAt: new Date(),
    events: { create: { actorId, action: replacement ? 'REPLACEMENT' : 'REGISTER' } },
  };
}
retailerCards.post(path, ...admin, async (req, res) => {
  const { retailerId, uid } = z
    .object({ retailerId: z.string().uuid(), uid: physicalUid })
    .strict()
    .parse(req.body);
  const retailer = await prisma.retailer.findFirst({
    where: { userId: retailerId, user: active },
    select: { userId: true },
  });
  if (!retailer) return res.status(404).json({ error: 'Active retailer not found' });
  const data = await prisma.nFCTag.create({
    data: registration(retailerId, uid, req.auth!.userId),
    select: cardFields,
  });
  res.status(201).json({ data });
});

for (const action of ['activate', 'deactivate', 'replace'] as const) {
  const method = action === 'replace' ? 'post' : 'patch';
  retailerCards[method](path + '/:id/' + action, ...admin, async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    const actorId = req.auth!.userId;
    const uid = action === 'replace' ? physicalUid.parse(req.body?.uid) : null;
    const activate = action === 'activate';
    const data = await prisma.$transaction(async (tx) => {
      const changed = await tx.nFCTag.updateMany({
        where: {
          id,
          tagType: 'RETAILER',
          status: activate ? 'DEACTIVATED' : 'ASSIGNED',
          ...(action === 'deactivate' ? {} : { retailer: { user: active } }),
        },
        data: { status: activate ? 'ASSIGNED' : 'DEACTIVATED', deactivatedAt: activate ? null : new Date() },
      });
      if (!changed.count) return null;
      const old = await tx.nFCTag.findUniqueOrThrow({
        where: { id },
        select: { ...cardFields, retailerId: true },
      });
      await tx.cardEvent.create({ data: { tagId: id, actorId, action: action.toUpperCase() } });
      if (uid)
        return tx.nFCTag.create({
          data: registration(old.retailerId!, uid, actorId, true),
          select: cardFields,
        });
      return old;
    });
    if (!data) return res.status(409).json({ error: 'Card absent or transition unavailable' });
    res.status(uid ? 201 : 200).json({ data });
  });
}

retailerCards.post(
  '/retailers/resolve-nfc',
  authenticate,
  authorize('FARMER'),
  rateLimit({
    windowMs: 60000,
    limit: 60,
    keyGenerator: (req) => req.auth!.userId,
    message: { error: 'Too many scans' },
  }),
  async (req, res) => {
    const uid = physicalUid.parse(req.body?.uid);
    const data = await prisma.user.findFirst({
      where: { ...active, retailer: { cards: { some: { uid, tagType: 'RETAILER', status: 'ASSIGNED' } } } },
      select: directory,
    });
    if (!data) return res.status(404).json(unavailable);
    res.set('Cache-Control', 'no-store').json({ data });
  },
);
retailerCards.get('/retailer/card', authenticate, authorize('RETAILER'), async (req, res) => {
  const data = await prisma.retailer.findUnique({
    where: { userId: req.auth!.userId },
    select: {
      publicToken: true,
      cards: { where: { status: 'ASSIGNED' }, select: cardFields },
    },
  });
  if (!data) return res.status(404).json({ error: 'Retailer profile missing' });
  res
    .set('Cache-Control', 'no-store')
    .json({ data: { publicToken: data.publicToken, card: data.cards[0] ?? null } });
});
