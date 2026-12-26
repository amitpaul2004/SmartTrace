import test from 'node:test';
import assert from 'node:assert/strict';
import { readTags } from '../src/rfid.ts';

function fixture() {
  const port = new EventTarget();
  let input;
  port.readable = new ReadableStream({ start(controller) { input = controller; } });
  port.open = async options => assert.deepEqual(options, { baudRate: 115200 });
  port.close = async () => {
    assert.equal(port.readable.locked, false);
    port.closed = true;
  };
  const abort = new AbortController();
  const scans = [];
  const run = (ready = () => {}) =>
    readTags({ requestPort: async () => port }, abort.signal, ready, uid => scans.push(uid));
  return { port, input, abort, scans, run };
}

test('only complete UID lines update the field, including repeats and leading zeros', async () => {
  const { input, scans, run, port } = fixture();
  for (const part of ['boot RFID UID: 12345678\nRF', 'ID UID: 00aa', 'bb01\r', '\nRFID UID: 00AABB01\nRFID UID: 19E9D3B7\nRFID UID: BAD\nRFID UID: 12345678']) {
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
    const task = run(() => queueMicrotask(() => {
      if (event === 'abort') abort.abort();
      else if (event === 'disconnect') port.dispatchEvent(new Event(event));
      else input.error(new Error('USB error'));
    }));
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
  port.open = async () => { throw new Error('busy'); };
  await assert.rejects(run(), /busy/);
  assert.equal(port.closed, undefined);
});
