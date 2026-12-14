// Contenido de cada panel del escritorio holográfico.
import { $, h, esc, bus, store, settings, setSetting, resetSettings, fmtTime, fmtDate, fmtDur, ago, audioCtx, chime } from './core.js';
import { ICON } from './icons.js';
import { MODES, MODE_NAMES } from './particles.js';
import { weather, wmo, news, memory, notes } from './services.js';

const gauge = (pct, label, val) => {
  const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<div class="gauge"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="${r}" class="g-bg"/><circle cx="32" cy="32" r="${r}" class="g-fg" stroke-dasharray="${c * p / 100} ${c}"/></svg><b>${val ?? Math.round(p) + '%'}</b><small>${label}</small></div>`;
};

export function registerPanels(app) {
  const { desk } = app;

  /* ---------- reloj ---------- */
  desk.register('reloj', {
    title: 'Reloj', icon: ICON.clock, side: 'left', w: 300,
    build(body) {
      body.innerHTML = `<div class="clock-big"></div><div class="clock-date"></div>
        <div class="tabs"><button data-t="tim" class="on">Temporizador</button><button data-t="alm">Alarma</button><button data-t="sw">Cronómetro</button></div>
        <div class="tab tim"><div class="row"><input type="number" min="0" class="t-min" value="5" aria-label="Minutos"><span>min</span><input type="number" min="0" max="59" class="t-sec" value="0" aria-label="Segundos"><span>s</span><button class="chip go">Iniciar</button></div>
          <div class="presets"><button data-s="60">1 min</button><button data-s="300">5 min</button><button data-s="600">10 min</button><button data-s="1500">25 min</button></div></div>
        <div class="tab alm hide"><div class="row"><input type="time" class="a-time" aria-label="Hora"><input class="a-lbl" placeholder="Etiqueta" aria-label="Etiqueta"><button class="chip go-a">Poner</button></div></div>
        <div class="tab sw hide"><div class="sw-t">00:00.0</div><div class="row"><button class="chip sw-go">Iniciar</button><button class="chip sw-lap">Vuelta</button><button class="chip sw-rst">Reiniciar</button></div><div class="sw-laps scroll"></div></div>
        <div class="sched"></div>`;
      const big = body.querySelector('.clock-big'), date = body.querySelector('.clock-date'), list = body.querySelector('.sched');
      body.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
        body.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
        body.querySelectorAll('.tab').forEach(t => t.classList.toggle('hide', !t.classList.contains(b.dataset.t)));
      });
      const startT = s => app.tools.temporizador({ segundos: s, etiqueta: '' });
      body.querySelector('.go').onclick = () => startT((+body.querySelector('.t-min').value || 0) * 60 + (+body.querySelector('.t-sec').value || 0));
      body.querySelectorAll('.presets button').forEach(b => b.onclick = () => startT(+b.dataset.s));
      body.querySelector('.go-a').onclick = () => { const v = body.querySelector('.a-time').value; if (v) app.tools.alarma({ a_las: v, etiqueta: body.querySelector('.a-lbl').value }); };
      // cronómetro
      let swStart = 0, swAcc = 0, swRun = false;
      const swT = body.querySelector('.sw-t'), swGo = body.querySelector('.sw-go'), laps = body.querySelector('.sw-laps');
      const swNow = () => swAcc + (swRun ? performance.now() - swStart : 0);
      const fmtSw = ms => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${Math.floor(ms / 100) % 10}`;
      swGo.onclick = () => { if (swRun) { swAcc = swNow(); swRun = false; swGo.textContent = 'Seguir'; } else { swStart = performance.now(); swRun = true; swGo.textContent = 'Pausa'; } };
      body.querySelector('.sw-lap').onclick = () => laps.prepend(h('div', {}, `Vuelta ${laps.children.length + 1} · ${fmtSw(swNow())}`));
      body.querySelector('.sw-rst').onclick = () => { swAcc = 0; swRun = false; swGo.textContent = 'Iniciar'; laps.innerHTML = ''; };
      function renderSched(items) {
        list.innerHTML = items.length ? '' : '<p class="muted">Sin avisos programados.</p>';
        items.forEach(s => list.append(h('div', { class: 'sch' },
          h('span', { class: 'sch-k' }, s.kind === 'timer' ? '⏱' : s.kind === 'alarm' ? '⏰' : '🔔'),
          h('span', { class: 'sch-l' }, s.label || (s.kind === 'timer' ? 'Temporizador' : s.kind === 'alarm' ? 'Alarma' : 'Recordatorio')),
          h('b', { class: 'sch-t', 'data-at': s.at, 'data-k': s.kind }, ''),
          h('button', { class: 'panel-btn', html: ICON.close, 'aria-label': 'Cancelar', onclick: () => app.notify.cancel(s.id) }))));
      }
      renderSched(app.notify.sched());
      const off1 = bus.on('sched', renderSched);
      const iv = setInterval(() => {
        const d = new Date(); big.textContent = fmtTime(d, true); date.textContent = fmtDate(d);
        if (swRun) swT.textContent = fmtSw(swNow());
        list.querySelectorAll('.sch-t').forEach(e => { const at = +e.dataset.at; e.textContent = e.dataset.k === 'timer' ? fmtDur(at - Date.now()) : fmtTime(new Date(at)); });
      }, 100);
      return { onClose() { clearInterval(iv); off1(); } };
    }
  });

  /* ---------- sistema ---------- */
  desk.register('sistema', {
    title: 'Sistema', icon: ICON.system, side: 'left', w: 320,
    build(body) {
      body.innerHTML = `<div class="gauges"></div><div class="kv"></div><canvas class="spark" width="280" height="46"></canvas>`;
      const g = body.querySelector('.gauges'), kv = body.querySelector('.kv'), cv = body.querySelector('.spark'), cx = cv.getContext('2d');
      const hist = [];
      const upd = async () => {
        const s = await app.sysInfo();
        hist.push(s.fps); if (hist.length > 60) hist.shift();
        g.innerHTML = gauge(s.battery != null ? s.battery : 0, s.charging ? 'Cargando' : 'Batería', s.battery != null ? s.battery + '%' : '—')
          + gauge(Math.min(100, s.fps / 60 * 100), 'FPS', s.fps)
          + gauge(s.memPct ?? 0, 'Memoria', s.memPct != null ? s.memPct + '%' : '—')
          + gauge(s.storagePct ?? 0, 'Almac.', s.storagePct != null ? s.storagePct + '%' : '—');
        kv.innerHTML = [
          ['Red', s.online ? `En línea${s.net ? ' · ' + s.net : ''}` : 'Sin conexión'], ['Núcleos', s.cores ?? '—'], ['RAM aprox.', s.ram ? s.ram + ' GB' : '—'],
          ['Pantalla', s.screen], ['Activo hace', s.uptime], ['Partículas', s.particles.toLocaleString('es-AR')], ['Paneles', s.panels.length], ['Cámara', s.cam ? 'encendida' : 'apagada']
        ].map(([k, v]) => `<div><small>${k}</small><b>${esc(v)}</b></div>`).join('');
        cx.clearRect(0, 0, cv.width, cv.height); cx.strokeStyle = '#5ef2ff'; cx.lineWidth = 1.5; cx.beginPath();
        hist.forEach((v, i) => { const x = i / 59 * cv.width, y = cv.height - Math.min(1, v / 70) * (cv.height - 4) - 2; i ? cx.lineTo(x, y) : cx.moveTo(x, y); }); cx.stroke();
      };
      upd(); const iv = setInterval(upd, 1000);
      return { onClose() { clearInterval(iv); } };
    }
  });

  /* ---------- clima ---------- */
  desk.register('clima', {
    title: 'Clima', icon: ICON.weather, side: 'right', w: 320,
    build(body) {
      body.innerHTML = '<p class="muted">Cargando el clima…</p>';
      async function load(force) {
        try {
          const w = await weather(null, force), [desc, emo] = wmo(w.code);
          body.innerHTML = `<div class="wx-now"><span class="wx-emo">${emo}</span><div><b class="wx-t">${Math.round(w.temp)}°</b><small>${esc(desc)}</small><small class="muted">${esc(w.place)} · ST ${Math.round(w.feels)}°</small></div></div>
            <div class="kv"><div><small>Humedad</small><b>${w.hum}%</b></div><div><small>Viento</small><b>${Math.round(w.wind)} km/h</b></div><div><small>Sale el sol</small><b>${w.sunrise.slice(11)}</b></div><div><small>Se pone</small><b>${w.sunset.slice(11)}</b></div></div>
            <div class="wx-hours scroll">${w.hours.map(x => `<div><small>${x.t.slice(11, 13)}h</small><span>${wmo(x.code)[1]}</span><b>${Math.round(x.temp)}°</b><small class="rain">${x.rain ?? 0}%</small></div>`).join('')}</div>
            <div class="wx-days">${w.days.map((d, i) => `<div><small>${i ? new Date(d.t + 'T12:00').toLocaleDateString('es-AR', { weekday: 'short' }) : 'Hoy'}</small><span>${wmo(d.code)[1]}</span><b>${Math.round(d.max)}°</b><small>${Math.round(d.min)}°</small></div>`).join('')}</div>
            <button class="chip wx-r">Actualizar</button>`;
          body.querySelector('.wx-r').onclick = () => load(true);
        } catch (e) { body.innerHTML = '<p class="muted">No pude traer el clima. Revisá la conexión o poné tu ciudad en Ajustes.</p>'; }
      }
      load();
      const iv = setInterval(load, 10 * 60000);
      return { onClose() { clearInterval(iv); } };
    }
  });

  /* ---------- noticias ---------- */
  desk.register('noticias', {
    title: 'Noticias', icon: ICON.news, side: 'right', w: 340,
    build(body) {
      body.innerHTML = `<div class="row"><input class="nw-q" placeholder="Tema (opcional)" aria-label="Tema"><button class="chip nw-go">Buscar</button></div><div class="nw-list scroll" data-scroll></div><div class="nw-read"></div>`;
      const listEl = body.querySelector('.nw-list'), q = body.querySelector('.nw-q'), read = body.querySelector('.nw-read');
      async function load(topic) {
        listEl.innerHTML = '<p class="muted">Cargando titulares…</p>';
        const items = await news(topic);
        if (!items.length) { listEl.innerHTML = '<p class="muted">No pude traer noticias.</p>'; return; }
        listEl.innerHTML = '';
        items.slice(0, 25).forEach((it, i) => listEl.append(h('button', { class: 'nw-item', onclick: () => pick(it) },
          h('span', { class: 'nw-n' }, String(i + 1).padStart(2, '0')), h('span', {}, h('b', {}, it.title), h('small', {}, `${it.source || ''}${it.date ? ' · ' + ago(new Date(it.date).getTime()) : ''}`)))));
      }
      function pick(it) {
        read.innerHTML = `<div class="nw-sel"><b>${esc(it.title)}</b><div class="row"><a class="chip" href="${esc(it.link)}" target="_blank" rel="noopener">Abrir</a><button class="chip nw-say">Leer</button><button class="chip nw-ai">Resumir con IA</button></div></div>`;
        read.querySelector('.nw-say').onclick = () => app.say(it.title);
        read.querySelector('.nw-ai').onclick = () => app.assistant.ask(`Resumime en dos oraciones esta noticia (buscá en la web si hace falta): "${it.title}" (${it.link})`);
      }
      body.querySelector('.nw-go').onclick = () => load(q.value.trim());
      q.addEventListener('keydown', e => { if (e.key === 'Enter') load(q.value.trim()); });
      load('');
      return { onOpen(o) { if (o && o.tema) { q.value = o.tema; load(o.tema); } } };
    }
  });

  /* ---------- notas ---------- */
  desk.register('notas', {
    title: 'Notas', icon: ICON.notes, side: 'left', w: 300,
    build(body) {
      body.innerHTML = `<div class="row"><input class="nt-in" placeholder="Escribí una nota…" aria-label="Nota nueva"><button class="chip nt-add" aria-label="Agregar">${ICON.plus}</button></div><div class="nt-list scroll" data-scroll></div>`;
      const inp = body.querySelector('.nt-in'), list = body.querySelector('.nt-list');
      const render = () => {
        const all = notes.all(); list.innerHTML = all.length ? '' : '<p class="muted">Sin notas.</p>';
        all.forEach(n => list.append(h('div', { class: 'nt' }, h('p', {}, n.text), h('small', {}, ago(n.ts)), h('button', { class: 'panel-btn', html: ICON.trash, 'aria-label': 'Borrar', onclick: () => { notes.remove(n.id); render(); } }))));
      };
      const add = () => { const v = inp.value.trim(); if (v) { notes.add(v); inp.value = ''; render(); } };
      body.querySelector('.nt-add').onclick = add;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
      render();
      const off = bus.on('notes', render);
      return { onClose: off };
    }
  });

  /* ---------- música (archivos propios + visualizador; el holograma late con el sonido) ---------- */
  desk.register('musica', {
    title: 'Música', icon: ICON.music, side: 'right', w: 320,
    build(body) {
      body.innerHTML = `<canvas class="viz" width="290" height="70"></canvas><div class="mu-now muted">Cargá canciones de tu dispositivo.</div>
        <div class="row mu-ctl"><button class="chip mu-prev" aria-label="Anterior">${ICON.prev}</button><button class="chip mu-play" aria-label="Reproducir">${ICON.play}</button><button class="chip mu-next" aria-label="Siguiente">${ICON.next}</button>
        <label class="chip mu-load">${ICON.folder}<span>Cargar</span><input type="file" accept="audio/*" multiple hidden></label></div>
        <input type="range" class="mu-seek" min="0" max="1000" value="0" aria-label="Posición"><div class="mu-list scroll" data-scroll></div>`;
      app.music.attach(body);
      return { onClose() { app.music.detach(); } };
    }
  });

  /* ---------- visión (memoria de la cámara) ---------- */
  desk.register('vision', {
    title: 'Memoria visual', icon: ICON.eye, side: 'right', w: 340,
    build(body) {
      body.innerHTML = `<div class="row"><button class="chip vs-look">${ICON.eye}<span>¿Qué ves?</span></button><button class="chip vs-snap">Guardar foto</button></div>
        <div class="row"><input class="vs-q" placeholder="Buscar objeto (ej.: mis llaves)" aria-label="Buscar objeto"><button class="chip vs-find">${ICON.search}</button></div>
        <label class="sw"><input type="checkbox" class="vs-mem" ${settings.visionMemory ? 'checked' : ''}><span>Guardar una foto cada ${settings.visionEvery} min con la cámara prendida</span></label>
        <div class="vs-grid scroll" data-scroll></div><button class="chip vs-clear">Borrar memoria</button>`;
      const grid = body.querySelector('.vs-grid');
      async function render() {
        const list = await memory.list(30);
        grid.innerHTML = list.length ? '' : '<p class="muted">Todavía no hay fotos. Prendé la cámara y se irán guardando solas (solo en este dispositivo).</p>';
        list.forEach(s => grid.append(h('figure', {}, h('img', { src: s.data, alt: '' }), h('figcaption', {}, fmtTime(new Date(s.ts)) + ' · ' + ago(s.ts)))));
      }
      body.querySelector('.vs-look').onclick = () => app.tools.camara({ accion: 'mirar' }).then(r => { if (r && r.blocks) app.assistant.ask('Describí en una o dos oraciones lo que ves en la cámara.', { image: r.image }); });
      body.querySelector('.vs-snap').onclick = async () => { const ok = await app.vision.capture('manual'); if (!ok) app.ui.message('Prendé la cámara primero.'); render(); };
      body.querySelector('.vs-find').onclick = () => { const v = body.querySelector('.vs-q').value.trim(); if (v) app.assistant.ask(`¿Dónde está ${v}? Buscalo en la memoria visual.`); };
      body.querySelector('.vs-mem').onchange = e => setSetting('visionMemory', e.target.checked);
      body.querySelector('.vs-clear').onclick = async () => { await memory.clear(); render(); };
      render();
      const off = bus.on('vision:new', render);
      return { onClose: off };
    }
  });

  /* ---------- chat / registro ---------- */
  desk.register('chat', {
    title: 'Asistente', icon: ICON.spark, side: 'right', w: 340,
    build(body) {
      body.innerHTML = `<div class="ch-list scroll" data-scroll></div><div class="ch-foot"><small class="ch-m muted"></small><button class="chip ch-new">Nueva conversación</button></div>`;
      const list = body.querySelector('.ch-list'), met = body.querySelector('.ch-m');
      let live = null;
      const render = log => {
        list.innerHTML = '';
        log.slice(-40).forEach(m => list.append(h('div', { class: 'ch ' + m.role }, h('p', {}, m.text))));
        live = null; list.scrollTop = list.scrollHeight;
      };
      render(app.assistant.log());
      const offs = [
        bus.on('chat:log', render),
        bus.on('ai:start', () => { live = h('div', { class: 'ch ai live' }, h('p', {}, '…')); list.append(live); list.scrollTop = list.scrollHeight; }),
        bus.on('ai:delta', d => { if (!live) return; const p = live.querySelector('p'); p.textContent = (p.textContent === '…' ? '' : p.textContent) + d; list.scrollTop = list.scrollHeight; }),
        bus.on('ai:tool', n => { if (live) live.append(h('small', { class: 'ch-tool' }, '⚙ ' + n.replace(/_/g, ' '))); }),
        bus.on('ai:metrics', m => { met.textContent = `primera palabra ${(m.ttft / 1000).toFixed(1)} s · total ${(m.total / 1000).toFixed(1)} s`; })
      ];
      body.querySelector('.ch-new').onclick = () => app.assistant.reset();
      return { onClose() { offs.forEach(f => f()); } };
    }
  });

  /* ---------- avisos ---------- */
  desk.register('avisos', {
    title: 'Avisos', icon: ICON.bell, side: 'right', w: 320,
    build(body) {
      body.innerHTML = `<div class="row"><button class="chip nf-perm">Permitir notificaciones</button><button class="chip nf-test">Probar</button><button class="chip nf-clear">Borrar</button></div><div class="nf-list scroll" data-scroll></div>`;
      const list = body.querySelector('.nf-list'), perm = body.querySelector('.nf-perm');
      const render = items => {
        list.innerHTML = items.length ? '' : '<p class="muted">No hay avisos.</p>';
        items.forEach(i => list.append(h('div', { class: 'nf lv-' + i.level }, h('b', {}, i.title), i.body ? h('p', {}, i.body) : null, h('small', {}, ago(i.ts)))));
      };
      const permState = () => { const p = 'Notification' in window ? Notification.permission : 'unsupported'; perm.textContent = p === 'granted' ? 'Notificaciones activas ✓' : p === 'denied' ? 'Bloqueadas en el navegador' : p === 'unsupported' ? 'No soportadas aquí' : 'Permitir notificaciones'; perm.disabled = p !== 'default'; };
      perm.onclick = async () => { await app.notify.requestPermission(); permState(); };
      body.querySelector('.nf-test').onclick = () => app.notify.notify({ title: 'Prueba', body: 'Así te llegan los avisos.', sys: true });
      body.querySelector('.nf-clear').onclick = () => app.notify.clear();
      permState(); render(app.notify.list()); app.notify.markRead();
      const off = bus.on('notifs', render);
      return { onClose: off };
    }
  });

  /* ---------- holograma ---------- */
  desk.register('holograma', {
    title: 'Holograma', icon: ICON.holo, side: 'left', w: 300,
    build(body) {
      body.innerHTML = `<div class="hm-modes">${MODES.map(m => `<button class="chip" data-m="${m}">${MODE_NAMES[m]}</button>`).join('')}</div>
        <b class="lbl">Cuadrado del medio</b><div class="row"><button class="chip sq-st"></button><button class="chip sq-rs">Reiniciar</button></div>
        <label class="lbl">Tamaño<input type="range" class="sq-size" min="10" max="90" value="54"></label>
        <label class="lbl">Zoom<input type="range" class="hm-zoom" min="45" max="300" value="100"></label>
        <p class="muted small">Con el dedo: arrastrá para girar, pellizcá para zoom, doble toque cambia de forma. Con la mano: pellizcá y mové; ✌️ cambia de forma.</p>`;
      const mark = () => body.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === app.holo.mode));
      const st = body.querySelector('.sq-st'), setSt = () => (st.textContent = 'Cuadrado: ' + app.holo.square.state);
      body.querySelectorAll('[data-m]').forEach(b => b.onclick = () => app.holo.setMode(b.dataset.m));
      st.onclick = () => app.holo.square.next();
      body.querySelector('.sq-rs').onclick = () => app.holo.square.reset();
      body.querySelector('.sq-size').oninput = e => app.holo.square.setSize(e.target.value / 100);
      body.querySelector('.hm-zoom').oninput = e => app.holo.setZoom(e.target.value / 100);
      mark(); setSt();
      const offs = [bus.on('holo:mode', mark), bus.on('holo:square', setSt)];
      return { onClose() { offs.forEach(f => f()); } };
    }
  });

  /* ---------- ajustes ---------- */
  desk.register('ajustes', {
    title: 'Ajustes', icon: ICON.gear, side: 'center', w: 360,
    build(body) {
      const S = settings;
      const opt = (v, l, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
      body.innerHTML = `<div class="set scroll" data-scroll>
        <h4>Vos y el asistente</h4>
        <label>Tu nombre<input data-s="userName" value="${esc(S.userName)}" placeholder="Cómo te llamo"></label>
        <label>Nombre del asistente (también es la palabra para llamarlo)<input data-s="aiName" value="${esc(S.aiName)}"></label>
        <h4>Inteligencia (Claude)</h4>
        <label>Conexión<select data-s="conn">${opt('proxy', 'Servidor de mi sitio (Netlify)', S.conn)}${opt('key', 'Mi clave en este dispositivo', S.conn)}</select></label>
        <label class="c-proxy">Token del sitio (el mismo PROXY_TOKEN que pusiste en Netlify)<input data-s="proxyToken" type="password" value="${esc(S.proxyToken)}" autocomplete="off"></label>
        <label class="c-key">Clave de Anthropic (queda guardada solo en este dispositivo)<input data-s="apiKey" type="password" value="${esc(S.apiKey)}" placeholder="sk-ant-…" autocomplete="off"></label>
        <label>Modelo<select data-s="model">${opt('claude-opus-5-5', 'Claude Opus 5.5 · el más capaz (recomendado)', S.model)}${opt('claude-sonnet-5-5', 'Claude Sonnet 5.5 · equilibrado', S.model)}${opt('claude-haiku-5-5', 'Claude Haiku 5.5 · el más rápido y barato', S.model)}</select></label>
        <label>Cuánto piensa antes de contestar<select data-s="effort">${opt('low', 'Poco (más rápido)', S.effort)}${opt('medium', 'Normal', S.effort)}${opt('high', 'Mucho (más lento)', S.effort)}</select></label>
        <label class="sw"><input type="checkbox" data-s="fast" ${S.fast ? 'checked' : ''}><span>Modo rápido de Opus 5.5 (hasta 2,5× más veloz, cuesta el doble)</span></label>
        <label class="sw"><input type="checkbox" data-s="webSearch" ${S.webSearch ? 'checked' : ''}><span>Puede buscar en internet</span></label>
        <h4>Voz</h4>
        <label class="sw"><input type="checkbox" data-s="speak" ${S.speak ? 'checked' : ''}><span>Contestar en voz alta</span></label>
        <label>Voz<select data-s="voice"><option value="">Automática</option>${app.voice.voices().map(v => opt(v.name, `${v.name} (${v.lang})`, S.voice)).join('')}</select></label>
        <label>Velocidad de la voz<input type="range" data-s="voiceRate" min="0.7" max="1.6" step="0.05" value="${S.voiceRate}"></label>
        <label>Idioma para escucharte<select data-s="lang">${['es-AR', 'es-ES', 'es-MX', 'es-CL', 'es-CO', 'es-US'].map(l => opt(l, l, S.lang)).join('')}</select></label>
        <label class="sw"><input type="checkbox" data-s="wake" ${S.wake ? 'checked' : ''}><span>Escuchar siempre y responder cuando digo “${esc(S.aiName)}”</span></label>
        <label class="sw"><input type="checkbox" data-s="clap" ${S.clap ? 'checked' : ''}><span>Despertar con doble aplauso</span></label>
        <h4>Avisos</h4>
        <label class="sw"><input type="checkbox" data-s="sysNotif" ${S.sysNotif ? 'checked' : ''}><span>Notificaciones del sistema</span></label>
        <label class="sw"><input type="checkbox" data-s="sound" ${S.sound ? 'checked' : ''}><span>Sonidos</span></label>
        <label class="sw"><input type="checkbox" data-s="rainAlert" ${S.rainAlert ? 'checked' : ''}><span>Avisarme si va a llover</span></label>
        <label class="sw"><input type="checkbox" data-s="batteryAlert" ${S.batteryAlert ? 'checked' : ''}><span>Avisarme con batería baja</span></label>
        <h4>Cámara</h4>
        <label class="sw"><input type="checkbox" data-s="deskCam" ${S.deskCam ? 'checked' : ''}><span>En el escritorio, mostrar la cámara de fondo</span></label>
        <label class="sw"><input type="checkbox" data-s="visor" ${S.visor ? 'checked' : ''}><span>Visor holográfico sobre la cara</span></label>
        <label>Foto para la memoria visual cada (min)<input type="number" min="1" max="60" data-s="visionEvery" value="${S.visionEvery}"></label>
        <label>Ciudad para el clima (vacío = ubicación del dispositivo)<input data-s="city" value="${esc(S.city)}" placeholder="Ej.: Rosario"></label>
        <div class="row"><button class="chip st-reset">Restablecer ajustes</button></div>
      </div>`;
      const conn = () => { body.querySelector('.c-proxy').style.display = S.conn === 'proxy' ? '' : 'none'; body.querySelector('.c-key').style.display = S.conn === 'key' ? '' : 'none'; };
      body.querySelectorAll('[data-s]').forEach(i => i.addEventListener('change', () => {
        const k = i.dataset.s, v = i.type === 'checkbox' ? i.checked : i.type === 'range' || i.type === 'number' ? +i.value : i.value.trim();
        setSetting(k, v);
        if (k === 'city') { setSetting('lat', null); setSetting('lon', null); }
        if (k === 'conn') conn();
        if (k === 'sysNotif' && v) app.notify.requestPermission();
      }));
      body.querySelector('.st-reset').onclick = () => { resetSettings(); desk.close('ajustes'); desk.open('ajustes'); };
      conn();
    }
  });
}

/* ---------- reproductor de música ---------- */
export function createMusic(holo) {
  const audio = new Audio(); audio.crossOrigin = 'anonymous';
  let tracks = [], idx = 0, an = null, data = null, ui = null, raf = 0;
  function ensureGraph() {
    if (an) return;
    const a = audioCtx(); if (!a) return;
    const src = a.createMediaElementSource(audio); an = a.createAnalyser(); an.fftSize = 256;
    src.connect(an); an.connect(a.destination); data = new Uint8Array(an.frequencyBinCount);
  }
  function load(i) {
    if (!tracks.length) return;
    idx = (i + tracks.length) % tracks.length;
    audio.src = tracks[idx].url; renderUI();
  }
  function play() { if (!tracks.length) return false; ensureGraph(); if (!audio.src) load(0); audio.play().catch(() => {}); return true; }
  function pause() { audio.pause(); }
  const next = () => { load(idx + 1); play(); }, prev = () => { load(idx - 1); play(); };
  audio.addEventListener('ended', next);
  audio.addEventListener('play', () => { renderUI(); tick(); });
  audio.addEventListener('pause', renderUI);
  function tick() { // el holograma late con los graves
    cancelAnimationFrame(raf);
    if (audio.paused || !an) return;
    an.getByteFrequencyData(data);
    let bass = 0; for (let i = 0; i < 8; i++) bass += data[i]; bass /= 8 * 255;
    holo.setLevel(Math.max(0, bass - .35) * 1.6);
    if (ui) {
      const c = ui.querySelector('.viz'), x = c.getContext('2d'), w = c.width, hh = c.height, n = 48;
      x.clearRect(0, 0, w, hh);
      for (let i = 0; i < n; i++) { const v = data[Math.floor(i * data.length / n / 1.4)] / 255, bh = v * hh; x.fillStyle = `hsl(${185 + i * 2.2},100%,${55 + v * 20}%)`; x.fillRect(i * w / n + 1, hh - bh, w / n - 2, bh); }
      const s = ui.querySelector('.mu-seek'); if (audio.duration) s.value = audio.currentTime / audio.duration * 1000;
    }
    raf = requestAnimationFrame(tick);
  }
  function renderUI() {
    if (!ui) return;
    ui.querySelector('.mu-play').innerHTML = audio.paused ? ICON.play : ICON.pause;
    ui.querySelector('.mu-now').textContent = tracks.length ? '♪ ' + tracks[idx].name : 'Cargá canciones de tu dispositivo.';
    const l = ui.querySelector('.mu-list'); l.innerHTML = '';
    tracks.forEach((t, i) => l.append(h('button', { class: 'st-item' + (i === idx ? ' on' : ''), onclick: () => { load(i); play(); } }, t.name)));
  }
  function attach(body) {
    ui = body;
    body.querySelector('.mu-play').onclick = () => (audio.paused ? play() : pause());
    body.querySelector('.mu-next').onclick = next; body.querySelector('.mu-prev').onclick = prev;
    body.querySelector('.mu-seek').oninput = e => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; };
    body.querySelector('input[type=file]').onchange = e => {
      const files = [...e.target.files]; if (!files.length) return;
      tracks.push(...files.map(f => ({ name: f.name.replace(/\.[^.]+$/, ''), url: URL.createObjectURL(f) })));
      if (!audio.src) load(0); renderUI(); play();
    };
    renderUI(); if (!audio.paused) tick();
  }
  function detach() { ui = null; }
  return { play, pause, next, prev, attach, detach, get playing() { return !audio.paused; }, get count() { return tracks.length; } };
}
