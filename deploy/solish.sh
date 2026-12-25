#!/usr/bin/env bash
# Render дискидаги база (энди ҳеч ким ёзмайди) ва якуний нусхани жадвалма-жадвал солиштиради. Фақат сонлар чиқади.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
SRV="${SRV:-srv-dc458iajnfac73bijrr0}"; KEY="${KEY:-/root/.ssh/sonomedia-render}"
rssh() { ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$KEY-hosts" -o ConnectTimeout=20 "$SRV@${RSSH:-ssh.frankfurt.render.com}" "$@"; }
JS='const { DatabaseSync } = require("node:sqlite"), { createHash } = require("node:crypto");
const d = new DatabaseSync(process.argv[1], { readOnly: true });
for (const { name: t } of d.prepare("SELECT name FROM sqlite_master WHERE type=\x27table\x27 AND name NOT LIKE \x27sqlite_%\x27 ORDER BY name").all()) {
  const h = createHash("sha256"); let n = 0;
  for (const r of d.prepare("SELECT * FROM \"" + t + "\" ORDER BY rowid").iterate()) { h.update(JSON.stringify(r) + "\n"); n++; }
  console.log(t, n, h.digest("hex")); }'
B="$(printf %s "$JS" | base64 -w0)"
rssh 'echo chiqish; echo xato >&2; exit 7'; echo "ssh kodi: $?"
rssh 'V=${DATA_VAR:-/var/data}; echo "bazani ochib turgan: $(ls -l /proc/[0-9]*/fd 2>/dev/null | grep -c golos.db)"; echo "BRIDGE_TO: $( { env; tr "\0" "\n" < /proc/1/environ; } 2>/dev/null | grep -c ^BRIDGE_TO=.)"'
rssh "N=\$(command -v node || for p in /proc/[0-9]*; do x=\$(readlink \$p/exe 2>/dev/null); case \$x in */node) echo \$x; break;; esac; done); \$N --disable-warning=ExperimentalWarning -e \"\$(echo $B | base64 -d)\" \${DATA_VAR:-/var/data}/data/golos.db" < /dev/null > /tmp/iz-render
Y="$(ls -d "${KEEP:-/var/backups/sonomedia}"/yakuniy-* | grep -v '\.tar$' | tail -1)"
cp "$Y/golos.db" /tmp/iz.db; chmod 644 /tmp/iz.db
docker run --rm --network none -v /tmp/iz.db:/iz/golos.db -u 0 "${IMG:-sonomedia-app}" node --disable-warning=ExperimentalWarning -e "$JS" /iz/golos.db > /tmp/iz-nusxa
rm -f /tmp/iz.db
wc -l < /tmp/iz-render
cmp /tmp/iz-render /tmp/iz-nusxa && [ -s /tmp/iz-render ] && echo "HAMMA JADVAL BIR XIL" || echo "FARQ BOR"
