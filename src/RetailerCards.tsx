import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Copy, CreditCard, Radio, Search, Store, Plus, X, RefreshCw } from 'lucide-react';
import { api, type Card, type RetailerEntry, type RetailerChoice, type ApiError } from './services/client';
import { RfidReader } from './RfidReader';

export function Dialog({
  title,
  section,
  close,
  busy,
  children,
}: {
  title: string;
  section: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal stage-dialog"
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="modalhead">
        <div>
          <small className="eyebrow">{section}</small>
          <h2 id="dialog-title">{title}</h2>
        </div>
        <button type="button" aria-label="Close" disabled={busy} onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function RetailerDetails({ entry }: { entry: RetailerChoice }) {
  return (
    <dl className="ret-details">
      {['Retailer name', 'Business', 'Location', 'Login ID'].map((label, i) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {[entry.name, entry.retailer?.businessName, entry.retailer?.location, entry.loginId][i] ||
              'Unavailable'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function PublicUrl({ token }: { token: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [showQR,setShowQR]=useState(false);
  const [status, setStatus] = useState('');
  const url = new URL('/trace/retailer/' + encodeURIComponent(token), location.origin).href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Copied');
    } catch {
      input.current?.select();
      setStatus('URL selected. Copy manually.');
    }
  }
  return (
    <div className="public-url">
      <span>Public traceability URL</span>
      <div>
        <input
          aria-label="Public traceability URL"
          ref={input}
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
        />
        <button className="btn" onClick={copy} type="button">
          <Copy /> Copy
        </button>
      </div>
      {status && <small role="status">{status}</small>}
      <button type="button" className="btn" aria-expanded={showQR} onClick={()=>setShowQR(!showQR)}>{showQR?"Hide QR code":"Show QR code"}</button>
      {showQR&&<section className="retailer-qr"><QRCodeSVG value={url} size={200} level="M" marginSize={4} title="Retailer traceability QR code"/>
      <a className="btn" href={url} target="_blank" rel="noopener noreferrer">Open customer page</a>
      <p>Use a public HTTPS address before printing or writing a card.</p></section>}
    </div>
  );
}

export function MyCard() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.myCard>>['data']>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .myCard()
        .then((r) => {
          if (active) {
            setData(r.data);
            setError('');
          }
        })
        .catch(() => {
          if (active) setError('Unable to verify card status');
        });
    load();
    window.addEventListener('focus', load);
    const timer = setInterval(load, 30000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', load);
    };
  }, []);
  return (
    <section className="panel own-card">
      <div>
        <h2>
          <CreditCard size={18} /> Permanent NFC card
        </h2>
        {error ? (
          <span role="alert">{error}</span>
        ) : !data ? (
          'Checking card…'
        ) : data.card ? (
          <>
            <span className="state">
              <i />
              Active
            </span>{' '}
            <code>UID {data.card.uid}</code>
          </>
        ) : (
          <span>No active card. Contact an administrator.</span>
        )}
      </div>
      {data && <PublicUrl token={data.publicToken} />}
    </section>
  );
}

type Operation = {
  action: 'register' | 'replace' | 'activate' | 'deactivate';
  retailerId: string;
  card?: Card;
};
const titles = {
  register: 'Register Card',
  replace: 'Replace card',
  activate: 'Activate card',
  deactivate: 'Deactivate card',
};
const canonical = (uid: string) => uid.toUpperCase().replace(/[\s:-]/g, '');

export function RetailerCards() {
  const [rows, setRows] = useState<RetailerEntry[]>([]);
  const [cards, setCards] = useState<(Card & { retailerId: string })[]>([]);
  const [legacy, setLegacy] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [issue, setIssue] = useState('');
  const [notice, setNotice] = useState('');
  const [op, setOp] = useState<Operation>();
  const [uid, setUid] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const version = useRef(0);
  async function reload() {
    const current = ++version.current;
    setLoading(true);
    setIssue('');
    try {
      const [people, registry, tags] = await Promise.all([api.adminRetailers(), api.cards(), api.nfc()]);
      if (current !== version.current) return;
      setRows(people.data);
      setCards(registry.data);
      setLegacy(tags.data.map((t) => canonical(t.uid)));
    } catch (e) {
      if (current === version.current) setIssue((e as Error).message);
    } finally {
      if (current === version.current) setLoading(false);
    }
  }
  useEffect(() => {
    reload();
    return () => {
      version.current++;
    };
  }, []);
  function begin(next: Operation) {
    setOp(next);
    setError('');
    setUid('');
    setNotice('');
  }
  const activeCount = rows.filter((r) => r.retailer?.cards.length).length;
  const eligible = rows.filter((r) => r.active && r.retailer && !r.retailer.cards.length);
  const selected = rows.find((r) => r.id === op?.retailerId);
  const filtered = rows.filter((r) =>
    [r.name, r.loginId, r.retailer?.businessName]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const scan = op?.action === 'register' || op?.action === 'replace';
  const conflict = legacy.includes(uid)
    ? 'Already registered as a legacy crate tag.'
    : cards.some((c) => canonical(c.uid) === uid)
      ? 'Already registered to a retailer, including inactive cards.'
      : '';
  async function confirm() {
    if (!op || !selected || busy || (scan && (!uid || conflict))) return;
    setBusy(true);
    setError('');
    try {
      if (op.action === 'register') await api.registerCard(selected.id, uid);
      else await api.changeCard(op.card!.id, op.action, scan ? uid : undefined);
      setNotice(
        selected.name +
          ' · Card ' +
          { register: 'registered', replace: 'replaced', activate: 'activated', deactivate: 'deactivated' }[
            op.action
          ],
      );
      setOp(undefined);
      await reload();
    } catch (e) {
      if ((e as ApiError).status === 409) {
        setUid('');
        setError('This card or retailer assignment is no longer available. Close and refresh the registry.');
      } else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="pagehead">
        <div>
          <small>ADMINISTRATION</small>
          <h1>Retailer NFC Management</h1>
          <p>Manage permanent cards and retailer traceability links.</p>
        </div>
        <button
          className="btn primary"
          disabled={loading || !!issue || !eligible.length}
          onClick={() => begin({ action: 'register', retailerId: '' })}
        >
          <Plus /> Register Card
        </button>
      </div>
      <div className="stats three registry-stats">
        {(
          [
            ['Registered retailers', rows.length, Store],
            ['Active NFC cards', activeCount, Radio],
            ['Without active cards', rows.length - activeCount, CreditCard],
          ] as const
        ).map(([label, count, Icon]) => (
          <div className="stat" key={String(label)}>
            <div>
              {String(label)}
              <span>
                <Icon />
              </span>
            </div>
            <b>{loading || issue ? '—' : String(count)}</b>
          </div>
        ))}
      </div>
      <section className="panel registry">
        <div className="registry-toolbar">
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search retailers"
              placeholder="Name, business or Login ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <button className="btn" onClick={reload} disabled={loading}>
            <RefreshCw /> Refresh
          </button>
        </div>
        {notice && <p role="status">{notice}</p>}
        {issue ? (
          <p role="alert">{issue}</p>
        ) : loading ? (
          <p>Loading retailers…</p>
        ) : !filtered.length ? (
          <div className="empty">No matching retailers.</div>
        ) : (
          filtered.map((r) => {
            const card = r.retailer?.cards[0];
            const inactive = cards.filter((c) => c.retailerId === r.id && c.status === 'DEACTIVATED');
            return (
              <article className="registry-row" key={r.id}>
                <div>
                  <h2>{r.retailer?.businessName || r.name}</h2>
                  <p>
                    {r.name} · {r.loginId}
                  </p>
                  <p>{r.retailer?.location}</p>
                  {!r.active && <small>Account disabled</small>}
                </div>
                <div>
                  <span className={'state ' + (card ? '' : 'inactive')}>
                    <i />
                    {card ? 'Active' : inactive.length ? 'Deactivated' : 'Unassigned'}
                  </span>
                  {card && <code>{card.uid}</code>}
                </div>
                <div className="card-actions">
                  {card ? (
                    <>
                      <button
                        className="btn"
                        disabled={!r.active}
                        onClick={() => begin({ action: 'replace', retailerId: r.id, card })}
                      >
                        Replace
                      </button>
                      <button
                        className="btn"
                        onClick={() => begin({ action: 'deactivate', retailerId: r.id, card })}
                      >
                        Deactivate
                      </button>
                    </>
                  ) : (
                    <button
                      className="btn"
                      disabled={!r.active || !r.retailer}
                      onClick={() => begin({ action: 'register', retailerId: r.id })}
                    >
                      <Plus /> Register Card
                    </button>
                  )}
                </div>
                {r.retailer && (
                  <details>
                    <summary>Public URL{inactive.length ? ' & inactive cards' : ''}</summary>
                    <PublicUrl token={r.retailer.publicToken} />
                    {inactive.map((c) => (
                      <div className="historyrow" key={c.id}>
                        <code>{c.uid}</code>
                        <button
                          disabled={!r.active || !!card}
                          className="btn"
                          onClick={() => begin({ action: 'activate', retailerId: r.id, card: c })}
                        >
                          Activate
                        </button>
                      </div>
                    ))}
                  </details>
                )}
              </article>
            );
          })
        )}
      </section>
      {op && (
        <Dialog section="RETAILER NFC" title={titles[op.action]} close={() => setOp(undefined)} busy={busy}>
          {op.action === 'register' && (
            <label>
              Registered retailer
              <select
                value={op.retailerId}
                disabled={busy}
                onChange={(e) => begin({ ...op, retailerId: e.target.value })}
              >
                <option value="">Choose a retailer</option>
                {eligible.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.retailer?.businessName} · {r.name} · {r.loginId}
                  </option>
                ))}
              </select>
            </label>
          )}
          {selected && <RetailerDetails entry={selected} />}
          {op.card && (
            <p>
              Selected card · <code>{op.card.uid}</code>
            </p>
          )}
          {scan && selected && (
            <div className="scan-box">
              <RfidReader
                key={selected.id}
                onScan={(v) => {
                  if (!busy) {
                    setUid(v);
                    setError('');
                  }
                }}
                onDisconnect={() => setUid('')}
              />
              <p>
                Detected UID · <code>{uid || 'Waiting for scan'}</code>
              </p>
              {uid && (
                <div role="status" className={conflict ? 'form-error' : 'scan-ok'}>
                  {conflict || 'Available for registration'}
                </div>
              )}
            </div>
          )}
          {op.action === 'replace' && (
            <p>Replacing the card will deactivate its previous UID. The public URL stays the same.</p>
          )}
          {op.action === 'deactivate' && (
            <p>Farmers will no longer be able to identify this retailer using this card.</p>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="modalactions">
            <button className="btn" disabled={busy} onClick={() => setOp(undefined)}>
              Cancel
            </button>
            <button
              className="btn primary"
              disabled={busy || !selected || (scan && (!uid || !!conflict))}
              onClick={confirm}
            >
              {busy ? 'Saving…' : op.action === 'register' ? 'Confirm registration' : titles[op.action]}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
