#!/bin/bash
# Major Postgres upgrade by dump and restore. Run from the repo root after
# changing the postgres image tag in docker-compose.yml to the new major:
#
#   deploy/pg-major-upgrade.sh
#
# The volume is mounted at /var/lib/postgresql and each major keeps its data
# in <major>/docker under it. The old cluster is renamed to
# <old>/docker.pre-upgrade (the new image won't initialize beside it) and the
# new server starts an empty cluster, which the dump is restored into.
# Rollback: rename it back to <old>/docker, put the old tag back, and
# `docker compose up -d`. Delete it once you're happy:
#   docker compose exec postgres rm -rf /var/lib/postgresql/<old>
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a

NEW_IMAGE=$(docker compose config --images | grep '^postgres:')
OLD_IMAGE=$(docker inspect repl-postgres --format '{{.Config.Image}}')
if [ "$NEW_IMAGE" = "$OLD_IMAGE" ]; then
  echo "repl-postgres already runs $NEW_IMAGE; change the tag in docker-compose.yml first" >&2
  exit 1
fi
DUMP_DIR=${DUMP_DIR:-$HOME/repl-backups}
mkdir -p "$DUMP_DIR"
DUMP="$DUMP_DIR/pg-upgrade-$(date +%Y%m%d-%H%M%S).dump"
psqlc() { docker exec repl-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -XAtq "$@"; }
counts() {
  psqlc -c "select table_name from information_schema.tables where table_schema='public' order by 1" |
    while read -r t; do echo "$t $(psqlc -c "select count(*) from \"$t\"")"; done
}

echo "== $OLD_IMAGE -> $NEW_IMAGE"
echo "== stopping writers"
docker compose stop nginx backend collaboration
counts > "$DUMP.counts"
docker exec repl-postgres pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" > "$DUMP"
echo "== dumped $(wc -c < "$DUMP") bytes to $DUMP"

# The 18+ entrypoint refuses to initialize while any /var/lib/postgresql/*/docker
# holds a cluster, so park the old one where that glob doesn't look.
OLD_MAJOR=$(docker exec repl-postgres sh -c 'echo $PG_MAJOR')
VOLUME=$(docker inspect repl-postgres --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}')
docker compose stop postgres
docker run --rm -v "$VOLUME":/v alpine mv "/v/$OLD_MAJOR/docker" "/v/$OLD_MAJOR/docker.pre-upgrade"
echo "== old cluster parked at /var/lib/postgresql/$OLD_MAJOR/docker.pre-upgrade (volume $VOLUME)"

echo "== starting $NEW_IMAGE"
docker compose up -d postgres
for _ in $(seq 60); do
  docker exec repl-postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1 && break
  sleep 2
done
docker exec -i repl-postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --exit-on-error < "$DUMP"
docker exec repl-postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -XAtq -c "analyze" >/dev/null

if diff <(counts) "$DUMP.counts"; then
  echo "== row counts match ($(wc -l < "$DUMP.counts") tables)"
else
  echo "== ROW COUNTS DIFFER; app left stopped. Roll back by restoring the old tag." >&2
  exit 1
fi
docker compose up -d
echo "== done: $(docker exec repl-postgres postgres --version)"
