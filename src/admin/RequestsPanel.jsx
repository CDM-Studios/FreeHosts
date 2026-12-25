import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, AlertTriangle, Pencil, Shield, Trash2, X } from 'lucide-react';
import { PUBLIC_FEATURES as FEATURES, MARKS, featureStatus, allStatuses } from '../data/features.js';
import { MarkIcon, MARK_STYLES, markTagText } from '../Marks.jsx';
import { api, formatDate } from '../api.js';
import HostEditor from './HostEditor.jsx';
import FreeSpecs from '../FreeSpecs.jsx';
import { Button, ConfirmButton, Empty, ErrorNote, Field, Modal, Panel, inputClass } from './ui.jsx';

const TABS = ['pending', 'approved', 'denied'];

const markLabel = Object.fromEntries(MARKS.map((m) => [m.key, m.label]));

// The markers a request picked, leaving out plain "No".
function FeatureTags({ request }) {
  const shown = FEATURES.map((f) => ({ f, status: featureStatus(request, f) })).filter(({ status }) => status !== 'no');
  if (!shown.length) return <span className="text-xs text-stone-500">Every feature marked No</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map(({ f, status }) => (
        <span key={f.key} title={f.desc} className={`rounded-full px-2 py-0.5 text-xs font-medium ${MARK_STYLES[status].tag}`}>
          {markTagText(f, status)}
        </span>
      ))}
    </div>
  );
}

// What a request would change on the listed host it matches.
export function Changes({ request, host }) {
  const rows = [];
  const field = (label, from, to) => {
    if ((from || '') !== (to || '')) rows.push({ label, from: from || '(blank)', to: to || '(blank)' });
  };
  field('Name', host.name, request.name);
  field('Website', host.url, request.url);
  const marks = FEATURES.map((f) => ({ f, from: featureStatus(host, f), to: featureStatus(request, f) })).filter(
    (m) => m.from !== m.to
  );
  field('Free RAM', host.freeRam, request.freeRam);
  field('Free storage', host.freeStorage, request.freeStorage);
  field('Free CPU', host.freeCpu, request.freeCpu);

  if (!rows.length && !marks.length) {
    return <p className="text-xs text-stone-500">No changes to the listed details. See the notes.</p>;
  }
  return (
    <div className="space-y-1 rounded-lg border border-stone-800 bg-stone-950 p-3 text-xs">
      <p className="mb-1 uppercase tracking-wide text-stone-500">Changes to {host.name}</p>
      {marks.map(({ f, from, to }) => (
        <p key={f.key} className="flex flex-wrap items-center gap-1 text-stone-300">
          {f.label}:
          <span className="inline-flex items-center gap-0.5 text-stone-400">
            <MarkIcon status={from} className="h-3.5 w-3.5" /> {markLabel[from]}
          </span>
          →
          <span className="inline-flex items-center gap-0.5 text-stone-100">
            <MarkIcon status={to} className="h-3.5 w-3.5" /> {markLabel[to]}
          </span>
        </p>
      ))}
      {rows.map((r) => (
        <p key={r.label} className="break-all text-stone-300">
          {r.label}: <span className="text-red-300 line-through">{r.from}</span> → <span className="text-emerald-300">{r.to}</span>
        </p>
      ))}
    </div>
  );
}

function ApproveModal({ request, onClose, onDone }) {
  const existing = request.existingHost;
  const isEdit = !!request.targetHostId && !!existing;
  const [mode, setMode] = useState(existing ? 'update' : 'create');
  const [reviewNote, setReviewNote] = useState('');

  const fromRequest = {
    name: request.name,
    url: request.url,
    features: request.features,
    marks: allStatuses(request),
    freeRam: request.freeRam,
    freeStorage: request.freeStorage,
    freeCpu: request.freeCpu,
  };
  // When updating, keep the listed host's note, warning, archive link and golden status.
  // Edit requests started from the host's own details, so take their specs as sent (blank means removed);
  // other matching requests only fill specs they actually give.
  const initial =
    mode !== 'update'
      ? fromRequest
      : isEdit
        ? { ...existing, ...fromRequest }
        : {
            ...existing,
            ...fromRequest,
            freeRam: request.freeRam || existing.freeRam,
            freeStorage: request.freeStorage || existing.freeStorage,
            freeCpu: request.freeCpu || existing.freeCpu,
          };

  return (
    <HostEditor
      key={mode}
      title={isEdit ? `Approve edit to ${existing.name}` : `Approve ${request.name}`}
      subtitle="Check the details and fix anything before it goes live."
      initial={initial}
      saveLabel={mode === 'update' ? `Approve and update ${existing?.name}` : 'Approve and add'}
      onClose={onClose}
      onSave={async (host) => {
        await api(`/admin/requests/${request.id}/approve`, {
          method: 'POST',
          body: { ...host, reviewNote, targetHostId: mode === 'update' ? existing.id : undefined },
        });
        onDone();
      }}
      before={
        <>
          {request.notes && (
            <div className="rounded-lg border border-stone-800 bg-stone-950 p-3 text-sm">
              <p className="mb-1 text-xs uppercase tracking-wide text-stone-500">Requester's notes</p>
              <p className="whitespace-pre-wrap text-stone-300">{request.notes}</p>
            </div>
          )}
          {existing && <Changes request={request} host={existing} />}
          {isEdit && (
            <p className="text-xs text-stone-500">
              Approving updates {existing.name}. Its note, warning and golden status are kept unless you change them below.
            </p>
          )}
          {existing && !isEdit && (
            <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">
              <p className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {existing.name} is already listed with this website.
              </p>
              <div className="flex gap-4 pl-6">
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === 'update'} onChange={() => setMode('update')} className="accent-pumpkin-500" />
                  Update {existing.name}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={mode === 'create'} onChange={() => setMode('create')} className="accent-pumpkin-500" />
                  Add as a new host
                </label>
              </div>
              {mode === 'update' && (
                <p className="pl-6 text-xs text-amber-300/80">
                  The form starts with the requested details plus {existing.name}'s current note, warning and golden
                  status. Saving replaces the listed host with what's below. Switching between these options resets the form.
                </p>
              )}
            </div>
          )}
          <Field label="Review note (only admins see this)">
            <input value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} maxLength={300} className={inputClass} />
          </Field>
        </>
      }
    />
  );
}

function DenyModal({ request, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deny = async () => {
    setBusy(true);
    try {
      await api(`/admin/requests/${request.id}/deny`, { method: 'POST', body: { reason } });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Deny ${request.name}?`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" busy={busy} onClick={deny}>
            Deny request
          </Button>
        </>
      }
    >
      <Field label="Reason (optional, only admins see this)">
        <input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={300}
          placeholder="e.g. Doesn't offer Pumpkin"
          className={inputClass}
        />
      </Field>
      <ErrorNote>{error}</ErrorNote>
    </Modal>
  );
}

export default function RequestsPanel({ onChange }) {
  const [tab, setTab] = useState('pending');
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState('');
  const [approving, setApproving] = useState(null);
  const [denying, setDenying] = useState(null);

  const load = useCallback(() => {
    setError('');
    api(`/admin/requests?status=${tab}`)
      .then((d) => setRequests(d.requests))
      .catch((err) => setError(err.message));
  }, [tab]);

  useEffect(() => {
    setRequests(null);
    load();
  }, [load]);

  const done = () => {
    setApproving(null);
    setDenying(null);
    load();
    onChange();
  };

  const remove = async (r) => {
    try {
      await api(`/admin/requests/${r.id}`, { method: 'DELETE' });
      done();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-1 rounded-lg border border-stone-800 bg-stone-900 p-1 text-sm sm:w-fit">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded-md px-4 py-1.5 capitalize transition-colors ${
              tab === t ? 'bg-stone-700 text-stone-100' : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <ErrorNote>{error}</ErrorNote>

      {requests === null ? (
        !error && <Empty>Loading…</Empty>
      ) : requests.length === 0 ? (
        <Empty>{tab === 'pending' ? 'No requests waiting. Nice.' : `No ${tab} requests yet.`}</Empty>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => (
            <li key={r.id}>
              <Panel className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold hover:text-pumpkin-400 hover:underline"
                      >
                        {r.name}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      {r.isOwner && (
                        <span className="inline-flex items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 text-xs text-sky-300">
                          <Shield className="h-3 w-3" /> Host owner/staff
                        </span>
                      )}
                      {r.targetHostId ? (
                        <span className="inline-flex items-center gap-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-xs text-violet-300">
                          <Pencil className="h-3 w-3" /> Edit to {r.existingHost?.name || 'a removed host'}
                        </span>
                      ) : (
                        r.existingHost &&
                        r.status === 'pending' && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-xs text-amber-300">
                            Already listed as {r.existingHost.name}
                          </span>
                        )
                      )}
                    </div>
                    <p className="break-all text-xs text-stone-500">{r.url}</p>
                    {r.existingHost && r.status === 'pending' ? (
                      <Changes request={r} host={r.existingHost} />
                    ) : (
                      <>
                        <FeatureTags request={r} />
                        <FreeSpecs host={r} />
                      </>
                    )}
                    {r.notes && <p className="whitespace-pre-wrap text-sm text-stone-300">{r.notes}</p>}
                    <p className="text-xs text-stone-500">
                      Sent {formatDate(r.createdAt)}
                      {r.contact && <> · Contact: <span className="text-stone-300">{r.contact}</span></>}
                    </p>
                    {r.status !== 'pending' && (
                      <p className="text-xs text-stone-500">
                        {r.status === 'approved' ? 'Approved' : 'Denied'} by {r.reviewedBy || 'a removed admin'} on{' '}
                        {formatDate(r.reviewedAt)}
                        {r.reviewNote && <> · “{r.reviewNote}”</>}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {r.status === 'pending' && (
                      <>
                        <Button variant="success" size="sm" onClick={() => setApproving(r)}>
                          <Check className="h-4 w-4" /> Review &amp; approve
                        </Button>
                        <Button size="sm" onClick={() => setDenying(r)}>
                          <X className="h-4 w-4" /> Deny
                        </Button>
                      </>
                    )}
                    <ConfirmButton size="sm" variant="subtle" confirmLabel="Delete?" onConfirm={() => remove(r)} title="Delete request">
                      <Trash2 className="h-4 w-4" />
                    </ConfirmButton>
                  </div>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}

      {approving && <ApproveModal request={approving} onClose={() => setApproving(null)} onDone={done} />}
      {denying && <DenyModal request={denying} onClose={() => setDenying(null)} onDone={done} />}
    </div>
  );
}
