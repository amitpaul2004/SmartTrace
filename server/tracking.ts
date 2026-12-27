import { Router } from 'express';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from './db.js';
import { authenticate } from './middleware/auth.js';

export const tracking = Router();
const identity = z.object({ crateId: z.string().uuid(), deviceId: z.string().trim().min(2).max(100) });
const poll = identity.extend({
  nextInMs: z.number().int().min(0).max(900000),
  unavailable: z.string().uuid().optional(),
});
const digest = (s: string) => createHash('sha256').update(s).digest();
export function assigned(d: z.infer<typeof identity>, token = '', legacy = false) {
  const configs = z
    .array(identity.extend({ token: z.string().min(32) }))
    .parse(JSON.parse(process.env.IOT_DEVICES || '[]'));
  for (const field of ['token', 'deviceId', 'crateId'] as const) {
    if (new Set(configs.map(c => c[field])).size !== configs.length)
      throw new Error('Duplicate device assignment');
  }
  const match = configs.find((c) => c.crateId === d.crateId);
  const expected =
    match?.token ??
    (legacy && !configs.some((c) => c.deviceId === d.deviceId) ? process.env.IOT_INGEST_TOKEN : '');
  return (
    (!match || match.deviceId === d.deviceId) &&
    expected &&
    expected.length >= 32 &&
    !expected.toLowerCase().includes('replace-with') &&
    timingSafeEqual(digest(token), digest(expected))
  );
}
const cutoff = () => new Date(Date.now() - 60000);
const online = () => new Date(Date.now() - 20000);
tracking.post('/iot/poll', rateLimit({ windowMs: 60000, limit: 240 }), async (req, res) => {
  const d = poll.parse(req.body);
  if (!assigned(d, req.header('x-device-token')))
    return res.status(401).json({ error: 'Device authentication failed' });
  const where = { crateId: d.crateId };
  const data = { deviceId: d.deviceId, seen: new Date(), nextAuto: new Date(Date.now() + d.nextInMs) };
  const row = await prisma.tracking.upsert({ where, create: { ...where, ...data }, update: data });
  if (d.unavailable)
    await prisma.tracking.updateMany({
      where: { ...where, requestId: d.unavailable, state: 'pending', requested: { gt: cutoff() } },
      data: { state: 'unavailable' },
    });
  res
    .set('Cache-Control', 'no-store')
    .json({
      requestId:
        row.state === 'pending' &&
        row.requested &&
        row.requested > cutoff() &&
        row.requestId !== d.unavailable
          ? row.requestId
          : null,
    });
});
const path = '/crates/:code/live';
const throttle = rateLimit({
  windowMs: 60000,
  limit: 12,
  keyGenerator: (req) => req.auth!.userId,
  message: { error: 'Too many requests' },
});
tracking.route(path).get(authenticate, handle).post(authenticate, throttle, handle);
async function handle(req: import('express').Request, res: import('express').Response) {
  const { role, userId } = req.auth!;
  const crate = await prisma.crate.findFirst({
    where: {
      crateCode: String(req.params.code),
      ...(role === 'FARMER'
        ? { batch: { farmerId: userId } }
        : role === 'RETAILER'
          ? { shipments: { some: { retailerId: userId } } }
          : {}),
    },
    select: { id: true, tracking: true },
  });
  if (!crate) return res.status(404).json({ error: 'Crate not found' });
  const row = crate.tracking,
    connected = !!row && row.seen > online();
  const crateId = crate.id;
  res.set('Cache-Control', 'no-store');
  if (req.method === 'POST') {
    if (!connected) return res.status(503).json({ error: 'Device offline' });
    const requestId = randomUUID();
    const result = await prisma.tracking.updateMany({
      where: { crateId, seen: { gt: online() }, OR: [{ requested: null }, { requested: { lte: cutoff() } }] },
      data: { requestId, requested: new Date(), state: 'pending' },
    });
    if (!result.count) return res.status(429).json({ error: 'One request per minute. Please wait.' });
    return res.status(202).json({ requestId });
  }
  const locations = await prisma.gPSLocation.findMany({
    where: { crateId },
    orderBy: { recordedAt: 'desc' },
    take: 100,
    select: { latitude: true, longitude: true, recordedAt: true, manual: true, requestId: true },
  });
  const state =
    row?.state === 'pending' && row.requested && row.requested <= cutoff() ? 'timeout' : row?.state;
  return res.json({
    connected,
    state,
    requestId: row?.requestId,
    nextAuto: connected ? row?.nextAuto : null,
    locations,
  });
}
