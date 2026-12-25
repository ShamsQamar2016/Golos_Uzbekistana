const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(config.DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(config.DATA_DIR, 'golos.db'));
db.function('norm', { deterministic: true }, require('./norm').norm); // qidiruv: registr va yozuvga bog'liq emas
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',          -- user | admin
  balance_cents INTEGER NOT NULL DEFAULT 0,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL,                       -- male | female
  age_group TEXT NOT NULL,                    -- young | adult | senior
  language TEXT NOT NULL,                     -- uz | ru | uz_ru
  category TEXT NOT NULL DEFAULT 'regular',   -- regular | famous | retro (retro uslubi) | legend (afsonaviy, merosxo'r orqali)
  requested_famous INTEGER NOT NULL DEFAULT 0,
  profession TEXT,                            -- announcer | radio | commentator | dubbing | other
  portfolio_url TEXT,
  doc_path TEXT,                              -- pasport / shartnoma (faqat admin ko'radi)
  price_cents INTEGER NOT NULL,
  sample_path TEXT NOT NULL,
  consent_path TEXT NOT NULL,
  consent_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',     -- pending | approved | rejected | hidden
  reject_reason TEXT,
  plays INTEGER NOT NULL DEFAULT 0,
  ai_consent INTEGER NOT NULL DEFAULT 0,      -- egasi AI klonlashga rozilik yozuvini o'qiganmi
  ai_enabled INTEGER NOT NULL DEFAULT 0,      -- egasi hozir AI ga ruxsat beradimi
  ai_price_cents INTEGER NOT NULL DEFAULT 100, -- har 1000 belgi uchun
  is_minor INTEGER NOT NULL DEFAULT 0,        -- bola ovozi (7-17): akkaunt ota-onada, AI taqiqlangan
  doc2_path TEXT,                             -- bola uchun: tug'ilganlik guvohnomasi (faqat admin)
  provider TEXT,                              -- qaysi AI xizmatida klonlangan
  provider_voice_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voice_id INTEGER NOT NULL REFERENCES voices(id),
  buyer_id INTEGER NOT NULL REFERENCES users(id),
  owner_id INTEGER NOT NULL REFERENCES users(id),
  hours INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  owner_share_cents INTEGER NOT NULL,
  platform_cents INTEGER NOT NULL,
  purpose TEXT NOT NULL,
  script TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',     -- pending | delivered | disputed | completed | cancelled | refunded
  result_path TEXT,
  owner_note TEXT,
  due_at TEXT,                                -- ijrochi topshirishi kerak bo'lgan muddat
  delivered_at TEXT,
  review_until TEXT,                          -- mijoz shu vaqtgacha tekshiradi, keyin avtomatik qabul
  revisions_used INTEGER NOT NULL DEFAULT 0,
  revision_note TEXT,
  dispute_reason TEXT,
  resolution_note TEXT,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  closed_at TEXT
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,          -- topup | order | refund | earning | payout | payout_refund
  amount_cents INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL,
  method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',     -- pending | paid | rejected
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT
);

CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,                       -- ko'rsatish uchun: gu_ab12...
  key_hash TEXT NOT NULL UNIQUE,              -- kalitning o'zi saqlanmaydi, faqat sha256
  revoked INTEGER NOT NULL DEFAULT 0,
  last_used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tts_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  voice_id INTEGER NOT NULL REFERENCES voices(id),
  owner_id INTEGER NOT NULL REFERENCES users(id),
  api_key_id INTEGER REFERENCES api_keys(id),
  source TEXT NOT NULL,                       -- web | api
  text TEXT NOT NULL,
  chars INTEGER NOT NULL,
  price_cents INTEGER NOT NULL,
  owner_share_cents INTEGER NOT NULL,
  platform_cents INTEGER NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing',  -- processing | done | failed
  result_path TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tts_user ON tts_jobs(user_id, id);

-- Bepul sinovlar (cheklov uchun): IP o'zi saqlanmaydi, faqat uning xeshi
CREATE TABLE IF NOT EXISTS free_tries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  voice_id INTEGER NOT NULL,
  chars INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_free_tries ON free_tries(ip_hash, created_at);

-- AI yordamchi: kunlik cheklov va sarf hisobi (IP o'zi saqlanmaydi, faqat xeshi; xabar matni saqlanmaydi)
CREATE TABLE IF NOT EXISTS chat_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_usage ON chat_usage(ip_hash, created_at);

-- Yordamchi orqali administratorga yuborilgan murojaatlar
CREATE TABLE IF NOT EXISTS support_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT,
  contact TEXT NOT NULL,
  summary TEXT NOT NULL,
  page TEXT,
  ip_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',        -- new | done
  admin_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Video loyihalar: g'oya yoki tayyor ssenariy -> sahnalar -> rasm + ovoz -> video
CREATE TABLE IF NOT EXISTS video_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  idea TEXT,                                  -- mijozning g'oyasi (AI ssenariy uchun)
  own_script INTEGER NOT NULL DEFAULT 0,      -- 1: ssenariy mijozniki (bepul)
  scenes TEXT,                                -- JSON: [{narration, visual, image}]
  tier TEXT NOT NULL,                         -- economy | standard | pro
  aspect TEXT NOT NULL,                       -- 9:16 | 16:9 | 1:1
  duration_s INTEGER NOT NULL,                -- 15 | 30 | 60
  language TEXT NOT NULL,                     -- uz | ru
  voice_id INTEGER REFERENCES voices(id),     -- AI ovoz (bo'lmasa — ovozsiz)
  subtitles INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',       -- draft | script_ready | queued | rendering | done | failed
  progress TEXT,                              -- hozirgi bosqich
  script_cents INTEGER NOT NULL DEFAULT 0,    -- AI ssenariy uchun to'langan
  render_cents INTEGER NOT NULL DEFAULT 0,    -- rasm + ovoz + video uchun to'langan
  voice_cents INTEGER NOT NULL DEFAULT 0,     -- shundan ovoz qismi (egasiga ulush shundan)
  result_path TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_video_user ON video_projects(user_id, id);

-- Sozlamalar (kalit-qiymat): masalan, admin panel orqali ulangan Telegram chat ID
CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,     -- havolaning o'zi saqlanmaydi, faqat xeshi
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Telegram: admin javobini to'g'ri foydalanuvchiga yetkazish uchun
CREATE TABLE IF NOT EXISTS tg_threads (
  admin_message_id INTEGER PRIMARY KEY,
  user_chat_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Telegram bot orqali ovozlashtirish: sayt hisobi <-> Telegram chat
CREATE TABLE IF NOT EXISTS tg_accounts (
  chat_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  voice_id INTEGER,
  speed TEXT,
  mood TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS tg_link_codes (
  code TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);

-- (tg_accounts.lang: bot xabarlari tili — uz | ru)

-- Taklif va fikrlar (g'oya, xato, shikoyat, maqtov)
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  contact TEXT,
  page TEXT,
  image_path TEXT,
  status TEXT NOT NULL DEFAULT 'new',
  admin_reply TEXT,
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

-- Onlayn to'ldirish (Payme / Click). state: new | pending | paid | cancelled | refunded
-- pstate — Payme holati (1 yaratilgan, 2 bajarilgan, -1/-2 bekor), vaqtlar — millisekundda (Payme talabi)
CREATE TABLE IF NOT EXISTS topups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL,
  amount_uzs INTEGER NOT NULL,
  usd_cents INTEGER NOT NULL,
  rate REAL NOT NULL,
  state TEXT NOT NULL DEFAULT 'new',
  ext_id TEXT,
  pstate INTEGER,
  create_time INTEGER,
  perform_time INTEGER,
  cancel_time INTEGER,
  reason INTEGER,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_topups_ext ON topups(provider, ext_id);

-- Baho va sharhlar (yakunlangan jonli buyurtma uchun bittadan)
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id),
  voice_id INTEGER NOT NULL REFERENCES voices(id),
  buyer_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT,
  reply TEXT,
  replied_at TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reviews_voice ON reviews(voice_id);

-- Qo'shimcha demolar (asosiy namunadan tashqari)
CREATE TABLE IF NOT EXISTS voice_demos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voice_id INTEGER NOT NULL REFERENCES voices(id),
  kind TEXT NOT NULL,
  title TEXT,
  path TEXT NOT NULL,
  seconds INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_demos_voice ON voice_demos(voice_id);

-- Merosxo'rlarning qisqa arizalari (hujjatsiz, faqat bog'lanish uchun)
CREATE TABLE IF NOT EXISTS heir_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  deceased_name TEXT NOT NULL,
  relation TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'new',         -- new | contacted | agreed | rejected
  admin_note TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Namunalar: bitta video, bir nechta ovoz varianti (jonli / AI / bola)
CREATE TABLE IF NOT EXISTS showcases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rights_note TEXT NOT NULL,                  -- video qayerdan olingani / huquq asosi (faqat admin ko'radi)
  is_published INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS showcase_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  showcase_id INTEGER NOT NULL REFERENCES showcases(id) ON DELETE CASCADE,
  label TEXT NOT NULL,                        -- masalan: "Jonli diktor", "AI ovoz"
  kind TEXT NOT NULL,                         -- human | ai | child
  video_path TEXT,                            -- yuklangan video (mp4/webm)
  youtube_id TEXT,                            -- yoki YouTube video
  voice_id INTEGER REFERENCES voices(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_voices_status ON voices(status, category);
CREATE INDEX IF NOT EXISTS idx_orders_owner ON orders(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id);
`);

// Eski bazalarni yangilash: yangi ustunlar bo'lmasa qo'shadi (ma'lumotlar o'chmaydi)
function addColumn(table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}
addColumn('voices', 'ai_consent', 'INTEGER NOT NULL DEFAULT 0');
addColumn('voices', 'ai_enabled', 'INTEGER NOT NULL DEFAULT 0');
addColumn('voices', 'ai_price_cents', 'INTEGER NOT NULL DEFAULT 100');
addColumn('voices', 'provider', 'TEXT');
addColumn('voices', 'provider_voice_id', 'TEXT');
addColumn('voices', 'is_minor', 'INTEGER NOT NULL DEFAULT 0');
addColumn('voices', 'doc2_path', 'TEXT');
// Retro bo'limi
addColumn('voices', 'requested_category', 'TEXT');   // egasi so'ragan tur: regular | famous | retro | legend
addColumn('voices', 'legend_name', 'TEXT');          // afsonaviy: marhumning ismi (saytda ko'rinadi)
addColumn('voices', 'legend_years', 'TEXT');         // masalan: 1935–2004
addColumn('voices', 'heir_relation', 'TEXT');        // merosxo'rning qarindoshligi (faqat admin)
addColumn('voices', 'archive_rights', 'TEXT');       // family (oila mulki) | licensed (yozuv egasining ruxsati)
addColumn('voices', 'doc3_path', 'TEXT');            // notarial ruxsatnoma
addColumn('voices', 'doc4_path', 'TEXT');            // arxiv yozuvlariga huquq hujjati
// AI ishlari: afsonaviy ovozlar uchun tekshiruv
addColumn('tts_jobs', 'purpose', 'TEXT');
addColumn('tts_jobs', 'review_note', 'TEXT');
addColumn('tts_jobs', 'reviewed_at', 'TEXT');
addColumn('voices', 'rating_sum', 'INTEGER NOT NULL DEFAULT 0');
addColumn('voices', 'rating_count', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'locale', 'TEXT');                  // oxirgi tanlangan til (xabarnomalar uchun)
addColumn('users', 'email_notify', 'INTEGER NOT NULL DEFAULT 1'); // email xabarnomalar (Telegram ulanmagan bo'lsa)
addColumn('users', 'ref_code', 'TEXT');               // taklif havolasi kodi
addColumn('users', 'referred_by', 'INTEGER');          // kim taklif qilgan
addColumn('users', 'ref_rewarded', 'INTEGER NOT NULL DEFAULT 0'); // taklif bonusi to'langanmi
addColumn('users', 'avatar', 'TEXT');
addColumn('users', 'display_name', 'TEXT');
addColumn('users', 'voice_limit', 'INTEGER');            // admin belgilagan ovozlar chegarasi (bo'sh — MAX_VOICES_PER_USER)             // saytda ko'rinadigan ism / taxallus (bo'sh bo'lsa — faqat ism)
addColumn('voices', 'rejected_at', 'TEXT');
// Rozilik dalillari (nizo bo'lganda): qaysi matn versiyasi, qaysi qurilmadan, audio faylning SHA-256 izi
addColumn('voices', 'consent_version', 'TEXT');
addColumn('voices', 'consent_ip_hash', 'TEXT');
addColumn('voices', 'consent_ua', 'TEXT');
addColumn('voices', 'consent_sha256', 'TEXT');           // rad etilgan vaqt (hujjatlarni muddatida o'chirish uchun)
db.exec(`CREATE TABLE IF NOT EXISTS doc_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  voice_id INTEGER NOT NULL,
  doc_n TEXT NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
// AI klonlash faqat admin rozilik yozuvini eshitib tasdiqlagandan keyin (deepfake'dan himoya).
// 1 — tasdiqlangan, 0 — kutmoqda, -1 — rad etilgan. Ustun yangi qo'shilsa, mavjud AI ovozlar avvalgidek ishlaydi.
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'mig_ai_enabled_default'").get()) {
  // Tasdiq kutayotgan ovozlarda egasining tanlovi standart «yoqilgan» bo'ladi (AI baribir admin tasdiqlagach ishlaydi)
  try { db.exec("UPDATE voices SET ai_enabled = 1 WHERE ai_consent = 1 AND ai_approved = 0"); } catch { /* ustun hali yo'q */ }
  db.exec("INSERT OR IGNORE INTO settings (key, value) VALUES ('mig_ai_enabled_default', '1')");
}
if (!db.prepare('PRAGMA table_info(voices)').all().some((c) => c.name === 'ai_approved')) {
  addColumn('voices', 'ai_approved', 'INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE voices SET ai_approved = 1 WHERE ai_consent = 1');
}                 // profil surati: yuklangan fayl yoki 'preset:N'
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code)');
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'email_verified_at')) {
  addColumn('users', 'email_verified_at', 'TEXT');    // pochta tasdiqlangan vaqt; avval ochilgan hisoblar tasdiqlangan hisoblanadi
  db.exec("UPDATE users SET email_verified_at = COALESCE(created_at, datetime('now'))");
}
addColumn('payouts', 'amount_uzs', 'INTEGER');       // so'rov vaqtidagi so'm miqdori (admin shuncha o'tkazadi)
addColumn('orders', 'reminded_at', 'TEXT');           // muddatdan 24 soat oldin eslatma yuborilgan
addColumn('orders', 'overdue_notified', 'INTEGER NOT NULL DEFAULT 0'); // muddat o'tgani haqida xabar
addColumn('orders', 'license', 'TEXT');               // standard | broadcast
addColumn('voices', 'public_path', 'TEXT');          // katalogdagi namuna: boshidagi rozilik gapi (ism-familiya) kesilgan
addColumn('voices', 'photo_path', 'TEXT');           // ovoz egasining surati (kvadrat WebP)
addColumn('tg_accounts', 'lang', 'TEXT');
addColumn('orders', 'package', 'TEXT');
addColumn('tts_jobs', 'mix_path', 'TEXT');           // audio reklama: ovoz + fon musiqasi
addColumn('tts_jobs', 'music', 'TEXT');           // spot30 | min1 | min3 | hourly (NULL — eski: soatbay)
addColumn('tts_jobs', 'speed', 'TEXT');                // slow | normal | fast
addColumn('tts_jobs', 'mood', 'TEXT');                 // calm | normal | lively
addColumn('support_requests', 'transcript', 'TEXT');  // mijozning o'z so'zlari (yordamchiga yozgan oxirgi xabarlari)

// Buyurtmalar: escrow tartibi. Eski tartibda 'delivered' buyurtmalar puli egasiga allaqachon o'tgan,
// shuning uchun ularni 'completed' qilamiz (ikki marta to'lanmasligi uchun).
{
  const cols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  if (!cols.includes('review_until')) {
    addColumn('orders', 'due_at', 'TEXT');
    addColumn('orders', 'delivered_at', 'TEXT');
    addColumn('orders', 'review_until', 'TEXT');
    addColumn('orders', 'revisions_used', 'INTEGER NOT NULL DEFAULT 0');
    addColumn('orders', 'revision_note', 'TEXT');
    addColumn('orders', 'dispute_reason', 'TEXT');
    addColumn('orders', 'resolution_note', 'TEXT');
    addColumn('orders', 'refund_cents', 'INTEGER NOT NULL DEFAULT 0');
    db.exec("UPDATE orders SET status = 'completed', delivered_at = closed_at WHERE status = 'delivered'");
    db.exec("UPDATE orders SET due_at = datetime(created_at, '+3 days') WHERE status = 'pending'");
  }
}

// Video: soddalashtirilgan paketlar (musiqa, avtomatik ovoz, personaj, qayta yozish soni)
addColumn('video_projects', 'music', 'INTEGER NOT NULL DEFAULT 1');
addColumn('video_projects', 'mood', 'TEXT');
addColumn('video_projects', 'character', 'TEXT');
addColumn('video_projects', 'regen_count', 'INTEGER NOT NULL DEFAULT 0');
// Tirik diktor: video uchun buyurtma (bolalar ovozi ham), narx 100 so'z uchun
addColumn('video_projects', 'live_voice_id', 'INTEGER');
addColumn('video_projects', 'order_id', 'INTEGER');
addColumn('orders', 'video_id', 'INTEGER');
addColumn('voices', 'video_rate_cents', 'INTEGER');
addColumn('voices', 'ai_used_at', 'TEXT');
addColumn('voices', 'auto_approved', 'INTEGER NOT NULL DEFAULT 0'); // moderatorsiz avtomatik tasdiqlangan
addColumn('free_tries', 'kind', "TEXT NOT NULL DEFAULT 'try'"); // try — bosh sahifadagi sinov, preview — ovoz/video sahifasidagi qisqa sinov // AI ovoz oxirgi marta qachon ishlatilgan (klon o'rinlarini boshqarish uchun)
addColumn('video_projects', 'started_at', 'TEXT');
addColumn('video_projects', 'photo_consent_at', 'TEXT'); // o'z rasmi uchun rozilik belgisi qachon qo'yilgan
addColumn('video_projects', 'render_attempts', 'INTEGER NOT NULL DEFAULT 0'); // server qayta ishga tushsa — necha marta urinilgan // egasi belgilagan narx (100 so'z), bo'sh bo'lsa — standart
addColumn('video_projects', 'roles', 'TEXT');          // JSON: gapiradigan personajlar [{name, gender, age, voice_id}]
addColumn('video_projects', 'lipsync', 'INTEGER NOT NULL DEFAULT 0'); // Pro: personaj gapirganda lab harakati ovozga moslanadi
addColumn('video_projects', 'voice_split', 'TEXT');    // JSON: tasdiqlashda har ovoz uchun yechilgan summa [{voice_id, cents}]
addColumn('video_projects', 'cancel_requested', 'INTEGER NOT NULL DEFAULT 0'); // mijoz «To'xtatish» bosgan
addColumn('voices', 'dialects', 'TEXT'); // diktor gapira oladigan shevalar: "xorazm,andijon"
addColumn('voices', 'neuron_voice_id', 'TEXT'); // NeuronAI dagi klon id (zaxira ovoz xizmati)
addColumn('voices', 'ai_fun', 'INTEGER NOT NULL DEFAULT 1'); // egasi ruxsati: kulgili ohang va ovoz effektlari
addColumn('tts_jobs', 'effect', 'TEXT');                       // ovoz effekti: cartoon | giant | robot | radio
addColumn('users', 'video_vip_max_s', 'INTEGER NOT NULL DEFAULT 0'); // VIP: ruxsat etilgan eng uzun video (soniya), 0 — yo'q
addColumn('users', 'video_vip_price', 'INTEGER');                     // VIP: daqiqa narxi (sent), bo'sh — standart
db.exec(`CREATE TABLE IF NOT EXISTS dub_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  src_lang TEXT NOT NULL,                       -- en | ru | uz
  dst_lang TEXT NOT NULL,                       -- uz | uz-cyrl | ru
  duration_s REAL NOT NULL,
  lipsync INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'transcribing',  -- transcribing | review | queued | rendering | done | failed
  segments TEXT,                                -- JSON: [{start, end, speaker, text, translation}]
  speakers TEXT,                                -- JSON: [{id, name, voice_id}]
  paid_cents INTEGER NOT NULL DEFAULT 0,
  voice_split TEXT,
  progress TEXT,
  error TEXT,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  rights_at TEXT,                               -- mijoz videoga huquqi borligini tasdiqlagan vaqt
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT
)`);
db.exec(`CREATE TABLE IF NOT EXISTS call_agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,                           -- biznes nomi
  business TEXT NOT NULL DEFAULT '',            -- manzil, ish vaqti, narxlar va h.k. (AI faqat shuni aytadi)
  goal TEXT NOT NULL DEFAULT 'booking',         -- booking | order | info
  fields TEXT NOT NULL DEFAULT '',              -- mijozdan so'raladigan ma'lumotlar, har biri yangi qatorda
  greeting TEXT,
  language TEXT NOT NULL DEFAULT 'uz',          -- uz | ru
  voice TEXT NOT NULL DEFAULT 'marin',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
)`);
db.exec(`CREATE TABLE IF NOT EXISTS call_tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id INTEGER NOT NULL REFERENCES call_agents(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS call_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id INTEGER NOT NULL REFERENCES call_agents(id) ON DELETE CASCADE,
  test_id INTEGER,
  data TEXT NOT NULL,                           -- JSON: [{label, value}]
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
addColumn('call_agents', 'style', "TEXT NOT NULL DEFAULT 'adaptive'");   // formal | warm | adaptive (suhbatdoshga moslashadi, hazilga hazil)
addColumn('call_agents', 'free_talk', 'INTEGER NOT NULL DEFAULT 1');      // biznesdan tashqari savollarga ham javob beradi
addColumn('call_agents', 'site_voice_id', 'INTEGER');                     // sayt diktori ovozi (bo'sh — OpenAI ovozi)
addColumn('call_agents', 'dialect', "TEXT NOT NULL DEFAULT 'toshkent'");  // adabiy | toshkent
// Jonli suhbatlar (qo'ng'iroq markazi sinovi va AI o'rtoq). call_tests o'rniga
db.exec(`CREATE TABLE IF NOT EXISTS talk_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'agent',          -- agent | friend
  agent_id INTEGER REFERENCES call_agents(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  voice_id INTEGER,                            -- sayt ovozi (matn -> ovoz biz tomonda)
  paid_until TEXT,                             -- shu vaqtgacha ovozlashtirish mumkin (ISO)
  chars INTEGER NOT NULL DEFAULT 0,
  minutes INTEGER NOT NULL DEFAULT 0,          -- to'langan daqiqalar (AI o'rtoq)
  paid_cents INTEGER NOT NULL DEFAULT 0,
  free_minute INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS video_vip_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  minutes INTEGER NOT NULL,
  idea TEXT,
  contact TEXT,
  status TEXT NOT NULL DEFAULT 'new',          -- new | done
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);

function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}
function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}
function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

/** Bir nechta yozuvni bitta tranzaksiyada bajaradi (pul harakati uchun muhim). */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** Foydalanuvchi balansini o'zgartiradi va tarixga yozadi. Manfiy balansga yo'l qo'ymaydi. */
function changeBalance(userId, amountCents, type, note) {
  if (amountCents < 0) {
    const r = run(
      'UPDATE users SET balance_cents = balance_cents + ? WHERE id = ? AND balance_cents >= ?',
      amountCents, userId, -amountCents,
    );
    if (r.changes !== 1) {
      const err = new Error('INSUFFICIENT_FUNDS');
      err.code = 'INSUFFICIENT_FUNDS';
      throw err;
    }
  } else {
    run('UPDATE users SET balance_cents = balance_cents + ? WHERE id = ?', amountCents, userId);
  }
  run(
    'INSERT INTO transactions (user_id, type, amount_cents, note) VALUES (?, ?, ?, ?)',
    userId, type, amountCents, note || null,
  );
}

module.exports = { db, get, all, run, tx, changeBalance };
