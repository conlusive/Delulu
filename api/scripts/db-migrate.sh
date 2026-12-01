#!/usr/bin/env bash
# The only supported way to migrate a real database. Reads DATABASE_URL from the environment or .env.
set -euo pipefail
cd "$(dirname "$0")/.."

# One Python call: the URL (with its password) never appears in process arguments.
target="$(uv run python -c '
from sqlalchemy.engine import make_url
from app.config import get_settings, is_local_database
url = get_settings().database_url
print("local" if is_local_database(url) else "remote", make_url(url).database)
')"
scope="${target%% *}"
name="${target#* }"

if [[ "$scope" != "local" && "${ALLOW_REMOTE_MIGRATE:-}" != "1" ]]; then
  echo "Refusing to migrate non-local database '$name'. Set ALLOW_REMOTE_MIGRATE=1 if that is intended." >&2
  exit 1
fi

echo "Migrating database '$name' ($scope)"
uv run alembic upgrade head
