#!/usr/bin/env bash
# Run migrations once, separately, before starting workers.
set -euo pipefail
cd "$(dirname "$0")"
if [[ "${PINGO_PREBUILT_FRONTEND:-0}" != 1 ]]; then
    command -v npm >/dev/null || {
        echo "Build frontend/dist in a Node build stage first. See backend/DEPLOYMENT.md." >&2
        exit 1
    }
    (cd ../frontend && npm ci --include=dev --no-audit --no-fund && npm run build)
fi
test -s ../frontend/dist/index.html
test -d ../frontend/dist/assets
python -m pip install -r requirements.txt
python -m pip check
python manage.py check --deploy
python manage.py collectstatic --noinput
