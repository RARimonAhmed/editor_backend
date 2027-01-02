#!/bin/sh
# Writes .env with new random passwords for this server. Usage: sh make-env.sh api.example.com media.example.com
set -eu
cd "$(dirname "$0")"
[ $# -eq 2 ] || { echo "Usage: sh make-env.sh <api domain> <media domain>"; exit 1; }
# New passwords would lock the existing database
[ ! -e .env ] || { echo ".env is already here, nothing changed"; exit 1; }
secret() { openssl rand -hex 32; }
umask 077
cat > .env.new <<END
API_DOMAIN=$1
MEDIA_DOMAIN=$2
POSTGRES_PASSWORD=$(secret)
STORAGE_ACCESS_KEY=$(openssl rand -hex 10)
STORAGE_SECRET_KEY=$(secret)
JWT_SECRET=$(secret)
JWT_REFRESH_SECRET=$(secret)
INTERNAL_WEBHOOK_SECRET=$(secret)
# Opens the admin API, keep it to yourself
ADMIN_API_KEY=$(secret)

# Fill in what you have, then run: docker compose up -d
# AI: openai or gemini, with its key. "mock" gives made-up answers.
AI_DEFAULT_PROVIDER=mock
OPENAI_API_KEY=
GEMINI_API_KEY=
# Stock photos and videos: a free key from https://www.pexels.com/api/
PEXELS_API_KEY=
END
mv .env.new .env
echo "Wrote docker/.env. Keep a copy of it somewhere safe, it is not in git."
