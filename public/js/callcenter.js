/* AI qo'ng'iroq markazi: brauzerda (mikrofon) AI operator bilan sinov suhbati — OpenAI Realtime, WebRTC */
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

  var root = document.querySelector('[data-cc-test]');
  if (!root) return;
  var T = {};
  try { T = JSON.parse(root.dataset.t || '{}'); } catch (e) { T = {}; }
  var id = root.dataset.ccTest;
  var maxS = Number(root.dataset.max) || 180;
  var btnStart = root.querySelector('[data-cc-start]');
  var btnStop = root.querySelector('[data-cc-stop]');
  var status = root.querySelector('[data-cc-status]');
  var timerEl = root.querySelector('[data-cc-timer]');
  var log = root.querySelector('[data-cc-log]');
  var leadsBody = document.querySelector('[data-cc-leads]');
  var noLeads = document.querySelector('[data-cc-noleads]');

  var pc = null, dc = null, mic = null, audio = null, timer = null, started = 0, testId = null, leadId = null, ending = false;
  var aiLine = null;

  function post(url, data) {
    return fetch(url, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'x-csrf-token': csrf, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(data || {}).toString(),
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j; }); });
  }
  function say(who, text, el) {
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
    var reply = false;
    items.forEach(function (it) {
      var out;
      if (it.name === 'save_lead') {
        reply = true;
        out = post('/qongiroq-markazi/' + id + '/lead', { test_id: testId, lead_id: leadId || '', args: it.arguments || '{}' })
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
        if (reply && it.name === 'save_lead') send({ type: 'response.create' });
      });
    });
    if (ending) setTimeout(function () { if (ending) stop(T.ended); }, 9000); // zaxira
  }

  function onEvent(ev) {
    var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    switch (m.type) {
      case 'response.output_audio_transcript.delta':
      case 'response.audio_transcript.delta':
        aiLine = say('ai', ((aiLine && aiLine.lastChild.textContent) || '') + (m.delta || ''), aiLine);
        break;
      case 'response.output_audio_transcript.done':
      case 'response.audio_transcript.done':
        if (m.transcript) say('ai', m.transcript, aiLine);
        aiLine = null;
        break;
      case 'conversation.item.input_audio_transcription.completed':
        if (m.transcript && m.transcript.trim()) say('you', m.transcript.trim());
        break;
      case 'response.done':
        var items = ((m.response || {}).output || []).filter(function (i) { return i.type === 'function_call'; });
        if (items.length) handleCalls(items);
        break;
      case 'output_audio_buffer.stopped':
        // Xayrlashuv ovozi to'liq eshittirildi — suhbatni yopamiz
        if (ending) setTimeout(function () { stop(T.ended); }, 400);
        break;
      case 'error':
        if (window.console) console.warn('Realtime:', m.error);
        break;
    }
  }

  function tick() {
    var s = Math.floor((Date.now() - started) / 1000);
    timerEl.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (s >= maxS) stop(T.ended);
  }

  function stop(msg) {
    if (timer) clearInterval(timer); timer = null; ending = false;
    try { if (dc) dc.close(); } catch (e) { /* mayli */ }
    try { if (pc) pc.close(); } catch (e) { /* mayli */ }
    if (mic) mic.getTracks().forEach(function (t) { t.stop(); });
    pc = dc = mic = null;
    if (audio) { audio.srcObject = null; }
    btnStop.hidden = true; btnStart.hidden = false; btnStart.disabled = false;
    if (msg) status.textContent = msg;
  }

  btnStop.addEventListener('click', function () { stop(T.ended); });

  btnStart.addEventListener('click', function () {
    if (!window.RTCPeerConnection || !navigator.mediaDevices) { status.textContent = T.net; return; }
    btnStart.disabled = true; status.textContent = T.connecting; ending = false; leadId = null; aiLine = null;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      .then(function (stream) {
        mic = stream;
        return post('/qongiroq-markazi/' + id + '/session');
      })
      .then(function (s) {
        testId = s.test_id;
        pc = new RTCPeerConnection();
        audio = audio || document.createElement('audio');
        audio.autoplay = true;
        pc.ontrack = function (e) { audio.srcObject = e.streams[0]; };
        mic.getTracks().forEach(function (t) { pc.addTrack(t, mic); });
        dc = pc.createDataChannel('oai-events');
        dc.addEventListener('message', onEvent);
        dc.addEventListener('open', function () {
          send({ type: 'response.create', response: { instructions: s.greeting } });
        });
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
      .then(function (sdp) {
        return pc.setRemoteDescription({ type: 'answer', sdp: sdp });
      })
      .then(function () {
        started = Date.now();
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
