import { BatchModal } from './BatchModal';
import { RetailerCards, MyCard } from './RetailerCards';
import { googleMapsUrl } from './maps';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RfidReader } from './RfidReader';
import { Link, Navigate, NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowDownLeft,
  ArrowRight,
  Bell,
  Box,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  Clock3,
  Cloud,
  Download,
  LayoutDashboard,
  Leaf,
  LogOut,
  MapPin,
  Menu,
  PackageCheck,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Thermometer,
  Truck,
  Waves,
  X,
} from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Crate } from './types';
import {
  api,
  sessionToken,
  setSessionToken,
  toFrontendBatch,
  type ApiUser,
  type Registration,
} from './services/client';
import './style.css';
import './retailer.css';

type Role = 'Farmer' | 'Retailer' | 'Administrator';
type Batch = Crate & {
  originalQuantity?: number;
  quantity: number;
  weight: number;
  origin: string;
  farmer: string;
  retailer: string;
  dispatchDate: string;
  received: boolean;
  price: number | null;
  purchasePrice: number | null;
  prices: { value: number; at: string }[];
  readings: { time: string; temp: number | null; humidity: number | null }[];
  gps?: { manual?: boolean; lat: number | string; lng: number | string; time: string }[];
  history: string[];
  nfcActive?: boolean;
  nfcScans?: { at: string; source: string }[];
  backendId?: string;
  backendBatchId?: string;
  shipmentCode?: string;
  backendShipmentId?: string;
  retailerLoginId?: string;
  farmLocation?: string;
};

const navClass = ({isActive}:{isActive:boolean}) => isActive ? 'nav selected' : 'nav';
const interval = Math.max(3000, Number(import.meta.env.VITE_REFRESH_MS) || 15000);
function useRecords(user: string, role: Role, set: React.Dispatch<React.SetStateAction<Batch[]>>) {
  const [message, status] = useState('Loading records...');
  const [summary, update] = useState<Awaited<ReturnType<typeof api.summary>>>();
  useEffect(() => {
    if (!user) return;
    let stopped = false,
      busy = false;
    status('Loading records...');
    update(undefined);
    async function refresh() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const [rows, stats] = await Promise.all([
          api.batches(),
          role === 'Administrator' ? api.summary() : undefined,
        ]);
        if (stopped) return;
        if (!document.activeElement?.matches('.cell-input'))
          set(rows.data.flatMap((b) => b.crates.map((c) => toFrontendBatch(b, c) as Batch)));
        update(stats);
        status('');
      } catch (e) {
        if (stopped) return;
        if ((e as { status?: number }).status === 401) {
          setSessionToken(null);
          set([]);
          update(undefined);
        }
        status('Refresh unavailable. Showing last saved records. Retrying automatically.');
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, interval);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [user, role, set]);
  return { message, summary };
}

function App() {
  const [batches, setBatches] = useState<Batch[]>([]),
    [role, setRole] = useState<Role>('Farmer'),
    [user, setUser] = useState(''),
    [farmProfile, setFarmProfile] = useState<{ farmName: string; location: string } | null>(null),
    [dark, setDark] = useState(true),
    [menu, setMenu] = useState(false),
    [modal, setModal] = useState(false),
    [toast, setToast] = useState(''),
    [authReady, setAuthReady] = useState(false);
  const { message, summary } = useRecords(user, role, setBatches);
  const nav = useNavigate();
  useEffect(() => {
    api
      .me()
      .then(async ({ user: u }) => {
        setRole(u.role === 'FARMER' ? 'Farmer' : u.role === 'RETAILER' ? 'Retailer' : 'Administrator');
        setUser(u.name);
        setFarmProfile(u.farmer ?? null);
      })
      .catch(() => {
        setSessionToken(null);
      })
      .finally(() => setAuthReady(true));
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);
  const notify = (x: string) => {
    setToast(x);
    window.setTimeout(() => setToast(''), 2800);
  };
  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setRole('Farmer');
      setUser('');
      setFarmProfile(null);
      setBatches([]);
      nav('/login');
    }
  };
  const add = async (body: Registration, key: string) => {
    const { data } = await api.createBatch(body, key);
    const created = data.crates.map(
      (crate) =>
        toFrontendBatch(
          { ...data, farmer: { name: user, loginId: '', farmer: farmProfile ?? undefined } },
          crate,
        ) as Batch,
    );
    setBatches((rows) => [...created, ...rows.filter((row) => row.batch !== data.batchCode)]);
    setModal(false);
    nav('/shipments');
    notify('Batch saved with ' + created.length + ' shipment' + (created.length === 1 ? '' : 's'));
  };
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <Login
            onLogin={(u) => {
              setRole(u.role === 'FARMER' ? 'Farmer' : u.role === 'RETAILER' ? 'Retailer' : 'Administrator');
              setUser(u.name);
              setFarmProfile(u.farmer ?? null);
              setAuthReady(true);
              nav('/');
            }}
          />
        }
      />
      <Route path="/register" element={<Register />} />
      <Route
        path="*"
        element={
          !authReady ? (
            <div className="panel empty">Checking your account...</div>
          ) : !sessionToken() ? (
            <Navigate to="/login" replace />
          ) : (
            <div className="shell">
              <aside className={menu ? 'sidebar open' : 'sidebar'}>
                <div className="brand">
                  <span className="logo">
                    <Leaf />
                  </span>
                  <b>
                    smarttrace<span>.</span>
                    <small>POULTRY TRACEABILITY</small>
                  </b>
                  <button className="close" onClick={() => setMenu(false)}>
                    <X />
                  </button>
                </div>
                <ProfileMenu user={user} role={role} logout={logout} />
                <nav onClick={() => setMenu(false)}>
                  <small>WORKSPACE</small>
                  <NavLink className={navClass} to="/" end>
                    <LayoutDashboard />
                    Overview
                  </NavLink>
                  <NavLink className={navClass} to="/batches">
                    <Box />
                    Chicken batches
                  </NavLink>
                  {role === 'Farmer' ? (
                    <>
                      <NavLink
                        className={navClass}
                        to="/shipments"
                      >
                        <Truck />
                        Shipments
                      </NavLink>
                      <NavLink
                        className={navClass}
                        to="/monitoring"
                      >
                        <Activity />
                        IoT monitoring
                      </NavLink>
                    </>
                  ) : role === 'Administrator' ? (
                    <NavLink
                      className={navClass}
                      to="/monitoring"
                    >
                      <Activity />
                      IoT monitoring
                    </NavLink>
                  ) : (
                    <>
                      <NavLink
                        className={navClass}
                        to="/incoming"
                      >
                        <ArrowDownLeft />
                        Incoming crates
                      </NavLink>
                      <NavLink
                        className={navClass}
                        to="/inventory"
                      >
                        <ShoppingBag />
                        Inventory & prices
                      </NavLink>
                    </>
                  )}
                  <NavLink className={navClass} to="/analytics">
                    <Activity />
                    Price analytics
                  </NavLink>
                  {role === 'Administrator' && (
                    <NavLink
                      className={navClass}
                      to="/retailer-nfc"
                    >
                      <Radio /> Retailer NFC
                    </NavLink>
                  )}
                  <NavLink className={navClass} to="/nfc">
                    <Radio />
                    Crate NFC tags
                  </NavLink>
                  <NavLink className={navClass} to="/trace">
                    <ShieldCheck />
                    Customer portal
                  </NavLink>
                  {role === 'Administrator' && (
                    <NavLink className={navClass} to="/admin">
                      <ShieldCheck />
                      Platform admin
                    </NavLink>
                  )}
                </nav>
                <div className="sidebottom">
                  <div className="health">
                    <span>● API DATA MODE</span>
                    <b>Records saved to PostgreSQL</b>
                    <small>Database API and account security enabled</small>
                  </div>
                  <button className="logout" onClick={logout}>
                    <LogOut size={16} /> Sign out
                  </button>
                  <small>SMARTTRACE · TRACE EVERY CRATE</small>
                </div>
              </aside>
              {menu && <div className="scrim" onClick={() => setMenu(false)} />}
              <main>
                <header>
                  <button className="hamb" onClick={() => setMenu(true)}>
                    <Menu />
                  </button>
                  <div>
                    Workspace <span> / </span>
                    <b>
                      {location.pathname === '/'
                        ? 'Overview'
                        : location.pathname.startsWith('/incoming/')
                          ? 'Shipment details'
                          : location.pathname === '/retailer-nfc'
                            ? 'Retailer NFC'
                            : location.pathname.slice(1)}
                    </b>
                  </div>
                  <div className="topright">
                    <span className="demo">API SESSION</span>
                    <button aria-label="Switch theme" onClick={() => setDark((v) => !v)}>
                      <Sun size={17} />
                    </button>
                    <button
                      aria-label="Help"
                      onClick={() => notify('Records refresh automatically from the API')}
                    >
                      <CircleHelp size={17} />
                    </button>
                    <span className="user">
                      {user
                        .split(' ')
                        .map((x) => x[0])
                        .join('')
                        .slice(0, 2)}
                    </span>
                  </div>
                </header>
                <div className="content">
                  {message && (
                    <p className="banner" role="status">
                      {message}
                    </p>
                  )}
                  <Routes>
                    <Route
                      path="/"
                      element={
                        role === 'Administrator' ? (
                          <>
                            <Head
                              eyebrow="ADMINISTRATION"
                              title="Supply chain overview"
                              desc="Recorded shipments, prices and device activity"
                            />
                            <div className="stats">
                              {Object.entries(summary?.counts ?? {}).map(([label, count]) => (
                                <div className="stat" key={label}>
                                  <div>{label}</div>
                                  <b>{count}</b>
                                </div>
                              ))}
                            </div>
                            <div className="panel">
                              <h2>Devices</h2>
                              {summary?.devices.map((d) => (
                                <div className="historyrow" key={d.id}>
                                  {d.id} <b>{d.recent ? 'Seen within five minutes' : 'No recent signal'}</b>{' '}
                                  {new Date(d.last).toLocaleString()}
                                </div>
                              ))}
                              {summary && !summary.devices.length && <p>No device reports yet.</p>}
                            </div>
                            <Monitoring batches={batches} />
                            <BatchTable batches={batches} />
                          </>
                        ) : (
                          <Dashboard batches={batches} role={role} user={user} onAdd={() => setModal(true)} />
                        )
                      }
                    />
                    <Route
                      path="/batches"
                      element={<BatchList batches={batches} role={role} onAdd={() => setModal(true)} />}
                    />
                    <Route
                      path="/shipments"
                      element={
                        role === 'Farmer' ? (
                          <Shipments batches={batches} set={setBatches} role={role} notify={notify} />
                        ) : (
                          <AccessDenied />
                        )
                      }
                    />
                    <Route
                      path="/incoming/:shipment"
                      element={
                        role === 'Retailer' ? (
                          <Incoming batches={batches} set={setBatches} notify={notify} />
                        ) : (
                          <AccessDenied />
                        )
                      }
                    />
                    <Route
                      path="/incoming"
                      element={
                        role === 'Retailer' ? (
                          <Incoming batches={batches} set={setBatches} notify={notify} />
                        ) : (
                          <AccessDenied />
                        )
                      }
                    />
                    <Route
                      path="/inventory"
                      element={
                        role === 'Retailer' ? (
                          <Inventory batches={batches} set={setBatches} notify={notify} />
                        ) : (
                          <AccessDenied />
                        )
                      }
                    />
                    <Route
                      path="/monitoring"
                      element={role !== 'Retailer' ? <Monitoring batches={batches} /> : <AccessDenied />}
                    />
                    <Route
                      path="/retailer-nfc"
                      element={role === 'Administrator' ? <RetailerCards /> : <AccessDenied />}
                    />
                    <Route path="/analytics" element={<Analytics batches={batches} />} />
                    <Route
                      path="/nfc"
                      element={<Nfc batches={batches} set={setBatches} canManage={role !== 'Retailer'} />}
                    />
                    <Route
                      path="/admin"
                      element={role === 'Administrator' ? <AdminUsers /> : <AccessDenied />}
                    />
                    <Route path="/trace" element={<TraceIndex batches={batches} />} />
                    <Route
                      path="/profile"
                      element={
                        role === 'Farmer' ? <FarmerProfile onSaved={setFarmProfile} /> : <AccessDenied />
                      }
                    />
                  </Routes>
                </div>
              </main>
              {modal && <BatchModal close={() => setModal(false)} save={add} profile={farmProfile} />}
              {toast && (
                <div className="toast">
                  ✓ {toast}
                  <button onClick={() => setToast('')}>
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>
          )
        }
      />
    </Routes>
  );
}
function AdminUsers() {
  const [users, setUsers] = useState<
      {
        id: string;
        email: string;
        loginId: string;
        name: string;
        role: string;
        active: boolean;
        createdAt: string;
      }[]
    >([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  useEffect(() => {
    api
      .adminUsers()
      .then((r) => setUsers(r.data))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  return (
    <>
      <Head
        eyebrow="PLATFORM ADMINISTRATION"
        title="Accounts"
        desc="Registered SmartTrace users and access roles."
      />
      {error && (
        <div className="banner">
          <div>
            <b>Could not load accounts</b>
            <span>{error}</span>
          </div>
        </div>
      )}
      <div className="panel tablepanel">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>NAME</th>
                <th>LOGIN ID</th>
                <th>EMAIL</th>
                <th>ROLE</th>
                <th>STATUS</th>
                <th>CREATED</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <b>{u.name}</b>
                  </td>
                  <td>{u.loginId}</td>
                  <td>{u.email}</td>
                  <td>{u.role}</td>
                  <td>
                    <Badge value={u.active ? 'Active' : 'Inactive'} />
                  </td>
                  <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading && <div className="empty">Loading accounts...</div>}
          {!loading && !error && !users.length && <div className="empty">No accounts found.</div>}
        </div>
      </div>
    </>
  );
}
function AccessDenied() {
  return (
    <>
      <Head
        eyebrow="ROLE ACCESS"
        title="Workspace access required"
        desc="This page is not available for your current role."
      />
      <div className="panel empty">Sign in with the appropriate workspace role to access this operation.</div>
    </>
  );
}
function Head({
  eyebrow,
  title,
  desc,
  action,
}: {
  eyebrow: string;
  title: string;
  desc: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="pagehead">
      <div>
        <small>{eyebrow}</small>
        <h1>{title}</h1>
        <p>{desc}</p>
      </div>
      {action && <div className="actions">{action}</div>}
    </div>
  );
}
function Button({
  children,
  onClick,
  primary = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  primary?: boolean;
}) {
  return (
    <button className={'btn ' + (primary ? 'primary' : '')} onClick={onClick}>
      {children}
    </button>
  );
}
function Badge({ value }: { value: string }) {
  return (
    <span className={'state ' + value.toLowerCase().replaceAll(' ', '-')}>
      <i />
      {value}
    </span>
  );
}
function Dashboard({
  batches,
  role,
  user,
  onAdd,
}: {
  batches: Batch[];
  role: Role;
  user: string;
  onAdd: () => void;
}) {
  const delivered = batches.filter((b) => b.received),
    active = batches.filter((b) => b.status === 'In transit');
  return (
    <>
      <Head
        eyebrow={`${role.toUpperCase()} WORKSPACE`}
        title={`Good morning, ${user.split(' ')[0]}`}
        desc={
          role === 'Farmer'
            ? 'Track your batches from farm dispatch through retailer reception.'
            : 'Receive farm deliveries, manage stock, and keep a clear price history.'
        }
        action={
          role === 'Farmer' ? (
            <Button primary onClick={onAdd}>
              <Plus /> Register batch
            </Button>
          ) : undefined
        }
      />
      {role === 'Retailer' ? (
        <MyCard />
      ) : (
        <div className="banner">
          <Cloud />
          <div>
            <b>Database-connected workspace</b>
            <span>
              Accounts and supply-chain records are served by the API. Telemetry updates automatically.
            </span>
          </div>
        </div>
      )}
      <div className="stats">
        {(role === 'Farmer'
          ? [
              ['Registered batches', new Set(batches.map((b) => b.batch)).size, Box],
              ['In transit', active.length, Truck],
              ['Retailer received', delivered.length, PackageCheck],
              ['Registered crates', batches.length, Box],
            ]
          : [
              [
                'Incoming crates',
                batches.filter((b) => !b.received && b.backendShipmentId).length,
                ArrowDownLeft,
              ],
              ['Received crates', delivered.length, PackageCheck],
              [
                'Available stock',
                delivered.reduce((a, b) => a + b.quantity, 0).toLocaleString() + ' birds',
                ShoppingBag,
              ],
              ['Prices recorded', delivered.reduce((a, b) => a + b.prices.length, 0), Activity],
            ]
        ).map(([a, b, I]: any) => (
          <div className="stat" key={a}>
            <div>
              {a}
              <span>
                <I />
              </span>
            </div>
            <b>{b}</b>
            <small>Across your workspace</small>
          </div>
        ))}
      </div>
      {role === 'Retailer' && (
        <div className="panel retailer-deliveries">
          <div className="panelhead">
            <div>
              <h2>Incoming crates</h2>
              <p>Each shipment is received separately.</p>
            </div>
            <NavLink to="/incoming">View incoming</NavLink>
          </div>
          {batches
            .filter((b) => b.backendShipmentId && !b.received)
            .map((b) => (
              <NavLink className="historyrow" key={b.id} to={'/incoming/' + b.backendShipmentId}>
                <div>
                  <b>
                    {b.batch} / {b.id}
                  </b>
                  <p>
                    {b.shipmentCode} - {b.farmer}
                  </p>
                </div>
                <span>
                  {b.quantity} birds / {b.weight} kg
                </span>
                <Badge value={b.status === 'Registered' ? 'READY' : b.status} />
              </NavLink>
            ))}
          {!batches.some((b) => b.backendShipmentId && !b.received) && <p>No pending deliveries.</p>}
        </div>
      )}
      <div className="grid">
        {(() => {
          const c = batches.find((b) => b.readings.some((r) => r.temp != null));
          return c ? (
            <Graph
              title={'Temperature (C) - ' + c.id}
              data={c.readings.map((r) => ({ time: r.time, value: r.temp }))}
            />
          ) : (
            <div className="panel empty">No temperature readings recorded.</div>
          );
        })()}
        <div className="panel">
          <div className="panelhead">
            <div>
              <h2>Recent activity</h2>
              <p>Latest recorded supply events</p>
            </div>
          </div>
          {batches.slice(0, 4).map((b) => (
            <div className="alertrow" key={b.id}>
              <span>
                <PackageCheck />
              </span>
              <div>
                <b>{b.history.at(-1)}</b>
                <small>
                  {b.id} · {b.batch}
                </small>
              </div>
              <Badge value={b.status} />
            </div>
          ))}
        </div>
      </div>
      <div className="panel tablepanel">
        <div className="panelhead">
          <div>
            <h2>{role === 'Farmer' ? 'Your chicken batches' : 'Recent deliveries'}</h2>
            <p>Crate, origin and fulfillment status</p>
          </div>
          <NavLink to="/batches">View all →</NavLink>
        </div>
        <BatchTable batches={batches.slice(0, 5)} showPrices={role === 'Retailer'} />
      </div>
    </>
  );
}
function BatchTable({ batches, showPrices = false }: { batches: Batch[]; showPrices?: boolean }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>BATCH / CRATE</th>
            <th>FARM / ORIGIN</th>
            <th>RETAILER / DESTINATION</th>
            <th>QUANTITY</th>
            <th>STATUS</th>
            <th>WEIGHT</th>
            {showPrices && <th>SELLING PRICE</th>}
          </tr>
        </thead>
        <tbody>
          {batches.map((b) => (
            <tr key={b.id}>
              <td>
                <b>{b.batch}</b>
                <small>{b.id}</small>
                <small>{b.shipmentCode}</small>
              </td>
              <td>
                <b>{b.farmer}</b>
                <small>{b.origin}</small>
              </td>
              <td>
                {b.retailer}
                <small>{b.destination}</small>
              </td>
              <td>
                {(b.originalQuantity ?? b.quantity).toLocaleString()} birds
                {b.received && <small>{b.quantity} available</small>}
              </td>
              <td>
                <Badge value={b.shipmentCode && b.status === 'Registered' ? 'READY' : b.status} />
              </td>
              <td>{b.weight} kg</td>
              {showPrices && <td>{b.price === null ? 'Not priced' : `INR ${b.price}/kg`}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {!batches.length && <div className="empty">No matching batches yet.</div>}
    </div>
  );
}
function BatchList({ batches, role, onAdd }: { batches: Batch[]; role: Role; onAdd: () => void }) {
  const [q, setQ] = useState('');
  const list = batches.filter((b) =>
    `${b.batch} ${b.id} ${b.farmer} ${b.origin}`.toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <>
      <Head
        eyebrow="BATCH MANAGEMENT"
        title="Chicken batches"
        desc="Follow each crate, its retailer and delivery status."
        action={
          role === 'Farmer' ? (
            <Button primary onClick={onAdd}>
              <Plus /> Register batch
            </Button>
          ) : undefined
        }
      />
      <div className="panel tablepanel">
        <div className="toolbar">
          <div className="input-search">
            <Search />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search batches, crates, farms"
            />
          </div>
        </div>
        <BatchTable batches={list} />
      </div>
    </>
  );
}
function Shipments({
  batches,
  set,
  role,
  notify,
}: {
  batches: Batch[];
  set: React.Dispatch<React.SetStateAction<Batch[]>>;
  role: Role;
  notify: (m: string) => void;
}) {
  const pending = batches.filter(
    (b) => (b.backendShipmentId && b.status === 'Registered') || b.status === 'In transit',
  );
  const dispatch = async (b: Batch) => {
    if (!b.backendShipmentId) {
      notify('Shipment details were not returned by the server. Refresh and try again.');
      return;
    }
    try {
      await api.dispatch(b.backendShipmentId);
      set((v) =>
        v.map((x) =>
          x.id === b.id
            ? {
                ...x,
                status: 'In transit',
                dispatchDate: new Date().toISOString(),
                history: [...x.history, 'Shipment dispatched'],
              }
            : x,
        ),
      );
      notify('Shipment dispatched');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Dispatch failed');
    }
  };
  return (
    <>
      <Head
        eyebrow="FARM OPERATIONS"
        title="Shipment dispatch"
        desc="Dispatch registered crates to their assigned retailer. Farmer records are locked after dispatch."
      />
      <div className="panel tablepanel">
        <div className="panelhead">
          <div>
            <h2>Ready and active shipments</h2>
            <p>Dispatch changes are recorded in the database.</p>
          </div>
        </div>
        <BatchTable batches={pending} />
        <div className="ship-actions">
          {pending.map((b) => (
            <div key={b.id}>
              <span>
                <b>{b.id}</b>
                <small>
                  {b.destination} - {b.quantity} birds
                </small>
              </span>
              {b.status === 'Registered' ? (
                <button className="btn primary" onClick={() => void dispatch(b)}>
                  <Truck /> Dispatch crate
                </button>
              ) : (
                <Badge value="In transit" />
              )}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
function Incoming({
  batches,
  set,
  notify,
}: {
  batches: Batch[];
  set: React.Dispatch<React.SetStateAction<Batch[]>>;
  notify: (m: string) => void;
}) {
  const { shipment } = useParams();
  const incoming = batches.filter((b) =>
    shipment ? b.backendShipmentId === shipment : !!b.backendShipmentId && !b.received,
  );
  const [receiving, setReceiving] = useState(false);
  const receive = async (b: Batch) => {
    if (receiving) return;
    if (!b.backendShipmentId) {
      notify('No active database shipment is linked to this crate.');
      return;
    }
    try {
      setReceiving(true);
      await api.receive(b.backendShipmentId);
      set((v) =>
        v.map((x) =>
          x.id === b.id
            ? {
                ...x,
                received: true,
                status: 'Delivered',
                history: [...x.history, 'Delivery received and confirmed by retailer'],
              }
            : x,
        ),
      );
      notify('Delivery receipt saved');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not confirm delivery');
    } finally {
      setReceiving(false);
    }
  };
  return (
    <>
      <Head
        eyebrow="RETAILER OPERATIONS"
        title="Incoming crates"
        desc="Review assigned crates and confirm each delivery after dispatch."
      />
      <div className="grid incoming-grid">
        {incoming.map((b) => (
          <div className="panel incoming" key={b.id}>
            <div className="panelhead">
              <div>
                <span className="eyebrow">{b.batch}</span>
                <h2>
                  {b.farmer} to {b.retailer}
                </h2>
              </div>
              <Badge value={b.status} />
            </div>
            <div className="detailgrid">
              <span>
                Shipment<b>{b.shipmentCode}</b>
              </span>
              <span>
                Destination<b>{b.destination}</b>
              </span>
              <span>
                Crate<b>{b.id}</b>
              </span>
              <span>
                Shipment status<b>{b.status === 'Registered' ? 'Ready for dispatch' : b.status}</b>
              </span>
              <span>
                Origin<b>{b.origin}</b>
              </span>
              <span>
                Quantity
                <b>
                  {b.quantity} birds - {b.weight} kg
                </b>
              </span>
              <span>
                Dispatch date
                <b>
                  {b.status === 'Registered' ? 'Not dispatched' : new Date(b.dispatchDate).toLocaleString()}
                </b>
              </span>
              <span>
                Vehicle<b>{b.vehicle === 'Not dispatched' ? 'Not recorded' : b.vehicle}</b>
              </span>
            </div>
            {shipment ? (
              <>
                <Link to="/incoming">All incoming shipments</Link>
                {b.status === 'In transit' && (
                  <button className="btn primary" disabled={receiving} onClick={() => void receive(b)}>
                    <PackageCheck /> {receiving ? 'Receiving...' : 'Confirm physical receipt'}
                  </button>
                )}
              </>
            ) : (
              <Link className="btn primary" to={'/incoming/' + b.backendShipmentId}>
                Shipment details
              </Link>
            )}
          </div>
        ))}
        {!incoming.length && (
          <div className="panel empty">No incoming deliveries. Dispatched batches will appear here.</div>
        )}
      </div>
      <div className="banner">
        <ShieldCheck />
        <div>
          <b>Receipt confirmation is recorded</b>
          <span>
            Farmer origin, crate identity and dispatch details cannot be edited in the retailer workspace.
          </span>
        </div>
      </div>
    </>
  );
}
function Inventory({
  batches,
  set,
  notify,
}: {
  batches: Batch[];
  set: React.Dispatch<React.SetStateAction<Batch[]>>;
  notify: (m: string) => void;
}) {
  const items = batches.filter((b) => b.received);
  const update = (id: string, key: 'price' | 'quantity', value: number) =>
    set((v) => v.map((x) => (x.id === id ? { ...x, [key]: value } : x)));
  const saveStock = async (b: Batch) => {
    if (!b.backendId) return;
    try {
      await api.updateStock(b.backendId, b.quantity);
      notify('Stock updated');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Stock update failed');
    }
  };
  const savePrice = async (b: Batch) => {
    if (!b.backendId || b.price === null || b.price === b.prices.at(-1)?.value) return;
    if (b.price <= 0) {
      notify('Enter a positive selling price');
      return;
    }
    try {
      const result = (await api.addPrice(b.backendId, b.price)) as { data: { createdAt: string } };
      set((v) =>
        v.map((x) =>
          x.id === b.id
            ? {
                ...x,
                prices: [...x.prices, { value: b.price!, at: result.data.createdAt }],
                history: [...x.history, 'Retail selling price updated'],
              }
            : x,
        ),
      );
      notify('Selling price saved');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Price update failed');
    }
  };
  return (
    <>
      <Head
        eyebrow="RETAILER OPERATIONS"
        title="Inventory & pricing"
        desc="Manage received stock and record actual selling prices with timestamps."
      />
      <div className="banner">
        <ShieldCheck />
        <div>
          <b>Farmer and shipment records are read-only</b>
          <span>
            Retailers can edit received quantity and selling price. Each price update is added to the history.
          </span>
        </div>
      </div>
      <div className="panel tablepanel">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>BATCH / CRATE</th>
                <th>FARM / ORIGIN</th>
                <th>ORIGINAL / WEIGHT</th>
                <th>STOCK · BIRDS</th>
                <th>FARM PURCHASE ₹/KG</th>
                <th>SELLING PRICE ₹/KG</th>
                <th>PRICE UPDATES</th>
              </tr>
            </thead>
            <tbody>
              {items.map((b) => (
                <tr key={b.id}>
                  <td>
                    <b>{b.batch}</b>
                    <small>{b.id}</small>
                  </td>
                  <td>
                    {b.farmer}
                    <small>{b.origin}</small>
                  </td>
                  <td>
                    {b.originalQuantity ?? b.quantity} birds<small>{b.weight} kg</small>
                  </td>
                  <td>
                    <input
                      className="cell-input"
                      aria-label={`Stock ${b.id}`}
                      type="number"
                      min="0"
                      value={b.quantity}
                      onChange={(e) => update(b.id, 'quantity', Number(e.target.value))}
                      onBlur={() => void saveStock(b)}
                    />
                  </td>
                  <td>{b.purchasePrice === null ? 'Not recorded' : `₹${b.purchasePrice}`}</td>
                  <td>
                    <input
                      className="cell-input"
                      aria-label={`Selling price ${b.id}`}
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={b.price ?? ''}
                      placeholder="Enter price"
                      onChange={(e) => update(b.id, 'price', e.target.value ? Number(e.target.value) : 0)}
                      onBlur={() => void savePrice(b)}
                    />
                  </td>
                  <td>{b.prices.length} recorded</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!items.length && (
            <div className="empty">Confirm an incoming delivery to start managing stock.</div>
          )}
        </div>
      </div>
      <div className="panel simple">
        <h2>Price history</h2>
        {items.flatMap((b) =>
          b.prices.map((p, i) => (
            <div className="historyrow" key={`${b.id}-${i}`}>
              <span>
                {b.batch} · {b.id}
              </span>
              <b>₹{p.value}/kg</b>
              <small>{new Date(p.at).toLocaleString()}</small>
            </div>
          )),
        )}
        {!items.some((b) => b.prices.length) && <p>No retailer selling prices recorded yet.</p>}
      </div>
    </>
  );
}
function LocationHistory({ crate }: { crate: Batch }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.live>>>();
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let active = true,
      timer: number;
    async function refresh() {
      try {
        const next = await api.live(crate.id);
        if (!active) return;
        setData(next);
        setError((old) => (old === 'Unable to refresh device status' ? '' : old));
        if (pending && next.requestId !== pending) {
          setPending('');
          setError('Request expired');
        }
      } catch {
        if (active) setError('Unable to refresh device status');
      }
      if (active) timer = window.setTimeout(refresh, pending && data?.state === 'pending' ? 2000 : 5000);
    }
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [crate.id, pending, data?.state]);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      setPending('');
      if (data?.state === 'pending' || pending !== data?.requestId)
        setError('Request timed out');
    }, 65000);
    return () => window.clearTimeout(timer);
  }, [pending, data?.state, data?.requestId]);
  async function fetchFix() {
    setSending(true);
    setError('');
    try {
      setPending((await api.fetchFix(crate.id)).requestId);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }
  const rows =
    data?.locations.map((g) => ({
      lat: g.latitude,
      lng: g.longitude,
      time: g.recordedAt,
      manual: g.manual,
    })) ?? [...(crate.gps ?? [])].reverse();
  const latest = rows[0];
  const waiting = sending || data?.state === 'pending' || (!!pending && pending !== data?.requestId);
  const message =
    waiting && data && !data.connected
      ? 'Connection lost. Waiting for device...'
      : waiting
        ? 'Waiting for a fresh GPS fix...'
        : pending && data?.state === 'success' && data.locations.some((g) => g.requestId === pending)
          ? 'Live location received'
          : data?.state === 'unavailable'
            ? 'GPS unavailable'
            : data?.state === 'timeout'
              ? 'Request timed out'
              : '';
  return (
    <div className="panel">
      <div className="gps-head">
        <h2>Location history</h2>
        <button className="btn primary" disabled={waiting || !data?.connected} onClick={fetchFix}>
          <Search size={16} />
          Fetch live location
        </button>
      </div>
      <div className="gps-status" role="status">
        <b>{!data ? 'Checking device...' : data.connected ? 'Device online' : 'Device offline'}</b>
        <span>Latest location | {latest ? latest.lat + ', ' + latest.lng : 'Unavailable'}</span>
        <span>
          Last successful GPS update | {latest ? new Date(latest.time).toLocaleString() : 'Unavailable'}
        </span>
        <span>
          Next automatic update | {data?.nextAuto ? new Date(data.nextAuto).toLocaleString() : 'Unknown'}
        </span>
        <strong>{error || message}</strong>
      </div>
      {rows.map((g, i) => (
        <div className="historyrow gps-row" key={i}>
          <GpsLocation point={g} digits={4} />
          <b>{new Date(g.time).toLocaleString()}</b>
          <small>{g.manual ? 'Manual' : 'Automatic'}</small>
        </div>
      ))}
      {!rows.length && <div className="empty">No GPS locations have been received for this crate.</div>}
    </div>
  );
}
function Monitoring({ batches }: { batches: Batch[] }) {
  const tracked = batches,
    [id, setId] = useState(tracked[0]?.id || '');
  const c = tracked.find((b) => b.id === id) || tracked[0];
  if (!c)
    return (
      <>
        <Head
          eyebrow="IOT MONITORING"
          title="Crate telemetry"
          desc="No sensor readings are recorded for your crates."
        />
        <div className="panel empty">Sensor data will appear here when a device posts readings.</div>
      </>
    );
  const readings = c.readings;
  return (
    <>
      <Head
        eyebrow="IOT MONITORING"
        title="Crate telemetry"
        desc="Temperature, humidity and GPS history for the selected crate."
        action={
          <select value={c.id} onChange={(e) => setId(e.target.value)}>
            {tracked.map((x) => (
              <option key={x.id} value={x.id}>
                {x.id} · {x.batch}
              </option>
            ))}
          </select>
        }
      />
      <div className="banner">
        <Radio />
        <div>
          <b>Stored device readings</b>
          <span>Only measurements submitted to the API appear here.</span>
        </div>
        <strong>AUTO REFRESH</strong>
      </div>
      <div className="stats three">
        {[
          ['Temperature', `${readings.at(-1)?.temp ?? '--'} °C`, Thermometer],
          ['Humidity', `${readings.at(-1)?.humidity ?? '--'} %`, Waves],
          ['Last update', readings.at(-1)?.time || '—', Clock3],
        ].map(([a, b, I]: any) => (
          <div className="stat" key={a}>
            <div>
              {a}
              <span>
                <I />
              </span>
            </div>
            <b>{b}</b>
            <small>Latest stored record · {c.id}</small>
          </div>
        ))}
      </div>
      <div className="grid">
        <Graph title="Temperature · °C" data={readings.map((r) => ({ time: r.time, value: r.temp }))} />
        <Graph title="Humidity · %" data={readings.map((r) => ({ time: r.time, value: r.humidity }))} />
      </div>
      <LocationHistory key={c.id} crate={c} />
    </>
  );
}
function Graph({ title, data }: { title: string; data: { time: string; value: number | null }[] }) {
  return (
    <div className="panel chart">
      <h2>{title}</h2>
      <p>Stored readings · {data.length} records</p>
      <div className="chartbox">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
            <CartesianGrid stroke="var(--line)" />
            <XAxis dataKey="time" />
            <YAxis />
            <Tooltip />
            <Area dataKey="value" stroke="#5fd4a0" fill="#5fd4a033" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
function Analytics({ batches }: { batches: Batch[] }) {
  const priceData = batches.flatMap((b) =>
    b.prices.map((p, i) => ({
      time: new Date(p.at).toLocaleDateString(),
      value: p.value,
      label: b.batch,
      retailer: b.retailer,
    })),
  );
  return (
    <>
      <Head
        eyebrow="PRICE ANALYTICS"
        title="Recorded price history"
        desc="Compare only prices entered by farmers and retailers. Estimates require sufficient real history."
      />
      <div className="banner">
        <Activity />
        <div>
          <b>Recorded prices only</b>
          <span>No future trend is shown because this workspace has insufficient historical data.</span>
        </div>
      </div>
      <div className="panel chart">
        <h2>Retail selling price · ₹/kg</h2>
        <p>
          {priceData.length} actual retailer price record{priceData.length === 1 ? '' : 's'}
        </p>
        {priceData.length ? (
          <div className="chartbox">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={priceData}>
                <CartesianGrid stroke="var(--line)" />
                <XAxis dataKey="time" />
                <YAxis />
                <Tooltip />
                <Area dataKey="value" name="Recorded ₹/kg" stroke="#5fd4a0" fill="#5fd4a033" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="empty">
            No selling prices have been entered. Prices will appear here after a retailer records them.
          </div>
        )}
      </div>
      <div className="panel simple">
        <h2>Batch price comparison</h2>
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>BATCH</th>
                <th>RETAILER</th>
                <th>FARM PURCHASE ₹/KG</th>
                <th>ACTUAL SELLING ₹/KG</th>
                <th>PRICE HISTORY</th>
              </tr>
            </thead>
            <tbody>
              {batches
                .filter((b) => b.purchasePrice !== null || b.prices.length)
                .map((b) => (
                  <tr key={b.id}>
                    <td>
                      {b.batch}
                      <small>{b.id}</small>
                    </td>
                    <td>{b.retailer}</td>
                    <td>{b.purchasePrice === null ? 'Not recorded' : `₹${b.purchasePrice}`}</td>
                    <td>{b.price === null ? 'Not recorded' : `₹${b.price}`}</td>
                    <td>{b.prices.length} records</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
function Nfc({
  batches,
  set,
  canManage,
}: {
  batches: Batch[];
  set: React.Dispatch<React.SetStateAction<Batch[]>>;
  canManage: boolean;
}) {
  const [show, setShow] = useState(false),
    [editing, setEditing] = useState<Batch | null>(null),
    [uid, setUid] = useState(''),
    [crate, setCrate] = useState(''),
    [error, setError] = useState('');
  const openNew = () => {
    setEditing(null);
    setUid('');
    setCrate(batches.find((b) => !b.nfc)?.backendId || '');
    setError('');
    setShow(true);
  };
  const openEdit = (b: Batch) => {
    setEditing(b);
    setUid(b.nfc);
    setCrate(b.backendId || b.id);
    setError('');
    setShow(true);
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = uid.trim().toUpperCase();
    if (!normalized) {
      setError('Enter an NFC UID.');
      return;
    }
    if (batches.some((b) => b.nfc.toUpperCase() === normalized && b.id !== editing?.id)) {
      setError('This NFC UID is already registered.');
      return;
    }
    const target = batches.find((b) => (b.backendId || b.id) === crate);
    if (!target) {
      setError('Select a crate to assign this tag to.');
      return;
    }
    if (!editing && target.nfc) {
      setError('This crate already has an NFC tag. Tag reassignment is disabled.');
      return;
    }
    try {
      if (editing) await api.updateTag(editing.nfc, normalized);
      else await api.registerTag(normalized, target.backendId!);
      set(
        batches.map((b) =>
          b.id === target.id
            ? {
                ...b,
                nfc: normalized,
                nfcActive: true,
                history: editing ? b.history : [...b.history, 'NFC tag assigned to crate'],
              }
            : b,
        ),
      );
      setShow(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save NFC tag');
    }
  };
  return (
    <>
      <Head
        eyebrow="CRATE IDENTITY"
        title="NFC tag registry"
        desc="Register a tag UID and assign it to a crate. Public URLs resolve using the tag identifier."
        action={
          canManage ? (
            <Button primary onClick={openNew}>
              <Plus /> Add record
            </Button>
          ) : undefined
        }
      />
      <div className="banner">
        <Radio />
        <div>
          <b>Tag writing depends on device support</b>
          <span>
            Web NFC is available only on some browsers and phones. This workspace stores UID mappings;
            physical tags are not written here.
          </span>
        </div>
        <strong>IDENTIFIER ONLY</strong>
      </div>
      <div className="panel tablepanel">
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>NFC TAG UID</th>
                <th>CRATE ID</th>
                <th>BATCH ID</th>
                <th>PUBLIC TRACE LINK</th>
                <th>SCAN HISTORY</th>
                <th>STATUS</th>
                {canManage && <th>ACTIONS</th>}
              </tr>
            </thead>
            <tbody>
              {batches
                .filter((b) => b.nfc)
                .map((b) => (
                  <tr key={b.id}>
                    <td>
                      <b>{b.nfc}</b>
                    </td>
                    <td>{b.id}</td>
                    <td>{b.batch}</td>
                    <td>
                      <NavLink className="link" to={`/trace/${encodeURIComponent(b.nfc)}`}>
                        Open trace
                      </NavLink>
                    </td>
                    <td>{b.nfcScans?.length || 0} scans</td>
                    <td>
                      <Badge value={b.nfcActive === false ? 'Inactive' : b.status} />
                    </td>
                    <td>
                      {canManage && (
                        <>
                          <button className="link" onClick={() => openEdit(b)}>
                            Edit
                          </button>{' '}
                          |{' '}
                          <button
                            className="link"
                            disabled={b.nfcActive === false}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Deactivate ${b.nfc}? Customers will no longer be able to open its trace page.`,
                                )
                              )
                                api
                                  .deactivateTag(b.nfc)
                                  .then(() =>
                                    set(batches.map((x) => (x.id === b.id ? { ...x, nfcActive: false } : x))),
                                  )
                                  .catch((err) => setError(err.message));
                            }}
                          >
                            Deactivate
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!batches.some((b) => b.nfc) && (
            <div className="empty">No NFC tags registered. Add a record to link a tag with a crate.</div>
          )}
        </div>
      </div>
      {canManage && show && (
        <div className="backdrop">
          <form className="modal" onSubmit={save}>
            <div className="modalhead">
              <div>
                <small className="eyebrow">NFC REGISTRY</small>
                <h2>{editing ? 'Edit NFC tag' : 'Register NFC tag'}</h2>
              </div>
              <button type="button" onClick={() => setShow(false)}>
                <X />
              </button>
            </div>
            <p>Each UID can be registered once and assigned to one crate.</p>
            {!editing && <RfidReader onScan={setUid} />}
            <label>
              NFC Tag UID
              <input
                required
                value={uid}
                onChange={(e) => setUid(e.target.value)}
                placeholder="e.g. NT-8392-AF"
              />
            </label>
            <label>
              Assign to crate
              <select
                required
                value={crate}
                disabled={Boolean(editing)}
                onChange={(e) => setCrate(e.target.value)}
              >
                <option value="">Choose an untagged crate</option>
                {batches
                  .filter((b) => (editing ? b.id === editing.id : !b.nfc))
                  .map((b) => (
                    <option key={b.id} value={b.backendId || b.id}>
                      {b.id} - {b.batch} - {b.farmer}
                    </option>
                  ))}
              </select>
            </label>
            {editing && <p className="subtle">The crate assignment is locked to prevent tag reassignment.</p>}
            {error && <p className="form-error">{error}</p>}
            <div className="modalactions">
              <Button onClick={() => setShow(false)}>Cancel</Button>
              <button className="btn primary">
                <Plus /> {editing ? 'Save changes' : 'Register and assign'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
function TraceIndex({ batches }: { batches: Batch[] }) {
  return (
    <>
      <Head
        eyebrow="PUBLIC TRACEABILITY"
        title="Customer trace portal"
        desc="Scan a retailer card or look up a delivered crate by its tag UID."
        action={
          <Link className="btn" to="/trace-search">
            Search by NFC UID
          </Link>
        }
      />
      <div className="panel simple">
        <h2>Public crate links</h2>
        <p>
          Opening a link shows recorded batch, farmer, shipment, retailer, sensor and actual selling price
          history.
        </p>
        {batches
          .filter((b) => b.nfc)
          .map((b) => (
            <div className="historyrow" key={b.id}>
              <span>
                <Radio /> {b.nfc} · {b.batch}
              </span>
              <NavLink className="link" to={`/trace/${encodeURIComponent(b.nfc)}`}>
                Preview customer page →
              </NavLink>
            </div>
          ))}
        {!batches.some((b) => b.nfc) && (
          <div className="empty">No NFC tags are available to preview yet.</div>
        )}
      </div>
    </>
  );
}
function Login({ onLogin }: { onLogin: (user: ApiUser) => void }) {
  const [role, setRole] = useState<Role>('Administrator'),
    [id, setId] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await api.login(id.trim(), password);
      const wanted = role === 'Farmer' ? 'FARMER' : role === 'Retailer' ? 'RETAILER' : 'ADMIN';
      if (result.user.role !== wanted) {
        await api.logout();
        setError('This account does not have the selected access type.');
        return;
      }
      onLogin(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="loginpage">
      <div className="loginbrand">
        <Leaf />
        <b>
          smarttrace<span>.</span>
        </b>
      </div>
      <div className="login-card">
        <span className="eyebrow">SUPPLY CHAIN WORKSPACE</span>
        <h1>Welcome back</h1>
        <p>Sign in with your registered account.</p>
        <div className="role-switch">
          <button
            type="button"
            className={role === 'Farmer' ? 'active' : ''}
            onClick={() => setRole('Farmer')}
          >
            <Leaf /> Farmer
          </button>
          <button
            type="button"
            className={role === 'Retailer' ? 'active' : ''}
            onClick={() => setRole('Retailer')}
          >
            <ShoppingBag /> Retailer
          </button>
          <button
            type="button"
            className={role === 'Administrator' ? 'active' : ''}
            onClick={() => setRole('Administrator')}
          >
            <ShieldCheck /> Admin
          </button>
        </div>
        <form onSubmit={submit}>
          <label>
            Email or Login ID
            <input
              required
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder="Enter your registered ID"
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button disabled={busy} className="btn primary login-submit">
            {busy ? 'Signing in...' : 'Sign in'} <ArrowRight />
          </button>
        </form>
        <div className="local-note">
          <ShieldCheck /> Accounts are verified by the SmartTrace API.
        </div>
        <p className="login-foot">
          <Link to="/register">Register a farmer or retailer account</Link>
        </p>
      </div>
    </div>
  );
}
function Register() {
  const [role, setRole] = useState<'FARMER' | 'RETAILER'>('FARMER'),
    [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [phone, setPhone] = useState(''),
    [password, setPassword] = useState(''),
    [confirmPassword, setConfirmPassword] = useState(''),
    [business, setBusiness] = useState(''),
    [location, setLocation] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.register({
        name,
        email,
        phone,
        password,
        confirmPassword,
        role,
        location,
        ...(role === 'FARMER' ? { farmName: business } : { businessName: business }),
      });
      window.location.assign('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="loginpage">
      <div className="loginbrand">
        <Leaf />
        <b>
          smarttrace<span>.</span>
        </b>
      </div>
      <form className="login-card" onSubmit={submit}>
        <span className="eyebrow">CREATE ACCOUNT</span>
        <h1>Join SmartTrace</h1>
        <p>Register a farmer or retailer account.</p>
        <div className="role-switch">
          <button
            type="button"
            className={role === 'FARMER' ? 'active' : ''}
            onClick={() => setRole('FARMER')}
          >
            Farmer
          </button>
          <button
            type="button"
            className={role === 'RETAILER' ? 'active' : ''}
            onClick={() => setRole('RETAILER')}
          >
            Retailer
          </button>
        </div>
        <label>
          Full name
          <input
            autoComplete="name"
            required
            minLength={2}
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Email address
          <input
            autoComplete="email"
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Phone number
          <input
            autoComplete="tel"
            type="tel"
            required
            minLength={7}
            maxLength={25}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98765 43210"
          />
        </label>
        <label>
          Password
          <input
            autoComplete="new-password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 12 characters"
          />
        </label>
        <label>
          Confirm password
          <input
            autoComplete="new-password"
            type="password"
            required
            minLength={12}
            maxLength={128}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </label>
        <label>
          {role === 'FARMER' ? 'Farm name' : 'Business/shop name'}
          <input
            required
            minLength={2}
            maxLength={120}
            value={business}
            onChange={(e) => setBusiness(e.target.value)}
          />
        </label>
        <label>
          {role === 'FARMER' ? 'Farm location' : 'Shop address'}
          <input
            required
            minLength={2}
            maxLength={180}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button disabled={busy} className="btn primary login-submit">
          {busy ? 'Creating account...' : 'Create account'}
        </button>
        <p className="login-foot">
          <Link to="/login">Return to sign in</Link>
        </p>
      </form>
    </div>
  );
}
function ProfileMenu({ user, role, logout }: { user: string; role: Role; logout: () => void }) {
  const [open, setOpen] = useState(false),
    [loginId, setLoginId] = useState(''),
    [email, setEmail] = useState(''),
    ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    api
      .me()
      .then((r) => {
        setLoginId(r.user.loginId);
        setEmail(r.user.email);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    const outside = (e: MouseEvent) => {
        if (!ref.current?.contains(e.target as Node)) setOpen(false);
      },
      escape = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setOpen(false);
      };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  return (
    <div className="profile-wrap" ref={ref}>
      <button className="profile" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>
          {user
            .split(' ')
            .map((x) => x[0])
            .join('')
            .slice(0, 2)}
        </span>
        <div>
          <b>{user}</b>
          <small>{role} workspace</small>
        </div>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="profile-dropdown">
          <div className="profile-info">
            <b>{user}</b>
            <small>{role}</small>
            <small>Login ID: {loginId || 'Loading...'}</small>
            <small>{email}</small>
          </div>
          {role === 'Farmer' && (
            <NavLink to="/profile" onClick={() => setOpen(false)}>
              Farmer profile
            </NavLink>
          )}
          <button
            onClick={() => {
              setOpen(false);
              logout();
            }}
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
function FarmerProfile({ onSaved }: { onSaved: (p: { farmName: string; location: string }) => void }) {
  const [form, setForm] = useState({ farmName: '', location: '' }),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState('');
  useEffect(() => {
    api
      .me()
      .then((r) =>
        setForm({ farmName: r.user.farmer?.farmName ?? '', location: r.user.farmer?.location ?? '' }),
      )
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      const r = await api.updateFarmerProfile({
        farmName: form.farmName.trim(),
        location: form.location.trim(),
      });
      onSaved(r.data);
      setSuccess('Farmer profile saved.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save farmer profile');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Head
        eyebrow="FARMER ACCOUNT"
        title="Farmer profile"
        desc="Maintain the verified farm name and location used on your batch records."
      />
      <form className="panel profile-form" onSubmit={submit}>
        {loading ? (
          <div className="empty">Loading farmer profile...</div>
        ) : (
          <>
            <label>
              Farm name
              <input
                required
                minLength={2}
                maxLength={120}
                value={form.farmName}
                onChange={(e) => setForm({ ...form, farmName: e.target.value })}
              />
            </label>
            <label>
              Farm location
              <input
                required
                minLength={2}
                maxLength={180}
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </label>
            {error && <p className="form-error">{error}</p>}
            {success && <p className="success-msg">{success}</p>}
            <button disabled={busy} className="btn primary">
              {busy ? 'Saving...' : 'Save profile'}
            </button>
          </>
        )}
      </form>
    </>
  );
}
export default App;

function GpsLocation({
  point,
  digits,
}: {
  point: { lat: number | string; lng: number | string };
  digits: number;
}) {
  const { lat, lng } = point;
  const href = googleMapsUrl(lat, lng);
  if (!href)
    return (
      <span>
        <MapPin /> Invalid coordinates
      </span>
    );

  const label = 'View location on Google Maps';
  return (
    <span className="gps-point">
      <a href={href} target="_blank" rel="noopener noreferrer" title={label} className="maps-link">
        View on Maps
      </a>
      {Number(lat).toFixed(digits)}, {Number(lng).toFixed(digits)}
    </span>
  );
}
