#!/usr/bin/env bash
# Серверда Sonomedia учун жой борми, керакли хизматларга уланадими? Ҳеч нарсани ўзгартирмайди.
set -uo pipefail
mb() { awk -v k="$1" '$1 == k":" { print int($2 / 1024) }' /proc/meminfo; }
avail=$(mb MemAvailable); swap=$(mb SwapFree); disk=$(df -Pm / | awk 'NR == 2 { print $4 }')
echo "Xotira: jami $(mb MemTotal) MB, bo'sh $avail MB; swap bo'sh $swap MB; disk bo'sh $disk MB; CPU $(nproc), yuklama $(cut -d' ' -f1-3 /proc/loadavg)"
docker stats --no-stream --format '{{.Name}}  {{.MemUsage}}  CPU {{.CPUPerc}}'
echo "Tashqi xizmatlar (000 = ulanmadi, 401/404 = ulandi, kalit so'radi):"
for u in https://api.elevenlabs.io/v1/models https://queue.fal.run https://fal.run https://api.anthropic.com/v1/models https://api.resend.com https://api.telegram.org https://checkout.paycom.uz https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/; do
  printf '  %s  %s\n' "$(curl -s -m 12 -o /dev/null -w '%{http_code} %{time_total}s' "$u")" "$u"
done
echo "ElevenLabs javobi: $(curl -s -m 12 https://api.elevenlabs.io/v1/models | tr -d '\n' | cut -c1-160)"
if ((avail < 1200)); then echo "YETMAYDI: bo'sh xotira $avail MB, kamida 1200 kerak"; exit 1; fi
if ((disk < 12000)); then echo "YETMAYDI: disk $disk MB, kamida 12000 kerak"; exit 1; fi
echo "JOY YETADI"
