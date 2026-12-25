#!/usr/bin/env bash
# Синов нусхаси: sonomedia.uz'нинг нусхаси шу серверда, фақат 127.0.0.1:3400 да (ташқаридан очилмайди).
# Бот, почта, тўлов ва AI калитлари берилмайди: мижозларга хабар кетмайди, жонли бот ва AI клонларга тегмайди.
#   bash deploy/sinov.sh olish     # 1. Render'дан нусха (дастур ўрнатмайди). Вақтинча SSH калит керак бўлади
#   bash deploy/sinov.sh yigish    # 2. дастурлар йиғилади, синов сайти ёқилади ва текширилади
#   bash deploy/sinov.sh           # иккаласи кетма-кет
#   bash deploy/sinov.sh ochir     # синов сайтини ўчириш (Render'дан олинган асл нусха қолади)
# Кўриш: ssh -L 3400:127.0.0.1:3400 root@SERVER, сўнг http://localhost:3400
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$ROOT"
SRV="${SRV:-srv-dc458iajnfac73bijrr0}"
RSSH="${RSSH:-ssh.frankfurt.render.com}"
RSSH_FP="${RSSH_FP:-SHA256:dBRrCEA0tBkvaYLzzDw/mzaANw6nUJO961Zx806spZs}" # render.com/docs/ssh, Frankfurt
KEY="${KEY:-/root/.ssh/sonomedia-render}"; KH="$KEY-hosts"
KEEP="${KEEP:-/var/backups/sonomedia}"     # Render'дан олинган асл нусха, ҳеч ким ёзмайди
DATA="${DATA:-/opt/sonomedia-sinov-data}"  # синов сайти ишлатадиган нусха
LOG="${LOG:-/var/log/sonomedia-sinov.log}"
ENVF="$ROOT/.env.sinov"
umask 077

rssh() { ssh -i "$KEY" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$KH" -o ConnectTimeout=20 -o ServerAliveInterval=15 ${RSSH_OPTS:-} "$SRV@$RSSH" "$@"; }

kalit() {
  mkdir -p "$(dirname "$KEY")"
  [[ -f "$KEY" ]] || ssh-keygen -q -t ed25519 -N '' -C sonomedia-vaqtincha -f "$KEY"
  ssh-keyscan -t ed25519 ${RSSH_PORT:+-p "$RSSH_PORT"} "$RSSH" 2> /dev/null > "$KH"
  [[ "$(ssh-keygen -lf "$KH" | awk '{ print $2 }')" == "$RSSH_FP" ]] || fail "Render serverining izi hujjatdagiga mos emas"
  printf '\nRender SSH kaliti (ochiq qismi):\n%s\n\nRender'"'"'da saqlanishini kutyapman...\n' "$(cat "$KEY.pub")"
  local i
  for ((i = 0; i < ${KUT:-240}; i++)); do rssh true < /dev/null > /dev/null 2>&1 && { echo "Render ulandi."; return 0; }; sleep 5; done
  fail "Render kalitni 20 daqiqada tanimadi. Qayta: bash deploy/sinov.sh olish"
}

olish() {
  local day dir tar s i
  day="$(date +%F-%H%M)"; dir="$KEEP/render-$day"; tar="$KEEP/render-$day.tar"
  mkdir -p "$KEEP"
  kalit
  step "Render'dagi sozlamalar (faqat nomlari, keyingi bosqich uchun)"
  rssh 'if [ -n "$RENDER" ]; then env -0; else cat /proc/1/environ; fi' < /dev/null |
    python3 -I -c 'import sys; n = sorted(x.split("=", 1)[0] for x in sys.stdin.buffer.read().decode(errors="replace").split("\0") if "=" in x); w = [k for k in n if any(k.startswith(p) for p in ("PAYME_", "TELEGRAM_", "ELEVENLABS_", "RESEND_", "BACKUP_", "FAL_", "ANTHROPIC_", "DOCS_", "PUBLIC_URL"))]; print(len(w), "ta:", " ".join(w))' || echo "  sozlamalar SSH orqali ko'rinmadi"
  step "Nusxa olish (sayt Render'da ishlayveradi)"
  for i in 1 2 3; do
    s=$SECONDS
    if rssh 'sh -s' < deploy/render-nusxa.sh > "$tar.yarim" && tar -tf "$tar.yarim" > /dev/null 2>&1; then
      rm -rf "$dir"; mkdir -p "$dir"
      tar -xf "$tar.yarim" -C "$dir" --no-same-owner
      echo "Olindi: $(du -sh "$dir" | cut -f1), $((SECONDS - s)) s"
      if python3 -I deploy/tekshir-nusxa.py "$dir"; then rm -f "$tar.yarim"; break; fi
    fi
    rm -rf "$tar.yarim" "$dir"
    ((i < 3)) || fail "nusxa olinmadi"
    echo "Uzilib qoldi, qayta urinaman"; sleep 5
  done
  chmod -R go-rwx,a-w "$dir"
  ln -sfn "$dir" "$KEEP/oxirgi"
  # Калит Render'даги ҳамма хизматга етади, шунинг учун иш тугаши билан ўчади.
  shred -u "$KEY" 2> /dev/null || rm -f "$KEY"; rm -f "$KEY.pub" "$KH"
  printf '\n\033[1;32mNUSXA OLINDI. Serverdagi kalit o'"'"'chirildi, endi Render'"'"'dagisini ham o'"'"'chirish mumkin.\033[0m\n'
}

yigish() {
  [[ -d "$KEEP/oxirgi/uploads" ]] || fail "avval: bash deploy/sinov.sh olish"
  bash deploy/check.sh || fail "joy yetmaydi"
  printf '%s\n' STACK=sonomedia-sinov "APP_ENV=$ENVF" EDGE_NET=sonomedia-sinov-edge APP_PORT="${APP_PORT:-3400}" "DATA_ROOT=$DATA" \
    NODE_ENV=sinov PUBLIC_URL="http://localhost:${APP_PORT:-3400}" TTS_PROVIDER=demo TTS_FALLBACK=off AUTO_BACKUP=false LEGEND_ENABLED=true > "$ENVF"
  docker network inspect sonomedia-sinov-edge > /dev/null 2>&1 || docker network create sonomedia-sinov-edge > /dev/null
  step "Dasturlar yig'ilmoqda"
  local s=$SECONDS
  BUILDKIT_PROGRESS=plain dc "$ENVF" build > /var/log/sonomedia-build.log 2>&1 || { tail -25 /var/log/sonomedia-build.log; fail "yig'ilmadi"; }
  echo "Yig'ildi: $((SECONDS - s)) s"
  step "Loyiha testlari (vaqtinchalik bo'sh bazada, internetsiz)"
  docker run --rm --network none --memory 900m --cpus 1.2 sonomedia-sinov-app npm test > /var/log/sonomedia-test.log 2>&1 && t=0 || t=$?
  grep -E '^(# |ℹ )(tests|pass|fail)' /var/log/sonomedia-test.log || tail -5 /var/log/sonomedia-test.log
  ((t == 0)) || echo "DIQQAT: test xatosi, /var/log/sonomedia-test.log"
  step "Sinov ma'lumoti"
  dc "$ENVF" down > /dev/null 2>&1 || true
  [[ "$DATA" == /*/* || "$DATA" == /opt/sonomedia* ]] || fail "DATA noto'g'ri"
  if [[ -e "$DATA" ]]; then mv "$DATA" "$DATA-eski-$(date +%s)"; fi
  mkdir -p "$DATA/data" "$DATA/backups"
  cp -r "$KEEP/oxirgi/uploads" "$DATA/uploads"
  cp "$KEEP/oxirgi/golos.db" "$DATA/data/golos.db"
  [[ ! -f "$KEEP/oxirgi/data/docs.key" ]] || cp "$KEEP/oxirgi/data/docs.key" "$DATA/data/docs.key"
  chmod -R u+rwX "$DATA"
  # Ярим қолган видео ва дубляж ишлари синовда давом этмасин.
  python3 -I - "$DATA/data/golos.db" <<'PY'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
n = sum(db.execute(f"UPDATE {t} SET status='failed', error='sinov nusxasi' WHERE status IN ({s})").rowcount
        for t, s in (("video_projects", "'queued','rendering','waiting_voice'"), ("dub_projects", "'queued','rendering','transcribing'")))
db.commit(); print("To'xtatib qo'yilgan navbatdagi ishlar:", n)
PY
  chown -R 1000:1000 "$DATA"
  step "Ishga tushirish"
  s=$SECONDS
  dc "$ENVF" up -d --no-build > /dev/null 2>&1
  wait_healthy "$ENVF" 90 || { dc "$ENVF" logs --tail 30; fail "sayt javob bermadi"; }
  echo "Sayt javob berdi: $((SECONDS - s)) s"
  step "Tekshiruv"
  dc "$ENVF" exec -T sonomedia-app node --disable-warning=ExperimentalWarning deploy/tekshir-sayt.mjs < /dev/null || true
  step "Holat"
  docker stats --no-stream --format '{{.Name}}  {{.MemUsage}}'
  free -m | head -3; df -h / | tail -1
  printf '\n\033[1;32mSINOV TAYYOR: http://localhost:%s\033[0m\n' "${APP_PORT:-3400}"
}

case "${1:-}" in
ochir)
  dc "$ENVF" down --rmi local; docker network rm sonomedia-sinov-edge > /dev/null 2>&1 || true
  rm -f "$ENVF"; echo "Sinov sayti to'xtadi. Ma'lumoti $DATA da, asl nusxa $KEEP da turibdi." ;;
ichki-olish) olish ;;
ichki-yigish) yigish ;;
ichki-) olish; yigish ;;
olish | yigish | '')
  # Алоқа узилса ҳам иш давом этади.
  setsid nohup bash deploy/sinov.sh "ichki-${1:-}" >> "$LOG" 2>&1 < /dev/null &
  pid=$!; tail -n 0 -F "$LOG" --pid="$pid" 2> /dev/null ;;
*) sed -n '2,10p' "$0"; exit 1 ;;
esac
