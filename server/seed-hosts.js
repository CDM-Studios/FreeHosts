// Starting data, loaded into the database only when it has no hosts yet.
// After that, manage hosts from the admin dashboard at /admin.
import { FEATURES } from '../src/data/features.js';

// Free-tier specs as each host's own site stated them on 2026-12-24. Blank = the site doesn't say.
// [RAM, storage, CPU]
const FREE_SPECS = {
  OuiHeberg: ['8 GB', '2 GB', '4 vCores'],
  ChunkArc: ['2 GB', '5 GB', ''],
  RapidMCServer: ['1.5 GB', '200 MB', ''],
  Server4Free: ['', '100 MB', ''],
  OpenCraft: ['2 GB', '3 GB', '2 cores (shared)'],
  Kixa: ['2 GB', '10 GB', 'Shared'],
  Craft4U: ['3 GB', '10 GB', ''],
  Kurbis: ['2 GB', '5 GB', ''],
  QuickChunk: ['3 GB', '10 GB', '1.5 vCPU'],
  MCServerHost: ['4 GB', '10 GB', ''],
  Mawer: ['', '5 GB', ''],
  'mc-sl': ['1 GB', '5 GB', '100% (1 core)'],
  SwiftServers: ['2 GB', '10 GB', '1.25 cores'],
};

// Columns added after the original list, from each host's own site on 2026-12-24.
// Only what a site clearly says; anything not listed shows as "?" (unknown).
export const NEW_COLUMN_MARKS = {
  RapidMCServer: { pumpkinFocused: 'yes', backups: 'yes' },
  Server4Free: { pumpkinFocused: 'yes', noAccount: 'yes' },
  PlayMC: { pumpkinFocused: 'yes', noAccount: 'yes' },
  Kurbis: { pumpkinFocused: 'yes' },
  Mawer: { pumpkinFocused: 'yes' },
  'mc-sl': { pumpkinFocused: 'yes', noAccount: 'no', backups: 'yes' },
  PlayStrawberry: { pumpkinFocused: 'yes', backups: 'no' },
  QuickChunk: { pumpkinFocused: 'partial', noAccount: 'no' },
  OuiHeberg: { pumpkinFocused: 'partial', noAccount: 'no', backups: 'no' },
  Kixa: { pumpkinFocused: 'no', noAccount: 'no', backups: 'yes' },
  MCServerHost: { pumpkinFocused: 'no', noAccount: 'no' },
  OpenCraft: { pumpkinFocused: 'no', noAccount: 'no' },
  SwiftServers: { pumpkinFocused: 'no' },
  Craft4U: { pumpkinFocused: 'no' },
  TickHosting: { pumpkinFocused: 'no' },
  ChunkArc: { pumpkinFocused: 'no' },
  RespawnHost: { pumpkinFocused: 'no' },
};

const h = (name, url, codes, extra = {}) => {
  const [freeRam = '', freeStorage = '', freeCpu = ''] = FREE_SPECS[name] || [];
  return {
    name,
    url,
    features: FEATURES.filter((f) => codes.split(' ').includes(f.code)).map((f) => f.key),
    marks: NEW_COLUMN_MARKS[name] || {},
    freeRam,
    freeStorage,
    freeCpu,
    ...extra,
  };
};

export const SEED_HOSTS = [
  h('RespawnHost', 'https://respawnhost.com/en/pumpkin-minecraft-server-hosting/', 'B P N $'),
  h('TickHosting', 'https://tickhosting.com/portal/pumpkin', 'F B O H'),
  h('OuiHeberg', 'https://www.ouiheberg.com/en/free-minecraft-server', 'F H'),
  h('ChunkArc', 'https://www.chunkarc.net/guides/rust-minecraft-servers/', 'F'),
  h('RapidMCServer', 'https://rapidmcserver.com/', 'S F A B P'),
  h('Server4Free', 'https://server4free.minecraft.pe/', 'F H'),
  h('OpenCraft', 'https://opencraft.host/', 'F B'),
  h('Cheaply.HOST', 'https://cheaply.host/', '$'),
  h('Kixa', 'https://kixa.host/', 'S F A', {
    note: 'Prompts you to start when you join; you can also use /start in the lobby.',
  }),
  h('Craft4U', 'https://craft4u.net/', 'F'),
  h('Kurbis', 'https://kurbis.host/', 'S F A B P $'),
  h('QuickChunk', 'https://quickchunk.com/', 'S F A'),
  h('MCServerHost', 'https://www.mcserverhost.com/', 'F N'),
  h('uniz.host', 'https://uniz.host/', 'N $'),
  h('PlayMC', 'https://playmc.app/', 'S F A H'),
  h('Falcon Hosting', 'https://falconhosting.co.uk/', 'P $'),
  h('PlayStrawberry', 'https://playstrawberry.net/', 'F M H', {
    note: 'Runs a closed-source Pumpkin fork (optimisations, custom entities, security). Pumpkin plugins aren\u2019t supported yet; plugin support is planned.',
  }),
  h('Mawer', 'https://mawer.fr/', 'F B P N H', { added: '2026-12-18' }),
  h('mc-sl', 'https://claim.mc-sl.co.uk/', 'S F A B P N $', { featured: true }),
  h('SwiftServers', 'https://swiftservers.org/', 'F', {
    warning: 'May have stopped offering Pumpkin: their /services/pumpkin page returns a 404.',
    archive: 'https://web.archive.org/web/20260519151123/https://swiftservers.org/services/pumpkin',
  }),
];
