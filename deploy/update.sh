#!/usr/bin/env bash
# GitHub'даги main янгиланса, серверга қўяди (cron ҳар 3 дақиқада; Render'даги каби «push = жонли»).
# Аввал янги дастурда лойиҳа тестлари ўтади. Янгиси жавоб бермаса, аввалги ҳолига ўзи қайтади.
#   bash deploy/update.sh [--majbur]
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$ROOT"
ENVF="${ENVF:-$ROOT/.env}"; BRANCH="${BRANCH:-main}"
main() { # функция ичида: git reset скриптнинг ўзини алмаштирса ҳам охиригача бажарилади
  exec 9> /run/sonomedia-update.lock
  flock -n 9 || exit 0
  git fetch -q origin "$BRANCH"
  local old new img
  old="$(git rev-parse HEAD)"; new="$(git rev-parse FETCH_HEAD)"; img="$(get_env "$ENVF" STACK)-app"
  if [[ "${1:-}" != --majbur ]]; then
    [[ "$old" != "$new" && "$(cat .rad-etilgan 2> /dev/null)" != "$new" ]] || exit 0
  fi
  echo "$(date '+%F %T') ${old:0:7} -> ${new:0:7}"
  docker tag "$img:latest" "$img:oldingi"
  back() {
    echo "$1, avvalgisiga qaytaryapman."
    git reset -q --hard "$old"; echo "$new" > .rad-etilgan
    docker tag "$img:oldingi" "$img:latest"
    dc "$ENVF" up -d --no-build > /dev/null 2>&1 || true
    if wait_healthy "$ENVF" 90; then echo "Avvalgi holat joyida."; else echo "DIQQAT: avvalgi holat ham javob bermayapti."; fi
    exit 1
  }
  git reset -q --hard "$new"
  BUILDKIT_PROGRESS=plain dc "$ENVF" build > /var/log/sonomedia-build.log 2>&1 || back "Yig'ilmadi"
  docker run --rm --network none --memory 900m --cpus 1.2 "$img" npm test > /var/log/sonomedia-test.log 2>&1 || back "Test o'tmadi"
  dc "$ENVF" up -d --no-build > /dev/null 2>&1 || back "Yoqilmadi"
  wait_healthy "$ENVF" 90 || back "Javob bermadi"
  rm -f .rad-etilgan
  docker image prune -f > /dev/null
  echo "$(date '+%F %T') yangilandi: $(git log -1 --format='%h %s')"
  exit 0
}
main "$@"
