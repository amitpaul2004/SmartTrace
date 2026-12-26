import { useEffect, useRef, useState } from 'react';
import { readTags, type SerialApi } from './rfid';

export function RfidReader({ onScan }: { onScan: (uid: string) => void }) {
  const serial = (navigator as Navigator & { serial?: SerialApi }).serial;
  const session = useRef<AbortController | null>(null);
  const [status, setStatus] = useState('Reader disconnected.');
  const [connected, setConnected] = useState(false);
  useEffect(() => () => {
    session.current?.abort();
    session.current = null;
  }, []);

  async function connect() {
    if (!serial || session.current) return;
    const controller = new AbortController();
    session.current = controller;
    setStatus('Select the ESP32 serial port.');
    let message = 'Reader connection lost. Check the USB cable and reconnect, or enter the UID manually.';
    let opened = false;
    try {
      await readTags(serial, controller.signal, () => {
        opened = true;
        setConnected(true);
        setStatus('Reader connected. Scan a tag.');
      }, onScan);
    } catch (error) {
      if (!opened) {
        message = error instanceof DOMException && error.name === 'NotFoundError'
          ? 'No port selected. Reader disconnected.'
          : 'Cannot open the ESP32 port. Close Arduino Serial Monitor and other apps using the port, check permissions, or enter the UID manually.';
      }
    } finally {
      if (session.current === controller) {
        session.current = null;
        setConnected(false);
        setStatus(controller.signal.aborted ? 'Reader disconnected.' : message);
      }
    }
  }

  return (
    <div>
      <button type="button" className="btn" disabled={!serial || (!!session.current && !connected)}
        onClick={connected ? () => {
          setConnected(false);
          setStatus('Disconnecting reader…');
          session.current?.abort();
        } : connect}>
        {connected ? 'Disconnect Reader' : 'Connect RFID Reader'}
      </button>
      <p role="status" className="subtle">
        {serial ? status : 'Web Serial unavailable. Use desktop Chrome or Edge over HTTPS or localhost, or enter the UID manually.'}
      </p>
    </div>
  );
}
