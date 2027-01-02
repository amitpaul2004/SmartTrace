import test from 'node:test';
import assert from 'node:assert/strict';
import { readTags } from '../src/rfid.ts';

function fixture() {
  const port = new EventTarget();
  let input;
  port.readable = new ReadableStream({
    start(controller) {
      input = controller;
    },
  });
  port.open = async (options) => assert.deepEqual(options, { baudRate: 115200 });
  port.close = async () => {
    assert.equal(port.readable.locked, false);
    port.closed = true;
  };
  const abort = new AbortController();
  const scans = [];
  const run = (ready = () => {}) =>
    readTags({ requestPort: async () => port }, abort.signal, ready, (uid) => scans.push(uid));
  return { port, input, abort, scans, run };
}

test('only complete UID lines update the field, including repeats and leading zeros', async () => {
  const { input, scans, run, port } = fixture();
  for (const part of [
    'boot RFID UID: 12345678\nRF',
    'ID UID: 00aa',
    'bb01\r',
    '\nRFID UID: 00AABB01\nRFID UID: 19E9D3B7\nRFID UID: BAD\nRFID UID: 12345678',
  ]) {
    input.enqueue(new TextEncoder().encode(part));
  }
  input.close();
  await run();
  assert.deepEqual(scans, ['00AABB01', '00AABB01', '19E9D3B7']);
  assert.ok(port.closed);
});

for (const event of ['abort', 'disconnect', 'error']) {
  test(event + ' releases a pending read before closing', async () => {
    const { run, abort, port, input } = fixture();
    const task = run(() =>
      queueMicrotask(() => {
        if (event === 'abort') abort.abort();
        else if (event === 'disconnect') port.dispatchEvent(new Event(event));
        else input.error(new Error('USB error'));
      }),
    );
    if (event === 'error') await assert.rejects(task, /USB error/);
    else await task;
    assert.ok(port.closed);
  });
}

test('closing during open releases the port without starting reads', async () => {
  const { run, port, abort } = fixture();
  port.open = async () => abort.abort();
  await run(() => assert.fail('unexpected connection'));
  assert.ok(port.closed);
});

test('busy port is not closed by the failed session', async () => {
  const { run, port } = fixture();
  port.open = async () => {
    throw new Error('busy');
  };
  await assert.rejects(run(), /busy/);
  assert.equal(port.closed, undefined);
});

import { Scale, captureCrate } from '../src/scale.ts';

function loadScale(scale, grams, start = 0) {
  grams.forEach((g, i) => scale.line('WEIGHT_KG: ' + (g / 1000).toFixed(3), start + i * 1000));
}

test('one port handles split RFID, scale and tare messages and disconnect', async () => {
  const { port, input, abort, scans } = fixture();
  const commands = [];
  const scale = new Scale();
  port.writable = new WritableStream({
    write(bytes) {
      commands.push(new TextDecoder().decode(bytes));
    },
  });
  const task = readTags(
    { requestPort: async () => port },
    abort.signal,
    () => void scale.tare(),
    (uid) => scans.push(uid),
    undefined,
    scale,
  );
  for (const chunk of ['TARE_', 'OK\r\nWEIG', 'HT_KG: 0.100\nRFID UID: 1D17', '2860231080\n'])
    input.enqueue(new TextEncoder().encode(chunk));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(commands, ['T']);
  assert.equal(port.writable.locked, false);
  assert.deepEqual(scans, ['1D172860231080']);
  assert.equal(scale.view('1').confirmed, true);
  assert.equal(scale.view('1').kg, '0.100');
  port.dispatchEvent(new Event('disconnect'));
  await task;
  assert.equal(scale.view('1').kg, undefined);
  assert.equal(scale.view('1').canTare, false);
});

test('capture requires a fresh positive stable window within net capacity', () => {
  const s = new Scale();
  s.connect(async () => {});
  const capture = (at = 2000, reserve = '1') => s.view(reserve, at).capture;
  for (const grams of [
    [0, 0, 0],
    [1, 100, 101],
    [9001, 9001, 9001],
    [0, 1, 2],
  ]) {
    loadScale(s, grams);
    assert.equal(capture(), undefined);
  }
  loadScale(s, [8998, 8999, 9000]);
  assert.equal(capture(), '9.000');
  for (const reserve of ['', '0', '10', '-1', '1.001', 'bad'])
    assert.equal(capture(2000, reserve), undefined);
  assert.equal(capture(4501), undefined);
  s.line('WEIGHT_KG: 9.000', 5000);
  assert.equal(capture(5000), undefined);
  for (const value of ['-1', 'NaN', 'Infinity', '1kg', '1.0001', '']) {
    loadScale(s, [100, 100, 100]);
    s.line('WEIGHT_KG: ' + value, 2100);
    assert.equal(capture(2100), undefined);
  }
  s.connect();
  loadScale(s, [200, 200, 200]);
  assert.equal(capture(), undefined);
  s.connect(async () => {});
  loadScale(s, [200, 200]);
  assert.equal(capture(), undefined);
});

test('tare clears history, blocks capture on failure, timeout or write error', async () => {
  const s = new Scale();
  s.connect(async () => {});
  loadScale(s, [100, 100, 100]);
  await s.tare(3000);
  assert.equal(s.view('1', 3001).capture, undefined);
  s.line('TARE_FAILED', 3100);
  loadScale(s, [100, 100, 100], 4000);
  assert.match(s.view('1', 6000).status, /failed/);
  await s.tare(7000);
  s.line('TARE_OK', 7100);
  assert.equal(s.view('1', 7200).capture, undefined);
  loadScale(s, [200, 200, 200], 8000);
  assert.equal(s.view('1', 10000).capture, '0.200');
  await s.tare(11000);
  s.line('TARE_OK', 20000);
  assert.match(s.view('1', 20000).status, /timed out/);
  s.connect(async () => {
    throw Error();
  });
  await s.tare();
  assert.match(s.view('1').status, /write failed/);
});

test('each capture freezes only its selected crate and preserves manual entries', () => {
  const s = new Scale();
  s.connect(async () => {});
  let rows = [
    { id: 1, weight: '' },
    { id: 3, weight: '' },
    { id: 4, weight: '12' },
  ];
  loadScale(s, [100, 100, 100]);
  rows = captureCrate(rows, 3, s.view('1', 2000).capture);
  loadScale(s, [300, 300, 300], 3000);
  rows = captureCrate(rows, 1, s.view('1', 5000).capture);
  assert.deepEqual(
    rows.map((r) => r.weight),
    ['0.300', '0.100', '12'],
  );
});
