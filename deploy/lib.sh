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
# .env'даги қиймат (бирлик тирноқсиз).
get_env() { # $1 файл, $2 калит
  [[ -f "$1" ]] || return 0
  python3 -I -c '
import sys
v = ""
for line in open(sys.argv[1], encoding="utf-8"):
    k, sep, x = line.rstrip("\n").partition("=")
    if sep and k == sys.argv[2]:
        v = x[1:-1] if len(x) > 1 and x[0] == x[-1] == "\x27" else x
print(v)' "$1" "$2"
}
# .env'га КАЛИТ='қиймат' ёзади (бор бўлса алмаштиради). Қиймат стандарт киришдан олинади: экранда ва рўйхатларда кўринмасин.
put_env() { # $1 файл, $2 калит
  python3 -I -c '
import os, sys
path, key = sys.argv[1], sys.argv[2]
val = sys.stdin.read().rstrip("\n")
if "\n" in val or "\x27" in val: sys.exit("qiymat yaroqsiz: " + key)
rows = [r for r in (open(path, encoding="utf-8").read().splitlines() if os.path.exists(path) else []) if not r.startswith(key + "=")]
rows.append(key + "=\x27" + val + "\x27")
tmp = path + ".tmp"
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as f: f.write("\n".join(rows) + "\n")
os.replace(tmp, path)' "$1" "$2"
}

has_env() { [[ -n "$(get_env "$1" "$2")" ]]; }
