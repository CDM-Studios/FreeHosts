import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../api.js';
import { Button, ErrorNote, Field, inputClass } from './ui.jsx';

const MIN_PASSWORD = 10;

export default function PasswordForm({ onDone, submitLabel = 'Change password' }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const mismatch = confirm && next !== confirm;
  const valid = current && next.length >= MIN_PASSWORD && next === confirm;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      await api('/auth/password', { method: 'POST', body: { current, next } });
      setCurrent('');
      setNext('');
      setConfirm('');
      setSaved(true);
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Current password">
        <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
      </Field>
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters`}>
        <input type="password" autoComplete="new-password" value={next} onChange={(e) => { setNext(e.target.value); setSaved(false); }} className={inputClass} />
      </Field>
      <Field label="Confirm new password">
        <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
        {mismatch && <span className="mt-1 block text-xs text-red-400">The passwords don't match.</span>}
      </Field>
      <ErrorNote>{error}</ErrorNote>
      {saved && (
        <p className="flex items-center gap-2 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4" /> Password changed. Your other sessions were logged out.
        </p>
      )}
      <Button type="submit" variant="primary" busy={busy} disabled={!valid}>
        {submitLabel}
      </Button>
    </form>
  );
}
