// Makes shared-hosting/out/my-editor-backend.tar.gz for a host without Docker, and the settings file for it.
// Usage: node shared-hosting/make-package.mjs api.example.com
import { execFileSync, execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const domain = process.argv[2] ?? '';
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
  console.error('Usage: node shared-hosting/make-package.mjs <api domain, such as api.example.com>');
  process.exit(1);
}
const here = import.meta.dirname;
const backend = path.join(here, '../backend');
const out = path.join(here, 'out');
const app = path.join(out, 'app');

rmSync(path.join(backend, 'dist'), { recursive: true, force: true });
execSync('npm run build', { cwd: backend, stdio: 'inherit' });
rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
for (const name of ['dist', 'data', 'package.json', 'package-lock.json']) cpSync(path.join(backend, name), path.join(app, name), { recursive: true });
cpSync(path.join(here, 'app.cjs'), path.join(app, 'app.cjs'));
const admin = path.join(here, '../admin/dist');
if (existsSync(admin)) cpSync(admin, path.join(app, 'admin/dist'), { recursive: true });
execFileSync('tar', ['-czf', 'my-editor-backend.tar.gz', '-C', 'app', '.'], { cwd: out });

// Apart from the package: an update must not replace the settings, new secrets would log everybody out
const settings = path.join(out, 'env.txt');
if (!existsSync(settings)) {
  const secret = () => randomBytes(32).toString('hex');
  writeFileSync(
    settings,
    `# Upload this file next to app.cjs under the name .env, and keep a copy somewhere safe.
# Fill in the MySQL database you made in cPanel. Letters and digits only in the password.
DATABASE_URL=mysql://DATABASE_USER:DATABASE_PASSWORD@localhost:3306/DATABASE_NAME

NODE_ENV=production
LOG_LEVEL=warn
TRUST_PROXY=true
RATE_LIMIT_MAX=300
CORS_ORIGINS=https://${domain}
# No Redis and no S3 here: jobs wait in the server itself, files are on its disk
REDIS_URL=none
STORAGE_DRIVER=local
STORAGE_PUBLIC_URL_PREFIX=https://${domain}/files
# Uploads are checked in memory, so keep this well under the memory of your hosting plan (200 MB)
STORAGE_MAX_UPLOAD_SIZE_BYTES=209715200
WORKER_CONCURRENCY=1

JWT_SECRET=${secret()}
JWT_REFRESH_SECRET=${secret()}
INTERNAL_WEBHOOK_SECRET=${secret()}
# Opens the admin API, keep it to yourself
ADMIN_API_KEY=${secret()}

# AI: openai or gemini, with its key. "mock" gives made-up answers.
AI_DEFAULT_PROVIDER=mock
OPENAI_API_KEY=
GEMINI_API_KEY=
# Stock photos and videos: a free key from https://www.pexels.com/api/
PEXELS_API_KEY=
`,
    { mode: 0o600 }
  );
}
console.log(`\nUpload these two from ${out}:\n  my-editor-backend.tar.gz\n  env.txt  (as .env)\nThen follow shared-hosting/README.md`);
