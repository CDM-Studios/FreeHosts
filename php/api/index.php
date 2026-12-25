<?php
// FreeHosts API for PHP hosting (cPanel/WHM). Same endpoints as server/index.js.
// Needs PHP 8.0+ with pdo_sqlite. Apache sends /api/* here (see the .htaccess next to index.html).
declare(strict_types=1);

$config = require __DIR__ . '/config.php';
$FEATURE_KEYS = json_decode((string) file_get_contents(__DIR__ . '/features.json'), true) ?: [];

const COOKIE = 'fh_session';
const SESSION_DAYS = 7;
const MIN_PASSWORD = 10;
const MAX_PENDING_REQUESTS = 500;
// Same markers as src/data/features.js.
const MARK_KEYS = ['yes', 'partial', 'paid', 'neutral', 'bad', 'unknown', 'no'];
const HAS_MARKS = ['yes', 'partial', 'paid', 'neutral'];

header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Cache-Control: no-store');

final class HttpError extends Exception
{
    public function __construct(public int $status, string $message, public ?string $errCode = null)
    {
        parent::__construct($message);
    }
}

function respond(int $status, $data): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function now_iso(): string
{
    return (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s.v\Z');
}

// ---------- database ----------

function open_db(array $config): PDO
{
    $dir = rtrim($config['storage_dir'], '/\\');
    if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
        throw new RuntimeException("Can't create the storage folder $dir");
    }
    // In case the folder is inside the web root: block downloads of the database.
    if (!file_exists("$dir/.htaccess")) {
        file_put_contents("$dir/.htaccess", "Require all denied\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
    }
    $db = new PDO('sqlite:' . $dir . '/freehosts.db', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_TIMEOUT => 5,
    ]);
    $db->exec('PRAGMA foreign_keys = ON');
    return $db;
}

function q(string $sql, array $params = []): PDOStatement
{
    global $db;
    $stmt = $db->prepare($sql);
    $stmt->execute($params);
    return $stmt;
}

function one(string $sql, array $params = []): ?array
{
    $row = q($sql, $params)->fetch();
    return $row === false ? null : $row;
}

function all(string $sql, array $params = []): array
{
    return q($sql, $params)->fetchAll();
}

function transaction(callable $fn)
{
    global $db;
    $db->beginTransaction();
    try {
        $result = $fn();
        $db->commit();
        return $result;
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

function setup_schema(): void
{
    global $db;
    $db->exec("
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        must_change_password INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hosts (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        features TEXT NOT NULL DEFAULT '[]',
        free_ram TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        warning TEXT NOT NULL DEFAULT '',
        archive_url TEXT NOT NULL DEFAULT '',
        featured INTEGER NOT NULL DEFAULT 0,
        added_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS requests (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL,
        features TEXT NOT NULL DEFAULT '[]',
        free_ram TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        contact TEXT NOT NULL DEFAULT '',
        is_owner INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
        host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL,
        review_note TEXT NOT NULL DEFAULT '',
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS requests_status ON requests(status, created_at);
      CREATE TABLE IF NOT EXISTS rate_limits (bucket TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS rate_limits_bucket ON rate_limits(bucket, at);
    ");

    $seed = json_decode((string) file_get_contents(__DIR__ . '/seed.json'), true) ?: [];

    if ((int) one('SELECT COUNT(*) AS n FROM hosts')['n'] === 0) {
        $ts = now_iso();
        transaction(function () use ($seed, $ts) {
            foreach ($seed as $h) {
                q('INSERT INTO hosts (name, url, features, note, warning, archive_url, featured, added_at, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                    $h['name'], $h['url'], json_encode($h['features']), $h['note'] ?? '', $h['warning'] ?? '',
                    $h['archive'] ?? '', !empty($h['featured']) ? 1 : 0, $h['added'] ?? null, $ts, $ts,
                ]);
            }
        });
    }

    // Same migrations, in the same order, as server/db.js.
    $migrations = [
        function () {
            foreach (['hosts', 'requests'] as $table) {
                q("ALTER TABLE $table ADD COLUMN free_storage TEXT NOT NULL DEFAULT ''");
                q("ALTER TABLE $table ADD COLUMN free_cpu TEXT NOT NULL DEFAULT ''");
            }
        },
        function () use ($seed) {
            foreach ($seed as $h) {
                q("UPDATE hosts SET
                     free_ram = CASE WHEN free_ram = '' THEN ? ELSE free_ram END,
                     free_storage = CASE WHEN free_storage = '' THEN ? ELSE free_storage END,
                     free_cpu = CASE WHEN free_cpu = '' THEN ? ELSE free_cpu END
                   WHERE name = ?", [$h['freeRam'] ?? '', $h['freeStorage'] ?? '', $h['freeCpu'] ?? '', $h['name']]);
            }
        },
        function () {
            q('ALTER TABLE requests ADD COLUMN target_host_id INTEGER REFERENCES hosts(id) ON DELETE SET NULL');
        },
        function () {
            q("ALTER TABLE hosts ADD COLUMN marks TEXT NOT NULL DEFAULT '{}'");
            q("ALTER TABLE requests ADD COLUMN marks TEXT NOT NULL DEFAULT '{}'");
        },
        // Researched markers for the new columns, only where a host has none for that column yet.
        function () use ($seed) {
            foreach ($seed as $h) {
                if (empty($h['marks'])) continue;
                $row = one('SELECT id, features, marks FROM hosts WHERE name = ?', [$h['name']]);
                if (!$row) continue;
                $marks = json_decode($row['marks'] ?: '{}', true) ?: [];
                $features = json_decode($row['features'] ?: '[]', true) ?: [];
                foreach ($h['marks'] as $key => $mark) {
                    if (!empty($marks[$key])) continue;
                    $marks[$key] = $mark;
                    $features = array_values(array_filter($features, fn ($k) => $k !== $key));
                    if (in_array($mark, HAS_MARKS, true)) $features[] = $key;
                }
                q('UPDATE hosts SET features = ?, marks = ? WHERE id = ?', [json_encode($features), json_encode((object) $marks), $row['id']]);
            }
        },
    ];
    $version = (int) one('PRAGMA user_version')['user_version'];
    for ($v = $version; $v < count($migrations); $v++) {
        transaction(function () use ($migrations, $v) {
            $migrations[$v]();
            q('PRAGMA user_version = ' . ($v + 1));
        });
    }
}

// ---------- input ----------

function text($v, int $max): string
{
    if (!is_string($v)) return '';
    $v = trim($v);
    return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max);
}

function required_text($v, int $max, string $field): string
{
    $s = text($v, $max);
    if ($s === '') throw new HttpError(400, "$field is required.");
    return $s;
}

function valid_url($v, string $field, bool $required = true): string
{
    $s = text($v, 500);
    if ($s === '') {
        if ($required) throw new HttpError(400, "$field is required.");
        return '';
    }
    $scheme = strtolower((string) parse_url($s, PHP_URL_SCHEME));
    if (!in_array($scheme, ['http', 'https'], true)) {
        throw new HttpError(400, "$field must start with http:// or https://");
    }
    if (filter_var($s, FILTER_VALIDATE_URL) === false || !parse_url($s, PHP_URL_HOST)) {
        throw new HttpError(400, "$field must be a full link starting with https://");
    }
    return $s;
}

function clean_marks($v): array
{
    global $FEATURE_KEYS;
    $out = [];
    if (is_array($v)) {
        foreach ($FEATURE_KEYS as $k) {
            if (isset($v[$k]) && in_array($v[$k], MARK_KEYS, true)) $out[$k] = $v[$k];
        }
    }
    return $out;
}

// "expires" is stored the original way round: set when free servers expire (shown as a red ✗).
function marks_to_features(array $marks): array
{
    global $FEATURE_KEYS;
    return array_values(array_filter($FEATURE_KEYS, fn ($k) => $k === 'expires'
        ? ($marks[$k] ?? null) === 'bad'
        : in_array($marks[$k] ?? null, HAS_MARKS, true)));
}

// Markers win: when a body has them, the yes/no features list is worked out from them.
function features_and_marks(array $b): array
{
    $marks = clean_marks($b['marks'] ?? null);
    $list = $marks ? marks_to_features($marks) : clean_features($b['features'] ?? null);
    return ['features' => json_encode($list), 'marks' => json_encode((object) $marks)];
}

function parse_marks(?string $v): object
{
    return (object) clean_marks(json_decode($v ?: '{}', true));
}

function clean_features($v): array
{
    global $FEATURE_KEYS;
    if (!is_array($v)) return [];
    return array_values(array_filter($FEATURE_KEYS, fn ($k) => in_array($k, $v, true)));
}

function hostname_of(string $url): ?string
{
    $host = parse_url($url, PHP_URL_HOST);
    return $host ? preg_replace('/^www\./', '', strtolower($host)) : null;
}

function valid_id($v): int
{
    if (!is_scalar($v) || !preg_match('/^[1-9]\d{0,17}$/', (string) $v)) throw new HttpError(400, 'Invalid id.');
    return (int) $v;
}

function validate_password($pw): string
{
    if (!is_string($pw) || strlen($pw) < MIN_PASSWORD) {
        throw new HttpError(400, 'Password must be at least ' . MIN_PASSWORD . ' characters.');
    }
    if (strlen($pw) > 200) throw new HttpError(400, 'Password is too long.');
    return $pw;
}

function validate_username($v): string
{
    $s = text($v, 40);
    if (!preg_match('/^[a-zA-Z0-9_.-]{3,40}$/', $s)) {
        throw new HttpError(400, 'Username must be 3–40 characters: letters, numbers, dot, dash or underscore.');
    }
    return $s;
}

// ---------- output ----------

function to_host(array $r): array
{
    global $FEATURE_KEYS;
    $list = json_decode($r['features'], true) ?: [];
    $flags = [];
    foreach ($FEATURE_KEYS as $k) $flags[$k] = in_array($k, $list, true);
    return [
        'id' => (int) $r['id'],
        'name' => $r['name'],
        'url' => $r['url'],
        'features' => $list,
        'marks' => parse_marks($r['marks'] ?? null),
    ] + $flags + [
        'freeRam' => $r['free_ram'],
        'freeStorage' => $r['free_storage'],
        'freeCpu' => $r['free_cpu'],
        'note' => $r['note'],
        'warning' => $r['warning'],
        'archive' => $r['archive_url'],
        'featured' => (bool) $r['featured'],
        'added' => $r['added_at'],
        'updatedAt' => $r['updated_at'],
    ];
}

function to_request(array $r): array
{
    return [
        'id' => (int) $r['id'],
        'name' => $r['name'],
        'url' => $r['url'],
        'features' => json_decode($r['features'], true) ?: [],
        'marks' => parse_marks($r['marks'] ?? null),
        'freeRam' => $r['free_ram'],
        'freeStorage' => $r['free_storage'],
        'freeCpu' => $r['free_cpu'],
        'notes' => $r['notes'],
        'contact' => $r['contact'],
        'isOwner' => (bool) $r['is_owner'],
        'status' => $r['status'],
        'hostId' => $r['host_id'] === null ? null : (int) $r['host_id'],
        'reviewNote' => $r['review_note'],
        'reviewedBy' => $r['reviewer'] ?? null,
        'reviewedAt' => $r['reviewed_at'],
        'createdAt' => $r['created_at'],
        'targetHostId' => isset($r['target_host_id']) ? (int) $r['target_host_id'] : null,
    ];
}

function host_input(array $b): array
{
    return [
        'name' => required_text($b['name'] ?? null, 80, 'Name'),
        'url' => valid_url($b['url'] ?? null, 'Website'),
    ] + features_and_marks($b) + [
        'free_ram' => text($b['freeRam'] ?? null, 40),
        'free_storage' => text($b['freeStorage'] ?? null, 40),
        'free_cpu' => text($b['freeCpu'] ?? null, 40),
        'note' => text($b['note'] ?? null, 500),
        'warning' => text($b['warning'] ?? null, 300),
        'archive_url' => valid_url($b['archive'] ?? null, 'Archive link', false),
        'featured' => !empty($b['featured']) ? 1 : 0,
    ];
}

function get_host(int $id): ?array
{
    $r = one('SELECT * FROM hosts WHERE id = ?', [$id]);
    return $r ? to_host($r) : null;
}

function insert_host(array $d): int
{
    global $db;
    $ts = now_iso();
    q('INSERT INTO hosts (name, url, features, marks, free_ram, free_storage, free_cpu, note, warning, archive_url, featured, added_at, created_at, updated_at)
       VALUES (:name, :url, :features, :marks, :free_ram, :free_storage, :free_cpu, :note, :warning, :archive_url, :featured, :ts, :ts2, :ts3)',
        array_merge(prefix($d), [':ts' => $ts, ':ts2' => $ts, ':ts3' => $ts]));
    return (int) $db->lastInsertId();
}

function update_host(int $id, array $d): void
{
    $n = q('UPDATE hosts SET name = :name, url = :url, features = :features, marks = :marks, free_ram = :free_ram, free_storage = :free_storage,
              free_cpu = :free_cpu, note = :note, warning = :warning, archive_url = :archive_url, featured = :featured, updated_at = :ts
            WHERE id = :id', array_merge(prefix($d), [':ts' => now_iso(), ':id' => $id]))->rowCount();
    if (!$n) throw new HttpError(404, 'Host not found.');
}

function prefix(array $d): array
{
    $out = [];
    foreach ($d as $k => $v) $out[":$k"] = $v;
    return $out;
}

// ---------- auth ----------

function client_ip(): string
{
    return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');
}

function rate_limit(string $bucket, int $window, int $max, string $message): void
{
    global $config;
    // Store a hash, not the visitor's IP address.
    $key = $bucket . ':' . hash('sha256', client_ip() . '|' . $config['setup_key']);
    $now = time();
    if (random_int(1, 50) === 1) q('DELETE FROM rate_limits WHERE at < ?', [$now - 86400]);
    $n = (int) one('SELECT COUNT(*) AS n FROM rate_limits WHERE bucket = ? AND at > ?', [$key, $now - $window])['n'];
    if ($n >= $max) throw new HttpError(429, $message);
    q('INSERT INTO rate_limits (bucket, at) VALUES (?, ?)', [$key, $now]);
}

function login_limit(): void
{
    rate_limit('login', 15 * 60, 10, 'Too many login attempts. Try again in 15 minutes.');
}

function token_hash(string $t): string
{
    return hash('sha256', $t);
}

function set_session_cookie(string $value, int $expires): void
{
    setcookie(COOKIE, $value, [
        'expires' => $expires,
        'path' => '/',
        'httponly' => true,
        'samesite' => 'Strict',
        'secure' => is_https(),
    ]);
}

function create_session(int $userId): void
{
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    $expires = time() + SESSION_DAYS * 86400;
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [token_hash($token), $userId, $expires * 1000]);
    set_session_cookie($token, $expires);
}

function current_token(): ?string
{
    $t = $_COOKIE[COOKIE] ?? null;
    return is_string($t) && $t !== '' ? $t : null;
}

function load_user(): ?array
{
    $t = current_token();
    if (!$t) return null;
    $row = one('SELECT u.id, u.username, u.must_change_password FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND s.expires_at > ?', [token_hash($t), time() * 1000]);
    return $row ? [
        'id' => (int) $row['id'],
        'username' => $row['username'],
        'mustChangePassword' => (bool) $row['must_change_password'],
    ] : null;
}

function require_login(?array $user): array
{
    if (!$user) throw new HttpError(401, 'Please log in.');
    return $user;
}

function require_admin(?array $user): array
{
    $user = require_login($user);
    if ($user['mustChangePassword']) throw new HttpError(403, 'Change your password first.', 'password_change_required');
    return $user;
}

// ---------- request handling ----------

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$uriPath = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$path = preg_replace('#^.*?/api(?=/|$)#', '', $uriPath, 1);
$path = '/' . trim((string) $path, '/');

try {
    $db = open_db($config);
    setup_schema();
    if (random_int(1, 100) === 1) q('DELETE FROM sessions WHERE expires_at <= ?', [time() * 1000]);

    $body = [];
    if (!in_array($method, ['GET', 'HEAD'], true)) {
        // Writes must be JSON, which a cross-site form can't send.
        $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
        if ($type !== 'application/json') throw new HttpError(415, 'Expected JSON.');
        $raw = (string) file_get_contents('php://input', false, null, 0, 20 * 1024 + 1);
        if (strlen($raw) > 20 * 1024) throw new HttpError(413, 'That’s too much text.');
        if ($raw !== '') {
            $body = json_decode($raw, true);
            if (!is_array($body)) throw new HttpError(400, 'Invalid JSON.');
        }
    }

    $user = load_user();
    $route = "$method $path";

    // ----- public -----

    if ($route === 'GET /hosts') {
        $hosts = array_map('to_host', all('SELECT * FROM hosts ORDER BY name COLLATE NOCASE'));
        $last = one('SELECT MAX(updated_at) AS t FROM hosts')['t'];
        respond(200, ['hosts' => $hosts, 'lastUpdated' => $last]);
    }

    if ($route === 'POST /requests') {
        rate_limit('requests', 3600, 5, 'Too many requests from you. Please try again later.');
        if (text($body['company'] ?? null, 100) !== '') respond(201, ['ok' => true]); // honeypot
        $pending = (int) one("SELECT COUNT(*) AS n FROM requests WHERE status = 'pending'")['n'];
        if ($pending >= MAX_PENDING_REQUESTS) {
            throw new HttpError(503, 'The request queue is full right now. Please try again later.');
        }
        // Edit requests name the listed host they want changed, and must say what's wrong.
        $targetHostId = null;
        if (isset($body['targetHostId']) && $body['targetHostId'] !== '') {
            $targetHostId = valid_id($body['targetHostId']);
            if (!get_host($targetHostId)) throw new HttpError(400, 'That host is no longer listed.');
            if (text($body['notes'] ?? null, 1000) === '') throw new HttpError(400, 'Please say what’s wrong.');
        }
        $fm = features_and_marks($body);
        q('INSERT INTO requests (name, url, features, marks, free_ram, free_storage, free_cpu, notes, contact, is_owner, created_at, target_host_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            required_text($body['name'] ?? null, 80, 'Host name'),
            valid_url($body['url'] ?? null, 'Website'),
            $fm['features'],
            $fm['marks'],
            text($body['freeRam'] ?? null, 40),
            text($body['freeStorage'] ?? null, 40),
            text($body['freeCpu'] ?? null, 40),
            text($body['notes'] ?? null, 1000),
            text($body['contact'] ?? null, 100),
            !empty($body['isOwner']) ? 1 : 0,
            now_iso(),
            $targetHostId,
        ]);
        respond(201, ['ok' => true]);
    }

    // ----- auth -----

    if ($route === 'GET /auth/me') {
        $setup = (int) one('SELECT COUNT(*) AS n FROM users')['n'] === 0;
        respond(200, ['user' => $user, 'setupRequired' => $setup]);
    }

    // First admin, only while there are no admins, and only with the setup key from config.php.
    if ($route === 'POST /auth/setup') {
        login_limit();
        $key = (string) ($config['setup_key'] ?? '');
        if (strlen($key) < 16 || str_contains($key, 'CHANGE')) {
            throw new HttpError(500, 'Set a setup_key in api/config.php first.');
        }
        if (!hash_equals($key, (string) ($body['setupKey'] ?? ''))) throw new HttpError(403, 'Wrong setup key.');
        $username = validate_username($body['username'] ?? null);
        $password = validate_password($body['password'] ?? null);
        $id = transaction(function () use ($username, $password) {
            global $db;
            if ((int) one('SELECT COUNT(*) AS n FROM users')['n'] > 0) throw new HttpError(409, 'Setup is already done.');
            q('INSERT INTO users (username, password_hash, must_change_password, created_at) VALUES (?, ?, 0, ?)',
                [$username, password_hash($password, PASSWORD_DEFAULT), now_iso()]);
            return (int) $db->lastInsertId();
        });
        create_session($id);
        respond(200, ['user' => ['id' => $id, 'username' => $username, 'mustChangePassword' => false]]);
    }

    if ($route === 'POST /auth/login') {
        login_limit();
        $username = text($body['username'] ?? null, 40);
        $password = is_string($body['password'] ?? null) ? substr($body['password'], 0, 200) : '';
        $u = one('SELECT * FROM users WHERE username = ?', [$username]);
        $ok = false;
        if ($u) {
            $ok = password_verify($password, $u['password_hash']);
        } else {
            password_verify($password, password_hash('timing', PASSWORD_DEFAULT)); // same timing either way
        }
        if (!$ok) throw new HttpError(401, 'Wrong username or password.');
        if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
            q('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $u['id']]);
        }
        create_session((int) $u['id']);
        respond(200, ['user' => [
            'id' => (int) $u['id'],
            'username' => $u['username'],
            'mustChangePassword' => (bool) $u['must_change_password'],
        ]]);
    }

    if ($route === 'POST /auth/logout') {
        $t = current_token();
        if ($t) q('DELETE FROM sessions WHERE token_hash = ?', [token_hash($t)]);
        set_session_cookie('', time() - 3600);
        respond(200, ['ok' => true]);
    }

    if ($route === 'POST /auth/password') {
        $me = require_login($user);
        login_limit();
        $u = one('SELECT * FROM users WHERE id = ?', [$me['id']]);
        $current = (string) ($body['current'] ?? '');
        if (!password_verify($current, $u['password_hash'])) throw new HttpError(400, 'Your current password is wrong.');
        $next = validate_password($body['next'] ?? null);
        if ($next === $current) throw new HttpError(400, 'Pick a different password from your current one.');
        q('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [password_hash($next, PASSWORD_DEFAULT), $me['id']]);
        q('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', [$me['id'], token_hash((string) current_token())]);
        respond(200, ['ok' => true]);
    }

    // ----- admin -----

    if (str_starts_with($path, '/admin/')) {
        $me = require_admin($user);
        $seg = explode('/', trim(substr($path, strlen('/admin/')), '/'));
        $res = $seg[0] ?? '';
        $id = isset($seg[1]) ? valid_id($seg[1]) : null;
        $action = $seg[2] ?? null;

        if ($route === 'GET /admin/stats') {
            respond(200, [
                'pending' => (int) one("SELECT COUNT(*) AS n FROM requests WHERE status = 'pending'")['n'],
                'hosts' => (int) one('SELECT COUNT(*) AS n FROM hosts')['n'],
                'featured' => (int) one('SELECT COUNT(*) AS n FROM hosts WHERE featured = 1')['n'],
                'admins' => (int) one('SELECT COUNT(*) AS n FROM users')['n'],
            ]);
        }

        // requests
        if ($res === 'requests') {
            if ($method === 'GET' && $id === null) {
                $status = in_array($_GET['status'] ?? '', ['pending', 'approved', 'denied'], true) ? $_GET['status'] : 'pending';
                $order = $status === 'pending' ? 'ASC' : 'DESC';
                $rows = all("SELECT r.*, u.username AS reviewer FROM requests r LEFT JOIN users u ON u.id = r.reviewed_by
                             WHERE r.status = ? ORDER BY r.created_at $order LIMIT 200", [$status]);
                // Edit requests point at their host; other requests may match a listed host by website.
                $byId = [];
                $byHost = [];
                foreach (all('SELECT * FROM hosts') as $h) {
                    $host = to_host($h);
                    $byId[$host['id']] = $host;
                    $byHost[hostname_of($h['url'])] = $host;
                }
                $out = array_map(fn ($r) => to_request($r) + [
                    'existingHost' => ($r['target_host_id'] !== null ? ($byId[(int) $r['target_host_id']] ?? null) : null)
                        ?? ($byHost[hostname_of($r['url'])] ?? null),
                ], $rows);
                respond(200, ['requests' => $out]);
            }

            $pendingRequest = function (int $rid): array {
                $r = one('SELECT * FROM requests WHERE id = ?', [$rid]);
                if (!$r) throw new HttpError(404, 'Request not found.');
                if ($r['status'] !== 'pending') throw new HttpError(409, "This request was already {$r['status']}.");
                return $r;
            };

            if ($method === 'POST' && $id !== null && $action === 'approve') {
                $data = host_input($body);
                $hostId = transaction(function () use ($pendingRequest, $id, $data, $body, $me) {
                    $pendingRequest($id);
                    if (!empty($body['targetHostId'])) {
                        $hid = valid_id($body['targetHostId']);
                        update_host($hid, $data);
                    } else {
                        $hid = insert_host($data);
                    }
                    q("UPDATE requests SET status = 'approved', host_id = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
                        [$hid, text($body['reviewNote'] ?? null, 300), $me['id'], now_iso(), $id]);
                    return $hid;
                });
                respond(200, ['host' => get_host($hostId)]);
            }

            if ($method === 'POST' && $id !== null && $action === 'deny') {
                $pendingRequest($id);
                q("UPDATE requests SET status = 'denied', review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?",
                    [text($body['reason'] ?? null, 300), $me['id'], now_iso(), $id]);
                respond(200, ['ok' => true]);
            }

            if ($method === 'DELETE' && $id !== null && $action === null) {
                if (!q('DELETE FROM requests WHERE id = ?', [$id])->rowCount()) throw new HttpError(404, 'Request not found.');
                respond(200, ['ok' => true]);
            }
        }

        // hosts
        if ($res === 'hosts') {
            if ($method === 'POST' && $id === null) {
                respond(201, ['host' => get_host(insert_host(host_input($body)))]);
            }
            if ($method === 'PUT' && $id !== null && $action === null) {
                update_host($id, host_input($body));
                respond(200, ['host' => get_host($id)]);
            }
            if ($method === 'PATCH' && $id !== null && $action === 'featured') {
                $n = q('UPDATE hosts SET featured = ?, updated_at = ? WHERE id = ?', [!empty($body['featured']) ? 1 : 0, now_iso(), $id])->rowCount();
                if (!$n) throw new HttpError(404, 'Host not found.');
                respond(200, ['host' => get_host($id)]);
            }
            if ($method === 'DELETE' && $id !== null && $action === null) {
                if (!q('DELETE FROM hosts WHERE id = ?', [$id])->rowCount()) throw new HttpError(404, 'Host not found.');
                respond(200, ['ok' => true]);
            }
        }

        // users
        if ($res === 'users') {
            if ($method === 'GET' && $id === null) {
                $rows = all('SELECT u.id, u.username, u.must_change_password, u.created_at, c.username AS created_by
                             FROM users u LEFT JOIN users c ON c.id = u.created_by ORDER BY u.created_at');
                respond(200, ['users' => array_map(fn ($u) => [
                    'id' => (int) $u['id'],
                    'username' => $u['username'],
                    'mustChangePassword' => (bool) $u['must_change_password'],
                    'createdAt' => $u['created_at'],
                    'createdBy' => $u['created_by'],
                    'isYou' => (int) $u['id'] === $me['id'],
                ], $rows)]);
            }
            if ($method === 'POST' && $id === null) {
                $username = validate_username($body['username'] ?? null);
                $password = validate_password($body['password'] ?? null);
                if (one('SELECT 1 AS x FROM users WHERE username = ?', [$username])) throw new HttpError(409, 'That username is taken.');
                q('INSERT INTO users (username, password_hash, must_change_password, created_at, created_by) VALUES (?, ?, 1, ?, ?)',
                    [$username, password_hash($password, PASSWORD_DEFAULT), now_iso(), $me['id']]);
                respond(201, ['ok' => true]);
            }
            if ($method === 'POST' && $id !== null && $action === 'reset-password') {
                if ($id === $me['id']) throw new HttpError(400, 'Use the Account tab to change your own password.');
                $password = validate_password($body['password'] ?? null);
                $n = q('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $id])->rowCount();
                if (!$n) throw new HttpError(404, 'User not found.');
                q('DELETE FROM sessions WHERE user_id = ?', [$id]);
                respond(200, ['ok' => true]);
            }
            if ($method === 'DELETE' && $id !== null && $action === null) {
                if ($id === $me['id']) throw new HttpError(400, 'You can’t remove yourself.');
                transaction(function () use ($id) {
                    if ((int) one('SELECT COUNT(*) AS n FROM users')['n'] <= 1) throw new HttpError(400, 'There must be at least one admin.');
                    if (!q('DELETE FROM users WHERE id = ?', [$id])->rowCount()) throw new HttpError(404, 'User not found.');
                });
                respond(200, ['ok' => true]);
            }
        }
    }

    throw new HttpError(404, 'Not found.');
} catch (HttpError $e) {
    $out = ['error' => $e->getMessage()];
    if ($e->errCode) $out['code'] = $e->errCode;
    respond($e->status, $out);
} catch (Throwable $e) {
    error_log('[FreeHosts] ' . $e);
    respond(500, ['error' => 'Something went wrong on the server.']);
}
