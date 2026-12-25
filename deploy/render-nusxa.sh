# Render'даги хизмат ичида бажарилади (ssh ... sh -s). Сайт ишлайверади: фақат ўқийди, вақтинча файллари /tmp да.
# Натижа (стандарт чиқиш): tar — golos.db (изчил нусха), manifest, uploads/, data/docs.key. Захира папкаси кирмайди.
set -eu
exec 3>&1 1>&2
V="${DATA_VAR:-/var/data}"; D="$(mktemp -d /tmp/kochirish-XXXXXX)"
trap 'rm -rf "$D"' EXIT
N="$(command -v node || true)"
if [ -z "$N" ]; then
  for p in /proc/[0-9]*; do x="$(readlink "$p/exe" 2> /dev/null || true)"; case "$x" in */node) N="$x"; break ;; esac; done
fi
[ -n "$N" ] || { echo "node topilmadi"; exit 1; }
DB="$V/data/golos.db" OUT="$D/golos.db" "$N" --disable-warning=ExperimentalWarning -e '
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(process.env.DB, { readOnly: true });
db.exec("PRAGMA busy_timeout = 10000");
db.exec("VACUUM INTO \x27" + process.env.OUT + "\x27");'
(cd "$V" && { find uploads -type f -print0; [ ! -f data/docs.key ] || printf 'data/docs.key\0'; } | LC_ALL=C sort -z | xargs -0 -r sha256sum) > "$D/manifest"
(cd "$D" && sha256sum golos.db) >> "$D/manifest"
K=""; [ ! -f "$V/data/docs.key" ] || K=data/docs.key
# Навбатдаги ўзгаришлар (янги юкланган файл) tar'ни тўхтатмасин: тўлиқлиги manifest билан текширилади.
tar -cf - -C "$D" golos.db manifest -C "$V" uploads $K >&3 || [ $? -eq 1 ]
