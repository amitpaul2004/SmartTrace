interface ReaderPort extends EventTarget {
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
) {
  const port = await serial.requestPort();
  if (signal.aborted) return;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let opened = false;
  let stopped = false;
  const stop = () => {
    stopped = true;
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
          line = '';
        } else if (line.length < 128) {
          line += char;
        } else {
          line = '!'; // Discard oversized diagnostics through the next newline.
        }
      }
    }
  } finally {
    signal.removeEventListener('abort', stop);
    port.removeEventListener('disconnect', stop);
    reader?.releaseLock();
    if (opened) await port.close();
  }
}
