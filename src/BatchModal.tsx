import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NavLink } from 'react-router-dom';
import { Plus, Radio, Store, Trash2 } from 'lucide-react';
import { api, type RetailerChoice, type ApiError, type Registration } from './services/client';
import { RfidReader } from './RfidReader';
import { Scale, captureCrate } from './scale';
import { Dialog, RetailerDetails } from './RetailerCards';

function newCrate(id: number) {
  return { id, quantity: '', weight: '' };
}
function submissionKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function BatchModal({
  profile,
  close,
  save,
}: {
  profile: { farmName: string; location: string } | null;
  close: () => void;
  save: (data: Registration, key: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<'scan' | 'digital'>('digital');
  const [directory, setDirectory] = useState<RetailerChoice[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [directoryError, setDirectoryError] = useState('');
  const [selected, setSelected] = useState<RetailerChoice>();
  const [scanStatus, setScanStatus] = useState('');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [price, setPrice] = useState('');
  const [crates, setCrates] = useState([newCrate(1)]);
  const [scale] = useState(() => new Scale());
  const [reserve, setReserve] = useState('');
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => refresh((n) => n + 1), 250);
    return () => window.clearInterval(timer);
  }, []);
  const reading = scale.view(reserve);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const next = useRef(2),
    sequence = useRef(0),
    lock = useRef(false);
  const attempt = useRef({ body: '', key: '' });
  useEffect(() => {
    let active = true;
    api
      .retailers()
      .then((r) => {
        if (active) {
          setDirectory(r.data);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (active) setDirectoryError(e.message);
      });
    return () => {
      active = false;
      sequence.current++;
    };
  }, []);
  function resetSelection() {
    if (lock.current) return;
    sequence.current++;
    setSelected(undefined);
    setScanStatus('');
    setError('');
  }
  async function scan(uid: string) {
    if (lock.current) return;
    resetSelection();
    const request = sequence.current;
    setScanStatus('Looking up retailer…');
    try {
      const result = await api.resolveCard(uid);
      if (request !== sequence.current) return;
      setSelected(result.data);
      setScanStatus('Retailer identified');
    } catch (e) {
      if (request === sequence.current)
        setScanStatus(
          (e as ApiError).status === 404
            ? 'Unknown or inactive retailer card. Scan again or select digitally.'
            : (e as Error).message,
        );
    }
  }
  const quantity = crates.reduce((sum, c) => sum + Number(c.quantity), 0);
  const totalWeightKg = crates.reduce((sum, c) => sum + Math.round(Number(c.weight) * 1000), 0) / 1000;
  function edit(id: number, field: 'quantity' | 'weight', value: string) {
    setCrates((list) => list.map((c) => (c.id === id ? { ...c, [field]: value } : c)));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected || lock.current || !profile?.farmName || !profile.location) return;
    const data = {
      origin: origin.trim(),
      destination: destination.trim(),
      retailerLoginId: selected.loginId,
      quantity,
      totalWeightKg,
      farmerPurchasePrice: price ? Number(price) : undefined,
      crates: crates.map((c) => ({ quantity: Number(c.quantity), weightKg: Number(c.weight) })),
    };
    const body = JSON.stringify(data);
    if (attempt.current.body !== body) attempt.current = { body, key: submissionKey() };
    setSaving(true);
    lock.current = true;
    setError('');
    try {
      await save(data, attempt.current.key);
    } catch (e) {
      setError(
        (e as ApiError).status === 409
          ? 'Registration conflict. Check your shipments before creating another batch.'
          : (e as Error).message,
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <Dialog section="FARMER WORKSPACE" title="Register chicken batch" busy={saving} close={close}>
      <form className="batch-form" onSubmit={submit}>
        <fieldset disabled={saving}>
          <div>
            {profile?.farmName && profile.location ? (
              <div className="verified-profile">
                <b>{profile.farmName}</b>
                <span>{profile.location}</span>
                <NavLink to="/profile" onClick={close}>
                  Edit profile
                </NavLink>
              </div>
            ) : (
              <p className="form-error">
                Complete your{' '}
                <NavLink to="/profile" onClick={close}>
                  farmer profile
                </NavLink>{' '}
                first.
              </p>
            )}
            <div className="choose-method">
              {(['scan', 'digital'] as const).map((m) => (
                <button
                  type="button"
                  className="btn"
                  key={m}
                  aria-pressed={mode === m}
                  onClick={() => {
                    if (mode !== m) {
                      resetSelection();
                      setMode(m);
                    }
                  }}
                >
                  {m === 'scan' ? (
                    <>
                      <Radio /> Scan Retailer NFC Card
                    </>
                  ) : (
                    <>
                      <Store /> Select Retailer Digitally
                    </>
                  )}
                </button>
              ))}
            </div>
            <RfidReader
              scale={scale}
              onScan={(uid) => {
                if (mode === 'scan') void scan(uid);
              }}
              onDisconnect={mode === 'scan' ? resetSelection : undefined}
            />
            {mode === 'scan' ? (
              <div className="scan-box">
                <span role="status">{scanStatus}</span>
              </div>
            ) : (
              <label>
                Retailer
                <select
                  required
                  value={selected?.id || ''}
                  onChange={(e) => setSelected(directory.find((r) => r.id === e.target.value))}
                >
                  <option value="">
                    {directoryError
                      ? 'Retailer list unavailable'
                      : !loaded
                        ? 'Loading retailers...'
                        : directory.length
                          ? 'Choose a retailer'
                          : 'No active retailers'}
                  </option>
                  {directory.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.retailer?.businessName || r.name} · {r.loginId}
                    </option>
                  ))}
                </select>
                {directoryError && <small className="form-error">{directoryError}</small>}
              </label>
            )}
            {selected && <RetailerDetails entry={selected} />}
            <div className="form-row">
              <label>
                Chicken origin
                <input
                  required
                  minLength={2}
                  maxLength={180}
                  value={origin}
                  placeholder="Country or region"
                  onChange={(e) => setOrigin(e.target.value)}
                />
              </label>
              <label>
                Delivery destination
                <input
                  required
                  minLength={2}
                  maxLength={180}
                  value={destination}
                  placeholder="Delivery location"
                  onChange={(e) => setDestination(e.target.value)}
                />
              </label>
            </div>
            <label>
              Farmer purchase price (₹/kg), optional
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Agreed price"
              />
            </label>
          </div>
          <div>
            <div className="station-scale">
              <strong>{reading.kg ?? '—'} kg</strong>
              <button
                type="button"
                className="btn"
                disabled={!reading.canTare}
                onClick={() => void scale.tare()}
              >
                Tare / Zero
              </button>
              <span role="status">
                {reading.confirmed && 'Tare confirmed · '}
                {reading.status}
              </span>
              <label>
                Platform + empty container (kg)
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Enter combined weight"
                  value={reserve}
                  onChange={(e) => setReserve(e.target.value)}
                />
              </label>
              <small>
                {reading.maximum
                  ? 'Maximum net load ' + reading.maximum + ' kg'
                  : 'For capture, enter an allowance above 0 and below 10 kg.'}{' '}
                Tare with the empty container. Prototype scale · verify calibration. You can also type each
                weight.
              </small>
            </div>
            <div className="crate-heading">
              <h3>Crates</h3>
              <button
                className="btn"
                type="button"
                onClick={() => setCrates([...crates, newCrate(next.current++)])}
              >
                <Plus /> Add Another Crate
              </button>
            </div>
            {crates.map((c, i) => (
              <div className="crate-line" key={c.id}>
                <b>Crate {i + 1}</b>
                <label>
                  Quantity (birds)
                  <input
                    autoFocus={i > 0 && i === crates.length - 1}
                    aria-label={'Crate ' + (i + 1) + ' quantity'}
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={c.quantity}
                    onChange={(e) => edit(c.id, 'quantity', e.target.value)}
                  />
                </label>
                <label>
                  Weight (kg)
                  <input
                    aria-label={'Crate ' + (i + 1) + ' weight (kg)'}
                    type="number"
                    min="0.001"
                    step="0.001"
                    required
                    value={c.weight}
                    onChange={(e) => edit(c.id, 'weight', e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn"
                  aria-label={'Remove Crate ' + (i + 1)}
                  title="Remove Crate"
                  disabled={crates.length === 1}
                  onClick={() => setCrates(crates.filter((x) => x.id !== c.id))}
                >
                  <Trash2 />
                </button>
                <button
                  type="button"
                  className="btn capture-weight"
                  disabled={!reading.capture}
                  aria-label={'Capture Weight for Crate ' + (i + 1)}
                  onClick={() => {
                    const weight = scale.view(reserve).capture;
                    setCrates((rows) => captureCrate(rows, c.id, weight));
                  }}
                >
                  Capture Weight
                </button>
              </div>
            ))}
            <output className="batch-totals">
              {crates.length} {crates.length === 1 ? 'crate' : 'crates'} · {quantity} birds · {totalWeightKg}{' '}
              kg
            </output>
            <p className="subtle">SmartTrace generates one batch ID and separate crate and shipment IDs.</p>
          </div>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modalactions">
          <button type="button" disabled={saving} className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={saving || !selected || !profile?.farmName || !profile.location}
          >
            {saving ? 'Saving…' : 'Create batch'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
