// Voz: reconocimiento (hablarle), síntesis (que conteste en voz alta), palabra de activación y doble aplauso.
import { $, bus, settings, audioCtx } from './core.js';

export function createVoice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micBtn = $('#micBtn');
  let rec = null, listening = false, mode = null, restartT = 0, interimCb = null;

  /* ---------- hablar ---------- */
  const synth = window.speechSynthesis;
  let voice = null, queue = [], speaking = false;
  function pickVoice() {
    if (!synth) return;
    const vs = synth.getVoices();
    voice = vs.find(v => v.name === settings.voice) || vs.find(v => v.lang === settings.lang) || vs.find(v => /^es[-_]/i.test(v.lang) && /google|natural|neural/i.test(v.name)) || vs.find(v => /^es/i.test(v.lang)) || null;
  }
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
  bus.on('settings', pickVoice);
  function clean(t) {
    return t.replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, 'el enlace').replace(/[*_#>`~|]/g, '').replace(/\[(.*?)\]\(.*?\)/g, '$1')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim();
  }
  function say(text) {
    if (!synth || !settings.speak) return;
    text = clean(text); if (!text) return;
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.lang = voice ? voice.lang : settings.lang; u.rate = settings.voiceRate || 1.05; u.pitch = 1;
    u.onstart = () => { speaking = true; bus.emit('speaking', true); };
    u.onboundary = () => bus.emit('voice:beat');
    u.onend = u.onerror = () => { queue.shift(); if (!queue.length) { speaking = false; bus.emit('speaking', false); } };
    queue.push(u);
    // si se pausa el reconocimiento mientras habla, no se escucha a sí mismo
    if (listening && mode === 'wake') try { rec.abort(); } catch (_) {}
    synth.speak(u);
  }
  function hush() { queue = []; speaking = false; if (synth) synth.cancel(); bus.emit('speaking', false); }
  bus.on('say', say);
  // desbloquea la voz en móviles (tiene que ocurrir dentro de un toque)
  function unlock() { if (synth) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } audioCtx(); }

  /* ---------- escuchar ---------- */
  const strip = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.,]/g, ' ').trim();
  function makeRec(continuous) {
    const r = new SR();
    r.lang = settings.lang || 'es-AR'; r.interimResults = true; r.continuous = continuous; r.maxAlternatives = 1;
    return r;
  }
  // un solo comando (botón del micrófono)
  function listenOnce(onInterim) {
    if (!SR) { bus.emit('ui:message', 'Este navegador no reconoce voz. Probá con Chrome, o escribí el comando.'); return; }
    stop(); hush();
    mode = 'once'; interimCb = onInterim;
    rec = makeRec(false);
    let finalText = '';
    rec.onresult = e => {
      let txt = '';
      for (let i = e.resultIndex; i < e.results.length; i++) { txt += e.results[i][0].transcript; if (e.results[i].isFinal) finalText += e.results[i][0].transcript; }
      interimCb && interimCb(finalText || txt, false);
      bus.emit('voice:level', .6);
    };
    rec.onerror = e => { if (e.error === 'not-allowed') bus.emit('ui:message', 'No hay permiso para usar el micrófono.'); };
    rec.onend = () => {
      listening = false; micBtn.classList.remove('on');
      const t = finalText.trim(); mode = null;
      if (t) bus.emit('voice:command', t);
      interimCb && interimCb('', true);
      if (settings.wake) setTimeout(startWake, 400);
    };
    try { rec.start(); listening = true; micBtn.classList.add('on'); bus.emit('listening', true); } catch (e) { console.warn(e); }
  }

  // escucha continua: solo actúa cuando empezás con el nombre del asistente ("Cerebro, ...")
  function startWake() {
    if (!SR || !settings.wake || mode === 'once' || listening) return;
    mode = 'wake';
    rec = makeRec(true);
    rec.onresult = e => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]; if (!res.isFinal) continue;
        const raw = res[0].transcript.trim(), s = strip(raw), name = strip(settings.aiName || 'cerebro');
        const at = s.indexOf(name);
        if (at === -1) continue;
        const cmd = raw.split(/\s+/).slice(s.slice(0, at + name.length).split(/\s+/).length).join(' ').replace(/^[,.\s]+/, '');
        bus.emit('wake');
        if (cmd.length > 1) bus.emit('voice:command', cmd);
        else listenSoon();
      }
    };
    rec.onerror = e => { if (e.error === 'not-allowed') { settings.wake = false; bus.emit('ui:message', 'No hay permiso para el micrófono: desactivé la escucha continua.'); } };
    rec.onend = () => { listening = false; document.body.classList.remove('wake-on'); if (mode === 'wake' && settings.wake) { clearTimeout(restartT); restartT = setTimeout(() => { mode = null; startWake(); }, speaking ? 1200 : 300); } };
    try { rec.start(); listening = true; document.body.classList.add('wake-on'); } catch (_) { mode = null; }
  }
  function listenSoon() { stop(); setTimeout(() => listenOnce(t => bus.emit('voice:interim', t)), 250); }
  function stop() { clearTimeout(restartT); const m = mode; mode = null; if (rec) try { rec.abort(); } catch (_) {} listening = false; micBtn.classList.remove('on'); document.body.classList.remove('wake-on'); return m; }
  bus.on('speaking', s => { if (!s && settings.wake && !listening) setTimeout(startWake, 500); });
  bus.on('settings', ({ k }) => { if (k === 'wake') { if (settings.wake) startWake(); else stop(); } if (k === 'clap') settings.clap ? startClap() : stopClap(); });

  /* ---------- doble aplauso ---------- */
  let clapStream = null, clapRaf = 0;
  async function startClap() {
    if (clapStream || !settings.clap) return;
    try {
      clapStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const a = audioCtx(), src = a.createMediaStreamSource(clapStream), an = a.createAnalyser();
      an.fftSize = 1024; src.connect(an);
      const buf = new Float32Array(an.fftSize);
      let avg = .01, lastClap = 0, cool = 0;
      const tick = () => {
        an.getFloatTimeDomainData(buf);
        let peak = 0, sum = 0; for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > peak) peak = v; sum += v * v; }
        const rms = Math.sqrt(sum / buf.length), now = performance.now();
        // un aplauso: pico fuerte y repentino comparado con el ruido de fondo
        if (now > cool && peak > .35 && rms > avg * 5) {
          if (now - lastClap > 120 && now - lastClap < 750) { bus.emit('clap2'); lastClap = 0; cool = now + 1500; }
          else lastClap = now;
          cool = Math.max(cool, now + 110);
        }
        avg = avg * .97 + rms * .03;
        clapRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch (e) { console.warn('aplauso', e); bus.emit('ui:message', 'No pude usar el micrófono para detectar aplausos.'); }
  }
  function stopClap() { cancelAnimationFrame(clapRaf); if (clapStream) clapStream.getTracks().forEach(t => t.stop()); clapStream = null; }

  micBtn.addEventListener('click', () => { if (mode === 'once') stop(); else listenOnce(t => bus.emit('voice:interim', t)); });

  return {
    say, hush, unlock, listenOnce, startWake, stop, startClap, stopClap,
    get supported() { return !!SR; },
    get speaking() { return speaking; },
    voices: () => (synth ? synth.getVoices().filter(v => /^es/i.test(v.lang)) : [])
  };
}
