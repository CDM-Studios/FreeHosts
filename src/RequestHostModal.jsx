import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Send, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { FEATURE_KEYS, HAS_MARKS, allStatuses, marksToFeatures } from './data/features.js';
import { MarkPicker } from './Marks.jsx';
import { api, hostnameOf } from './api.js';

export const inputClass =
  'w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-stone-100 placeholder:text-stone-500 focus:border-pumpkin-500 focus:outline-none focus:ring-2 focus:ring-pumpkin-500/30';

// With `editing` (a listed host), this becomes "suggest an edit": filled in with the host's details.
export default function RequestHostModal({ hosts, editing, onClose }) {
  const [name, setName] = useState(editing?.name || '');
  const [url, setUrl] = useState(editing?.url || '');
  // Marker per feature. Edits start from the host's current markers; new requests from all "No".
  const [marks, setMarks] = useState(() =>
    editing ? allStatuses(editing) : Object.fromEntries(FEATURE_KEYS.map((k) => [k, 'no']))
  );
  const hasFree = HAS_MARKS.includes(marks.free);
  const [freeRam, setFreeRam] = useState(editing?.freeRam || '');
  const [freeStorage, setFreeStorage] = useState(editing?.freeStorage || '');
  const [freeCpu, setFreeCpu] = useState(editing?.freeCpu || '');
  const [notes, setNotes] = useState('');
  const [contact, setContact] = useState('');
  const [isOwner, setIsOwner] = useState(false);
  const [company, setCompany] = useState(''); // honeypot, hidden from people
  const [state, setState] = useState('editing'); // editing | sending | sent
  const [error, setError] = useState('');
  const firstField = useRef(null);

  useEffect(() => {
    if (!editing) firstField.current?.focus(); // edits focus "What's wrong?" instead
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const trimmedUrl = url.trim();
  const host = hostnameOf(trimmedUrl);
  const urlValid = !!host && /^https?:\/\//i.test(trimmedUrl);
  const duplicate = useMemo(
    () => (urlValid ? hosts.find((h) => hostnameOf(h.url) === host && h.id !== editing?.id) : null),
    [hosts, host, urlValid, editing]
  );
  const ready = name.trim() && urlValid && (!editing || notes.trim()) && state !== 'sending';

  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setState('sending');
    setError('');
    try {
      await api('/requests', {
        method: 'POST',
        body: {
          name,
          url: trimmedUrl,
          features: marksToFeatures(marks),
          marks,
          freeRam: hasFree ? freeRam : '',
          freeStorage: hasFree ? freeStorage : '',
          freeCpu: hasFree ? freeCpu : '',
          notes,
          contact,
          isOwner,
          company,
          targetHostId: editing?.id,
        },
      });
      setState('sent');
    } catch (err) {
      setError(err.message);
      setState('editing');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="request-title"
        className="w-full max-w-2xl rounded-2xl border border-stone-800 bg-stone-900 shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-stone-800 p-5">
          <div>
            <h2 id="request-title" className="text-lg font-semibold">
              {editing ? `Suggest an edit to ${editing.name}` : 'Request a host'}
            </h2>
            <p className="mt-1 text-sm text-stone-400">
              {editing
                ? 'Fix anything that’s wrong below and say what changed. An admin will check it before it goes live.'
                : 'Know a host that runs Pumpkin, or own one? Send it in and an admin will review it.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {state === 'sent' ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <h3 className="mt-3 text-lg font-semibold">{editing ? 'Edit sent' : 'Request sent'}</h3>
            <p className="mt-1 text-sm text-stone-400">
              {editing
                ? `Thanks! An admin will check your changes to ${editing.name}.`
                : `Thanks! An admin will review ${name.trim()} and add it to the list if it checks out.`}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-6 rounded-lg bg-pumpkin-500 px-4 py-2 text-sm font-semibold text-stone-950 hover:bg-pumpkin-400"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <div className="space-y-4 p-5">
              {editing && (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-300">
                    What’s wrong? <span className="text-pumpkin-400">*</span>
                  </span>
                  <textarea
                    autoFocus
                    value={notes}
                    maxLength={1000}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    placeholder="e.g. They added Bedrock support, and the free plan is now 4 GB. Source: their pricing page"
                    className={inputClass}
                  />
                </label>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-300">
                    Host name <span className="text-pumpkin-400">*</span>
                  </span>
                  <input
                    ref={firstField}
                    value={name}
                    maxLength={80}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Kurbis"
                    className={inputClass}
                  />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-300">
                    Website <span className="text-pumpkin-400">*</span>
                  </span>
                  <input
                    type="url"
                    value={url}
                    maxLength={500}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://example.host/"
                    className={inputClass}
                  />
                  {trimmedUrl && !urlValid && (
                    <span className="mt-1 block text-xs text-red-400">Enter a full link starting with https://</span>
                  )}
                </label>
              </div>

              {duplicate && (
                <p className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {duplicate.name} is already listed. You can still send this as a correction.
                </p>
              )}

              <fieldset>
                <legend className="mb-2 text-sm text-stone-300">Features</legend>
                <MarkPicker value={marks} onChange={setMarks} />
              </fieldset>

              {hasFree && (
                <div>
                  <p className="mb-1 text-sm text-stone-300">Free plan specs (only what the host states)</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      ['RAM', freeRam, setFreeRam, 'e.g. 2 GB'],
                      ['Storage', freeStorage, setFreeStorage, 'e.g. 10 GB'],
                      ['CPU', freeCpu, setFreeCpu, 'e.g. 1 vCPU'],
                    ].map(([label, value, setter, placeholder]) => (
                      <label key={label} className="block text-xs text-stone-400">
                        {label}
                        <input
                          value={value}
                          maxLength={40}
                          onChange={(e) => setter(e.target.value)}
                          placeholder={placeholder}
                          className={`${inputClass} mt-1 text-sm`}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {!editing && (
                <label className="block text-sm">
                  <span className="mb-1 block text-stone-300">Notes</span>
                  <textarea
                    value={notes}
                    maxLength={1000}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                    placeholder="Anything else, e.g. how starting works or which Pumpkin version they run"
                    className={inputClass}
                  />
                </label>
              )}

              <label className="block text-sm">
                <span className="mb-1 block text-stone-300">How can we reach you? (optional)</span>
                <input
                  value={contact}
                  maxLength={100}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="Discord username or email, only seen by admins"
                  className={inputClass}
                />
              </label>

              {/* Honeypot: hidden from people, bots tend to fill it in. */}
              <input
                type="text"
                name="company"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                className="hidden"
              />

              <label className="flex items-center gap-2 text-sm text-stone-300">
                <input
                  type="checkbox"
                  checked={isOwner}
                  onChange={(e) => setIsOwner(e.target.checked)}
                  className="accent-pumpkin-500"
                />
                I own or work for this host
              </label>

              {error && (
                <p className="flex gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {error}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-stone-800 p-5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-stone-700 px-4 py-2 text-sm text-stone-200 hover:bg-stone-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!ready}
                className="inline-flex items-center gap-1.5 rounded-lg bg-pumpkin-500 px-4 py-2 text-sm font-semibold text-stone-950 hover:bg-pumpkin-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {state === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Send request
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
