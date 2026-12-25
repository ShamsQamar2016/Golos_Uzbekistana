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
# Якуний нусха (YAKUNIY=1): сайт «кўприк» режимида бўлиши ва базани ҳеч ким очиб турмаслиги шарт.
if [ "${YAKUNIY:-}" = 1 ]; then
  { env; cat /proc/1/environ 2> /dev/null | tr '\0' '\n'; } | grep -q '^BRIDGE_TO=.' || { echo "sayt hali ko'prik rejimida emas"; exit 1; }
  ! ls -l /proc/[0-9]*/fd 2> /dev/null | grep -q "$V/data/golos.db" || { echo "bazani hali kimdir ochib turibdi"; exit 1; }
fi
# Нусха манба билан жадвалма-жадвал солиштирилади. Экранга фақат сонлар чиқади.
YAKUNIY="${YAKUNIY:-}" DB="$V/data/golos.db" OUT="$D/golos.db" "$N" --disable-warning=ExperimentalWarning -e '
const { DatabaseSync } = require("node:sqlite"), { createHash } = require("node:crypto");
const db = new DatabaseSync(process.env.DB, { readOnly: true });
db.exec("PRAGMA busy_timeout = 10000");
db.exec("VACUUM INTO \x27" + process.env.OUT + "\x27");
const out = new DatabaseSync(process.env.OUT, { readOnly: true });
const names = (d) => d.prepare("SELECT name FROM sqlite_master WHERE type=\x27table\x27 AND name NOT LIKE \x27sqlite_%\x27 ORDER BY name").all().map((r) => r.name);
const mark = (d, t) => { const h = createHash("sha256"); let n = 0; for (const r of d.prepare("SELECT * FROM \"" + t + "\" ORDER BY rowid").iterate()) { h.update(JSON.stringify(r) + "\n"); n++; } return n + ":" + h.digest("hex"); };
const a = names(db), diff = a.filter((t) => mark(db, t) !== mark(out, t));
const same = !diff.length && names(out).join() === a.join();
console.error("Render bazasi bilan nusxa: " + a.length + " ta jadval, " + (same ? "hammasi bir xil" : "farqi bor: " + diff.join(" ")));
if (!same && process.env.YAKUNIY === "1") process.exit(1);'
(cd "$V" && { find uploads -type f -print0; [ ! -f data/docs.key ] || printf 'data/docs.key\0'; } | LC_ALL=C sort -z | xargs -0 -r sha256sum) > "$D/manifest"
(cd "$D" && sha256sum golos.db) >> "$D/manifest"
K=""; [ ! -f "$V/data/docs.key" ] || K=data/docs.key
# Навбатдаги ўзгаришлар (янги юкланган файл) tar'ни тўхтатмасин: тўлиқлиги manifest билан текширилади.
tar -cf - -C "$D" golos.db manifest -C "$V" uploads $K >&3 || [ $? -eq 1 ]
