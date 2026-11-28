# Running Afterglow for real

Afterglow is one process and one data folder. It needs to be **awake on Sunday morning**
(it catches up if it wasn't) and reachable from your phone if you want to review there.
It does not need Claude Code running.

None of these deployments has been performed from this build environment. The Dockerfile
and compose file are written but **not yet built or run**; the plain Node route below is
what was exercised.

## Option A — on your Mac (free, simplest)

Good for trying it for a few weeks. It only runs while the Mac is on and awake.

```
npm install
npm run build
cp .env.example .env        # then edit
npm start                   # http://localhost:8787
```

To reach it from your iPhone at home, set `HOST=0.0.0.0` and
`AFTERGLOW_BASE_URL=http://<your-mac-name>.local:8787`, then open that address on the same
Wi-Fi. Do not expose it to the internet without HTTPS in front of it.

To keep it running, create `~/Library/LaunchAgents/com.afterglow.server.plist` that runs
`npm start` in this folder with `KeepAlive` true. (The Mac companion's installer in
`companion/` shows the pattern.)

## Option B — a small always-on server (recommended, about €5 a month)

Any small Linux server in the EU (Hetzner, Scaleway, OVH…) with Docker:

```
git clone <your repository> && cd afterglow
cp .env.example .env
#   set ANTHROPIC_API_KEY, LOB_API_KEY, and add:
#   AFTERGLOW_DOMAIN=afterglow.example.com
docker compose up -d
```

Caddy obtains an HTTPS certificate for `AFTERGLOW_DOMAIN` automatically. Point the DNS
name at the server first. Your data is in the `afterglow-data` volume.

## Option C — Fly.io

`fly.toml` is included: one machine in Madrid with a persistent volume, kept awake because
the scheduler lives in the process. Follow the commands at the top of the file.

## Not suitable

Vercel, Netlify and similar serverless hosts: there is nowhere to keep SQLite, no
long-running scheduler, and native image libraries are awkward. The web app alone could be
hosted there, but the API cannot.

## Environment

Every variable is described in [`.env.example`](../.env.example).

| Variable | Needed for |
|---|---|
| `AFTERGLOW_BASE_URL` | Links in notifications; `https://` also makes cookies Secure |
| `AFTERGLOW_DATA_DIR` | Where everything is stored |
| `ANTHROPIC_API_KEY` | AI curation and writing (optional) |
| `LOB_API_KEY` | Printing: `test_…` for proofs, `live_…` for real post (optional) |
| `AFTERGLOW_ALLOW_LIVE_ORDERS` | Must be `true` before a `live_` key is used |
| `HOST`, `PORT` | Where it listens |

## Backups

Everything is in `AFTERGLOW_DATA_DIR`: `afterglow.sqlite` (plus `-wal`/`-shm` files) and
`storage/`. Back up the whole folder. For a consistent database copy while it runs:

```
sqlite3 data/afterglow.sqlite ".backup 'backup.sqlite'"
```

The in-app *Download everything* is a second, human-readable copy: originals, postcard
PDFs and a JSON file. A weekly off-site copy of the data folder is the one operational
habit worth having — these are your child's photographs.

## Security checklist before it faces the internet

- HTTPS in front (Caddy does this in Option B).
- A long passphrase. There is one account and no second factor yet.
- `AFTERGLOW_DEMO_GUEST` unset or `false` (the production default) so strangers cannot
  open the demonstration.
- An encrypted disk or volume.
- Keep the server updated; restart after `git pull && docker compose up -d --build`.

## Updating

Migrations run on start. Back up the data folder, pull, rebuild, restart.
