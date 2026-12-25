# Умумий ёрдамчи функциялар (deploy/*.sh). Хабарлар лотинда: сервер экранида кирилл бузилиб чиқиши мумкин.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31mXATO: %s\033[0m\n' "$*" >&2; exit 1; }
dc() { local e="$1"; shift; docker compose --env-file "$e" -f "$ROOT/deploy/compose.yml" "$@"; }
wait_healthy() { # $1 env, $2 секунд
  local id i
  for ((i = 0; i < $2; i += 2)); do
    id="$(dc "$1" ps -q sonomedia-app 2> /dev/null || true)"
    [[ -n "$id" && "$(docker inspect -f '{{.State.Health.Status}}' "$id")" == healthy ]] && return 0
    sleep 2
  done
  return 1
}
