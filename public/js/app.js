(function () {
  'use strict';
  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
  // Narxlar so'mda (Markaziy bank kursi); kurs noma'lum bo'lsa — dollarda. src/som.js bilan bir xil yaxlitlash
  var uzsMeta = document.querySelector('meta[name="gu-uzs"]');
  var uzsRate = uzsMeta ? Number(uzsMeta.content) : 0;
  var moneyText = function (c) {
    if (!uzsRate) return '$' + (c / 100).toFixed(2).replace(/\.00$/, '');
    var v = (c / 100) * uzsRate, step = Math.abs(v) >= 1000 ? 100 : 10;
    return String(Math.round(v / step) * step).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') + '\u00a0' + uzsMeta.dataset.word;
  };

  /* ---------- Ovoz namunasini tinglash ---------- */
  var current = null;
  document.querySelectorAll('.player').forEach(function (p) {
    var btn = p.querySelector('.play-btn');
    var bars = p.querySelectorAll('.wave i');
    var audio = null;
    var counted = false;

    function paint() {
      if (!audio || !audio.duration) return;
      var n = Math.round((audio.currentTime / audio.duration) * bars.length);
      bars.forEach(function (b, i) { b.classList.toggle('on', i < n); });
    }
    function ensure() {
      if (audio) return audio;
      audio = new Audio(p.dataset.src);
      audio.preload = 'none';
      audio.addEventListener('timeupdate', paint);
      audio.addEventListener('pause', function () { p.classList.remove('playing', 'loading'); });
      audio.addEventListener('waiting', function () { p.classList.add('loading'); });
      audio.addEventListener('playing', function () { p.classList.remove('loading'); });
      audio.addEventListener('ended', function () { p.classList.remove('playing'); bars.forEach(function (b) { b.classList.remove('on'); }); });
      audio.addEventListener('play', function () {
        p.classList.add('playing');
        if (!counted && p.dataset.id) {
          counted = true;
          fetch('/voices/' + p.dataset.id + '/play', { method: 'POST', headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' }).catch(function () {});
        }
      });
      return audio;
    }
    btn.addEventListener('click', function () {
      var a = ensure();
      if (current && current !== a) current.pause();
      current = a;
      if (a.paused) a.play().catch(function () {}); else a.pause();
    });
    var waveEl = p.querySelector('.wave');
    if (waveEl) waveEl.addEventListener('click', function (e) {
      var a = ensure();
      var r = this.getBoundingClientRect();
      var seek = function () { a.currentTime = ((e.clientX - r.left) / r.width) * a.duration; paint(); };
      if (a.duration) seek(); else a.addEventListener('loadedmetadata', seek, { once: true });
      if (a.paused) btn.click();
    });
  });

  /* ---------- Ovoz kartochkasi: butun kartochka bosiladi ---------- */
  document.querySelectorAll('.vm').forEach(function (card) {
    var link = card.querySelector('.vm-name');
    if (!link) return;
    card.classList.add('vm-click');
    card.addEventListener('click', function (e) {
      if (e.target.closest('a, button, .player, input, select, textarea, label')) return;
      if (window.getSelection && String(window.getSelection())) return;
      if (e.ctrlKey || e.metaKey) window.open(link.href, '_blank'); else location.href = link.href;
    });
  });

  /* ---------- Katalog: mobil filtr paneli ---------- */
  var catForm = document.querySelector('.cat-filters');
  if (catForm && catForm.querySelector('.cat-open')) {
    var catOpen = catForm.querySelector('.cat-open'), catBack = catForm.querySelector('.cat-back');
    var catSet = function (on) {
      catForm.classList.toggle('sheet-open', on); catBack.hidden = !on;
      catOpen.setAttribute('aria-expanded', on ? 'true' : 'false');
      document.body.classList.toggle('no-scroll', on);
    };
    catOpen.addEventListener('click', function () { catSet(true); });
    catBack.addEventListener('click', function () { catSet(false); });
    catForm.querySelector('.cat-close').addEventListener('click', function () { catSet(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') catSet(false); });
  }

  /* ---------- Android ilova chizig'i: faqat Android'da, yopilsa 30 kun ko'rinmaydi ---------- */
  var appBanner = document.getElementById('app-banner');
  if (appBanner && /Android/i.test(navigator.userAgent)) {
    var hiddenUntil = 0;
    try { hiddenUntil = Number(localStorage.getItem('gu_app_banner') || 0); } catch (e) {}
    if (Date.now() > hiddenUntil) appBanner.hidden = false;
    appBanner.querySelector('.app-banner-x').addEventListener('click', function () {
      appBanner.hidden = true;
      try { localStorage.setItem('gu_app_banner', String(Date.now() + 30 * 864e5)); } catch (e) {}
    });
  }

  /* ---------- Profil rasmi paneli: tashqariga bosilsa yopiladi ---------- */
  var avPick = document.querySelector('.av-pick');
  if (avPick) document.addEventListener('click', function (e) { if (avPick.open && !avPick.contains(e.target)) avPick.open = false; });

  /* ---------- Katalog: kartochka / ro'yxat ko'rinishi ---------- */
  var catalogBox = document.querySelector('.catalog-cards');
  var viewBtns = document.querySelectorAll('.view-toggle [data-view]');
  if (viewBtns.length) {
    var setView = function (v) {
      if (catalogBox) catalogBox.classList.toggle('as-list', v === 'list');
      viewBtns.forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
      try { localStorage.setItem('gu_view', v); } catch (e) {}
    };
    var savedView = 'grid';
    try { savedView = localStorage.getItem('gu_view') || (window.innerWidth > 900 ? 'list' : 'grid'); } catch (e) {}
    setView(savedView);
    viewBtns.forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.view); }); });
  }

  /* ---------- Balansni to'ldirish: tayyor summalar ---------- */
  var topupForm = document.querySelector('.topup-form');
  if (topupForm) {
    var amt = topupForm.amount;
    topupForm.querySelectorAll('input[name=preset]').forEach(function (r) { r.addEventListener('change', function () { amt.value = r.value; }); });
  }

  /* ---------- Audio reklama (/reklama) ---------- */
  var adForm = document.getElementById('ad-form');
  if (adForm) {
    var adText = document.getElementById('ad-text'), adMsg = document.querySelector('.ad-msg');
    var adQuote = document.getElementById('ad-quote'), adSteps = document.querySelectorAll('#ad-steps li');
    var DRAFT = 'gu_ad_draft2';
    var adSay = function (el, msg, err) { if (!el) return; el.hidden = !msg; el.textContent = msg || ''; el.className = el.className.replace(/ (ok|err)$/, '') + (err ? ' err' : ' ok'); };
    var adVoiceEl = function () { return adForm.querySelector('input[name=voice_id]:checked'); };
    var adStep = function () {
      var n = adText.value.trim() ? (adVoiceEl() ? 3 : 2) : 1;
      adSteps.forEach(function (li, i) { li.classList.toggle('on', i < n); });
    };
    var adPrice = function () {
      var v = adVoiceEl(); var per = v ? Number(v.dataset.price) : 0;
      var n = adText.value.replace(/[ \t]+/g, ' ').trim().length;
      var c = Math.max(window.AD.min, Math.ceil(n * per / 1000));
      document.getElementById('ad-count').textContent = n;
      document.getElementById('ad-total').textContent = moneyText(c);
      adQuote.textContent = adText.value.trim() ? '“' + adText.value.trim() + '”' : window.AD.empty;
      adStep();
    };
    var adSave = function () { try { var v = adVoiceEl(); localStorage.setItem(DRAFT, JSON.stringify({ text: adText.value, voice: v ? v.value : '' })); } catch (e) {} };
    adText.addEventListener('input', function () { adPrice(); adSave(); });
    adForm.querySelectorAll('input[name=voice_id]').forEach(function (r) { r.addEventListener('change', function () { adPrice(); adSave(); }); });
    try {
      var adDraft = JSON.parse(localStorage.getItem(DRAFT) || 'null');
      if (adDraft && adDraft.text) {
        adText.value = adDraft.text;
        var dv = adDraft.voice && adForm.querySelector('input[name=voice_id][value="' + adDraft.voice + '"]');
        if (dv) dv.checked = true;
      }
    } catch (e) {}
    adPrice();
    var wb = document.getElementById('write-btn');
    if (wb) wb.addEventListener('click', function () {
      var brief = document.getElementById('brief');
      if (!brief.value.trim()) { brief.focus(); return; }
      var label = wb.textContent; wb.disabled = true; wb.textContent = wb.dataset.busy; adSay(adMsg, '');
      var body = new URLSearchParams({ brief: brief.value, seconds: document.getElementById('seconds').value, language: document.getElementById('language').value });
      fetch('/reklama/script', { method: 'POST', body: body, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) return adSay(adMsg, res.j.error || 'Error', true);
          adText.value = res.j.text;
          // Tavsiya etilgan ovozlar ro'yxat boshiga, ⭐ belgisi bilan
          var box = document.getElementById('ad-voices');
          box.querySelectorAll('.ad2-card').forEach(function (c) { c.classList.remove('sugg'); });
          (res.j.voices || []).slice().reverse().forEach(function (id) {
            var c = box.querySelector('.ad2-card[data-id="' + id + '"]');
            if (c) { c.classList.add('sugg'); box.insertBefore(c, box.firstChild); }
          });
          var first = box.querySelector('.ad2-card.sugg input');
          if (first) first.checked = true;
          if (res.j.mood) { var m = adForm.querySelector('input[name=music][value="' + res.j.mood + '"]'); if (m) m.checked = true; }
          adPrice(); adSave();
          adText.scrollIntoView({ behavior: 'smooth', block: 'center' });
        })
        .catch(function () { adSay(adMsg, 'Error', true); })
        .then(function () { wb.disabled = false; wb.textContent = label; });
    });
    // Tanlangan ovozda matn boshini eshitish
    var pb = document.getElementById('ad-preview'), pmsg = document.querySelector('.ad-pmsg'), pAudio = document.getElementById('ad-paudio');
    pb.addEventListener('click', function () {
      var v = adVoiceEl();
      if (!adText.value.trim() || !v) { adText.focus(); return; }
      var label = pb.textContent; pb.disabled = true; pb.textContent = pb.dataset.busy;
      var body = new URLSearchParams({ text: adText.value, speed: adForm.speed.value, mood: adForm.mood.value });
      fetch('/voices/' + v.value + '/preview', { method: 'POST', body: body, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) return adSay(pmsg, res.j.error || 'Error', true);
          adSay(pmsg, '');
          pAudio.src = res.j.url; pAudio.hidden = false; pAudio.play().catch(function () {});
        })
        .catch(function () { adSay(pmsg, 'Error', true); })
        .then(function () { pb.disabled = false; pb.textContent = label; });
    });
    adForm.addEventListener('submit', function () {
      var b = adForm.querySelector('.ad2-make');
      if (b) setTimeout(function () { b.disabled = true; b.textContent = b.dataset.busy; }, 0);
      try { localStorage.removeItem(DRAFT); } catch (e) {}
    });
  }

  /* ---------- Buyurtma summasini hisoblash ---------- */
  var orderForm = document.getElementById('order-form');
  if (orderForm) {
    var price = Number(orderForm.dataset.price);
    var total = document.getElementById('order-total');
    var hoursField = orderForm.querySelector('.hours-field');
    var recalc = function () {
      var pk = orderForm.querySelector('input[name=package]:checked');
      var hourly = !pk || pk.value === 'hourly';
      if (hoursField) { hoursField.hidden = !hourly; orderForm.hours.required = hourly; }
      var h = Math.max(1, Math.floor(Number(orderForm.hours.value) || 1));
      var lic = orderForm.querySelector('input[name=license]:checked');
      var c = Math.round((hourly ? price * h : Number(pk.dataset.price)) * (lic ? Number(lic.dataset.mult) : 1));
      total.textContent = moneyText(c);
    };
    orderForm.hours.addEventListener('input', recalc);
    orderForm.querySelectorAll('input[name=package], input[name=license]').forEach(function (r) { r.addEventListener('change', recalc); });
    recalc();
  }

  /* ---------- AI ovozlashtirish: belgilar soni va narx ---------- */
  var ttsForm = document.getElementById('tts-form');
  if (ttsForm) {
    var per1k = Number(ttsForm.dataset.price), minC = Number(ttsForm.dataset.min);
    var count = document.getElementById('tts-count'), ttsTotal = document.getElementById('tts-total');
    ttsForm.text.addEventListener('input', function () {
      var n = this.value.trim().length;
      count.textContent = n;
      var c = Math.max(minC, Math.ceil((n * per1k) / 1000));
      ttsTotal.textContent = moneyText(c);
    });
    ttsForm.addEventListener('submit', function () {
      var b = ttsForm.querySelector('.tts-actions button:not([type=button])');
      if (b) setTimeout(function () { b.disabled = true; b.textContent = b.dataset.busy; }, 0);
    });
    // Tayyor matn turgan bo'lsa — belgilar soni va narx darhol to'g'ri ko'rinsin
    ttsForm.text.dispatchEvent(new Event('input'));
  }

  /* ---------- Parolni ko'rsatish va mosligini tekshirish ---------- */
  document.querySelectorAll('form[data-pw-show] input[type=password]').forEach(function (inp) {
    var form = inp.form;
    var wrap = document.createElement('span');
    wrap.className = 'pw-wrap';
    inp.parentNode.insertBefore(wrap, inp);
    wrap.appendChild(inp);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    btn.setAttribute('aria-label', form.dataset.pwShow);
    btn.title = form.dataset.pwShow;
    btn.textContent = '👁';
    btn.addEventListener('click', function () {
      var show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.classList.toggle('on', show);
      btn.title = show ? form.dataset.pwHide : form.dataset.pwShow;
      btn.setAttribute('aria-label', btn.title);
      inp.focus();
    });
    wrap.appendChild(btn);
  });
  var regForm = document.querySelector('form[data-pw-mismatch]');
  if (regForm) {
    var p1 = regForm.password, p2 = regForm.password2, msg = regForm.querySelector('.pw-match');
    var check = function () {
      if (!p2.value) { msg.textContent = ''; p2.setCustomValidity(''); return; }
      var same = p1.value === p2.value;
      msg.textContent = same ? regForm.dataset.pwOk : regForm.dataset.pwMismatch;
      msg.className = 'pw-match small ' + (same ? 'pos' : 'neg');
      p2.setCustomValidity(same ? '' : regForm.dataset.pwMismatch);
    };
    p1.addEventListener('input', check);
    p2.addEventListener('input', check);
  }

  /* ---------- Qilingan ishlar: video oynasi va ovoz tili ---------- */
  var works = document.querySelector('[data-works]');
  if (works) (function () {
    var dlg = works.querySelector('.wk-dlg'), video = dlg.querySelector('video'), card = null;
    var shot = function (c) { return c.querySelector('.wk-shot.v-' + works.dataset.vl); };
    function load(at) {
      var a = shot(card);
      video.poster = a.querySelector('img').src; video.src = a.href;
      if (at) video.addEventListener('loadedmetadata', function () { video.currentTime = at; }, { once: true });
      video.play().catch(function () {});
    }
    function setLang(l) {
      if (works.dataset.vl === l) return;
      if (current) current.pause();
      works.dataset.vl = l;
      paint();
      if (dlg.open) load(0);
    }
    function paint() {
      works.querySelectorAll('[data-wl]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.wl === works.dataset.vl ? 'true' : 'false'); });
    }
    works.querySelectorAll('[data-wl]').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.wl); }); });
    paint();
    works.querySelectorAll('[data-video]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (!dlg.showModal || e.ctrlKey || e.metaKey) return; // eski brauzer: video o'zi ochiladi
        e.preventDefault();
        if (current) current.pause();
        card = a.closest('.wk-card');
        dlg.querySelector('h2').textContent = a.dataset.title;
        dlg.querySelector('.wk-dlg-order').href = a.dataset.order;
        document.body.classList.add('no-scroll');
        dlg.showModal();
        load(0);
      });
    });
    dlg.querySelector('.wk-dlg-x').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.classList.contains('wk-dlg-in')) dlg.close(); });
    dlg.addEventListener('close', function () {
      video.pause(); video.removeAttribute('src'); video.load(); // yopilgach yuklash ham to'xtaydi
      document.body.classList.remove('no-scroll');
    });
  })();

  /* ---------- Namunalar: bitta video, turli ovozlar ---------- */
  document.querySelectorAll('[data-show]').forEach(function (card) {
    var stage = card.querySelector('.show-stage');
    var order = card.querySelector('.show-order');
    var orderTitle = card.querySelector('.show-voice-title');
    function makeVideo(src) {
      var v = document.createElement('video');
      v.controls = true; v.playsInline = true; v.preload = 'metadata'; v.src = src;
      return v;
    }
    function makeYt(id) {
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) + '?autoplay=1';
      f.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      return f;
    }
    card.querySelectorAll('.show-var').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (btn.classList.contains('on')) return;
        card.querySelectorAll('.show-var').forEach(function (b) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
        btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true');
        var cur = stage.querySelector('video');
        if (btn.dataset.src) {
          var time = cur ? cur.currentTime : 0;
          var playing = cur ? !cur.paused : false;
          if (cur) {
            // Xuddi shu joydan davom etadi: video bir xil, faqat ovoz boshqa
            cur.src = btn.dataset.src;
            cur.addEventListener('loadedmetadata', function () {
              try { cur.currentTime = Math.min(time, cur.duration || time); } catch (e) {}
              if (playing) cur.play().catch(function () {});
            }, { once: true });
          } else {
            stage.replaceChildren(makeVideo(btn.dataset.src));
          }
        } else if (btn.dataset.yt) {
          stage.replaceChildren(makeYt(btn.dataset.yt));
        }
        if (btn.dataset.voice) {
          order.href = btn.dataset.voice; orderTitle.textContent = btn.dataset.voiceTitle; order.hidden = false;
        } else {
          order.hidden = true;
        }
      });
    });
  });

  /* ---------- Mehmon formasi: kirishdan oldin yozganlari saqlanadi, qaytganda tiklanadi (1 kun) ---------- */
  document.querySelectorAll('form[data-draft]').forEach(function (f) {
    var key = 'gu_draft_' + f.dataset.draft;
    var fields = function () { return Array.prototype.filter.call(f.elements, function (el) { return el.name && el.name !== '_csrf' && el.type !== 'file' && el.type !== 'hidden' && el.name !== 'agree'; }); };
    setTimeout(function () { try {
      var d = JSON.parse(localStorage.getItem(key) || 'null');
      if (d && Date.now() - d.at < 864e5) {
        fields().forEach(function (el) {
          if (!(el.name in d.v)) return;
          if (el.type === 'radio') el.checked = el.value === d.v[el.name];
          else if (el.type === 'checkbox') el.checked = d.v[el.name] === true;
          else if (el.tagName !== 'SELECT' || Array.prototype.some.call(el.options, function (o) { return o.value === d.v[el.name]; })) el.value = d.v[el.name];
        });
        fields().forEach(function (el) { if (el.type !== 'radio' || el.checked) { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } });
      }
      if (!f.dataset.login) localStorage.removeItem(key);
    } catch (e) { /* xotira yopiq bo'lsa ham forma ishlayveradi */ } }, 0);
    f.addEventListener('submit', function (e) {
      if (!f.dataset.login) return;
      e.preventDefault(); e.stopImmediatePropagation();
      var v = {};
      fields().forEach(function (el) { if (el.type === 'radio') { if (el.checked) v[el.name] = el.value; } else v[el.name] = el.type === 'checkbox' ? el.checked : el.value; });
      try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), v: v })); } catch (err) { /* mayli */ }
      location.href = f.dataset.login;
    });
  });

  /* ---------- Ovoz qo'shish: xato bo'lsa sahifa almashmaydi — yozilgan ovoz joyida qoladi ---------- */
  var vForm = document.getElementById('voice-form');
  if (vForm && window.FormData && window.fetch) {
    vForm.addEventListener('submit', function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      var btns = vForm.querySelectorAll('button:not([type=button])');
      var box = document.getElementById('voice-form-err');
      if (!box) { box = document.createElement('div'); box.id = 'voice-form-err'; box.className = 'flash flash-err'; box.setAttribute('role', 'alert'); btns[btns.length - 1].before(box); }
      box.hidden = true;
      btns.forEach(function (b) { b.disabled = true; });
      var fail = function (msg) { box.textContent = msg; box.hidden = false; btns.forEach(function (b) { b.disabled = false; }); box.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
      fetch(vForm.action, { method: 'POST', body: new FormData(vForm), headers: { 'x-csrf-token': vForm._csrf.value }, credentials: 'same-origin' })
        .then(function (r) { if (r.redirected) { location.href = r.url; return null; } return r.json(); })
        .then(function (j) { if (!j) return; if (j.redirect) location.href = j.redirect; else fail(j.error || vForm.dataset.err); })
        .catch(function () { fail(vForm.dataset.err); });
    });
  }

  /* ---------- O'chirishdan oldin so'rash ---------- */
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) { if (!confirm(f.dataset.confirm)) e.preventDefault(); });
  });

  /* ---------- Bepul sinov ---------- */
  var tryForm = document.getElementById('try-form');
  if (tryForm) {
    var tryCount = document.getElementById('try-count');
    var tryErr = tryForm.querySelector('.try-error');
    var tryAudio = tryForm.querySelector('.try-audio');
    var tryCta = tryForm.querySelector('.try-cta');
    var tryBtn = tryForm.querySelector('button');
    var updCount = function () { tryCount.textContent = tryForm.text.value.length; };
    tryForm.text.addEventListener('input', updCount); updCount();
    tryForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var label = tryBtn.textContent;
      tryBtn.disabled = true; tryBtn.textContent = tryBtn.dataset.busy; tryErr.hidden = true;
      var body = new URLSearchParams({ voice_id: tryForm.voice_id.value, text: tryForm.text.value });
      fetch('/try', { method: 'POST', body: body, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) {
          if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || 'Error'); });
          return r.blob();
        })
        .then(function (blob) {
          if (tryAudio.src) URL.revokeObjectURL(tryAudio.src);
          tryAudio.src = URL.createObjectURL(blob);
          tryAudio.hidden = false; tryCta.hidden = false;
          tryAudio.play().catch(function () {});
        })
        .catch(function (err) { tryErr.textContent = err.message; tryErr.hidden = false; })
        .finally(function () { tryBtn.disabled = false; tryBtn.textContent = label; });
    });
  }

  /* ---------- AI yordamchi ---------- */
  var chatPanel = document.getElementById('chat-panel');
  if (chatPanel) {
    var fab = document.querySelector('.chat-fab');
    var log = chatPanel.querySelector('.chat-log');
    var chatForm = chatPanel.querySelector('.chat-form');
    var sugg = chatPanel.querySelector('.chat-sugg');
    var KEY = 'gu_chat';
    var history = [];
    try { history = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch (e) { history = []; }
    var save = function () { try { sessionStorage.setItem(KEY, JSON.stringify(history.slice(-20))); } catch (e) {} };

    // Matnni xavfsiz chiqarish: /voices/12 kabi yo'llar havolaga aylanadi
    var renderText = function (el, text) {
      var re = /(\/(?:voices|ovoz|retro|famous|namunalar|video|forgot|register|login|api-docs|api-keys|rules|dashboard)(?:\/[\w-]+)?)/g;
      var last = 0, m;
      while ((m = re.exec(text))) {
        el.appendChild(document.createTextNode(text.slice(last, m.index)));
        var a = document.createElement('a'); a.href = m[1]; a.textContent = m[1]; el.appendChild(a);
        last = m.index + m[1].length;
      }
      el.appendChild(document.createTextNode(text.slice(last)));
    };
    var addMsg = function (role, text, cls) {
      var d = document.createElement('div');
      d.className = 'chat-msg chat-' + role + (cls ? ' ' + cls : '');
      renderText(d, text);
      log.appendChild(d);
      log.scrollTop = log.scrollHeight;
      return d;
    };
    var renderAll = function () {
      log.textContent = '';
      addMsg('assistant', chatPanel.dataset.hello);
      history.forEach(function (m) { addMsg(m.role, m.text); });
      sugg.hidden = history.length > 0;
    };
    var open = function (v) {
      chatPanel.hidden = !v; fab.setAttribute('aria-expanded', String(v)); fab.hidden = v;
      if (v) { renderAll(); chatForm.message.focus(); }
    };
    fab.addEventListener('click', function () { open(true); });
    chatPanel.querySelector('.chat-close').addEventListener('click', function () { open(false); });
    chatPanel.querySelector('.chat-clear').addEventListener('click', function () { history = []; save(); renderAll(); });

    var busy = false;
    var send = function (text) {
      text = text.trim();
      if (!text || busy) return;
      busy = true; sugg.hidden = true;
      var prev = history.slice(-12);
      history.push({ role: 'user', text: text }); save();
      addMsg('user', text);
      chatForm.message.value = '';
      var typing = addMsg('assistant', chatPanel.dataset.typing, 'chat-typing');
      var body = new URLSearchParams({ message: text, history: JSON.stringify(prev), page: location.pathname });
      fetch('/assistant', { method: 'POST', body: body, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) {
          return r.json().catch(function () { throw new Error(chatPanel.dataset.err); })
            .then(function (j) { if (!r.ok) throw new Error(j.error || chatPanel.dataset.err); return j; });
        })
        .then(function (j) {
          typing.remove();
          history.push({ role: 'assistant', text: j.reply }); save();
          addMsg('assistant', j.reply);
        })
        .catch(function (err) { typing.remove(); addMsg('assistant', err.message || chatPanel.dataset.err, 'chat-error'); })
        .finally(function () { busy = false; });
    };
    chatForm.addEventListener('submit', function (e) { e.preventDefault(); send(chatForm.message.value); });
    chatForm.message.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(chatForm.message.value); }
    });
    chatPanel.querySelectorAll('.chat-chip').forEach(function (b) { b.addEventListener('click', function () { send(b.textContent); }); });
  }

  /* ---------- Nusxalash tugmasi ---------- */
  document.querySelectorAll('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var el = document.querySelector(b.dataset.copy);
      if (navigator.clipboard) navigator.clipboard.writeText(el.textContent.trim()).then(function () { b.textContent = '✓'; });
      else { var r = document.createRange(); r.selectNodeContents(el); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    });
  });

  /* ---------- Taniqli ovoz maydonlari ---------- */
  var voiceForm = document.getElementById('voice-form');
  if (voiceForm) {
    var ff = voiceForm.querySelector('.famous-fields');
    voiceForm.querySelectorAll('input[name=kind]').forEach(function (r) {
      r.addEventListener('change', function () {
        var on = kindVal() === 'famous';
        ff.hidden = !on;
        voiceForm.profession.required = on;
        voiceForm.doc.required = on;
      });
    });
    // O'qiladigan rozilik matni: afsonaviy / bola / AI bilan / oddiy
    var aiBox = document.getElementById('ai-consent'), ct = document.getElementById('consent-text');
    var legendName = document.getElementById('legend-name');
    var legendOn = voiceForm.dataset.legendOn === '1';
    var kindVal = function () { var k = voiceForm.querySelector('input[name=kind]:checked'); return k ? k.value : 'regular'; };
    var who = function () {
      var w = voiceForm.who ? voiceForm.who.value : 'self';
      return w !== 'child' && kindVal() === 'legend' ? 'legend' : w;
    };
    var lead = document.getElementById('consent-lead');
    var syncConsent = function () {
      if (lead) lead.textContent = aiBox && aiBox.checked ? ct.dataset.ai : ct.dataset.plain;
      if (!ct) return;
      var w = who();
      if (w === 'legend') ct.textContent = ct.dataset.legend.replace('{person}', (legendName && legendName.value.trim()) || '…');
      else if (w === 'child') ct.textContent = ct.dataset.minor;
      else ct.textContent = aiBox && aiBox.checked ? ct.dataset.ai : ct.dataset.plain;
    };
    if (aiBox) aiBox.addEventListener('change', syncConsent);
    if (legendName) legendName.addEventListener('input', syncConsent);

    var famousProf = voiceForm.querySelector('.famous-fields select[name=profession]');
    var legendProf = voiceForm.querySelector('select.legend-prof');
    var rdocField = voiceForm.querySelector('.rdoc-field');
    var syncRights = function () {
      var lic = who() === 'legend' && voiceForm.querySelector('input[name=archive_rights][value=licensed]').checked;
      rdocField.hidden = !lic;
      voiceForm.rdoc.required = lic;
    };
    voiceForm.querySelectorAll('input[name=archive_rights]').forEach(function (r) { r.addEventListener('change', syncRights); });

    // Retro uslubi tanlansa — eslatma
    var retroNote = voiceForm.querySelector('.retro-note');
    voiceForm.querySelectorAll('input[name=kind]').forEach(function (r) {
      r.addEventListener('change', function () { retroNote.hidden = kindVal() !== 'retro'; });
    });

    // "Kimning ovozi": o'zim / farzandim / marhum yaqinim (merosxo'r)
    var syncWho = function () {
      var w = who(), child = w === 'child', soon = w === 'legend' && !legendOn, legend = w === 'legend' && legendOn;
      voiceForm.querySelector('.kind-wrap').hidden = child;
      voiceForm.querySelector('.legend-soon').hidden = !soon;
      voiceForm.querySelectorAll('.hide-soon').forEach(function (el) { el.hidden = soon; });
      // Oddiy (o'zim) ovoz: rozilik gapi namuna boshida — bitta yozuv. Bola / afsonaviy: alohida rozilik yozuvi
      var separate = child || legend;
      voiceForm.querySelector('.consent-step').hidden = !separate;
      voiceForm.querySelector('.recorder[data-field=consent] .rec-file').required = separate;
      voiceForm.querySelectorAll('.self-only').forEach(function (el) { el.hidden = separate || soon; });
      voiceForm.querySelectorAll('.child-fields, .child-only').forEach(function (el) { el.hidden = !child; });
      voiceForm.querySelectorAll('.legend-fields, .legend-only').forEach(function (el) { el.hidden = !legend; });
      voiceForm.querySelectorAll('.adult-only').forEach(function (el) { el.hidden = child || legend; });
      voiceForm.querySelectorAll('.adult-or-child').forEach(function (el) { el.hidden = legend; });
      voiceForm.classList.toggle('is-legend', legend);
      voiceForm.pdoc.required = child;
      voiceForm.bdoc.required = child;
      voiceForm.child_age_ok.required = child;
      ['legend_name', 'heir_relation', 'ddoc', 'idoc', 'ndoc', 'legend_ok'].forEach(function (n) { voiceForm[n].required = legend; });
      voiceForm.querySelectorAll('input[name=archive_rights]').forEach(function (r) { r.required = legend; });
      // Ikkita "kasb" ro'yxatidan faqat keraklisi yuboriladi
      legendProf.disabled = !legend; legendProf.required = legend;
      if (famousProf) famousProf.disabled = legend || child;
      if (child && kindVal() !== 'regular') {
        var reg = voiceForm.querySelector('input[name=kind][value=regular]');
        if (reg && !reg.checked) { reg.checked = true; reg.dispatchEvent(new Event('change')); }
      }
      // Yosh guruhi: faqat mos variantlar
      var sel = voiceForm.age_group;
      Array.prototype.forEach.call(sel.options, function (o) {
        if (!o.dataset.group) return;
        var ok = (o.dataset.group === 'child') === child;
        o.hidden = !ok; o.disabled = !ok;
        if (!ok && o.selected) sel.value = '';
      });
      syncRights();
      syncConsent();
    };
    voiceForm.querySelectorAll('input[name=who], input[name=kind]').forEach(function (r) { r.addEventListener('change', syncWho); });
    syncWho();
  }

  /* ---------- Mikrofon orqali yozish ---------- */
  function pickMime() {
    if (!window.MediaRecorder) return '';
    var types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
    for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported(types[i])) return types[i];
    return '';
  }

  document.querySelectorAll('.recorder').forEach(function (box) {
    var start = box.querySelector('.rec-start');
    var stop = box.querySelector('.rec-stop');
    var time = box.querySelector('.rec-time');
    var status = box.querySelector('.rec-status');
    var preview = box.querySelector('.rec-preview');
    var fileInput = box.querySelector('.rec-file');
    var rec = null, chunks = [], timer = null, startedAt = 0, stream = null;

    if (!navigator.mediaDevices || !window.MediaRecorder) {
      start.hidden = true;
      status.textContent = status.dataset.nomic;
      return;
    }

    function setPreview(blobOrFile) {
      if (preview.src) URL.revokeObjectURL(preview.src);
      preview.src = URL.createObjectURL(blobOrFile);
      preview.hidden = false;
    }

    fileInput.addEventListener('change', function () {
      if (fileInput.files.length) {
        setPreview(fileInput.files[0]);
        status.textContent = status.dataset.ready;
      }
    });

    start.addEventListener('click', function () {
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
        stream = s;
        var mime = pickMime();
        rec = mime ? new MediaRecorder(s, { mimeType: mime }) : new MediaRecorder(s);
        chunks = [];
        rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        rec.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          var type = (rec.mimeType || 'audio/webm').split(';')[0];
          var ext = type.indexOf('mp4') >= 0 ? 'm4a' : type.indexOf('ogg') >= 0 ? 'ogg' : 'webm';
          var file = new File(chunks, box.dataset.field + '.' + ext, { type: type });
          var dt = new DataTransfer();
          dt.items.add(file);
          fileInput.files = dt.files;
          setPreview(file);
          status.textContent = status.dataset.ready;
          start.lastChild.textContent = ' ' + status.dataset.again;
        };
        rec.start(250);
        startedAt = Date.now();
        start.hidden = true; stop.hidden = false; time.hidden = false;
        status.textContent = status.dataset.recording;
        time.textContent = '0:00';
        timer = setInterval(function () {
          var s = Math.floor((Date.now() - startedAt) / 1000);
          time.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
          if (s >= 300) stop.click(); // 5 daqiqadan oshmasin
        }, 250);
      }).catch(function () {
        status.textContent = status.dataset.nomic;
      });
    });

    stop.addEventListener('click', function () {
      clearInterval(timer);
      if (rec && rec.state !== 'inactive') rec.stop();
      stop.hidden = true; start.hidden = false; time.hidden = true;
    });
  });

  // ---- Video: kontent turi, tayyor namunalar, paket narxi davomiylikka qarab ----
  var vf = document.getElementById('video-form');
  if (vf) {
    var vp = JSON.parse(vf.dataset.prices || '{}');
    var money = moneyText;
    var syncVideo = function () {
      var own = vf.querySelector('input[name=mode]:checked').value === 'own';
      vf.querySelector('.mode-ai').hidden = own;
      vf.querySelector('.mode-own').hidden = !own;
      var durEl = vf.querySelector('input[name=duration]:checked');
      var dur = (durEl || {}).value || 30;
      var long = Number(dur) > 60;
      var eta = JSON.parse(vf.dataset.eta || '{}');
      // Uzun (VIP) video — faqat Pro: boshqa sifatlar yopiladi
      vf.querySelectorAll('input[name=tier]').forEach(function (r) {
        r.disabled = long && r.value !== 'pro';
        r.closest('.tier').classList.toggle('tier-off', r.disabled);
        if (long && r.value === 'pro') r.checked = true;
      });
      vf.querySelectorAll('.tier-price').forEach(function (el) {
        var c = vp[el.dataset.tier][dur];
        el.textContent = c === undefined ? '—' : money(c);
        el.parentNode.querySelector('.tier-dur').textContent = '/ ' + durEl.nextElementSibling.textContent.replace(/^⭐\s*/, '');
      });
      var etaText = function (tier) {
        var m = Math.max(1, Math.round(((eta[tier] || 10) * Number(dur) * (long ? 0.8 : 1)) / 60));
        return (vf.dataset.etaLabel || '⏱') + ' ~' + m + ' ' + (vf.dataset.min || 'min');
      };
      vf.querySelectorAll('.tier-eta').forEach(function (el) { el.textContent = long && el.dataset.tier !== 'pro' ? '' : etaText(el.dataset.tier); });
      var note = vf.querySelector('.vip-note');
      if (note) { note.hidden = !long; note.querySelector('.vip-eta').textContent = etaText('pro'); }
    };
    vf.querySelectorAll('.tpl').forEach(function (b) {
      b.addEventListener('click', function () {
        vf.idea.value = b.dataset.idea;
        vf.aspect.value = b.dataset.aspect;
        var d = vf.querySelector('input[name=duration][value="' + b.dataset.duration + '"]');
        if (d) d.checked = true;
        vf.querySelectorAll('.tpl').forEach(function (x) { x.classList.toggle('on', x === b); });
        vf.idea.focus();
        syncVideo();
      });
    });
    vf.addEventListener('change', syncVideo);
    syncVideo();
  }
  // ---- Video: ssenariyni fayldan olish (TXT, DOCX, PDF, PPTX) ----
  var sf = document.getElementById('script-file');
  if (sf) {
    var st = document.getElementById('script-file-status');
    var show = function (msg, err) { st.hidden = false; st.textContent = msg; st.className = 'small attach-status ' + (err ? 'err' : 'ok'); };
    sf.addEventListener('change', function () {
      var f = sf.files && sf.files[0];
      if (!f) return;
      show(sf.dataset.busy, false);
      var fd = new FormData();
      fd.append('file', f);
      fetch('/video/extract', { method: 'POST', body: fd, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) return show(res.j.error || 'Error', true);
          var ta = document.querySelector('#video-form textarea[name=script]');
          ta.value = res.j.text;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          show(sf.dataset.done.replace('{n}', res.j.scenes) + (res.j.truncated ? ' ' + sf.dataset.cut : ''), false);
        })
        .catch(function () { show('Error', true); })
        .then(function () { sf.value = ''; });
    });
  }
  // ---- Menyu: ochiq bo'limni tashqariga bosilganda yopish; bittasi ochilsa boshqasi yopiladi ----
  var navT = document.getElementById('nav-toggle');
  document.querySelectorAll('.side-nav a, .tnav-mobile a').forEach(function (a) { a.addEventListener('click', function () { if (navT) navT.checked = false; }); });
  var dds = document.querySelectorAll('details.dd');
  document.addEventListener('click', function (e) {
    dds.forEach(function (d) { if (!d.contains(e.target)) d.removeAttribute('open'); });
  });
  dds.forEach(function (d) {
    d.addEventListener('toggle', function () {
      if (d.open) dds.forEach(function (o) { if (o !== d) o.removeAttribute('open'); });
    });
  });
  // ---- "Sinab eshitish": ovoz sahifasi va video ssenariysi ----
  var previewAudio = null;
  document.querySelectorAll('[data-preview]').forEach(function (btn) {
    var box = btn.closest('form, .card, section') || document;
    var status = box.querySelector('.preview-status');
    var say = function (msg, err) { if (!status) return; status.hidden = !msg; status.textContent = msg || ''; status.className = 'small preview-status ' + (err ? 'err' : 'ok'); };
    btn.addEventListener('click', function () {
      var body = new URLSearchParams();
      if (btn.dataset.src) {
        var ta = document.querySelector(btn.dataset.src);
        if (!ta || !ta.value.trim()) { if (ta) ta.focus(); return; }
        body.append('text', ta.value);
      }
      // Tezlik va kayfiyat (forma ichida bo'lsa)
      ['speed', 'mood', 'effect'].forEach(function (n) {
        var f = btn.form || btn.closest('form');
        if (f && f[n] && f[n].value) body.append(n, f[n].value);
      });
      if (btn.dataset.voiceSelect) {
        var sel = document.querySelector(btn.dataset.voiceSelect);
        if (!sel || !sel.value) return;
        body.append('voice_id', sel.value);
      }
      var label = btn.textContent;
      btn.disabled = true; btn.textContent = btn.dataset.busy; say('');
      fetch(btn.dataset.preview, { method: 'POST', body: body, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) return say(res.j.error || 'Error', true);
          if (previewAudio) previewAudio.pause();
          previewAudio = new Audio(res.j.url);
          previewAudio.play().catch(function () {});
          if (res.j.text) say('▶ «' + res.j.text + '»', false);
        })
        .catch(function () { say('Error', true); })
        .then(function () { btn.disabled = false; btn.textContent = label; });
    });
  });
  // ---- Ovoz nomi: ▾ tugmasi — bir nechta variantni tanlash mumkin (nom " · " bilan birlashadi) ----
  document.querySelectorAll('.title-combo').forEach(function (box) {
    var input = box.querySelector('input');
    var list = box.querySelector('.title-list');
    var opts = Array.prototype.slice.call(list.querySelectorAll('button[data-val]'));
    var SEP = ' · ';
    var picked = function () { return input.value.split(SEP).map(function (x) { return x.trim(); }).filter(Boolean); };
    var paint = function () { var cur = picked(); opts.forEach(function (o) { o.classList.toggle('on', cur.indexOf(o.dataset.val) !== -1); }); };
    box.querySelector('.title-toggle').addEventListener('click', function () { paint(); list.hidden = !list.hidden; });
    opts.forEach(function (o) {
      o.addEventListener('click', function () {
        var cur = picked(); var i = cur.indexOf(o.dataset.val);
        if (i === -1) cur.push(o.dataset.val); else cur.splice(i, 1);
        input.value = cur.join(SEP).slice(0, Number(input.maxLength) > 0 ? input.maxLength : 120);
        paint();
      });
    });
    list.querySelector('[data-own]').addEventListener('click', function () { list.hidden = true; input.value = ''; input.focus(); });
    list.querySelector('[data-done]').addEventListener('click', function () { list.hidden = true; });
    document.addEventListener('click', function (e) { if (!box.contains(e.target)) list.hidden = true; });
  });
  // ---- Tayyor video: telefon menyusi orqali ulashish (Telegram, WhatsApp, Instagram...) ----
  document.querySelectorAll('[data-share-video]').forEach(function (btn) {
    var probe = typeof File === 'function' && navigator.canShare && navigator.canShare({ files: [new File([''], 'v.mp4', { type: 'video/mp4' })] });
    if (!probe) return; // kompyuter brauzerlari ko'pincha fayl ulasha olmaydi — tugma ko'rinmaydi
    btn.hidden = false;
    var label = btn.textContent;
    btn.addEventListener('click', function () {
      btn.disabled = true; btn.textContent = '⏳ ' + label;
      fetch(btn.dataset.shareVideo, { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error('http'); return r.blob(); })
        .then(function (b) {
          var f = new File([b], btn.dataset.name || 'video.mp4', { type: 'video/mp4' });
          return navigator.share({ files: [f], title: btn.dataset.title || '' });
        })
        .catch(function (e) { if (!e || e.name !== 'AbortError') alert(btn.dataset.err || 'Error'); })
        .then(function () { btn.disabled = false; btn.textContent = label; });
    });
  });
  // ---- Dublyaj: manba tiliga qarab maqsad tillari ----
  var dsrc = document.getElementById('dub-src');
  var ddst = document.getElementById('dub-dst');
  if (dsrc && ddst) {
    var pairs = JSON.parse(ddst.dataset.pairs || '{}');
    var syncDub = function () {
      var ok = pairs[dsrc.value] || [];
      Array.prototype.forEach.call(ddst.options, function (o) { o.hidden = o.disabled = ok.indexOf(o.value) === -1; });
      if (ok.indexOf(ddst.value) === -1) ddst.value = ok[0];
    };
    dsrc.addEventListener('change', syncDub);
    syncDub();
  }
  // ---- AI ovoz: namuna matnni maydonga qo'yish ----
  document.querySelectorAll('[data-sample]').forEach(function (b) {
    b.addEventListener('click', function () {
      var ta = (b.closest('form') || document).querySelector('textarea[name=text]');
      if (!ta) return;
      ta.value = b.dataset.sample;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
    });
  });
  // ---- API hujjatlari: PDF (brauzer orqali saqlash) va Markdown fayl ----
  var docsPdf = document.querySelector('[data-docs-pdf]');
  if (docsPdf) docsPdf.addEventListener('click', function () { window.print(); });
  var docsMd = document.querySelector('[data-docs-md]');
  if (docsMd) docsMd.addEventListener('click', function () {
    var root = document.querySelector('section.docs');
    var out = [];
    var txt = function (el) { return (el.innerText || '').replace(/\s+\n/g, '\n').trim(); };
    root.querySelectorAll('h1, h2, h3, p, pre, li, table').forEach(function (el) {
      if (el.closest('.no-print')) return;
      if (el.tagName === 'LI' && el.closest('table')) return;
      if (el.tagName === 'H1') out.push('# ' + txt(el));
      else if (el.tagName === 'H2') out.push('## ' + txt(el));
      else if (el.tagName === 'H3') out.push('### ' + txt(el));
      else if (el.tagName === 'PRE') out.push('```\n' + el.innerText.replace(/\s+$/, '') + '\n```');
      else if (el.tagName === 'LI') out.push('- ' + txt(el));
      else if (el.tagName === 'TABLE') {
        var rows = Array.prototype.map.call(el.querySelectorAll('tr'), function (tr) {
          return '| ' + Array.prototype.map.call(tr.children, function (td) { return txt(td).replace(/\|/g, '\\|'); }).join(' | ') + ' |';
        });
        if (rows.length) { var n = rows[0].split(' | ').length; rows.splice(1, 0, '|' + new Array(n + 1).join(' --- |')); }
        out.push(rows.join('\n'));
      } else if (txt(el)) out.push(txt(el));
    });
    var blob = new Blob([out.join('\n\n') + '\n\n— ' + location.origin + '/api-docs\n'], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'golos-uzbekistana-api.md';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });
  // ---- AI ovoz: matnni diktor shevasiga o'girish ----
  document.querySelectorAll('[data-dialect-btn]').forEach(function (btn) {
    var box = btn.closest('.dialect-box');
    var form = btn.closest('form');
    var st = box.querySelector('.dialect-status');
    btn.addEventListener('click', function () {
      var d = box.querySelector('select[name=dialect_pick]').value;
      var ta = form.querySelector('textarea[name=text]');
      if (!d) { st.textContent = box.dataset.pick || '—'; return; }
      if (!ta.value.trim()) { ta.focus(); return; }
      var label = btn.textContent;
      btn.disabled = true; btn.textContent = btn.dataset.busy;
      var body = new URLSearchParams(); body.append('text', ta.value); body.append('dialect', d);
      fetch(box.dataset.dialectUrl, { method: 'POST', body: body, headers: { 'x-csrf-token': csrf }, credentials: 'same-origin' })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) { st.textContent = res.j.error || 'Error'; return; }
          ta.value = res.j.text; ta.dispatchEvent(new Event('input', { bubbles: true }));
          st.textContent = '✓ ' + (box.dataset.done || '');
        })
        .catch(function () { st.textContent = 'Error'; })
        .then(function () { btn.disabled = false; btn.textContent = label; });
    });
  });
  var vw = document.getElementById('video-wait');
  // Kutish sahifasi: faqat shu bo'lak yangilanadi (sahifa sakramaydi, yozilayotgan matn yo'qolmaydi). Tayyor bo'lsa — to'liq ochiladi
  if (vw) {
    var waitTick = function () {
      setTimeout(function () {
        if (document.hidden) return waitTick();
        fetch(location.href, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.text() : Promise.reject(r.status); }).then(function (html) {
          var fresh = new DOMParser().parseFromString(html, 'text/html').getElementById('video-wait');
          if (!fresh) return location.reload();
          if (fresh.innerHTML !== vw.dataset.last) {
            vw.dataset.last = fresh.innerHTML; vw.innerHTML = fresh.innerHTML;
            vw.querySelectorAll('form[data-confirm]').forEach(function (f) { f.addEventListener('submit', function (e) { if (!confirm(f.dataset.confirm)) e.preventDefault(); }); });
          }
          waitTick();
        }).catch(waitTick);
      }, Number(vw.dataset.refresh || 5) * 1000);
    };
    waitTick();
  }
})();
