# Shared hosting (cPanel) instead of Docker

The same server as in `docker/`, without Docker, PostgreSQL, Redis and MinIO:

| | VPS (`docker/`) | Shared hosting |
|---|---|---|
| Data | PostgreSQL | MySQL / MariaDB (`DATABASE_URL=mysql://…`) |
| Jobs, cache | Redis | in the server process (`REDIS_URL=none`) |
| Files | MinIO | on the disk (`STORAGE_DRIVER=local`) |

The host must offer **Setup Node.js App** (Node.js 20 or newer) in cPanel. A host with PHP only cannot run it.

## First time

1. On your PC: `node shared-hosting/make-package.mjs api.example.com` (your own API domain). It writes two files to `shared-hosting/out`.
2. cPanel → **Domains**: make the subdomain `api.example.com`, with HTTPS (AutoSSL / Let's Encrypt).
3. cPanel → **MySQL Databases**: make a database and a user, add the user to the database with ALL PRIVILEGES.
4. Open `out/env.txt` and put that user, password and database in `DATABASE_URL`.
5. cPanel → **File Manager**: make a folder `my-editor-api` in your home folder, NOT inside `public_html`, else the settings can be read by anyone. Upload `my-editor-backend.tar.gz` there and extract it. Upload `env.txt` and rename it to `.env`.
6. cPanel → **Setup Node.js App** → Create: Node.js 20 or newer, mode Production, root `my-editor-api`, URL `api.example.com`, startup file `app.cjs`. Then **Run NPM Install**, then **Restart**.
7. Open `https://api.example.com/health`. It must say `"status":"healthy"`.

Build the app with `--dart-define=API_BASE_URL=https://api.example.com/api/v1`.

## Update

Run step 1 again, upload and extract only `my-editor-backend.tar.gz`, **Run NPM Install**, **Restart**. Never replace `.env`.
The data is in MySQL, the users' files are in `my-editor-api/storage`: back up both, and `.env`.

## Limits

- One server process only. When the host starts a second one, the first stops itself, so nothing is overwritten.
- The host may stop an idle or busy process. A cloud render cut off by that is marked as failed and its credits are given back.
- Files up to 200 MB (`STORAGE_MAX_UPLOAD_SIZE_BYTES`), one render at a time. Many hosts forbid long CPU use: for many users take a VPS.
- ffmpeg comes with **Run NPM Install**. Without it uploads cannot be processed and nothing can be rendered in the cloud.
