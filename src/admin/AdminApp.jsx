import { useCallback, useEffect, useState } from 'react';
import { Inbox, KeyRound, LogOut, Server, Star, Users } from 'lucide-react';
import { api } from '../api.js';
import RequestsPanel from './RequestsPanel.jsx';
import HostsPanel from './HostsPanel.jsx';
import UsersPanel from './UsersPanel.jsx';
import PasswordForm from './PasswordForm.jsx';
import { Button, ErrorNote, Field, Panel, inputClass } from './ui.jsx';

function Shell({ children }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <h1 className="mb-6 text-center text-2xl font-bold">
          <span className="text-pumpkin-400">Pumpkin</span> hosts admin
        </h1>
        <Panel className="p-6">{children}</Panel>
        <p className="mt-4 text-center text-sm">
          <a href="/" className="text-stone-500 hover:text-stone-300">
            ← Back to the site
          </a>
        </p>
      </div>
    </div>
  );
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await api('/auth/login', { method: 'POST', body: { username, password } });
      onLogin(d.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Shell>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Username">
          <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Password">
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" variant="primary" busy={busy} disabled={!username || !password} className="w-full">
          Log in
        </Button>
      </form>
    </Shell>
  );
}

// PHP hosting only: there's no console to print a first password, so the first admin is made here.
function Setup({ onDone }) {
  const [setupKey, setSetupKey] = useState('');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const valid = setupKey && username.length >= 3 && password.length >= 10 && password === confirm;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      const d = await api('/auth/setup', { method: 'POST', body: { setupKey, username, password } });
      onDone(d.user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Shell>
      <h2 className="mb-1 font-semibold">Create the first admin</h2>
      <p className="mb-4 text-sm text-stone-400">
        Enter the setup key from <code className="text-stone-300">api/config.php</code>. This page goes away once an
        admin exists.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Setup key">
          <input autoFocus value={setupKey} onChange={(e) => setSetupKey(e.target.value)} className={`${inputClass} font-mono`} />
        </Field>
        <Field label="Username">
          <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={40} className={inputClass} />
        </Field>
        <Field label="Password" hint="At least 10 characters">
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Confirm password">
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
          {confirm && password !== confirm && <span className="mt-1 block text-xs text-red-400">The passwords don't match.</span>}
        </Field>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" variant="primary" busy={busy} disabled={!valid} className="w-full">
          Create admin
        </Button>
      </form>
    </Shell>
  );
}

const TABS = [
  { key: 'requests', label: 'Requests', icon: Inbox },
  { key: 'hosts', label: 'Hosts', icon: Server },
  { key: 'users', label: 'Admins', icon: Users },
  { key: 'account', label: 'Account', icon: KeyRound },
];

function Stat({ label, value, icon: Icon, gold }) {
  return (
    <Panel className={`p-4 ${gold ? 'border-amber-400/40 bg-gradient-to-br from-amber-500/15 to-stone-900' : ''}`}>
      <div className="flex items-center justify-between text-sm text-stone-400">
        {label}
        <Icon className={`h-4 w-4 ${gold ? 'fill-amber-400 text-amber-400' : ''}`} />
      </div>
      <div className={`mt-1 text-2xl font-bold ${gold ? 'text-amber-300' : ''}`}>{value ?? '–'}</div>
    </Panel>
  );
}

function Dashboard({ user, onLogout }) {
  const [tab, setTab] = useState('requests');
  const [stats, setStats] = useState(null);

  const loadStats = useCallback(() => {
    api('/admin/stats').then(setStats).catch(() => {});
  }, []);
  useEffect(loadStats, [loadStats]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">
            <span className="text-pumpkin-400">Pumpkin</span> hosts admin
          </h1>
          <p className="text-sm text-stone-400">
            Logged in as {user.username} ·{' '}
            <a href="/" className="text-pumpkin-400 hover:underline">
              View site
            </a>
          </p>
        </div>
        <Button onClick={onLogout}>
          <LogOut className="h-4 w-4" /> Log out
        </Button>
      </header>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Pending requests" value={stats?.pending} icon={Inbox} />
        <Stat label="Hosts listed" value={stats?.hosts} icon={Server} />
        <Stat label="Golden hosts" value={stats?.featured} icon={Star} gold />
        <Stat label="Admins" value={stats?.admins} icon={Users} />
      </div>

      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-stone-800">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm transition-colors ${
              tab === key ? 'border-pumpkin-500 text-stone-100' : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
            {key === 'requests' && stats?.pending > 0 && (
              <span className="rounded-full bg-pumpkin-500 px-1.5 text-xs font-semibold text-stone-950">{stats.pending}</span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'requests' && <RequestsPanel onChange={loadStats} />}
      {tab === 'hosts' && <HostsPanel onChange={loadStats} />}
      {tab === 'users' && <UsersPanel onChange={loadStats} />}
      {tab === 'account' && (
        <Panel className="max-w-md p-6">
          <h2 className="mb-4 font-semibold">Change your password</h2>
          <PasswordForm />
        </Panel>
      )}
    </div>
  );
}

export default function AdminApp() {
  const [user, setUser] = useState(undefined); // undefined = loading, null = logged out
  const [error, setError] = useState('');
  const [setupRequired, setSetupRequired] = useState(false);

  useEffect(() => {
    document.title = 'Admin · Pumpkin hosts';
    api('/auth/me')
      .then((d) => {
        setSetupRequired(!!d.setupRequired);
        setUser(d.user);
      })
      .catch(() => setError('Can\u2019t reach the server. Is it running?'));
  }, []);

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
  };

  if (error) return <Shell><ErrorNote>{error}</ErrorNote></Shell>;
  if (user === undefined) return null;
  if (!user && setupRequired) {
    return (
      <Setup
        onDone={(u) => {
          setSetupRequired(false);
          setUser(u);
        }}
      />
    );
  }
  if (!user) return <Login onLogin={setUser} />;

  if (user.mustChangePassword) {
    return (
      <Shell>
        <h2 className="mb-1 font-semibold">Set your own password</h2>
        <p className="mb-4 text-sm text-stone-400">You're using a temporary password. Choose a new one to continue.</p>
        <PasswordForm submitLabel="Save and continue" onDone={() => setUser({ ...user, mustChangePassword: false })} />
        <button type="button" onClick={logout} className="mt-4 text-sm text-stone-500 hover:text-stone-300">
          Log out
        </button>
      </Shell>
    );
  }

  return <Dashboard user={user} onLogout={logout} />;
}
