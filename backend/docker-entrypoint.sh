#!/bin/sh
# Apply database migrations, then run the container command (uvicorn by default).
# Set RUN_MIGRATIONS=false to skip, e.g. when migrations are run as a separate step.
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
    echo "Applying database migrations"
    alembic upgrade head
fi

exec "$@"
