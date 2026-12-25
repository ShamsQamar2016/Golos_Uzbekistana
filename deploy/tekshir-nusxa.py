"""Render'дан олинган нусха тўлиқми: ҳар бир файл ўқилиб, изи (sha256) солиштирилади, база текширилади.
Фақат сонлар чиқади: исм, матн, почта, файл номи кўрсатилмайди.   python3 -I tekshir-nusxa.py ПАПКА"""
import hashlib, os, sqlite3, sys

root = sys.argv[1]
ok = bad = size = 0
names = set()
for line in open(os.path.join(root, "manifest"), encoding="utf-8", errors="surrogateescape"):
    want, name = line.rstrip("\n").lstrip("\\").split("  ", 1)
    p = os.path.join(root, name)
    try:
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for b in iter(lambda: f.read(1 << 20), b""):
                h.update(b); size += len(b)
        same = h.hexdigest() == want
    except OSError:
        same = False
    ok += same; bad += not same
    names.add(name)
print(f"Fayllar: {ok} ta mos, {bad} ta mos emas, hajmi {size / 1048576:.1f} MB")
print("docs.key:", "bor" if "data/docs.key" in names else "YO'Q (Render'da ham yo'q)")
for d in sorted(os.listdir(os.path.join(root, "uploads"))):
    n = s = 0
    for a, _, fs in os.walk(os.path.join(root, "uploads", d)):
        n += len(fs); s += sum(os.path.getsize(os.path.join(a, f)) for f in fs)
    print(f"  uploads/{d}: {n} ta, {s / 1048576:.1f} MB")

db = sqlite3.connect(f"file:{root}/golos.db?mode=ro&immutable=1", uri=True)
integ = db.execute("PRAGMA integrity_check").fetchone()[0]
fk = len(db.execute("PRAGMA foreign_key_check").fetchall())
print(f"Baza: {integ}, bog'lanish xatosi {fk}")
tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
print("Qatorlar:", ", ".join(f"{t} {db.execute(f'SELECT COUNT(*) FROM {chr(34)}{t}{chr(34)}').fetchone()[0]}" for t in tables))
print("Balanslar yig'indisi (sent):", db.execute("SELECT COALESCE(SUM(balance_cents),0) FROM users").fetchone()[0])
n, total = db.execute("SELECT COUNT(*), COALESCE(SUM(amount_cents),0) FROM transactions").fetchone()
off = db.execute("SELECT COUNT(*) FROM users u WHERE balance_cents <> (SELECT COALESCE(SUM(amount_cents),0) FROM transactions WHERE user_id = u.id)").fetchone()[0]
print(f"Pul harakatlari: {n} ta, yig'indisi {total}; balansi tarixiga mos kelmagan odam: {off}")
print("Payme'da boshlanib, tugamagan to'lov:", db.execute("SELECT COUNT(*) FROM topups WHERE pstate = 1").fetchone()[0])
for t, c in (("orders", "status"), ("topups", "state"), ("payouts", "status"), ("video_projects", "status"), ("dub_projects", "status")):
    if t in tables:
        print(f"  {t}:", dict(db.execute(f"SELECT {c}, COUNT(*) FROM {t} GROUP BY 1").fetchall()))

# Базада ёзилган ҳар бир файл дискда борми
miss = refs = 0
for t in tables:
    for c in [r[1] for r in db.execute(f"PRAGMA table_info({t})") if r[1].endswith("_path")]:
        for (v,) in db.execute(f"SELECT {c} FROM {t} WHERE {c} IS NOT NULL AND {c} <> ''"):
            refs += 1
            miss += not os.path.isfile(os.path.join(root, "uploads", str(v).replace("\\", "/")))
print(f"Bazadagi fayl havolalari: {refs}, diskda yo'g'i {miss} (Render'da ham shunday)")
if bad or integ != "ok":
    print("NUSXA TO'LIQ EMAS"); sys.exit(1)
print("NUSXA TO'LIQ")
