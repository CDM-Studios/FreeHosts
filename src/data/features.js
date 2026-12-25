// Shared by the site and the server. The order here is the column order on the site.
export const FEATURES = [
  { key: 'pumpkinFocused', code: 'U', label: 'Mainly Pumpkin', desc: 'Mainly or only runs Pumpkin servers', unknownByDefault: true },
  { key: 'noAccount', code: 'C', label: 'No account', desc: 'No account or sign-up (e.g. with Google or Discord) needed to create a server, so you can try Pumpkin quicker', unknownByDefault: true },
  { key: 'startOnJoin', code: 'S', label: 'Starts on join', desc: 'Starts when you join (no external website or ads to start the server)' },
  { key: 'free', code: 'F', label: 'Free option', desc: 'Has a free option' },
  { key: 'autoStartFree', code: 'A', label: 'Auto-start on free', desc: 'Auto-starts when you join on the free tier (most hosts only do this on paid plans)' },
  { key: 'modified', code: 'M', label: 'Modified Pumpkin', desc: 'Runs a modified version / fork of Pumpkin (only when the host says so)' },
  { key: 'bedrock', code: 'B', label: 'Bedrock', desc: 'Bedrock players can join' },
  { key: 'plugins', code: 'P', label: 'Plugins', desc: 'You can add Pumpkin plugins' },
  { key: 'online247', code: 'O', label: '24/7 free', desc: 'The free server stays online 24/7' },
  { key: 'backups', code: 'K', label: 'Free backups', desc: 'Backups are included on the free plan', unknownByDefault: true },
  { key: 'versions', code: 'N', label: 'Version choice', desc: 'You can pick the Pumpkin version (e.g. nightly or a stable release)' },
  { key: 'paid', code: '$', label: 'Paid plans', desc: 'Has paid plans for Pumpkin servers' },
  { key: 'expires', code: 'H', label: 'Free expires', desc: 'Free servers expire or have to be renewed' },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);

// Neutral or negative features: not counted as perks.
export const CAVEATS = ['expires', 'modified'];

// The public list and the marker pickers show every column so that a tick is always good:
// "Free expires" is shown flipped as "No expiry", and "Modified Pumpkin" defaults to a neutral ⓘ.
const PUBLIC_OVERRIDES = {
  expires: {
    label: 'No expiry',
    desc: 'Free servers never expire or need renewing. A red ✗ means they do; a grey ✗ means there is no free plan.',
  },
  modified: {
    desc: 'Runs a modified version or fork of Pumpkin (only marked when the host says so). That can be better or worse, so it shows as a neutral ⓘ by default.',
    // Not being modified isn't a drawback either, so "No" shows as a faint dash here, not a cross.
    neutral: true,
  },
};
export const PUBLIC_FEATURES = FEATURES.map((f) => ({ ...f, ...PUBLIC_OVERRIDES[f.key] }));

// The markers a feature can show. Order is the order in the pickers and the legend.
export const MARKS = [
  { key: 'yes', label: 'Yes', desc: 'Has it' },
  { key: 'partial', label: 'Partly', desc: 'Partly, or with limits' },
  { key: 'paid', label: 'Paid only', desc: 'Only on paid plans' },
  { key: 'neutral', label: 'Neither', desc: 'Neither good nor bad' },
  { key: 'bad', label: 'Drawback', desc: 'A drawback' },
  { key: 'unknown', label: 'Unknown', desc: 'Not known or not checked yet' },
  { key: 'no', label: 'No', desc: 'Doesn\u2019t have it' },
];
export const MARK_KEYS = MARKS.map((m) => m.key);

// Markers that mean the host does offer the thing in some form.
export const HAS_MARKS = ['yes', 'partial', 'paid', 'neutral'];

// Keep only known features and markers, e.g. from a request body.
export function cleanMarks(value) {
  const out = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of FEATURE_KEYS) if (MARK_KEYS.includes(value[k])) out[k] = value[k];
  }
  return out;
}

// The stored yes/no list, worked out from markers. "expires" is stored the original way round:
// it's set when free servers expire, which the "No expiry" column shows as a red ✗.
export function marksToFeatures(marks) {
  return FEATURE_KEYS.filter((k) => (k === 'expires' ? marks[k] === 'bad' : HAS_MARKS.includes(marks[k])));
}

// The marker a host shows for a feature: the one an admin picked, or else one worked out from its yes/no list.
export function featureStatus(host, f) {
  const picked = host.marks?.[f.key];
  if (MARK_KEYS.includes(picked)) return picked;
  // Hosts have yes/no flags; requests only have the features list.
  const has = (k) => (typeof host[k] === 'boolean' ? host[k] : !!host.features?.includes(k));
  if (f.key === 'expires') return has('free') ? (has('expires') ? 'bad' : 'yes') : 'no';
  if (f.key === 'modified') return has('modified') ? 'neutral' : 'no';
  if (has(f.key)) return 'yes';
  // Newer columns that the original list had no data for: blank means not checked yet.
  return f.unknownByDefault ? 'unknown' : 'no';
}

// Every feature's marker for a host, e.g. to start a picker from.
export const allStatuses = (host) => Object.fromEntries(FEATURES.map((f) => [f.key, featureStatus(host, f)]));
