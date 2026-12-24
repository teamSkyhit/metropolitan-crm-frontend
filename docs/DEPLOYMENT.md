# Production deployment (DigitalOcean)

Production CRM frontend deploys to the shared DigitalOcean droplet when code lands on `main`.
GitHub Actions builds the Next.js standalone bundle, then ships **only that compiled runtime**
over SSH. The droplet never runs `npm ci` or `next build`, so a frontend release does not compete
with other live apps for CPU or RAM.

The same droplet already hosts `metropolitan-backend` (PM2, `127.0.0.1:8401`, nvm Node 22) and
will host another client backend. This pipeline reloads **only** the `metropolitan-crm` PM2
process, binds it to `127.0.0.1:8402`, and caps it at `300M` so those apps keep their memory.

| Item            | Production value                                               |
| --------------- | -------------------------------------------------------------- |
| Process manager | PM2 (`pm2-deploy.service`, user `deploy`)                      |
| App directory   | `/var/www/prod/metropolitan-crm`                               |
| Process name    | `metropolitan-crm` (`ecosystem.config.cjs`)                    |
| Runtime         | system Node 20 (`/usr/bin/node`); do not switch this app to 22 |
| Bind            | `HOSTNAME=127.0.0.1`, `PORT=8402` (Nginx reverse proxy)        |
| Memory cap      | `max_memory_restart: '300M'`, `instances: 1`, fork mode        |
| Public hostname | `crm.metroind.com.au`                                          |

GitHub Actions never stores the droplet IP, SSH user, or keys in the repository. Those values live
only in GitHub Secrets.

Staging / preview builds can stay on the existing Netlify setup from `develop`. Production is the
droplet.

## GitHub Secrets

Repository → **Settings → Secrets and variables → Actions**:

| Secret               | Required | Purpose                                                                   |
| -------------------- | -------- | ------------------------------------------------------------------------- |
| `DO_SSH_HOST`        | yes      | Droplet hostname or IP                                                    |
| `DO_SSH_USER`        | yes      | SSH user (`deploy`)                                                       |
| `DO_SSH_PORT`        | no       | SSH port; defaults to `22`                                                |
| `DO_SSH_PRIVATE_KEY` | yes      | Dedicated deploy private key (full PEM, including begin/end lines)        |
| `DO_DEPLOY_PATH`     | yes      | Release root (`/var/www/prod/metropolitan-crm`)                           |
| `DO_SSH_KNOWN_HOSTS` | no       | Pinned `known_hosts` lines; if omitted, the workflow runs `ssh-keyscan`   |
| `PROD_HEALTH_URL`    | no       | Public URL checked after deploy, e.g. `https://crm.metroind.com.au/login` |

Optional repository **variable** or secret `BACKEND_INTERNAL_URL` overrides the build-time rewrite
target. Leave it unset in production so Next.js proxies `/api/v1/*` and `/uploads/*` to
`http://127.0.0.1:8401` on the same droplet.

The SSH secrets can match the backend repository if both apps deploy as `deploy` on this droplet.
`DO_DEPLOY_PATH` must stay `/var/www/prod/metropolitan-crm` so a frontend release cannot overwrite
the backend checkout.

Create a dedicated key pair (do not reuse a personal key):

```bash
ssh-keygen -t ed25519 -f ./metro-crm-do-deploy -C "github-actions-metropolitan-crm" -N ""
```

1. Append `metro-crm-do-deploy.pub` to `~deploy/.ssh/authorized_keys` on the droplet.
2. Store the **private** key in `DO_SSH_PRIVATE_KEY`.
3. Optionally pin the host key:

```bash
ssh-keyscan -p 22 -H "$DROPLET_HOST"
```

Paste the output into `DO_SSH_KNOWN_HOSTS`. Delete the local key files after the secrets are saved.

## One-time droplet setup

Run as `deploy` unless noted. Leave system Node 20, Nginx, Certbot, and every other PM2 app
untouched. Do not install project `node_modules` on the server.

### Directories

```bash
sudo mkdir -p /var/www/prod/metropolitan-crm/releases /var/www/prod/metropolitan-crm/incoming
sudo chown -R deploy:deploy /var/www/prod/metropolitan-crm
```

Confirm the runtime the PM2 process will use:

```bash
/usr/bin/node -v    # must print v20.x
pm2 -v
```

`metropolitan-backend` may use nvm Node 22 under the same `deploy` user. This frontend process
file pins `/usr/bin/node` so a Node 22 default on `PATH` cannot change the CRM runtime.

### Nginx and TLS

Point `crm.metroind.com.au` at the droplet, then proxy that hostname to the Next.js standalone
server. Next.js itself forwards `/api/v1/*` and `/uploads/*` to `metropolitan-backend` on
`127.0.0.1:8401`. TLS stays on Nginx (Certbot).

```nginx
server {
  listen 80;
  server_name crm.metroind.com.au;

  location / {
    proxy_pass http://127.0.0.1:8402;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
}
```

Enable the site, then issue the certificate:

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d crm.metroind.com.au
```

The first GitHub Actions deploy creates `current`, starts `metropolitan-crm`, and saves the PM2
process list. After that first healthy deploy:

```bash
pm2 describe metropolitan-crm
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8402/login
```

`metropolitan-backend` must already be listening on `127.0.0.1:8401` before CRM login and API
calls will succeed. Frontend deploys do not start, stop, or reload the backend.

## What a deploy does

On `push` to `main` or **workflow_dispatch** (from `main` only):

1. Re-run `npm ci`, lint, format check, typecheck, tests, and `npm run build` on GitHub Actions
   with `NEXT_PUBLIC_API_URL=/api/v1` and `BACKEND_INTERNAL_URL` (default
   `http://127.0.0.1:8401`). Deploy starts only if they pass.
2. Confirm `.next/standalone/server.js` exists, copy `.next/static` and `public/` into the
   standalone bundle, and pack that runtime plus `ecosystem.config.cjs` into a tarball.
3. SCP the tarball to `$DO_DEPLOY_PATH/incoming/<sha>.tar.gz`.
4. Extract into `releases/<sha>`, keep the last 5 releases, atomically update the `current`
   symlink, and `pm2 startOrReload` **only** `metropolitan-crm`.
5. Retry `GET http://127.0.0.1:8402` and accept HTTP 2xx/3xx. If `PROD_HEALTH_URL` is set, check
   that URL too.
6. If the local health check fails after PM2 reload and a previous release exists, automatically
   point `current` back to that release, reload `metropolitan-crm`, re-check health, log the
   result, and still exit non-zero so the workflow is marked failed.

`concurrency: production-deploy` with `cancel-in-progress: false` keeps deploys and rollbacks from
overlapping.

Build-time rewrites are serialized into the standalone `server.js`. Changing
`BACKEND_INTERNAL_URL` requires a new production build, not just a PM2 reload.

## Rollback

Each successful extract leaves a directory under `releases/<sha>`. Rollback only flips the
`current` symlink and reloads `metropolitan-crm`. It does not rebuild, and it does not touch
other PM2 apps or the backend database.

### Automatic rollback

If `http://127.0.0.1:8402` does not return 2xx/3xx after the new release is activated, and
`current` previously pointed at another release, `scripts/deploy-release.sh`:

1. Points `current` back to the previous release.
2. Reloads `metropolitan-crm` in PM2.
3. Re-runs the local health check and logs whether that rollback succeeded.
4. Exits non-zero so GitHub Actions marks the deploy as failed.

The first deploy on a fresh droplet skips automatic rollback because there is no previous
release.

### Manual rollback (GitHub Actions)

Actions → **Rollback production** → **Run workflow** (from `main`).

| Input        | Meaning                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------ |
| `target_sha` | Optional SHA of a release already present in `releases/`. Empty uses the previous release. |

The workflow shares the `production-deploy` concurrency group. Over SSH it flips `current`,
reloads `metropolitan-crm`, and retries the local health check (plus `PROD_HEALTH_URL` when set).

On the droplet, the same script can be run as `deploy`:

```bash
cd /var/www/prod/metropolitan-crm
DEPLOY_PATH=/var/www/prod/metropolitan-crm bash releases/<current-sha>/scripts/rollback-release.sh
# or roll back to a specific kept release:
DEPLOY_PATH=/var/www/prod/metropolitan-crm TARGET_SHA=<sha> bash scripts/rollback-release.sh
```

The on-disk copies of the helper scripts are for operator recovery. Routine rollbacks should use
the GitHub Actions workflow so the `production-deploy` lock still applies.

## Protect `main` and release

`main` is production. Do not push to it directly.

1. Land work on `develop` through pull requests.
2. Open a release PR `develop → main`.
3. Require CI and at least one approving review on `main`. Restrict who can merge.
4. After merge, this workflow deploys that `main` commit.
5. Hotfixes: branch from `main`, PR into `main`, then merge `main` back into `develop`.

In GitHub: **Settings → Branches → Add rule** for `main` (and `develop`): require a pull request,
require the CI status check, and block force pushes.

## Shared-droplet precautions

- Builds run on GitHub-hosted runners. A deploy only extracts a tarball and reloads one PM2 app.
- `metropolitan-crm` is a single fork with `max_memory_restart: '300M'`.
- Deploy and rollback scripts never run `pm2 reload all`, `pm2 restart all`, or `pm2 delete all`.
- System Node 20 stays in place for this app and any other Node 20 processes. Do not point this
  PM2 process at the backend's nvm Node 22.
- Keep `/var/www/prod/metropolitan-backend` and any future client backend directories separate
  from `/var/www/prod/metropolitan-crm`.
