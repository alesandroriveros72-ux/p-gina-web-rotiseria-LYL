// Pasarela hacia la API de Claude: la clave queda en Netlify (variable ANTHROPIC_API_KEY), nunca en la página.
// Solo responde a quien manda el token del HUD (variable PROXY_TOKEN), para que nadie más gaste tus créditos.
const err = (status, type, message) => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json' } });

function same(a, b) { // comparación en tiempo constante
  const x = new TextEncoder().encode(a || ''), y = new TextEncoder().encode(b || '');
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] || 0) ^ (y[i] || 0);
  return d === 0;
}

export default async (req) => {
  const key = Netlify.env.get('ANTHROPIC_API_KEY'), token = Netlify.env.get('PROXY_TOKEN');
  if (!key || !token) return err(500, 'api_error', 'Servidor sin configurar: faltan ANTHROPIC_API_KEY o PROXY_TOKEN en Netlify.');
  if (!same(req.headers.get('x-hud-token'), token)) return err(401, 'authentication_error', 'Token del HUD incorrecto.');
  const url = new URL(req.url), path = url.pathname.replace(/^\/api\/anthropic/, '');
  if (req.method !== 'POST' || !/^\/v1\/messages(\/count_tokens)?$/.test(path)) return err(404, 'not_found_error', 'Ruta no permitida.');
  const headers = { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': req.headers.get('anthropic-version') || '2023-06-01' };
  const beta = req.headers.get('anthropic-beta'); if (beta) headers['anthropic-beta'] = beta;
  const r = await fetch('https://api.anthropic.com' + path + url.search, { method: 'POST', headers, body: req.body });
  return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/json', 'cache-control': 'no-store' } });
};

export const config = { path: '/api/anthropic/*' };
