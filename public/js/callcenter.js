/*
 * Jonli ovozli suhbat (OpenAI Realtime, WebRTC): AI qo'ng'iroq markazi sinovi va AI o'rtoq.
 * mode "audio": AI o'z ovozida gapiradi (WebRTC orqali keladi).
 * mode "text":  AI matn yozadi, biz har bir gapni sayt diktori ovozida o'qitamiz (/suhbat/:id/speak).
 */
(function () {
  var csrf = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';

  // Maqsad o'zgarsa va maydonlar hali standart bo'lsa — yangi maqsadning standart maydonlari
  document.querySelectorAll('[data-cc-goal]').forEach(function (sel) {
    var form = sel.closest('form');
    var box = form && form.querySelector('[data-cc-fields]');
    if (!box) return;
    var defs = {};
    try { defs = JSON.parse(sel.dataset.defaults || '{}'); } catch (e) { defs = {}; }
    sel.addEventListener('change', function () {
      var cur = box.value.trim();
      var isDefault = !cur || Object.keys(defs).some(function (k) { return defs[k].join('\n') === cur; });
      if (isDefault && defs[sel.value]) box.value = defs[sel.value].join('\n');
    });
  });

  // Ovoz namunasini eshitish (AI o'rtoq)
  var sample = null;
  document.querySelectorAll('[data-fr-sample]').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.preventDefault();
      if (sample) sample.pause();
      sample = new Audio(b.dataset.frSample);
      sample.play().catch(function () {});
    });
  });

  var root = document.querySelector('[data-cc-test], [data-cc-friend]');
  if (!root) return;
  var T = {};
  try { T = JSON.parse(root.dataset.t || '{}'); } catch (e) { T = {}; }
  var friend = !!root.dataset.ccFriend;
  var agentId = root.dataset.ccTest;
  var btnStart = root.querySelector('[data-cc-start]');
  var btnStop = root.querySelector('[data-cc-stop]');
  var status = root.querySelector('[data-cc-status]');
  var timerEl = root.querySelector('[data-cc-timer]');
  var log = root.querySelector('[data-cc-log]');
  var phones = root.querySelector('[data-cc-phones]');
  var leadsBody = document.querySelector('[data-cc-leads]');
  var noLeads = document.querySelector('[data-cc-noleads]');
  if (!btnStart || !btnStop) return;

  var pc = null, dc = null, mic = null, rtcAudio = null, timer = null;
  var S = null; // joriy sessiya: { id, mode, maxS, paidS, charging, started }
  var ending = false, leadId = null, aiLine = null, textBuf = '';
  // Diktor ovozi navbati
  var gen = 0, queue = [], player = new Audio(), playing = false;

  function post(url, data) {
    return fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'x-csrf-token': csrf, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(data || {}).toString(),
    });
  }
  function postJson(url, data) {
    return post(url, data).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j; }); });
  }
  function line(who, text, el) {
    log.hidden = false;
    if (!el) {
      el = document.createElement('p');
      el.className = 'cc-line cc-' + who;
      var b = document.createElement('b'); b.textContent = (who === 'ai' ? '🤖 ' + T.ai : '🙂 ' + T.you) + ': ';
      el.appendChild(b); el.appendChild(document.createElement('span'));
      log.appendChild(el);
    }
    el.lastChild.textContent = text;
    log.scrollTop = log.scrollHeight;
    return el;
  }
  function note(text) {
    log.hidden = false;
    var p = document.createElement('p'); p.className = 'cc-line cc-sys'; p.textContent = text; log.appendChild(p);
    log.scrollTop = log.scrollHeight;
  }
  function send(o) { if (dc && dc.readyState === 'open') dc.send(JSON.stringify(o)); }
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  function micOn(on) { if (mic) mic.getAudioTracks().forEach(function (t) { t.enabled = on; }); }

  /* ---------- Diktor ovozi (mode "text") ---------- */
  function speakText(text) {
    text = text.trim();
    if (!text || !S) return;
    var g = gen;
    var p = post('/suhbat/' + S.id + '/speak', { text: text }).then(function (r) {
      if (!r.ok) return r.json().then(function (j) { throw j; }, function () { throw {}; });
      return r.blob();
    });
    queue.push({ gen: g, p: p });
    if (!playing) playNext();
  }
  function playNext() {
    var item = queue.shift();
    if (!item) {
      playing = false;
      if (!(phones && phones.checked)) micOn(true);
      if (ending) setTimeout(function () { if (ending) stop(T.ended); }, 500);
      return;
    }
    playing = true;
    if (!(phones && phones.checked)) micOn(false); // karnaydan chiqqan ovoz mikrofonga qaytmasin
    item.p.then(function (blob) {
      if (item.gen !== gen) return playNext();
      player.src = URL.createObjectURL(blob);
      player.onended = function () { URL.revokeObjectURL(player.src); playNext(); };
      player.onerror = function () { playNext(); };
      return player.play().catch(function () { playNext(); });
    }).catch(function (err) {
      if (err && err.message) note('⚠️ ' + err.message);
      if (err && (err.error === 'TIME_UP' || err.error === 'TOO_LONG')) return stop(err.message);
      playNext();
    });
  }
  function interrupt() {
    gen++; queue = []; textBuf = '';
    try { player.pause(); } catch (e) { /* mayli */ }
    playing = false;
  }
  // Tayyor bo'lgan gaplarni darhol o'qitamiz (javob tugashini kutmasdan)
  function takeSentences(flush) {
    var re = /^[\s\S]*?[.!?…]+["»”)]?(\s+|$)/;
    var m;
    while ((m = re.exec(textBuf)) && m[0].trim().length >= (flush ? 1 : 12)) {
      speakText(m[0]);
      textBuf = textBuf.slice(m[0].length);
    }
    if (flush && textBuf.trim()) { speakText(textBuf); textBuf = ''; }
  }

  /* ---------- Arizalar (qo'ng'iroq markazi) ---------- */
  function addLead(lead) {
    if (!leadsBody || !lead) return;
    var old = leadsBody.querySelector('tr[data-id="' + lead.id + '"]');
    var tr = old || document.createElement('tr');
    tr.dataset.id = lead.id;
    tr.innerHTML = '<td class="muted small">' + esc(new Date().toLocaleString()) + '</td><td>'
      + lead.data.map(function (d) { return '<div><b>' + esc(d.label) + ':</b> ' + esc(d.value || '—') + '</div>'; }).join('')
      + (lead.notes ? '<div>💬 ' + esc(lead.notes) + '</div>' : '') + '</td>';
    if (!old) leadsBody.insertBefore(tr, leadsBody.firstChild);
    if (noLeads) noLeads.hidden = true;
  }

  function handleCalls(items) {
    items.forEach(function (it) {
      var out;
      if (it.name === 'save_lead' && agentId) {
        out = postJson('/qongiroq-markazi/' + agentId + '/lead', { test_id: S.id, lead_id: leadId || '', args: it.arguments || '{}' })
          .then(function (j) { leadId = j.lead_id; addLead(j.lead); note('✅ ' + T.saved); return { status: 'success' }; })
          .catch(function () { return { status: 'error', message: "Saqlab bo'lmadi, mijozdan uzr so'rang" }; });
      } else if (it.name === 'end_call') {
        ending = true;
        out = Promise.resolve({ status: 'ok' });
      } else {
        out = Promise.resolve({ status: 'error', message: 'unknown function' });
      }
      out.then(function (o) {
        send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: it.call_id, output: JSON.stringify(o) } });
        if (it.name === 'save_lead') send({ type: 'response.create' });
      });
    });
    if (ending) {
      if (S && S.mode === 'text' && !playing && !queue.length) setTimeout(function () { if (ending) stop(T.ended); }, 800);
      setTimeout(function () { if (ending) stop(T.ended); }, 12000); // zaxira
    }
  }

  function onEvent(ev) {
    var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    switch (m.type) {
      // AI o'z ovozida (mode audio): matni ekranga
      case 'response.output_audio_transcript.delta':
      case 'response.audio_transcript.delta':
        aiLine = line('ai', ((aiLine && aiLine.lastChild.textContent) || '') + (m.delta || ''), aiLine);
        break;
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done':
        if (m.transcript) line('ai', m.transcript, aiLine);
        aiLine = null;
        break;
      // AI matn yozadi (mode text): ekranga va diktorga
      case 'response.output_text.delta':
      case 'response.text.delta':
        aiLine = line('ai', ((aiLine && aiLine.lastChild.textContent) || '') + (m.delta || ''), aiLine);
        textBuf += m.delta || '';
        takeSentences(false);
        break;
      case 'response.output_text.done':
      case 'response.text.done':
        takeSentences(true);
        aiLine = null;
        break;
      case 'conversation.item.input_audio_transcription.completed':
        if (m.transcript && m.transcript.trim()) line('you', m.transcript.trim());
        break;
      case 'input_audio_buffer.speech_started':
        // Suhbatdosh gapira boshladi — diktor to'xtaydi (gapni bo'lish)
        if (S && S.mode === 'text' && !ending) interrupt();
        break;
      case 'response.done':
        if (S && S.mode === 'text') takeSentences(true);
        var items = ((m.response || {}).output || []).filter(function (i) { return i.type === 'function_call'; });
        if (items.length) handleCalls(items);
        break;
      case 'output_audio_buffer.stopped':
        if (ending) setTimeout(function () { stop(T.ended); }, 400);
        break;
      case 'error':
        if (window.console) console.warn('Realtime:', m.error);
        break;
    }
  }

  /* ---------- Vaqt va to'lov ---------- */
  function tick() {
    if (!S) return;
    var s = Math.floor((Date.now() - S.started) / 1000);
    timerEl.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (s >= S.maxS) return stop(T.ended);
    // AI o'rtoq: to'langan vaqt tugashiga 10 soniya qolganda keyingi daqiqa
    if (friend && !S.charging && s >= S.paidS - 10) {
      S.charging = true;
      postJson('/suhbat/' + S.id + '/minute').then(function (j) {
        S.paidS += 60; S.charging = false;
        note('💳 ' + T.paid + ' · ' + j.balance);
      }).catch(function (err) {
        S.charging = 'failed';
        note('⚠️ ' + ((err && err.message) || T.funds));
      });
    }
    if (friend && S.charging === 'failed' && s >= S.paidS) stop((T.funds));
  }

  function stop(msg) {
    if (timer) clearInterval(timer);
    timer = null; ending = false; S = null;
    interrupt();
    try { if (dc) dc.close(); } catch (e) { /* mayli */ }
    try { if (pc) pc.close(); } catch (e) { /* mayli */ }
    if (mic) mic.getTracks().forEach(function (t) { t.stop(); });
    pc = dc = mic = null;
    if (rtcAudio) rtcAudio.srcObject = null;
    btnStop.hidden = true; btnStart.hidden = false; btnStart.disabled = false;
    if (msg) status.textContent = msg;
  }

  btnStop.addEventListener('click', function () { stop(T.ended); });
  if (phones) phones.addEventListener('change', function () { if (phones.checked) micOn(true); });

  btnStart.addEventListener('click', function () {
    if (!window.RTCPeerConnection || !navigator.mediaDevices) { status.textContent = T.net; return; }
    var voice = document.querySelector('input[name="fr_voice"]:checked');
    var nameEl = document.querySelector('[data-fr-name]');
    btnStart.disabled = true; status.textContent = T.connecting; ending = false; leadId = null; aiLine = null; textBuf = '';
    var sess;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then(function (stream) {
        mic = stream;
        // Brauzer ovoz chiqarishga ruxsat bersin (foydalanuvchi bosgan paytda)
        player.play().catch(function () {});
        return friend
          ? postJson('/ai-ortoq/session', { voice_id: voice ? voice.value : '', name: nameEl ? nameEl.value : '' })
          : postJson('/qongiroq-markazi/' + agentId + '/session');
      })
      .then(function (s) {
        sess = s;
        pc = new RTCPeerConnection();
        rtcAudio = rtcAudio || document.createElement('audio');
        rtcAudio.autoplay = true;
        pc.ontrack = function (e) { if (s.mode === 'audio') rtcAudio.srcObject = e.streams[0]; };
        mic.getTracks().forEach(function (t) { pc.addTrack(t, mic); });
        dc = pc.createDataChannel('oai-events');
        dc.addEventListener('message', onEvent);
        dc.addEventListener('open', function () { send({ type: 'response.create', response: { instructions: s.greeting } }); });
        pc.onconnectionstatechange = function () {
          if (pc && ['failed', 'disconnected'].indexOf(pc.connectionState) >= 0) stop(T.net);
        };
        return pc.createOffer().then(function (offer) {
          return pc.setLocalDescription(offer).then(function () {
            return fetch('https://api.openai.com/v1/realtime/calls', {
              method: 'POST', body: offer.sdp,
              headers: { Authorization: 'Bearer ' + s.key, 'Content-Type': 'application/sdp' },
            });
          });
        });
      })
      .then(function (r) {
        if (!r.ok) throw { message: T.net };
        return r.text();
      })
      .then(function (sdp) { return pc.setRemoteDescription({ type: 'answer', sdp: sdp }); })
      .then(function () {
        S = { id: sess.test_id, mode: sess.mode, maxS: sess.max_seconds || 180, paidS: 60, charging: false, started: Date.now() };
        btnStart.hidden = true; btnStop.hidden = false; timerEl.hidden = false;
        status.textContent = '🔴 ' + T.live;
        timer = setInterval(tick, 500);
      })
      .catch(function (err) {
        var msg = (err && err.message) || T.net;
        if (err && (err.name === 'NotAllowedError' || err.name === 'NotFoundError')) msg = T.mic;
        stop(msg);
      });
  });

  window.addEventListener('beforeunload', function () { if (pc) stop(); });
})();
