// El asistente: Claude como cerebro de la app. Contesta en streaming (y en voz, frase por frase)
// y controla la app con herramientas. Los comandos simples se resuelven al instante, sin llamar a la IA.
import { bus, settings, store, fmtTime, fmtDate } from './core.js';
import { MODES } from './particles.js';

const PANELS = ['reloj', 'sistema', 'clima', 'noticias', 'notas', 'musica', 'vision', 'chat', 'avisos', 'ajustes', 'holograma'];
const PANEL_ALIASES = {
  reloj: 'reloj', hora: 'reloj', temporizador: 'reloj', timer: 'reloj', alarma: 'reloj', cronometro: 'reloj',
  sistema: 'sistema', estado: 'sistema', bateria: 'sistema',
  clima: 'clima', tiempo: 'clima', pronostico: 'clima',
  noticias: 'noticias', diario: 'noticias',
  notas: 'notas', nota: 'notas',
  musica: 'musica', reproductor: 'musica', canciones: 'musica',
  vision: 'vision', camara: 'vision', memoria: 'vision', fotos: 'vision',
  chat: 'chat', conversacion: 'chat', registro: 'chat',
  avisos: 'avisos', notificaciones: 'avisos',
  ajustes: 'ajustes', configuracion: 'ajustes', opciones: 'ajustes',
  holograma: 'holograma', formas: 'holograma', cuadrado: 'holograma'
};
const MODE_ALIASES = { red: 'red', nodos: 'red', cerebro: 'cerebro', galaxia: 'galaxias', galaxias: 'galaxias', cuadrado: 'cuadrado', tierra: 'tierra', planeta: 'tierra', mundo: 'tierra', mapa: 'tierra', globo: 'tierra' };

/* ---------- herramientas que Claude puede usar ---------- */
const T = (name, description, properties, required = []) => ({ name, description, eager_input_streaming: true, input_schema: { type: 'object', properties, required } });
const TOOLS = [
  T('abrir_panel', 'Abre un apartado (panel flotante) o lo trae al frente si ya está abierto.', { panel: { type: 'string', enum: PANELS } }, ['panel']),
  T('cerrar_panel', 'Cierra un apartado, o todos con "todos".', { panel: { type: 'string', enum: [...PANELS, 'todos'] } }, ['panel']),
  T('holograma', 'Cambia el holograma central: forma, zoom y el cuadrado editable del medio.', {
    forma: { type: 'string', enum: MODES },
    cuadrado: { type: 'string', enum: ['editar', 'fijo', 'oculto', 'reiniciar'], description: 'Estado del cuadrado del medio.' },
    tamano_cuadrado: { type: 'number', description: 'Lado del cuadrado como fracción del lado menor de la pantalla, 0.1 a 0.9.' },
    zoom: { type: 'number', description: '0.5 (lejos) a 3 (cerca). 1 es normal.' }
  }),
  T('temporizador', 'Pone un temporizador que avisa con alarma y notificación.', { segundos: { type: 'integer' }, etiqueta: { type: 'string' } }, ['segundos']),
  T('recordatorio', 'Programa un recordatorio. Usá en_minutos o a_las (hora local HH:MM, hoy o mañana si ya pasó).', { texto: { type: 'string' }, en_minutos: { type: 'number' }, a_las: { type: 'string' } }, ['texto']),
  T('alarma', 'Pone una alarma a una hora local (HH:MM).', { a_las: { type: 'string' }, etiqueta: { type: 'string' } }, ['a_las']),
  T('cancelar_aviso', 'Cancela un temporizador, alarma o recordatorio por su etiqueta o id. Con "todos" cancela todo.', { etiqueta_o_id: { type: 'string' } }, ['etiqueta_o_id']),
  T('notificar', 'Muestra una notificación ahora (en la app y en el sistema).', { titulo: { type: 'string' }, mensaje: { type: 'string' } }, ['titulo']),
  T('notas', 'Maneja las notas del usuario.', { accion: { type: 'string', enum: ['agregar', 'listar', 'borrar'] }, texto: { type: 'string' }, id: { type: 'integer' } }, ['accion']),
  T('tierra', 'Vista del planeta: ir a un lugar (muestra hora local y clima), medir la distancia entre dos lugares, o salir.', {
    accion: { type: 'string', enum: ['ir', 'distancia', 'salir'] }, lugar: { type: 'string' }, desde: { type: 'string' }, hasta: { type: 'string' }
  }, ['accion']),
  T('clima', 'Clima actual y pronóstico de un lugar (por defecto, donde está el usuario).', { lugar: { type: 'string' } }),
  T('noticias', 'Titulares de noticias recientes, opcionalmente sobre un tema. También abre el panel.', { tema: { type: 'string' } }),
  T('estado_sistema', 'Estado del dispositivo y de la app: batería, red, memoria, FPS, paneles abiertos, temporizadores.', {}),
  T('camara', 'Enciende o apaga la cámara (control con las manos), o "mirar" para ver qué hay delante ahora (devuelve una foto).', { accion: { type: 'string', enum: ['encender', 'apagar', 'mirar'] } }, ['accion']),
  T('memoria_visual', 'Busca en las fotos que la cámara fue guardando (con hora) para responder dónde quedó un objeto o qué pasó antes. Devuelve las fotos más recientes.', {
    objeto: { type: 'string', description: 'Qué buscar, por ejemplo "batería LiPo".' }, cantidad: { type: 'integer', description: '1 a 8 fotos. Por defecto 6.' }
  }, ['objeto']),
  T('diseno_3d', 'Taller 3D: crea o modifica un diseño con piezas básicas, o lo exporta a archivo (STL, OBJ o GLB) para descargar. No imprime nada. Unidades en milímetros; Y es la altura; el suelo es y=0.', {
    accion: { type: 'string', enum: ['abrir', 'crear', 'agregar', 'limpiar', 'exportar', 'cerrar'] },
    nombre: { type: 'string' },
    objetos: {
      type: 'array', description: 'Piezas. crear reemplaza todo; agregar suma.', items: {
        type: 'object', properties: {
          tipo: { type: 'string', enum: ['cubo', 'esfera', 'cilindro', 'cono', 'toro', 'piramide', 'capsula', 'tubo'] },
          x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' },
          ancho: { type: 'number' }, alto: { type: 'number' }, profundo: { type: 'number' },
          rot_x: { type: 'number' }, rot_y: { type: 'number' }, rot_z: { type: 'number' },
          color: { type: 'string', description: 'Hex, por ejemplo #5ef2ff' }, nombre: { type: 'string' }
        }, required: ['tipo']
      }
    },
    formato: { type: 'string', enum: ['stl', 'obj', 'glb'] }
  }, ['accion']),
  T('modo', 'Modos de la app: escritorio (cámara de fondo con los apartados alrededor), dormir/despertar, respuestas en voz alta y escucha continua.', {
    escritorio: { type: 'boolean' }, dormir: { type: 'boolean' }, voz: { type: 'boolean' }, escucha_continua: { type: 'boolean' }
  }),
  T('musica', 'Controla el reproductor de música (el usuario carga sus archivos).', { accion: { type: 'string', enum: ['play', 'pausa', 'siguiente', 'anterior', 'abrir'] } }, ['accion'])
];

function systemPrompt() {
  const ai = settings.aiName || 'Cerebro', user = settings.userName ? `El usuario se llama ${settings.userName}.` : '';
  return `Sos ${ai}, el asistente de "Segundo Cerebro", una app de partículas 3D con apartados flotantes que corre en el navegador (celular o computadora). ${user}
Hablás en español rioplatense, con calidez y precisión. Tus respuestas se leen en voz alta: sé muy breve (una o dos oraciones cortas), sin markdown, sin listas ni emojis, salvo que te pidan detalle.
Controlás la app con herramientas. Cuando el pedido sea una acción (abrir o cerrar paneles, cambiar el holograma, temporizadores, recordatorios, notas, mapa, cámara, diseño 3D, música), hacela directamente sin pedir confirmación y después confirmá en pocas palabras. Si podés hacer varias acciones juntas, pedí todas las herramientas en el mismo turno.
Apartados (paneles): reloj, sistema, clima, noticias, notas, musica, vision (memoria visual de la cámara), chat, avisos, ajustes, holograma. Formas del holograma: red, cerebro, galaxias, cuadrado, tierra.
Memoria visual: si la cámara estuvo prendida, se guardaron fotos cada pocos minutos con su hora. Para preguntas como "¿dónde dejé…?" usá memoria_visual y respondé con la hora y el lugar donde lo viste por última vez; si no lo ves, decilo.
Taller 3D: componé objetos con piezas básicas en milímetros, Y hacia arriba, apoyados en el suelo (y = alto/2 para que la base toque y=0). Usá medidas realistas y colores. El diseño se exporta como archivo para descargar; nunca se manda a imprimir.
La fecha, la hora y el estado de la app llegan en cada mensaje dentro de <estado>. No los repitas salvo que te pregunten.`;
}

/* ---------- validación mínima de las entradas de herramientas ---------- */
function validate(schema, v, path = 'input') {
  if (schema.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return `${path} debe ser un objeto`;
    for (const r of schema.required || []) if (v[r] === undefined) return `falta ${path}.${r}`;
    for (const k in v) if (schema.properties && schema.properties[k]) { const e = validate(schema.properties[k], v[k], `${path}.${k}`); if (e) return e; }
    return null;
  }
  if (schema.type === 'array') { if (!Array.isArray(v)) return `${path} debe ser una lista`; for (let i = 0; i < v.length; i++) { const e = validate(schema.items, v[i], `${path}[${i}]`); if (e) return e; } return null; }
  if (schema.type === 'string' && typeof v !== 'string') return `${path} debe ser texto`;
  if ((schema.type === 'number' || schema.type === 'integer') && (typeof v !== 'number' || !isFinite(v))) return `${path} debe ser un número`;
  if (schema.type === 'boolean' && typeof v !== 'boolean') return `${path} debe ser verdadero o falso`;
  if (schema.enum && !schema.enum.includes(v)) return `${path} debe ser uno de: ${schema.enum.join(', ')}`;
  return null;
}

/* ---------- comandos instantáneos (sin IA) ---------- */
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¿?¡!.,;]/g, ' ').replace(/\s+/g, ' ').trim();
const NUM = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, 'media': .5 };
const toNum = s => (isNaN(+s) ? NUM[s] : +s);

export function createAssistant(app) {
  let history = [];
  let running = null;
  const log = store.get('chatlog', []);
  const pushLog = (role, text) => { log.push({ role, text, ts: Date.now() }); if (log.length > 80) log.splice(0, log.length - 80); store.set('chatlog', log); bus.emit('chat:log', log); };

  function stateBlock() {
    const d = new Date(), s = app.state();
    return `<estado>Fecha: ${fmtDate(d)}, ${fmtTime(d)} (${Intl.DateTimeFormat().resolvedOptions().timeZone}). Paneles abiertos: ${s.panels.join(', ') || 'ninguno'}. Holograma: ${s.mode}. Cámara: ${s.cam ? 'encendida' : 'apagada'}. Escritorio: ${s.desk ? 'sí' : 'no'}. Taller 3D: ${s.studio ? 'abierto' : 'cerrado'}. Avisos programados: ${s.sched}.</estado>`;
  }

  // ----- comandos rápidos -----
  function quick(text) {
    const t = norm(text);
    let m;
    const reply = r => ({ handled: true, reply: r });
    if (/^(silencio|callate|basta|stop|para)$/.test(t)) { app.voice.hush(); return reply(''); }
    if (/^(que hora es|hora|decime la hora)$/.test(t)) return reply(`Son las ${fmtTime()}.`);
    if (/^(cerra|cerrar|cierra) (todo|todos los paneles|los paneles)$/.test(t)) { app.desk.closeAll(); return reply('Listo, cerré todo.'); }
    if ((m = t.match(/^(?:abri|abrir|abre|mostra|mostrame|mostrar|ver)(?: el| la| los| las)?(?: panel(?: de(?:l)?)?)? (\w+)$/)) && PANEL_ALIASES[m[1]]) { app.desk.open(PANEL_ALIASES[m[1]]); return reply(''); }
    if ((m = t.match(/^(?:cerra|cerrar|cierra|saca|quita)(?: el| la| los| las)?(?: panel(?: de(?:l)?)?)? (\w+)$/)) && PANEL_ALIASES[m[1]]) { app.desk.close(PANEL_ALIASES[m[1]]); return reply(''); }
    if ((m = t.match(/^(?:modo|forma|cambia a|pasa a|mostrame el|mostrame la|mostrame las|ver el|ver la|ver las)\s?(?:el |la |las |los )?(\w+)$/)) && MODE_ALIASES[m[1]]) { app.holo.setMode(MODE_ALIASES[m[1]]); return reply(''); }
    if ((m = t.match(/^(?:pone|pon|poneme|activa|crea|inicia)?\s?(?:un |una )?(?:temporizador|timer|cuenta regresiva)(?: de)? (\d+|\w+) (segundos?|minutos?|horas?)(?: (?:para|de) (.+))?$/))) {
      const n = toNum(m[1]); if (n) { const k = m[2][0] === 's' ? 1 : m[2][0] === 'm' ? 60 : 3600; app.tools.temporizador({ segundos: Math.round(n * k), etiqueta: m[3] || '' }); return reply(`Temporizador de ${m[1]} ${m[2]} en marcha.`); }
    }
    if ((m = t.match(/^(?:llevame a|ir a|anda a|vamos a|mostrame (.+) en el mapa|donde queda)\s?(.*)$/))) { const place = (m[1] || m[2] || '').trim(); if (place) { app.earth.go(place); return reply(''); } }
    if ((m = t.match(/^(?:distancia|que distancia hay|cuanto hay) (?:entre|de|desde) (.+?) (?:y|a|hasta) (.+)$/))) { app.tools.tierra({ accion: 'distancia', desde: m[1], hasta: m[2] }).then(r => { if (r && r.km) app.say(`${Math.round(r.km).toLocaleString('es-AR')} kilómetros, unas ${r.flight} de vuelo.`); }); return reply(''); }
    if (/^(prende|encende|activa|abri) la camara$/.test(t)) { app.hands.start(); return reply(''); }
    if (/^(apaga|desactiva|cerra) la camara$/.test(t)) { app.hands.stop(); return reply(''); }
    if (/^(modo )?escritorio( holografico)?$/.test(t)) { app.setDesk(true); return reply(''); }
    if (/^(a dormir|dormi|modo reposo|descansa)$/.test(t)) { app.sleep(true); return reply('Hasta luego.'); }
    if (/^(desperta|despertate|arriba|hola)$/.test(t)) { app.sleep(false); return null; }
    if (/^(taller|taller 3d|diseno 3d|disenar|abri el taller)$/.test(t)) { app.studio.open(); return reply(''); }
    return null;
  }

  async function client() {
    const { default: Anthropic } = await import('../vendor/anthropic-sdk.mjs');
    if (settings.conn === 'key') {
      if (!settings.apiKey) throw Object.assign(new Error('nokey'), { code: 'nokey' });
      return { Anthropic, c: new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true, maxRetries: 1 }) };
    }
    return {
      Anthropic,
      c: new Anthropic({ apiKey: 'via-proxy', baseURL: location.origin + '/api/anthropic', dangerouslyAllowBrowser: true, maxRetries: 1, defaultHeaders: { 'x-hud-token': settings.proxyToken || '' } })
    };
  }

  async function runTool(block) {
    const def = TOOLS.find(t => t.name === block.name);
    if (!def) return { type: 'tool_result', tool_use_id: block.id, content: `Herramienta desconocida: ${block.name}`, is_error: true };
    const err = validate(def.input_schema, block.input);
    if (err) return { type: 'tool_result', tool_use_id: block.id, content: `Entrada inválida: ${err}`, is_error: true };
    try {
      bus.emit('ai:tool', block.name);
      const out = await app.tools[block.name](block.input);
      if (out && out.blocks) return { type: 'tool_result', tool_use_id: block.id, content: out.blocks };
      return { type: 'tool_result', tool_use_id: block.id, content: typeof out === 'string' ? out : JSON.stringify(out ?? 'ok') };
    } catch (e) {
      console.error(block.name, e);
      return { type: 'tool_result', tool_use_id: block.id, content: `Error: ${e.message || e}`, is_error: true };
    }
  }

  // ----- conversación con Claude -----
  async function ask(text, { image } = {}) {
    text = (text || '').trim();
    if (!text && !image) return;
    if (running) running.abort();
    app.voice.hush();
    pushLog('user', text);
    if (!image) { const q = quick(text); if (q) { if (q.reply) { pushLog('ai', q.reply); app.say(q.reply); bus.emit('ai:done', q.reply); } else bus.emit('ai:done', ''); return; } }

    const ctl = { aborted: false, stream: null, abort() { this.aborted = true; try { this.stream && this.stream.abort(); } catch (_) {} } };
    running = ctl;
    const mark = history.length;
    const content = [{ type: 'text', text: stateBlock() }];
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: image.split(',')[1] } });
    content.push({ type: 'text', text });
    history.push({ role: 'user', content });
    bus.emit('ai:start', text);

    const t0 = performance.now(); let ttft = 0, spoken = '', buf = '', full = '';
    const flush = (final) => { // habla de a frases completas mientras llegan
      const re = /[^.!?…\n]+[.!?…]+["”)]?\s|[^\n]+\n/g;
      let m, last = 0;
      while ((m = re.exec(buf))) { app.say(m[0]); last = re.lastIndex; }
      buf = buf.slice(last);
      if (final && buf.trim()) { app.say(buf); buf = ''; }
    };

    try {
      const { Anthropic, c } = await client();
      for (let turn = 0; turn < 8; turn++) {
        const model = settings.model || 'claude-opus-5-5';
        const params = {
          model, max_tokens: 4096, system: systemPrompt(),
          tools: settings.webSearch ? [...TOOLS, { type: 'web_search_20260318', name: 'web_search', max_uses: 3 }] : TOOLS,
          messages: history,
          output_config: { effort: settings.effort || 'low' },
          cache_control: { type: 'ephemeral' }
        };
        if (settings.fast && model === 'claude-opus-5-5') params.speed = 'fast';
        let stream;
        if (/opus|sonnet/.test(model)) stream = c.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
        else stream = c.messages.stream(params);
        ctl.stream = stream;
        stream.on('text', d => {
          if (!ttft) { ttft = performance.now() - t0; }
          full += d; buf += d; bus.emit('ai:delta', d); flush(false);
        });
        let msg;
        try { msg = await stream.finalMessage(); }
        catch (e) {
          if (ctl.aborted) throw e;
          if (e instanceof Anthropic.APIError) throw e;
          if (turn < 2) { full = ''; continue; } // respuesta cortada: reintentar el turno
          throw e;
        }
        if (ctl.aborted) return;
        flush(true);
        if (msg.stop_reason === 'refusal') { history.length = mark; const r = 'Prefiero no responder eso.'; full = r; app.say(r); break; }
        history.push({ role: 'assistant', content: msg.content });
        if (msg.stop_reason === 'pause_turn') continue;
        const uses = msg.content.filter(b => b.type === 'tool_use');
        if (!uses.length) break;
        if (msg.stop_reason === 'max_tokens') { history.pop(); history.push({ role: 'assistant', content: msg.content.filter(b => b.type !== 'tool_use').concat([{ type: 'text', text: '(respuesta cortada)' }]) }); break; }
        const results = [];
        for (const u of uses) results.push(await runTool(u));
        if (ctl.aborted) return;
        history.push({ role: 'user', content: results });
        full += full && !/\s$/.test(full) ? ' ' : '';
      }
      const total = performance.now() - t0;
      pushLog('ai', full.trim() || '✓');
      bus.emit('ai:done', full.trim());
      bus.emit('ai:metrics', { ttft: Math.round(ttft), total: Math.round(total), model: settings.model });
      trim();
    } catch (e) {
      history.length = mark; // la conversación vuelve a como estaba
      if (ctl.aborted) return;
      const msg = explain(e);
      pushLog('ai', msg);
      bus.emit('ai:error', msg);
      app.say(msg.replace(/<[^>]+>/g, ''));
    } finally { if (running === ctl) running = null; }
  }

  function explain(e) {
    console.error(e);
    if (e && e.code === 'nokey') return 'Falta tu clave de Anthropic. Ponela en Ajustes, o usá el servidor de Netlify.';
    const st = e && e.status;
    if (st === 401) return settings.conn === 'proxy' ? 'El servidor rechazó el token. Revisá el token en Ajustes.' : 'La clave de Anthropic no es válida. Revisala en Ajustes.';
    if (st === 404 || st === 405) return 'No encuentro el servidor del asistente. Si subiste la página con Netlify Drop, poné tu clave en Ajustes; o subila con Git para usar la función.';
    if (st === 429) return 'Hay demasiados pedidos seguidos. Esperá unos segundos.';
    if (st === 529 || st === 503) return 'El servicio está saturado. Probá de nuevo en un momento.';
    if (st === 400) return 'El pedido fue rechazado: ' + ((e.error && e.error.error && e.error.error.message) || e.message || '').slice(0, 160);
    if (st === 500 && /PROXY_TOKEN|ANTHROPIC_API_KEY/.test(e.message || '')) return 'El servidor no está configurado: faltan variables en Netlify.';
    if (!navigator.onLine) return 'Estoy sin conexión a internet.';
    return 'No pude conectar con el asistente. Revisá la conexión o los Ajustes.';
  }

  // mantener la conversación corta: cortar siempre en un mensaje del usuario con texto (no en resultados de herramientas)
  function trim() {
    if (history.length <= 30) return;
    let cut = history.length - 24;
    while (cut < history.length && !(history[cut].role === 'user' && history[cut].content.some(b => b.type === 'text'))) cut++;
    if (cut < history.length) history = history.slice(cut);
  }
  function reset() { if (running) running.abort(); history = []; log.length = 0; store.set('chatlog', log); bus.emit('chat:log', log); }

  return { ask, reset, log: () => log, get busy() { return !!running; }, PANELS };
}
