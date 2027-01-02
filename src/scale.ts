type Sample = { grams: number; at: number };

export class Scale {
  private samples: Sample[] = [];
  private send?: () => Promise<void>;
  private deadline = 0;
  private failure = '';
  private invalid = false;
  private attempt = 0;
  private reconnectRequired = false;
  private confirmed = false;

  connect(send?: () => Promise<void>) {
    this.attempt++;
    this.send = send;
    this.reconnectRequired = false;
    this.samples = [];
    this.invalid = this.confirmed = false;
    this.deadline = 0;
    this.failure = '';
  }

  async tare(now = performance.now()) {
    if (!this.send || this.deadline || this.reconnectRequired) return;
    const token = ++this.attempt;
    this.samples = [];
    this.confirmed = this.invalid = false;
    this.failure = '';
    this.deadline = now + 8000;
    try {
      await this.send();
    } catch {
      if (this.attempt === token && this.deadline) this.fail('Tare write failed. Reconnect.', true);
    }
  }

  private fail(message: string, reconnectRequired = false) {
    this.reconnectRequired = reconnectRequired;
    this.failure = message;
    this.deadline = 0;
    this.samples = [];
  }

  private expire(now: number) {
    if (this.deadline && now >= this.deadline) this.fail('Tare timed out. Reconnect.', true);
  }

  line(line: string, now = performance.now()) {
    if (!this.send) return;
    this.expire(now);
    if (this.deadline) {
      if (line === 'TARE_FAILED') this.fail('Tare failed. Retry with the empty container.');
      if (line === 'TARE_OK') {
        this.deadline = 0;
        this.confirmed = true;
      }
      return;
    }
    if (!line.startsWith('WEIGHT_KG') || this.failure) return;
    const match = /^WEIGHT_KG:\s*(\d+(?:\.\d{1,3})?)\s*$/.exec(line);
    const grams = match ? Math.round(Number(match[1]) * 1000) : NaN;
    this.invalid = !Number.isSafeInteger(grams);
    const previous = this.samples.at(-1);
    if (this.invalid || (previous && now - previous.at > 2500)) this.samples = [];
    if (!this.invalid) this.samples = [...this.samples.slice(-2), { grams, at: now }];
  }

  view(reserve: string, now = performance.now()) {
    this.expire(now);
    const latest = this.samples.at(-1);
    const fresh = latest && now - latest.at <= 2500;
    const limit = /^\d+(?:\.\d{1,3})?$/.test(reserve) ? 10000 - Math.round(Number(reserve) * 1000) : NaN;
    const configured = limit > 0 && limit < 10000;
    const values = this.samples.map((s) => s.grams);
    const stable =
      fresh &&
      values.length === 3 &&
      latest.at - this.samples[0].at >= 1500 &&
      Math.max(...values) - Math.min(...values) <= 5;
    const over = configured && Math.max(...values) > limit;
    const kg = fresh ? (latest.grams / 1000).toFixed(3) : undefined;
    const status = !this.send
      ? 'Sensor disconnected'
      : this.failure ||
        (this.deadline
          ? 'Taring…'
          : this.invalid
            ? 'Invalid reading'
            : !latest
              ? 'Waiting for sensor'
              : !fresh
                ? 'Sensor stale or offline'
                : over
                  ? 'Over capacity — unload scale'
                  : stable
                    ? 'Sensor online · Stable'
                    : 'Sensor online · Unstable');
    return {
      kg,
      status,
      confirmed: this.confirmed,
      canTare: !!this.send && !this.deadline && !this.reconnectRequired,
      maximum: configured ? (limit / 1000).toFixed(3) : undefined,
      capture: stable && configured && !over && Math.min(...values) > 0 ? kg : undefined,
    };
  }
}

export function captureCrate<T extends { id: number; weight: string }>(
  rows: T[],
  id: number,
  weight?: string,
) {
  return weight ? rows.map((row) => (row.id === id ? { ...row, weight } : row)) : rows;
}
