#!/bin/sh
set -eu
if [ "${VERCEL_ENV:-}" = "production" ]; then
  export DIRECT_URL="${DIRECT_URL:-${DATABASE_URL_UNPOOLED:-${POSTGRES_URL_NON_POOLING:-}}}"
  : "${DATABASE_URL:?Connect the production database}"
  : "${DIRECT_URL:?Configure the direct database connection}"
  npm run db:migrate:deploy
  npm run db:seed
fi
npm run build
