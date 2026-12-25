import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Trash2, UserPlus, RefreshCw } from 'lucide-react';
import { api, formatDate } from '../api.js';
import { Button, ConfirmButton, Empty, ErrorNote, Field, Modal, Panel, inputClass } from './ui.jsx';

const MIN_PASSWORD = 10;

// Readable random temporary password, e.g. "kq7m-x2pf-9tdn".
function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const s = [...bytes].map((b) => chars[b % chars.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

function TempPasswordField({ value, onChange }) {
  return (
    <Field label="Temporary password" hint={`At least ${MIN_PASSWORD} characters. They'll be asked to change it when they log in.`}>
      <div className="flex gap-2">
        <input value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} font-mono`} />
        <Button onClick={() => onChange(randomPassword())} title="Generate a new one">
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>
    </Field>
  );
}

function UserFormModal({ user, onClose, onDone }) {
  const isNew = !user;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState(randomPassword);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      if (isNew) await api('/admin/users', { method: 'POST', body: { username, password } });
      else await api(`/admin/users/${user.id}/reset-password`, { method: 'POST', body: { password } });
      setDone(true);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Modal title={isNew ? 'Admin added' : 'Password reset'} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <p className="text-sm text-stone-300">
          Send these to {isNew ? username : user.username} privately. This is the only time the password is shown.
        </p>
        <div className="space-y-1 rounded-lg border border-stone-800 bg-stone-950 p-3 font-mono text-sm">
          <div>Username: {isNew ? username : user.username}</div>
          <div>Password: {password}</div>
          <div>Log in at: {window.location.origin}/admin</div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={isNew ? 'Add an admin' : `Reset ${user.username}'s password`}
      subtitle={isNew ? 'Admins can review requests, edit hosts and manage other admins.' : 'This logs them out everywhere.'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={submit}
            disabled={password.length < MIN_PASSWORD || (isNew && username.trim().length < 3)}
          >
            {isNew ? 'Add admin' : 'Reset password'}
          </Button>
        </>
      }
    >
      {isNew && (
        <Field label="Username" hint="3–40 characters: letters, numbers, dot, dash or underscore">
          <input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} maxLength={40} className={inputClass} />
        </Field>
      )}
      <TempPasswordField value={password} onChange={setPassword} />
      <ErrorNote>{error}</ErrorNote>
    </Modal>
  );
}

export default function UsersPanel({ onChange }) {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // { user } or { user: null } for new

  const load = useCallback(() => {
    api('/admin/users')
      .then((d) => setUsers(d.users))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(load, [load]);

  const remove = async (u) => {
    setError('');
    try {
      await api(`/admin/users/${u.id}`, { method: 'DELETE' });
      load();
      onChange();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-stone-400">Every admin has full access, including adding and removing other admins.</p>
        <Button variant="primary" onClick={() => setModal({ user: null })}>
          <UserPlus className="h-4 w-4" /> Add admin
        </Button>
      </div>

      <ErrorNote>{error}</ErrorNote>

      {users === null ? (
        !error && <Empty>Loading…</Empty>
      ) : (
        <Panel className="divide-y divide-stone-800">
          {users.map((u) => (
            <div key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pumpkin-500/20 font-semibold uppercase text-pumpkin-300">
                {u.username[0]}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {u.username}
                  {u.isYou && <span className="ml-2 rounded bg-stone-700 px-1.5 py-0.5 text-xs text-stone-300">You</span>}
                  {u.mustChangePassword && (
                    <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-300">Hasn't set a password yet</span>
                  )}
                </p>
                <p className="text-xs text-stone-500">
                  Added {formatDate(u.createdAt)}
                  {u.createdBy && ` by ${u.createdBy}`}
                </p>
              </div>
              {!u.isYou && (
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => setModal({ user: u })}>
                    <KeyRound className="h-4 w-4" /> Reset password
                  </Button>
                  <ConfirmButton size="sm" variant="subtle" confirmLabel="Remove?" onConfirm={() => remove(u)} title="Remove admin">
                    <Trash2 className="h-4 w-4" />
                  </ConfirmButton>
                </div>
              )}
            </div>
          ))}
        </Panel>
      )}

      {modal && (
        <UserFormModal
          user={modal.user}
          onClose={() => setModal(null)}
          onDone={() => {
            load();
            onChange();
          }}
        />
      )}
    </div>
  );
}
