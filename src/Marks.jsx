import { Check, Contrast, DollarSign, HelpCircle, Info, X } from 'lucide-react';
import { MARKS, PUBLIC_FEATURES, HAS_MARKS } from './data/features.js';

// Icon and colours for each marker.
export const MARK_STYLES = {
  yes: { icon: Check, iconClass: 'text-emerald-400', tag: 'bg-emerald-500/15 text-emerald-300', ring: 'ring-emerald-400 bg-emerald-500/15' },
  partial: { icon: Contrast, iconClass: 'text-amber-400', tag: 'bg-amber-500/15 text-amber-300', ring: 'ring-amber-400 bg-amber-500/15' },
  paid: { icon: DollarSign, iconClass: 'text-violet-400', tag: 'bg-violet-500/15 text-violet-300', ring: 'ring-violet-400 bg-violet-500/15' },
  neutral: { icon: Info, iconClass: 'text-sky-400', tag: 'bg-sky-500/15 text-sky-300', ring: 'ring-sky-400 bg-sky-500/15' },
  bad: { icon: X, iconClass: 'stroke-[3] text-red-400', tag: 'bg-red-500/15 text-red-300', ring: 'ring-red-400 bg-red-500/15' },
  unknown: { icon: HelpCircle, iconClass: 'text-stone-400', tag: 'bg-stone-700/60 text-stone-300', ring: 'ring-stone-400 bg-stone-700/40' },
  no: { icon: X, iconClass: 'text-stone-600', tag: 'bg-stone-800 text-stone-500', ring: 'ring-stone-500 bg-stone-800' },
};

const markByKey = Object.fromEntries(MARKS.map((m) => [m.key, m]));

export function MarkIcon({ status, className = 'h-5 w-5' }) {
  const style = MARK_STYLES[status] || MARK_STYLES.no;
  const Icon = style.icon;
  return <Icon className={`${className} ${style.iconClass}`} aria-label={markByKey[status]?.desc || 'No'} />;
}

// One row per feature, each with a button per marker. `value` maps feature key -> marker key.
export function MarkPicker({ value, onChange }) {
  return (
    <div className="space-y-1.5">
      {PUBLIC_FEATURES.map((f) => (
        <div
          key={f.key}
          className={`flex flex-col gap-2 rounded-lg border p-2.5 text-sm sm:flex-row sm:items-center sm:justify-between ${
            HAS_MARKS.includes(value[f.key]) || value[f.key] === 'bad' ? 'border-stone-700 bg-stone-800/40' : 'border-stone-800'
          }`}
        >
          <div className="min-w-0">
            <span className="font-medium text-stone-100">
              <span className="mr-1.5 font-mono text-xs text-pumpkin-400">{f.code}</span>
              {f.label}
            </span>
            <span className="block text-xs text-stone-400">{f.desc}</span>
          </div>
          <div className="flex shrink-0 gap-1" role="radiogroup" aria-label={f.label}>
            {MARKS.map((m) => {
              const selected = value[f.key] === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={`${m.label}: ${m.desc}`}
                  onClick={() => onChange({ ...value, [f.key]: m.key })}
                  className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                    selected ? `border-transparent ring-2 ${MARK_STYLES[m.key].ring}` : 'border-stone-800 hover:bg-stone-800'
                  }`}
                >
                  <MarkIcon status={m.key} className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <MarkLegend className="pt-1" />
    </div>
  );
}

export function MarkLegend({ className = '' }) {
  return (
    <p className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-400 ${className}`}>
      {MARKS.map((m) => (
        <span key={m.key} className="inline-flex items-center gap-1" title={m.desc}>
          <MarkIcon status={m.key} className="h-3.5 w-3.5" /> {m.label === 'Neither' ? 'Neither good nor bad' : m.label}
        </span>
      ))}
    </p>
  );
}

// Text for a phone tag, e.g. "Bedrock" or "$ Plugins (paid only)".
export function markTagText(f, status) {
  if (f.key === 'expires' && status === 'bad') return '✗ Free expires';
  const suffix = { partial: ' (partly)', paid: ' (paid only)', unknown: ' (unknown)' }[status] || '';
  const prefix = { neutral: 'ⓘ ', bad: '✗ ' }[status] || '';
  return `${prefix}${f.label}${suffix}`;
}
