import { useEffect, useMemo, useState } from 'react';
import { Search, ExternalLink, AlertTriangle, Info, Minus, RotateCcw, Plus, Star, Pencil } from 'lucide-react';
import { PUBLIC_FEATURES as FEATURES, featureStatus, HAS_MARKS } from './data/features.js';
import { MarkIcon, MarkLegend, MARK_STYLES, markTagText } from './Marks.jsx';
import { api, formatDate, isNew } from './api.js';
import RequestHostModal from './RequestHostModal.jsx';
import FreeSpecs, { toMB } from './FreeSpecs.jsx';

const SORTS = {
  name: { label: 'Name (A–Z)', fn: (a, b) => a.name.localeCompare(b.name) },
  features: {
    label: 'Most features',
    fn: (a, b) => countPositive(b) - countPositive(a) || a.name.localeCompare(b.name),
  },
  ram: {
    label: 'Most free RAM',
    fn: (a, b) => toMB(b.freeRam) - toMB(a.freeRam) || a.name.localeCompare(b.name),
  },
  storage: {
    label: 'Most free storage',
    fn: (a, b) => toMB(b.freeStorage) - toMB(a.freeStorage) || a.name.localeCompare(b.name),
  },
};

// Green ticks only.
const countPositive = (host) => FEATURES.filter((f) => featureStatus(host, f) === 'yes').length;
// For filters: the host offers it in some form (yes, partly, paid only, or neutral like "Modified Pumpkin").
const matches = (host, f) => HAS_MARKS.includes(featureStatus(host, f));
const featureByKey = Object.fromEntries(FEATURES.map((f) => [f.key, f]));

function Cell({ host, feature }) {
  const status = featureStatus(host, feature);
  // In neutral columns like "Modified Pumpkin", "No" isn't a drawback: show a faint dash, not a cross.
  if (status === 'no' && feature.neutral) return <Minus className="mx-auto h-4 w-4 text-stone-700" aria-label="No" />;
  return <MarkIcon status={status} className={`mx-auto ${status === 'no' ? 'h-4 w-4' : 'h-5 w-5'}`} />;
}

const fieldClass =
  'rounded-lg border border-stone-700 bg-stone-950 text-stone-100 placeholder:text-stone-500 focus:border-pumpkin-500 focus:outline-none focus:ring-2 focus:ring-pumpkin-500/30';

function FeatureChip({ feature, active, onClick, count }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={feature.desc}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors ${
        active
          ? 'border-pumpkin-500 bg-pumpkin-500 text-stone-950'
          : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-pumpkin-500/60 hover:bg-stone-800'
      }`}
    >
      <span className="font-mono text-xs font-bold">{feature.code}</span>
      {feature.label}
      <span className={`text-xs ${active ? 'text-stone-800' : 'text-stone-500'}`}>{count}</span>
    </button>
  );
}


function HostName({ host, onSuggestEdit }) {
  return (
    <div>
      <a
        href={host.url}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-1 font-semibold hover:underline ${
          host.featured ? 'text-amber-300 hover:text-amber-200' : 'text-stone-100 hover:text-pumpkin-400'
        }`}
      >
        {host.featured && <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-label="Featured" />}
        {host.featured ? (
          <span className="bg-gradient-to-r from-yellow-200 via-amber-300 to-yellow-500 bg-clip-text text-transparent">
            {host.name}
          </span>
        ) : (
          host.name
        )}
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
      {isNew(host.added) && (
        <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-xs font-medium text-emerald-300">New</span>
      )}
      <FreeSpecs host={host} className="mt-1" />
      <div className="mt-1">
        <button
          type="button"
          onClick={() => onSuggestEdit(host)}
          className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-pumpkin-400"
        >
          <Pencil className="h-3 w-3" /> Suggest an edit
        </button>
      </div>
    </div>
  );
}

function HostNotes({ host }) {
  if (!host.note && !host.warning) return null;
  return (
    <div className="mt-1 space-y-1 text-xs">
      {host.warning && (
        <p className="flex gap-1 text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {host.warning}{' '}
            {host.archive && (
              <a href={host.archive} target="_blank" rel="noopener noreferrer" className="underline">
                Archived page
              </a>
            )}
          </span>
        </p>
      )}
      {host.note && (
        <p className="flex gap-1 text-stone-400">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{host.note}</span>
        </p>
      )}
    </div>
  );
}

export default function App() {
  const [query, setQuery] = useState('');
  const [required, setRequired] = useState(new Set());
  const [sort, setSort] = useState('name');
  const [requesting, setRequesting] = useState(false); // true = new host, or a host to suggest an edit to
  const [all, setAll] = useState([]);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [status, setStatus] = useState('loading');

  useEffect(() => {
    api('/hosts')
      .then((data) => {
        setAll(data.hosts);
        setLastUpdated(data.lastUpdated);
        setStatus('ready');
      })
      .catch(() => setStatus('error'));
  }, []);

  const toggle = (key) =>
    setRequired((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });

  const reset = () => {
    setQuery('');
    setRequired(new Set());
  };

  const hosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all
      .filter(
        (host) =>
          (!q || host.name.toLowerCase().includes(q) || host.url.toLowerCase().includes(q)) &&
          [...required].every((key) => matches(host, featureByKey[key]))
      )
      .sort(SORTS[sort].fn);
  }, [all, query, required, sort]);

  const counts = useMemo(
    () => Object.fromEntries(FEATURES.map((f) => [f.key, all.filter((host) => matches(host, f)).length])),
    [all]
  );

  const filtering = query || required.size > 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="text-pumpkin-400">Pumpkin</span> server hosts
          </h1>
          <p className="mt-2 max-w-3xl text-stone-300">
            Hosts that offer servers running{' '}
            <a href="https://pumpkinmc.org/" target="_blank" rel="noopener noreferrer" className="text-pumpkin-400 underline">
              Pumpkin
            </a>
            , some only Pumpkin and some alongside other server software.
            {status === 'ready' && ` ${all.length} hosts listed, last updated ${formatDate(lastUpdated)}.`}
          </p>
          <p className="mt-1 text-sm text-stone-400">
            Some hosts may have stopped offering Pumpkin since they were last checked. "Modified Pumpkin" is only marked
            when the host says so.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRequesting(true)}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-pumpkin-500 px-4 py-2 text-sm font-semibold text-stone-950 hover:bg-pumpkin-400"
        >
          <Plus className="h-4 w-4" /> Request a host
        </button>
      </header>

      <section className="mb-4 space-y-3 rounded-xl border border-stone-800 bg-stone-900 p-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">Search hosts</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or URL"
              className={`w-full py-2 pl-9 pr-3 ${fieldClass}`}
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-stone-400">
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)} className={`px-3 py-2 ${fieldClass}`}>
              {Object.entries(SORTS).map(([key, s]) => (
                <option key={key} value={key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <p className="mb-2 text-sm text-stone-400">Show only hosts with all of the selected features:</p>
          <div className="flex flex-wrap gap-2">
            {FEATURES.map((f) => (
              <FeatureChip
                key={f.key}
                feature={f}
                count={counts[f.key]}
                active={required.has(f.key)}
                onClick={() => toggle(f.key)}
              />
            ))}
          </div>
        </div>
      </section>

      <div className="mb-3 flex items-center justify-between text-sm text-stone-400">
        <span>
          Showing {hosts.length} of {all.length}
        </span>
        {filtering && (
          <button type="button" onClick={reset} className="inline-flex items-center gap-1 text-pumpkin-400 hover:underline">
            <RotateCcw className="h-3.5 w-3.5" /> Clear filters
          </button>
        )}
      </div>

      {status !== 'ready' || hosts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-700 bg-stone-900 p-10 text-center text-stone-400">
          {status === 'loading' && 'Loading hosts…'}
          {status === 'error' && 'Couldn\u2019t load the host list. Please refresh the page.'}
          {status === 'ready' && 'No hosts match those filters.'}
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-stone-800 bg-stone-900 lg:block">
            <table className="w-full text-sm">
              <thead className="bg-stone-800/80 text-stone-300">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Host</th>
                  {FEATURES.map((f) => (
                    <th key={f.key} className="px-2 py-3 text-center font-semibold" title={f.desc}>
                      <div className="font-mono text-xs text-pumpkin-400">{f.code}</div>
                      <div className="text-xs leading-tight">{f.label}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-800">
                {hosts.map((host) => (
                  <tr
                    key={host.name}
                    className={`align-top ${
                      host.featured
                        ? 'bg-gradient-to-r from-amber-500/20 via-yellow-500/10 to-transparent shadow-[inset_3px_0_0_0_theme(colors.amber.400)] hover:from-amber-500/25'
                        : 'hover:bg-stone-800/50'
                    }`}
                  >
                    <td className="max-w-xs px-4 py-3">
                      <HostName host={host} onSuggestEdit={setRequesting} />
                      <HostNotes host={host} />
                    </td>
                    {FEATURES.map((f) => (
                      <td key={f.key} className="px-2 py-3 text-center">
                        <Cell host={host} feature={f} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="space-y-3 lg:hidden">
            {hosts.map((host) => (
              <li
                key={host.name}
                className={`rounded-xl border p-4 ${
                  host.featured
                    ? 'border-amber-400/60 bg-gradient-to-br from-amber-500/20 via-stone-900 to-stone-900 shadow-lg shadow-amber-500/10'
                    : 'border-stone-800 bg-stone-900'
                }`}
              >
                <HostName host={host} onSuggestEdit={setRequesting} />
                <HostNotes host={host} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {FEATURES.map((f) => ({ f, status: featureStatus(host, f) }))
                    .filter(({ status }) => status !== 'no' && status !== 'unknown')
                    .map(({ f, status }) => (
                      <span
                        key={f.key}
                        title={f.desc}
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${MARK_STYLES[status].tag}`}
                      >
                        {markTagText(f, status)}
                      </span>
                    ))}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <section className="mt-8 rounded-xl border border-stone-800 bg-stone-900 p-4 text-sm">
        <h2 className="mb-1 font-semibold">What the columns mean</h2>
        <MarkLegend className="mb-3" />
        <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.key} className="flex gap-2">
              <dt className="w-5 shrink-0 font-mono font-bold text-pumpkin-400">{f.code}</dt>
              <dd className="text-stone-400">{f.desc}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-stone-400">
          Missing a host or spotted a mistake?{' '}
          <button type="button" onClick={() => setRequesting(true)} className="text-pumpkin-400 hover:underline">
            Send a request
          </button>
          .
        </p>
      </section>

      <footer className="mt-6 text-center text-xs text-stone-600">
        <a href="/admin" className="hover:text-stone-400">
          Admin
        </a>
      </footer>

      {requesting && (
        <RequestHostModal
          hosts={all}
          editing={requesting === true ? null : requesting}
          onClose={() => setRequesting(false)}
        />
      )}
    </div>
  );
}
