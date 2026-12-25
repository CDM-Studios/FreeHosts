# FreeHosts

A directory of hosting providers that offer [Pumpkin](https://pumpkinmc.org/) Minecraft servers, the Rust server software. Live at **https://hosts.mc-sl.co.uk/**.

Visitors can:

- browse the list and filter or sort it by feature and free-plan specs;
- request that a new host be added;
- suggest an edit when a listing is wrong.

Admins review the requests in a dashboard at `/admin`.

## Features

- A feature table (start on join, free plan, Bedrock, plugins, backups and so on). Each cell holds one of seven markers: yes, partly, paid only, neutral, drawback, unknown or no.
- Free-plan RAM, storage and CPU for each host.
- Gold highlighting for featured hosts.
- Admin dashboard:
  - approve or deny add and edit requests;
  - add, edit, delete and feature hosts;
  - manage admin accounts;
  - change your own password.
- Two backends with the same API: Node (Express + built-in `node:sqlite`) and PHP (PDO SQLite) for cPanel/WHM hosting.

## Development

Requires **Node 22.13 or newer**.

```sh
npm install
npm run dev
```

`npm run dev` starts two things:

- the site at http://localhost:3000;
- the API at http://localhost:3001. Vite proxies `/api` to it.

On first run the server creates an admin account and prints its password in the terminal. You must change that password the first time you log in at `/admin`.

| Script | What it does |
|---|---|
| `npm run dev` | Site and API, both reloading on changes |
| `npm run build` | Builds the site into `dist/` |
| `npm start` | Runs the Node server, which also serves `dist/` |
| `npm run deploy` | Builds both deploy packages into `deploy/` (see below) |

### Environment variables (Node)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` / `SERVER_PORT` | `3001` | Port to listen on (`SERVER_PORT` is what game panels set) |
| `STORAGE_DIR` | `storage/` | Where the SQLite database is kept |
| `ADMIN_USERNAME` | `admin` | Username for the first admin |
| `ADMIN_PASSWORD` | random | Password for the first admin |
| `TRUST_PROXY` | unset | Express `trust proxy` setting, when behind a reverse proxy |

The first-admin variables are only used when the database has no admin yet.

## Deploying

`npm run deploy` creates these in `deploy/`:

| Package | Contents | Use |
|---|---|---|
| `whm.zip` | Built site, `.htaccess`, PHP API, a `config.php` with a generated setup key | First install on PHP 8 hosting with SQLite (cPanel/WHM) |
| `whm-update.zip` | The same files without `api/config.php` | Updating a live PHP install without replacing its setup key |
| `game-panel.zip` | Built site and the Node server | Hosting on a game panel or any Node host: `npm install --omit=dev`, then `node index.js` |

To finish a PHP install:

1. Extract `whm.zip` into the web root.
2. Open `/admin`.
3. Create the first admin, using the setup key from `api/config.php`.

The database lives in `api/storage/`. An `.htaccess` file blocks web access to it. You can point `storage_dir` in `config.php` outside `public_html` instead.

The `deploy/` folder is git-ignored, because its `config.php` holds the real setup key.

## Project layout

```
src/            React site (Vite + Tailwind)
  admin/        Admin dashboard
  data/         Feature definitions, shared with both backends
server/         Node API, auth, database, seed host list
php/            PHP API and Apache config
scripts/        Deploy script
```

## Disclosure

The site is run by mc-sl, which is also one of the hosts listed.
