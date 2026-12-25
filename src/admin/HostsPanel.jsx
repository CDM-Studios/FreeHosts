import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Pencil, Plus, Search, Star, Trash2, AlertTriangle } from 'lucide-react';
import { PUBLIC_FEATURES as FEATURES, MARKS, featureStatus } from '../data/features.js';
import { MARK_STYLES } from '../Marks.jsx';

const markLabel = Object.fromEntries(MARKS.map((m) => [m.key, m.label]));
import { api, formatDate } from '../api.js';
import HostEditor, { emptyHost } from './HostEditor.jsx';
import FreeSpecs from '../FreeSpecs.jsx';
import { Button, ConfirmButton, Empty, ErrorNote, Panel, inputClass } from './ui.jsx';

export default function HostsPanel({ onChange }) {
  const [hosts, setHosts] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [onlyGold, setOnlyGold] = useState(false);
  const [editing, setEditing] = useState(null); // host, or 'new'
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    api('/hosts')
      .then((d) => setHosts(d.hosts))
      .catch((err) => setError(err.message));
  }, []);

  useEffect(load, [load]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (hosts || []).filter(
      (h) => (!onlyGold || h.featured) && (!q || h.name.toLowerCase().includes(q) || h.url.toLowerCase().includes(q))
    );
  }, [hosts, query, onlyGold]);

  const replace = (host) => setHosts((list) => list.map((h) => (h.id === host.id ? host : h)));

  const toggleGold = async (host) => {
    setBusyId(host.id);
    setError('');
    try {
      const d = await api(`/admin/hosts/${host.id}/featured`, { method: 'PATCH', body: { featured: !host.featured } });
      replace(d.host);
      onChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (host) => {
    setError('');
    try {
      await api(`/admin/hosts/${host.id}`, { method: 'DELETE' });
      setHosts((list) => list.filter((h) => h.id !== host.id));
      onChange();
    } catch (err) {
      setError(err.message);
    }
  };

  const save = async (data) => {
    if (editing === 'new') {
      await api('/admin/hosts', { method: 'POST', body: data });
    } else {
      await api(`/admin/hosts/${editing.id}`, { method: 'PUT', body: data });
    }
    setEditing(null);
    load();
    onChange();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search hosts</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search hosts"
            className={`${inputClass} pl-9`}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-stone-300">
          <input type="checkbox" checked={onlyGold} onChange={(e) => setOnlyGold(e.target.checked)} className="accent-amber-400" />
          Golden only
        </label>
        <Button variant="primary" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> Add host
        </Button>
      </div>

      <ErrorNote>{error}</ErrorNote>

      {hosts === null ? (
        !error && <Empty>Loading…</Empty>
      ) : shown.length === 0 ? (
        <Empty>No hosts match.</Empty>
      ) : (
        <Panel className="divide-y divide-stone-800 overflow-hidden">
          {shown.map((h) => (
            <div
              key={h.id}
              className={`flex flex-col gap-3 p-4 sm:flex-row sm:items-center ${
                h.featured ? 'bg-gradient-to-r from-amber-500/15 to-transparent shadow-[inset_3px_0_0_0_theme(colors.amber.400)]' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => toggleGold(h)}
                disabled={busyId === h.id}
                title={h.featured ? 'Remove gold' : 'Make golden'}
                aria-pressed={h.featured}
                className="shrink-0 self-start rounded-lg p-1.5 hover:bg-stone-800 disabled:opacity-50 sm:self-center"
              >
                <Star className={`h-5 w-5 ${h.featured ? 'fill-amber-400 text-amber-400' : 'text-stone-600 hover:text-amber-300'}`} />
              </button>
              <div className="min-w-0 flex-1">
                <a
                  href={h.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1 font-semibold hover:underline ${
                    h.featured ? 'text-amber-300' : 'text-stone-100 hover:text-pumpkin-400'
                  }`}
                >
                  {h.name}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <div className="mt-1 flex flex-wrap gap-1">
                  {FEATURES.map((f) => {
                    const status = featureStatus(h, f);
                    return (
                      <span
                        key={f.key}
                        title={`${f.label}: ${markLabel[status]}`}
                        className={`w-5 rounded text-center font-mono text-xs ${
                          status === 'no' ? 'text-stone-700' : MARK_STYLES[status].tag
                        }`}
                      >
                        {f.code}
                      </span>
                    );
                  })}
                </div>
                {h.warning && (
                  <p className="mt-1 flex gap-1 text-xs text-amber-400">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    {h.warning}
                  </p>
                )}
                <FreeSpecs host={h} className="mt-1" />
                <p className="mt-1 text-xs text-stone-500">Updated {formatDate(h.updatedAt)}</p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" onClick={() => setEditing(h)}>
                  <Pencil className="h-4 w-4" /> Edit
                </Button>
                <ConfirmButton size="sm" variant="subtle" confirmLabel="Delete?" onConfirm={() => remove(h)} title="Delete host">
                  <Trash2 className="h-4 w-4" />
                </ConfirmButton>
              </div>
            </div>
          ))}
        </Panel>
      )}

      {editing && (
        <HostEditor
          title={editing === 'new' ? 'Add a host' : `Edit ${editing.name}`}
          initial={editing === 'new' ? emptyHost : editing}
          saveLabel={editing === 'new' ? 'Add host' : 'Save changes'}
          onClose={() => setEditing(null)}
          onSave={save}
        />
      )}
    </div>
  );
}
