import type { Scale } from './scale';

interface ReaderPort extends EventTarget {
  writable?: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  close(): Promise<void>;
}

export interface SerialApi {
  requestPort(): Promise<ReaderPort>;
}

export async function readTags(
  serial: SerialApi,
  signal: AbortSignal,
  connected: () => void,
  onScan: (uid: string) => void,
  onInvalid?: () => void,
  scale?: Scale,
) {
  const port = await serial.requestPort();
  if (signal.aborted) return;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let writer: WritableStreamDefaultWriter<Uint8Array> | undefined;
  let opened = false;
  let stopped = false;
  const stop = () => {
    stopped = true;
    scale?.connect();
    void reader?.cancel().catch(() => {});
  };
  signal.addEventListener('abort', stop);
  port.addEventListener('disconnect', stop);
  try {
    await port.open({ baudRate: 115200 });
    opened = true;
    if (stopped) return;
    if (!port.readable) throw new Error('No serial input');
    reader = port.readable.getReader();
    scale?.connect(async () => {
      if (stopped || !port.writable) throw new Error('Station unavailable');
      writer = port.writable.getWriter();
      try {
        await writer.write(new TextEncoder().encode('T'));
      } finally {
        writer.releaseLock();
        writer = undefined;
      }
    });
    connected();
    const decoder = new TextDecoder();
    let line = '';
    while (!stopped) {
      const { value, done } = await reader.read();
      if (done || stopped) break;
      for (const char of decoder.decode(value, { stream: true })) {
        if (char === '\r' || char === '\n') {
          const match = /^RFID UID:\s*([\da-fA-F]{8}(?:[\da-fA-F]{6}){0,2})\s*$/.exec(line);
          if (match) onScan(match[1].toUpperCase());
          else if (line.startsWith('RFID UID:')) onInvalid?.();
          else scale?.line(line);
          line = '';
        } else if (line.length < 128) {
          line += char;
        } else {
          line = line.startsWith('WEIGHT_KG') ? 'WEIGHT_KG!' : '!';
        }
      }
    }
  } finally {
    stopped = true;
    scale?.connect();
    signal.removeEventListener('abort', stop);
    port.removeEventListener('disconnect', stop);
    reader?.releaseLock();
    if (writer) await writer.abort().catch(() => {});
    if (opened) await port.close();
  }
}
