#!/usr/bin/env bash
# Campus Brew — one-command deploy.
#
# Run this on the server (or any machine with Docker) from the project folder:
#     bash deploy.sh
#
# It builds the website and API images, starts PostgreSQL, the API and nginx,
# waits until the site answers, and prints the status. Safe to run again: the
# database keeps its data in a Docker volume.
set -euo pipefail
cd "$(dirname "$0")"

WEB_NAME=campus-brew
API_NAME=campus-brew-api
DB_NAME=campus-brew-db
NET=campus-brew-net
VOL=campus-brew-data
PORT="${WEB_PORT:-80}"

say() { printf "\n\033[1m%s\033[0m\n" "$1"; }
fail() { printf "\n\033[31m%s\033[0m\n" "$1"; exit 1; }

say "Checking Docker"
command -v docker >/dev/null 2>&1 || fail "Docker is not installed on this machine."
if ! docker info >/dev/null 2>&1; then
  fail "Docker is not running. Try:  sudo systemctl start docker"
fi

say "Reading settings (.env)"
if [ ! -f .env ]; then
  SECRET=$(openssl rand -hex 16 2>/dev/null || date +%s%N | sha256sum | cut -c1-32)
  cat > .env <<EOF
DB_PASSWORD=campusbrew2026
STAFF_SECRET=$SECRET
STAFF_PIN=4747
CAFE_TZ=Asia/Karachi
WEB_PORT=$PORT
EOF
  echo "Created .env with a new database password and token secret."
fi
set -a
# shellcheck disable=SC1091
. ./.env
set +a
PORT="${WEB_PORT:-$PORT}"

say "1/5  Building the API image"
docker build -q -f api/Dockerfile -t campus-brew-api:latest .

say "2/5  Building the website image"
docker build -q -t campus-brew:latest .

say "3/5  Preparing the network, the data volume and PostgreSQL"
docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null
docker volume inspect "$VOL" >/dev/null 2>&1 || docker volume create "$VOL" >/dev/null

# The old single-container website is replaced by this stack.
docker rm -f "$WEB_NAME" "$API_NAME" "$DB_NAME" >/dev/null 2>&1 || true

docker run -d --name "$DB_NAME" --network "$NET" --network-alias db \
  --restart unless-stopped \
  -e POSTGRES_DB=campusbrew \
  -e POSTGRES_USER=campusbrew \
  -e POSTGRES_PASSWORD="$DB_PASSWORD" \
  -v "$VOL":/var/lib/postgresql/data \
  postgres:16-alpine >/dev/null

printf "     waiting for PostgreSQL"
for _ in $(seq 1 60); do
  if docker exec "$DB_NAME" pg_isready -U campusbrew -d campusbrew >/dev/null 2>&1; then
    printf " ready\n"; break
  fi
  printf "."; sleep 1
done
docker exec "$DB_NAME" pg_isready -U campusbrew -d campusbrew >/dev/null 2>&1 \
  || fail "PostgreSQL did not start. Check:  docker logs $DB_NAME"

say "4/5  Starting the API"
docker run -d --name "$API_NAME" --network "$NET" --network-alias api \
  --restart unless-stopped \
  -e DATABASE_URL="postgres://campusbrew:${DB_PASSWORD}@db:5432/campusbrew" \
  -e STAFF_PIN="${STAFF_PIN:-4747}" \
  -e STAFF_SECRET="${STAFF_SECRET}" \
  -e CAFE_TZ="${CAFE_TZ:-Asia/Karachi}" \
  campus-brew-api:latest >/dev/null

say "5/5  Starting the website on port $PORT"
docker run -d --name "$WEB_NAME" --network "$NET" --network-alias web \
  --restart unless-stopped \
  -p "$PORT":80 \
  campus-brew:latest >/dev/null

printf "\nWaiting for the site"
for i in $(seq 1 60); do
  if curl -fsS "http://localhost:$PORT/api/health" >/tmp/campus-brew-health.json 2>/dev/null; then
    printf " up after %ss\n\n" "$i"
    cat /tmp/campus-brew-health.json; echo
    break
  fi
  printf "."; sleep 2
done

if ! curl -fsS "http://localhost:$PORT/api/health" >/dev/null 2>&1; then
  echo
  docker logs --tail 40 "$API_NAME" || true
  fail "The site did not answer. The API log above usually says why."
fi

say "Running containers"
docker ps --filter "name=campus-brew" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"

say "Done"
echo "Website:        http://$(hostname -I 2>/dev/null | awk '{print $1}'):$PORT"
echo "Database check: docker exec -it $DB_NAME psql -U campusbrew -d campusbrew -c 'SELECT order_code, customer_name, status, total FROM orders;'"
echo "API log:        docker logs -f $API_NAME"
