#!/usr/bin/env bash
# sonomedia.uz'ни Render'дан шу серверга ўтказиш. Фақат эгасининг алоҳида «ҳа»сидан кейин, тармоқ main'га қўшилгач.
#
#   bash deploy/kochirish.sh kalit      # 1. вақтинча SSH калит: очиқ қисмини Render'га эгаси қўяди
#   bash deploy/kochirish.sh holat      # 2. Render'да тугамаган тўлов ёки видео борми (фақат сонлар, ҳеч нарса ўзгармайди)
#   bash deploy/kochirish.sh tayyorla   # 3. созламалар Render'дан тўғридан-тўғри шу ерга, дастур йиғилади. Сайтга тегмайди
#      -> DNS: kochish.sonomedia.uz A шу серверга
#   bash deploy/kochirish.sh caddy      # 4. kochish.sonomedia.uz сертификати
#      -> Render'да BRIDGE_TO=https://kochish.sonomedia.uz. Шу дақиқадан сайт «техник иш» дейди, базага ҳеч ким ёзмайди
#   bash deploy/kochirish.sh ol         # 5. охирги нусха, солиштириш, сайт ва бот шу ерда ёқилади. Кўприк ўзи улайди
#      -> DNS: sonomedia.uz ва www A шу серверга (dns.tdc.uz'да CNAME таҳрирланмайди: ўчириб, A яратилади)
#   bash deploy/kochirish.sh sayt       # 6. sonomedia.uz сертификати, автомат янгиланиш, вақтинча калит ўчади
#   bash deploy/kochirish.sh orqaga     # қайтиш: шу ердаги янги маълумот Render'га ёзилади, кейин BRIDGE_TO олиб ташланади
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$ROOT"
ENVF="${ENVF:-$ROOT/.env}"
SRV="${SRV:-srv-dc458iajnfac73bijrr0}"
RSSH="${RSSH:-ssh.frankfurt.render.com}"
RSSH_FP="${RSSH_FP:-SHA256:dBRrCEA0tBkvaYLzzDw/mzaANw6nUJO961Zx806spZs}" # render.com/docs/ssh, Frankfurt
KEY="${KEY:-/root/.ssh/sonomedia-render}"; KH="$KEY-hosts"
KEEP="${KEEP:-/var/backups/sonomedia}"; DATA="${DATA:-/opt/sonomedia-data}"
OLD="${OLD:-https://golos-uzbekistana.onrender.com}"
AVGO="${AVGO:-/opt/avgo}"; SITES="${SITES:-/opt/edge/sites}"
umask 077

rssh() { ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$KH" -o ConnectTimeout=20 -o ServerAliveInterval=15 "$SRV@$RSSH" "$@"; }
kalit_ochir() { shred -u "$KEY" 2> /dev/null || rm -f "$KEY"; rm -f "$KEY.pub" "$KH"; }

# Дастур ўқийдиган ҳамма созлама Render'дан олинади (рўйхат коднинг ўзидан). Қийматлар экранга чиқмайди.
import_env() {
  local names
  names="$(grep -rhoE 'process\.env\.[A-Z][A-Z0-9_]*' src | sed 's/process\.env\.//' | sort -u | grep -vxE 'PORT|DATA_DIR|UPLOAD_DIR|BACKUP_DIR|BRIDGE_TO|VIDEO_RENDER_SLOTS|DUB_MAX_ACTIVE')"
  rssh 'if [ -n "$RENDER" ]; then env -0; else cat /proc/1/environ; fi' < /dev/null | python3 -I -c '
import hashlib, os, subprocess, sys
envf, lib, izf, keys = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4].split()
got = dict(x.split("=", 1) for x in sys.stdin.buffer.read().decode().split("\0") if "=" in x)
have = [k for k in keys if got.get(k)]
for k in have:
    subprocess.run(["bash", "-c", ". \"$1\"; put_env \"$2\" \"$3\"", "x", lib, envf, k], input=got[k].encode(), check=True)
open(izf, "w").write("\n".join(k + " " + hashlib.sha256(got[k].encode()).hexdigest() for k in have) + "\n")
print(len(have), "ta olindi:", " ".join(have))' "$ENVF" "$ROOT/deploy/lib.sh" "$ROOT/.env.iz" "$names"
}

caddy_qosh() { # $1 файл, $2 манзил
  local cid i
  mkdir -p "$SITES"
  cid="$(cd "$AVGO" && docker compose ps -q caddy)"
  cp "deploy/caddy/$1" "$SITES/$1"; chmod 644 "$SITES/$1"
  if ! docker exec "$cid" caddy validate --config /etc/caddy/Caddyfile > /var/log/sonomedia-caddy.log 2>&1; then
    mv "$SITES/$1" "$SITES/../$1.yaroqsiz"
    tail -5 /var/log/sonomedia-caddy.log; fail "Caddy sozlamasi yaroqsiz, hech narsa o'zgarmadi"
  fi
  docker exec "$cid" caddy reload --config /etc/caddy/Caddyfile > /var/log/sonomedia-caddy.log 2>&1 || { tail -5 /var/log/sonomedia-caddy.log; fail "Caddy yangi sozlamani olmadi"; }
  for ((i = 0; i < 40; i++)); do
    curl -sS -m 10 --resolve "$2:443:127.0.0.1" ${CURL_OPTS:-} -o /dev/null "https://$2/" 2> /dev/null && { echo "https://$2 sertifikati tayyor."; return 0; }
    sleep 3
  done
  docker logs --since 5m "$cid" 2>&1 | grep -i 'sonomedia.*error' | tail -3 | cut -c1-400
  fail "sertifikat hali olinmadi: DNS yangilanganini tekshirib, shu buyruqni qayta bering"
}

case "${1:-}" in
kalit)
  mkdir -p "$(dirname "$KEY")"
  [[ -f "$KEY" ]] || ssh-keygen -q -t ed25519 -N '' -C sonomedia-vaqtincha -f "$KEY"
  ssh-keyscan -t ed25519 "$RSSH" 2> /dev/null > "$KH"
  [[ "$(ssh-keygen -lf "$KH" | awk '{ print $2 }')" == "$RSSH_FP" ]] || fail "Render serverining izi hujjatdagiga mos emas"
  cat "$KEY.pub"
  ;;
holat)
  rssh 'sh -s' <<'SH'
DB=${DATA_VAR:-/var/data}/data/golos.db node --disable-warning=ExperimentalWarning -e '
const db = new (require("node:sqlite").DatabaseSync)(process.env.DB, { readOnly: true });
const n = (q) => { try { return db.prepare(q).get().n; } catch { return "?"; } };
const r = { "tugamagan Payme to\x27lovi": n("SELECT COUNT(*) n FROM topups WHERE pstate = 1"),
  "ishlanayotgan video": n("SELECT COUNT(*) n FROM video_projects WHERE status IN (\x27queued\x27,\x27rendering\x27)"),
  "ishlanayotgan dublyaj": n("SELECT COUNT(*) n FROM dub_projects WHERE status IN (\x27queued\x27,\x27rendering\x27,\x27transcribing\x27)"),
  "ishlanayotgan ovoz": n("SELECT COUNT(*) n FROM tts_jobs WHERE status IN (\x27queued\x27,\x27processing\x27)") };
for (const k in r) console.log("  " + k + ":", r[k]);
console.log(Object.values(r).some(Number) ? "KUTISH KERAK" : "O\x27TKAZSA BO\x27LADI");'
SH
  ;;
tayyorla)
  [[ ! -e "$DATA/.ishga-tushgan" ]] || fail "sayt allaqachon shu serverda ishlayapti"
  put_env "$ENVF" STACK <<< "${STACK_NAME:-sonomedia}"
  put_env "$ENVF" APP_ENV <<< "$ENVF"
  put_env "$ENVF" EDGE_NET <<< "${EDGE_NAME:-edge}"
  put_env "$ENVF" APP_PORT <<< "${APP_PORT:-3300}"
  put_env "$ENVF" DATA_ROOT <<< "$DATA"
  step "Render'dagi sozlamalar (faqat nomlari ko'rsatiladi)"
  import_env
  for k in PAYME_KEY PAYME_MERCHANT_ID TELEGRAM_BOT_TOKEN PUBLIC_URL NODE_ENV; do has_env "$ENVF" "$k" || fail "$k olinmadi"; done
  step "Dastur yig'ilmoqda"
  BUILDKIT_PROGRESS=plain dc "$ENVF" build > /var/log/sonomedia-build.log 2>&1 || { tail -20 /var/log/sonomedia-build.log; fail "yig'ilmadi"; }
  # Калитларда $, #, % каби белги бўлиши мумкин: контейнер ичидаги қиймат Render'дагининг айнан ўзими?
  docker run --rm --network none --env-file <(dc "$ENVF" config --format json | python3 -I -c 'import json, sys
for k, v in json.load(sys.stdin)["services"]["sonomedia-app"]["environment"].items(): print(f"{k}={v}".replace("$$", "$"))') \
    -v "$ROOT/.env.iz:/iz:ro" -u 0 "$(get_env "$ENVF" STACK)-app" node -e '
const w = require("fs").readFileSync("/iz", "utf8").trim().split("\n").map((x) => x.split(" "));
const bad = w.filter(([k, h]) => require("crypto").createHash("sha256").update(process.env[k] || "").digest("hex") !== h).map(([k]) => k);
console.log(bad.length ? "MOS EMAS: " + bad.join(" ") : w.length + " ta sozlama Render bilan aynan bir xil"); process.exit(bad.length ? 1 : 0);' || fail "sozlamalar aynan ko'chmadi"
  echo "TAYYOR. Sayt hali Render'da, hech narsa o'zgarmadi."
  ;;
caddy) caddy_qosh sonomedia-kochish.caddy kochish.sonomedia.uz ;;
ol)
  has_env "$ENVF" PAYME_KEY || fail "avval: tayyorla"
  [[ ! -e "$DATA" ]] || fail "$DATA allaqachon bor: jonli ma'lumot ustiga yozilmaydi"
  curl -fsS -m 20 -D - -o /dev/null "$OLD/healthz" | grep -qi '^x-bridge: 1' || fail "Render hali ko'prik emas (BRIDGE_TO)"
  s=$SECONDS; dir="$KEEP/yakuniy-$(date +%F-%H%M%S)"; mkdir -p "$dir"
  step "Oxirgi nusxa"
  rssh 'YAKUNIY=1 sh -s' < deploy/render-nusxa.sh > "$dir.tar" || fail "nusxa olinmadi, shu buyruqni qayta bering"
  tar -xf "$dir.tar" -C "$dir" --no-same-owner && rm -f "$dir.tar"
  python3 -I deploy/tekshir-nusxa.py "$dir" || fail "nusxa to'liq emas, sayt yoqilmadi"
  chmod -R go-rwx,a-w "$dir"
  tmp="$DATA.yarim"; rm -rf "${tmp:?}"; mkdir -p "$tmp/data" "$tmp/backups"
  cp -r "$dir/uploads" "$tmp/uploads"; cp "$dir/golos.db" "$tmp/data/golos.db"
  [[ ! -f "$dir/data/docs.key" ]] || cp "$dir/data/docs.key" "$tmp/data/docs.key"
  chmod -R u+rwX "$tmp"; chown -R 1000:1000 "$tmp"; mv "$tmp" "$DATA"
  step "Ishga tushirish"
  touch "$DATA/.ishga-tushgan"
  dc "$ENVF" up -d --no-build > /dev/null 2>&1
  wait_healthy "$ENVF" 90 || { dc "$ENVF" logs --tail 30; fail "sayt ishga tushmadi"; }
  printf 'ISHGA TUSHDI: %s s ichida.\n' "$((SECONDS - s))"
  for i in $(seq 1 20); do
    curl -fsS -m 20 ${CURL_OPTS:-} -o /dev/null "$OLD/voices" 2> /dev/null && { echo "Ko'prik orqali sayt ochildi."; exit 0; }
    sleep 3
  done
  fail "sayt shu serverda ishlayapti, lekin ko'prik orqali ochilmadi"
  ;;
sayt)
  [[ -e "$DATA/.ishga-tushgan" ]] || fail "avval: ol"
  caddy_qosh sonomedia.caddy sonomedia.uz
  printf '%s\n' "*/3 * * * * root bash $ROOT/deploy/update.sh >> /var/log/sonomedia-update.log 2>&1" > /etc/cron.d/sonomedia-update
  printf '%s\n' "15 4 * * * root docker exec $(get_env "$ENVF" STACK)-sonomedia-app-1 node --disable-warning=ExperimentalWarning scripts/files-backup.js >> /var/log/sonomedia-nusxa.log 2>&1" > /etc/cron.d/sonomedia-nusxa
  chmod 644 /etc/cron.d/sonomedia-update /etc/cron.d/sonomedia-nusxa
  printf '/var/log/sonomedia-*.log {\n\tmonthly\n\trotate 6\n\tcompress\n\tmissingok\n\tnotifempty\n}\n' > /etc/logrotate.d/sonomedia
  kalit_ochir
  echo "sonomedia.uz shu serverda. Vaqtinchalik kalit o'chdi, Render'dagisini ham o'chirish kerak."
  ;;
orqaga)
  [[ -e "$DATA/.ishga-tushgan" && -f "$KEY" ]] || fail "ma'lumot yoki kalit yo'q (kalit: 1-bosqich)"
  if [[ "${HA:-}" != 1 ]]; then
    read -r -p "Render'dagi ma'lumot shu yerdagisi bilan almashtiriladi. Davom etish uchun «ha» deb yozing: " a
    [[ "$a" == ha ]] || fail "bekor qilindi"
  fi
  curl -fsS -m 20 -D - -o /dev/null "$OLD/healthz" | grep -qi '^x-bridge: 1' || fail "Render ko'prik rejimida emas: u bazaga yozayotgan bo'lishi mumkin"
  mv /etc/cron.d/sonomedia-update /root/sonomedia-update.cron 2> /dev/null || true
  dc "$ENVF" stop > /dev/null 2>&1
  python3 -I - "$DATA/data/golos.db" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1]); db.execute("PRAGMA wal_checkpoint(TRUNCATE)")
assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"; db.close()
PY
  (cd "$DATA" && { find uploads -type f -print0; printf 'data/golos.db\0'; [ ! -f data/docs.key ] || printf 'data/docs.key\0'; } | xargs -0 sha256sum) > "$DATA/manifest"
  K=""; [[ ! -f "$DATA/data/docs.key" ]] || K=data/docs.key
  # Эскиси ўчмайди: Render дискида oldingi-... номи билан қолади.
  tar -cf - -C "$DATA" manifest data/golos.db $K uploads | rssh 'set -e; V="${DATA_VAR:-/var/data}"; T="$V/qaytish-$$"; mkdir "$T"; tar -xf - -C "$T" --no-same-owner
    (cd "$T" && sha256sum -c --quiet manifest) || { echo "mos emas"; exit 1; }
    O="$V/oldingi-$(date +%s)"; mkdir "$O"; mv "$V/data" "$V/uploads" "$O/"; mv "$T/data" "$T/uploads" "$V/"; rm "$T/manifest"; rmdir "$T"; echo "Render diski yangilandi va solishtirildi."' ||
    { dc "$ENVF" start > /dev/null 2>&1; fail "Render'ga yozilmadi, sayt shu serverda qayta yoqildi"; }
  echo "Endi Render'da BRIDGE_TO olib tashlanadi va DNS eski holiga qo'yiladi (A 216.24.57.1, www CNAME golos-uzbekistana.onrender.com)."
  ;;
*) sed -n '2,15p' "$0"; exit 1 ;;
esac
