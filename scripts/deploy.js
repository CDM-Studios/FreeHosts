// Builds the site and makes two upload-ready folders (and zips) in deploy/:
//   deploy/whm         PHP version for cPanel/WHM: upload into public_html
//   deploy/game-panel  Node version for a game panel (e.g. Pterodactyl): upload to the server's files
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_KEYS } from '../src/data/features.js';
import { SEED_HOSTS } from '../server/seed-hosts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'deploy');
const whm = path.join(out, 'whm');
const panel = path.join(out, 'game-panel');
const p = (...parts) => path.join(root, ...parts);

console.log('Building the site…');
execSync('npm run build', { cwd: root, stdio: 'inherit' });

// Keep the setup key from an earlier deploy, so re-uploading doesn't change it.
const oldConfig = path.join(whm, 'api', 'config.php');
const oldKey = existsSync(oldConfig) && /'setup_key'\s*=>\s*'([A-Za-z0-9_-]{16,})'/.exec(readFileSync(oldConfig, 'utf8'))?.[1];
const setupKey = oldKey || randomBytes(18).toString('base64url');

rmSync(out, { recursive: true, force: true });

// ---------- WHM / cPanel (PHP) ----------
mkdirSync(path.join(whm, 'api'), { recursive: true });
cpSync(p('dist'), whm, { recursive: true });
cpSync(p('php', '.htaccess'), path.join(whm, '.htaccess'));
cpSync(p('php', 'api', 'index.php'), path.join(whm, 'api', 'index.php'));
writeFileSync(
  path.join(whm, 'api', 'config.php'),
  readFileSync(p('php', 'api', 'config.php'), 'utf8').replace("'CHANGE-ME'", `'${setupKey}'`)
);
writeFileSync(path.join(whm, 'api', 'features.json'), JSON.stringify(FEATURE_KEYS));
writeFileSync(path.join(whm, 'api', 'seed.json'), JSON.stringify(SEED_HOSTS, null, 1));

// ---------- Game panel (Node) ----------
mkdirSync(path.join(panel, 'src', 'data'), { recursive: true });
cpSync(p('dist'), path.join(panel, 'dist'), { recursive: true });
cpSync(p('server'), path.join(panel, 'server'), { recursive: true });
cpSync(p('src', 'data', 'features.js'), path.join(panel, 'src', 'data', 'features.js'));
writeFileSync(path.join(panel, 'index.js'), "// Entry point for game panels that run index.js.\nimport './server/index.js';\n");
const pkg = JSON.parse(readFileSync(p('package.json'), 'utf8'));
writeFileSync(
  path.join(panel, 'package.json'),
  JSON.stringify(
    {
      name: pkg.name,
      version: pkg.version,
      private: true,
      type: 'module',
      main: 'index.js',
      scripts: { start: 'node index.js' },
      engines: pkg.engines,
      dependencies: { express: pkg.dependencies.express },
    },
    null,
    2
  ) + '\n'
);

// ---------- zips ----------
const zip = (dir, name, exclude = []) => {
  try {
    const entries = readdirSync(dir).map((e) => `"${e}"`).join(' ');
    const excludes = exclude.map((e) => `--exclude "${e}"`).join(' ');
    // On Windows use its own tar (bsdtar), which can write zips; Git's GNU tar can't.
    const tar =
      process.platform === 'win32' ? `"${path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')}"` : 'bsdtar';
    execSync(`${tar} -a -c -f "${path.join(out, name)}" ${excludes} ${entries}`, { cwd: dir, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
// whm-update.zip leaves out config.php, so updating a live site can't reset its settings.
const zipped =
  zip(whm, 'whm.zip') && zip(whm, 'whm-update.zip', ['api/config.php']) && zip(panel, 'game-panel.zip');

console.log(`
Done.${zipped ? ' Zips are in deploy/.' : ' (Couldn\u2019t make zips; upload the folders instead.)'}

WHM / cPanel (PHP 8+ with pdo_sqlite):
  Upload deploy/whm${zipped ? ' (or whm.zip)' : ''} into public_html, then open /admin.
  Setup key for the first admin: ${setupKey}
  (It's also in api/config.php.)

Game panel (Node 22.13+):
  Upload deploy/game-panel${zipped ? ' (or game-panel.zip)' : ''}, run "npm install", start with "node index.js".
  The first admin password is printed in the server console on first start.
`);
