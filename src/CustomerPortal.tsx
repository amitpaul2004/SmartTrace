import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Boxes,
  CalendarDays,
  Check,
  ChevronDown,
  Droplets,
  Leaf,
  MapPin,
  Radio,
  Search,
  Store,
  Thermometer,
  Truck,
  IndianRupee,
  PackageCheck,
  Warehouse,
} from 'lucide-react';
import { LineChart, Line, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { RfidReader } from './RfidReader';
import { googleMapsUrl } from './maps';
import './customer.css';

type Business = { businessName: string; location: string };
type Price = { amount: string; currency: string; createdAt: string };
type Crate = { crateCode: string; quantity: number; available: number | null; weightKg: string };
type Listing = Crate & {
  batchCode: string;
  farmName: string | null;
  farmerName: string;
  origin: string;
  receivedAt: string | null;
  price: Price | null;
};
type Catalogue = { retailer: Business & { name: string }; crates: Listing[] };
type Trace = {
  crate: Crate & { createdAt: string };
  batch: { batchCode: string; origin: string; createdAt: string };
  farmer: { name: string; farm: { farmName: string } | null };
  shipments: [
    {
      shipmentCode: string;
      dispatchedAt: string | null;
      receivedAt: string | null;
      retailer: { name: string; business: Business };
    },
  ];
  sensors: { recordedAt: string; temperature: string | null; humidity: string | null }[];
  gps: { recordedAt: string; latitude: string; longitude: string; manual: boolean }[];
  prices: Price[];
};
type Result = Catalogue | Trace | { publicToken: string };
const shopPath = (token: string) => '/trace/retailer/' + encodeURIComponent(token);
const stamp = (v: string | null) =>
  v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'medium' }) : 'Not recorded';
function day(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
const money = (p?: Price | null) =>
  p
    ? new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: p.currency,
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }).format(Number(p.amount)) + '/kg'
    : 'Price not recorded';

function Lookup() {
  const [uid, setUid] = useState('');
  const navigate = useNavigate();
  function resolve(value: string) {
    if (value.trim()) navigate('/trace/' + encodeURIComponent(value.trim()));
  }
  return (
    <section className="cp-panel cp-lookup">
      <Radio size={30} />
      <h1>Trace your chicken</h1>
      <p>Connect the shop’s reader and tap a retailer card or a crate tag.</p>
      <RfidReader onScan={resolve} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          resolve(uid);
        }}
      >
        <label htmlFor="customer-uid">Or enter the card UID</label>
        <div>
          <input
            id="customer-uid"
            maxLength={128}
            value={uid}
            onChange={(e) => setUid(e.target.value)}
            placeholder="Card or crate UID"
          />
          <button disabled={!uid.trim()} className="cp-action">
            Look up <ArrowRight />
          </button>
        </div>
      </form>
    </section>
  );
}

function CatalogueView({ data, token }: { data: Catalogue; token: string }) {
  const { retailer: r, crates } = data;
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '',
    date = params.get('date') || '',
    farm = params.get('farm') || '';
  function filter(field: string, v: string) {
    const next = new URLSearchParams(params);
    if (v) next.set(field, v);
    else next.delete(field);
    setParams(next, { replace: true });
  }
  const farms = Array.from(new Set(crates.map((c) => c.farmName || c.farmerName))).sort();
  const shown = crates.filter(
    (c) =>
      (!farm || farm === (c.farmName || c.farmerName)) &&
      (!date || day(c.receivedAt) === date) &&
      [c.batchCode, c.crateCode, c.farmName, c.farmerName, c.origin]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <section className="cp-hero">
        <div className="cp-kicker">
          <Store /> Retailer profile
        </div>
        <h1>{r.businessName}</h1>
        <p>
          {r.name} <span>·</span> <MapPin />
          {r.location}
        </p>
        <div className="cp-stats">
          {(
            [
              [Boxes, 'Available batches', new Set(crates.map((c) => c.batchCode)).size],
              [Box, 'Available crates', crates.length],
              [PackageCheck, 'Birds in stock', crates.reduce((sum, c) => sum + (c.available ?? 0), 0)],
            ] as const
          ).map(([Icon, label, n]) => (
            <div key={label}>
              <Icon />
              <div>
                <b>{n.toLocaleString()}</b>
                <small>{label}</small>
              </div>
            </div>
          ))}
        </div>
      </section>
      <div className="cp-section-title">
        <h2>Available stock</h2>
        <span>
          {shown.length} of {crates.length} crates
        </span>
      </div>
      <div className="cp-filters">
        <label>
          <Search />
          <input
            type="search"
            aria-label="Search stock"
            placeholder="Batch ID, crate ID or farm"
            value={query}
            onChange={(e) => filter('q', e.target.value)}
          />
        </label>
        <label>
          <Warehouse />
          <select aria-label="Farm" value={farm} onChange={(e) => filter('farm', e.target.value)}>
            <option value="">All farms</option>
            {farms.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label>
          <CalendarDays />
          <span>Delivered</span>
          <input
            type="date"
            aria-label="Delivery date"
            value={date}
            onChange={(e) => filter('date', e.target.value)}
          />
        </label>
        {(date || farm || query) && (
          <button onClick={() => setParams({}, { replace: true })}>Clear filters</button>
        )}
      </div>
      <div className="cp-cards">
        {shown.map((c) => (
          <article className="cp-panel cp-card" key={c.crateCode}>
            <div className="cp-between">
              <span className="cp-pill">
                <Check /> Delivered
              </span>
              <small>
                {c.receivedAt
                  ? new Date(c.receivedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })
                  : 'Date unavailable'}
              </small>
            </div>
            <h3>{c.farmName || c.farmerName}</h3>
            <p>
              <MapPin />
              {c.origin}
            </p>
            <dl>
              <div>
                <dt>Batch ID</dt>
                <dd>{c.batchCode}</dd>
              </div>
              <div>
                <dt>Crate ID</dt>
                <dd>{c.crateCode}</dd>
              </div>
            </dl>
            <div className="cp-numbers">
              <div>
                <small>Available</small>
                <b>
                  {c.available} of {c.quantity} birds
                </b>
              </div>
              <div>
                <small>Original weight</small>
                <b>{c.weightKg} kg</b>
              </div>
            </div>
            <strong>{money(c.price)}</strong>
            <Link
              className="cp-action"
              to={shopPath(token) + '/crate/' + encodeURIComponent(c.crateCode)}
              state={{ back: shopPath(token) + '?' + params.toString() }}
            >
              View Full Traceability <ArrowRight />
            </Link>
          </article>
        ))}
      </div>
      {!shown.length && (
        <section className="cp-panel cp-empty">
          {crates.length ? 'No crates match these filters.' : 'No delivered crates are currently in stock.'}
        </section>
      )}
    </>
  );
}

function History({ items }: { items: ReactNode[] }) {
  const [size, setSize] = useState(12);
  return (
    <>
      <div className="cp-records">{items.slice(0, size)}</div>
      {size < items.length && (
        <button className="cp-more" onClick={() => setSize(size + 24)}>
          Show older records ({items.length - size}) <ChevronDown />
        </button>
      )}
    </>
  );
}
type Sample = { at: string; value: number };
function Series({
  title,
  points,
  unit,
  color,
  icon,
}: {
  title: string;
  points: Sample[];
  unit: string;
  color: string;
  icon: ReactNode;
}) {
  return (
    <section className="cp-panel cp-series">
      <h2>
        {icon}
        {title}
      </h2>
      {!points.length ? (
        <p>No {title.toLowerCase()} recorded for this crate.</p>
      ) : (
        <>
          <div className="cp-between">
            <strong>
              {points.at(-1)!.value} {unit}
            </strong>
            <small>Latest · {stamp(points.at(-1)!.at)}</small>
          </div>
          <div className="cp-plot">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 12, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid stroke="var(--cp-line)" vertical={false} strokeDasharray="4 4" />
                <XAxis
                  dataKey="at"
                  tickFormatter={(v) =>
                    new Date(v).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  }
                  minTickGap={50}
                  tickLine={false}
                  axisLine={false}
                  fontSize={10}
                />
                <YAxis domain={['auto', 'auto']} width={42} tickLine={false} axisLine={false} fontSize={10} />
                <Tooltip
                  labelFormatter={(v) => stamp(String(v))}
                  contentStyle={{ color: '#17372c', fontSize: 12 }}
                />
                <Line
                  name={title}
                  dataKey="value"
                  unit={' ' + unit}
                  type="linear"
                  stroke={color}
                  strokeWidth={2.5}
                  dot={points.length < 16}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <details>
            <summary>Recorded history ({points.length})</summary>
            <History
              items={points
                .slice()
                .reverse()
                .map((p, i) => (
                  <div key={i}>
                    <time>{stamp(p.at)}</time>
                    <b>
                      {p.value} {unit}
                    </b>
                  </div>
                ))}
            />
          </details>
        </>
      )}
    </section>
  );
}

function Detail({ data: d, token }: { data: Trace; token?: string }) {
  const { crate: c, batch: b, farmer: f, prices, gps } = d,
    s = d.shipments[0],
    r = s.retailer.business;
  const location = useLocation();
  const back = token ? shopPath(token) : '/trace-search';
  const from = location.state?.back;
  const samples = (key: 'humidity' | 'temperature') =>
    d.sensors.flatMap((p) => (p[key] === null ? [] : [{ at: p.recordedAt, value: Number(p[key]) }]));
  return (
    <>
      <Link className="cp-back" to={typeof from === 'string' && from.startsWith(back + '?') ? from : back}>
        <ArrowLeft />
        {token ? 'Available stock' : 'Look up another card'}
      </Link>
      <section className="cp-hero">
        <div className="cp-kicker">
          <PackageCheck /> Delivered crate
        </div>
        <h1>{c.crateCode}</h1>
        <p>Batch {b.batchCode}</p>
        <div className="cp-stats">
          {[
            ['Original quantity', c.quantity + ' birds'],
            ['Available stock', c.available === null ? 'Unknown' : c.available + ' birds'],
            ['Original weight', c.weightKg + ' kg'],
          ].map(([label, value]) => (
            <div key={label}>
              <div>
                <b>{value}</b>
                <small>{label}</small>
              </div>
            </div>
          ))}
        </div>
      </section>
      <div className="cp-grid">
        <section className="cp-panel">
          <h2>
            <Warehouse />
            Farm & retailer
          </h2>
          <dl>
            {[
              ['Farmer', f.name],
              ['Farm', f.farm?.farmName],
              ['Origin', b.origin],
              ['Retailer', s.retailer.name],
              ['Business', r.businessName],
              ['Location', r.location],
            ].map(([label, v]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{v || 'Not recorded'}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="cp-panel">
          <h2>
            <Truck />
            Shipment journey
          </h2>
          <p>{s.shipmentCode}</p>
          <ol className="cp-timeline">
            {[
              ['Batch registered', b.createdAt],
              ['Crate registered', c.createdAt],
              ['Dispatched from farm', s.dispatchedAt],
              ['Delivered to retailer', s.receivedAt],
            ].map(([label, date]) => (
              <li key={label}>
                <b>{label}</b>
                <time>{stamp(date)}</time>
              </li>
            ))}
          </ol>
        </section>
        <Series
          title="Temperature"
          icon={<Thermometer />}
          color="#e59958"
          unit="°C"
          points={samples('temperature')}
        />
        <Series title="Humidity" icon={<Droplets />} color="#5cb9df" unit="%" points={samples('humidity')} />
        <section className="cp-panel">
          <h2>
            <MapPin />
            GPS history
          </h2>
          <p>Recorded between dispatch and delivery</p>
          {!gps.length ? (
            <p>No GPS locations recorded for this journey.</p>
          ) : (
            <History
              items={gps
                .slice()
                .reverse()
                .map((g, i) => {
                  const url = googleMapsUrl(g.latitude, g.longitude);
                  return (
                    <div key={i}>
                      <div>
                        <b>{g.manual ? 'Manual' : 'Automatic'}</b>
                        <time>{stamp(g.recordedAt)}</time>
                        <small>
                          {g.latitude}, {g.longitude}
                        </small>
                      </div>
                      {url && (
                        <a className="cp-map" href={url} target="_blank" rel="noopener noreferrer">
                          View on Maps
                        </a>
                      )}
                    </div>
                  );
                })}
            />
          )}
        </section>
        <Series
          title="Selling price"
          icon={<IndianRupee />}
          color="#58ce9b"
          unit={(prices.at(-1)?.currency || 'INR') + '/kg'}
          points={prices.map((p) => ({ at: p.createdAt, value: Number(p.amount) }))}
        />
      </div>
    </>
  );
}
function Content({ path, token }: { path: string; token?: string }) {
  const [data, setData] = useState<Result>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true,
      refresh = false,
      timer: number;
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch('/api/public/' + path + (refresh ? '?refresh=1' : ''), {
          credentials: 'omit',
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        });
        if (!res.ok)
          throw new Error(
            res.status === 404
              ? 'This card or crate is unavailable.'
              : res.status === 429
                ? 'Too many lookups. Please wait a minute.'
                : 'Trace temporarily unavailable.',
          );
        const result = await res.json();
        if (active) {
          setData(result.data);
          setError('');
          refresh = true;
        }
      } catch (e) {
        if (active) {
          setData(undefined);
          setError(
            e instanceof Error && e.name === 'Error'
              ? e.message
              : 'Could not load the trace. Check your connection.',
          );
        }
      } finally {
        if (active) timer = window.setTimeout(load, 30000);
      }
    }
    // Let Strict Mode finish mounting before recording the initial scan.
    timer = window.setTimeout(load, 0);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [path]);
  if (error)
    return (
      <div className="cp-panel cp-empty" role="alert">
        {error}
        <Link to={token ? shopPath(token) : '/trace-search'}>
          {token ? 'Retailer stock' : 'Scan another card'}
        </Link>
      </div>
    );
  if (!data)
    return (
      <p className="cp-empty" role="status">
        Loading traceability…
      </p>
    );
  if ('publicToken' in data) return <Navigate replace to={shopPath(data.publicToken)} />;
  return 'crates' in data ? (
    <CatalogueView data={data} token={token!} />
  ) : (
    <Detail data={data} token={token} />
  );
}

export default function CustomerPortal() {
  const { tag, publicToken, crateCode } = useParams();
  const path = publicToken
    ? 'retailers/' +
      encodeURIComponent(publicToken) +
      (crateCode ? '/crates/' + encodeURIComponent(crateCode) : '')
    : tag
      ? 'trace/' + encodeURIComponent(tag)
      : '';
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  return (
    <main className="customer">
      <div className="cp-container">
        <div className="cp-top">
          <Link to="/trace-search">
            <Leaf />
            smarttrace<span>.</span>
          </Link>
          <Link to="/trace-search">
            <Radio /> Scan a card
          </Link>
        </div>
        {path ? <Content key={path} path={path} token={publicToken} /> : <Lookup />}
        <footer>SmartTrace · Poultry traceability</footer>
      </div>
    </main>
  );
}
