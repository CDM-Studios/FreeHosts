import { useState } from 'react';
import { Star } from 'lucide-react';
import { Button, ErrorNote, Field, Modal, inputClass } from './ui.jsx';
import { MarkPicker } from '../Marks.jsx';
import { allStatuses, marksToFeatures } from '../data/features.js';

export const emptyHost = { name: '', url: '', features: [], freeRam: '', freeStorage: '', freeCpu: '', note: '', warning: '', archive: '', featured: false };

// Edit form for a host. Used for adding, editing and approving requests.
export default function HostEditor({ title, subtitle, initial, onClose, onSave, saveLabel = 'Save', before, footerStart }) {
  // Every feature gets a marker. Start from the host's (or request's) current ones.
  const [form, setForm] = useState(() => {
    const base = { ...emptyHost, ...initial };
    return { ...base, marks: allStatuses(base) };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({ ...form, features: marksToFeatures(form.marks) });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal
      wide
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <>
          {footerStart}
          <div className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={busy} onClick={save} disabled={!form.name.trim() || !form.url.trim()}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-4">
        {before}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <input value={form.name} onChange={set('name')} maxLength={80} className={inputClass} />
          </Field>
          <Field label="Website">
            <input type="url" value={form.url} onChange={set('url')} maxLength={500} className={inputClass} />
          </Field>
        </div>

        <button
          type="button"
          onClick={() => setForm((f) => ({ ...f, featured: !f.featured }))}
          aria-pressed={form.featured}
          className={`flex w-full items-center gap-3 rounded-lg border p-3 text-left text-sm transition-colors ${
            form.featured
              ? 'border-amber-400/60 bg-gradient-to-r from-amber-500/20 to-transparent'
              : 'border-stone-800 hover:border-stone-700 hover:bg-stone-800/50'
          }`}
        >
          <Star className={`h-5 w-5 ${form.featured ? 'fill-amber-400 text-amber-400' : 'text-stone-500'}`} />
          <span>
            <span className={`block font-medium ${form.featured ? 'text-amber-300' : 'text-stone-100'}`}>
              {form.featured ? 'Golden (featured)' : 'Make golden'}
            </span>
            <span className="block text-xs text-stone-400">Highlights this host in gold on the public list.</span>
          </span>
        </button>

        <fieldset>
          <legend className="mb-2 text-sm text-stone-300">Features</legend>
          <MarkPicker value={form.marks} onChange={(marks) => setForm((f) => ({ ...f, marks }))} />
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Free RAM" hint="e.g. 2 GB">
            <input value={form.freeRam} onChange={set('freeRam')} maxLength={40} className={inputClass} />
          </Field>
          <Field label="Free storage" hint="e.g. 10 GB">
            <input value={form.freeStorage} onChange={set('freeStorage')} maxLength={40} className={inputClass} />
          </Field>
          <Field label="Free CPU" hint="e.g. 1.5 vCPU, Shared">
            <input value={form.freeCpu} onChange={set('freeCpu')} maxLength={40} className={inputClass} />
          </Field>
        </div>
        <p className="-mt-2 text-xs text-stone-500">Only what the host states for its free plan. Leave blank if unknown.</p>
        <Field label="Archive link" hint="Optional, e.g. a Wayback Machine copy">
          <input type="url" value={form.archive} onChange={set('archive')} maxLength={500} className={inputClass} />
        </Field>
        <Field label="Note" hint="Shown under the host name">
          <textarea value={form.note} onChange={set('note')} maxLength={500} rows={2} className={inputClass} />
        </Field>
        <Field label="Warning" hint="Shown in amber, e.g. 'May have stopped offering Pumpkin'">
          <input value={form.warning} onChange={set('warning')} maxLength={300} className={inputClass} />
        </Field>
        <ErrorNote>{error}</ErrorNote>
      </form>
    </Modal>
  );
}
