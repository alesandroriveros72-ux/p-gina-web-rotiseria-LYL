// Titulares de Google Noticias (en español) convertidos a JSON para el panel de noticias.
const dec = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
const tag = (x, t) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? dec(m[1]) : ''; };

export default async (req) => {
  const q = (new URL(req.url).searchParams.get('q') || '').slice(0, 120);
  const base = 'hl=es-419&gl=AR&ceid=AR:es-419';
  const url = q ? `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${base}` : `https://news.google.com/rss?${base}`;
  try {
    const xml = await (await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (SegundoCerebro)' } })).text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 30).map(([, x]) => {
      const source = tag(x, 'source'); let title = tag(x, 'title');
      if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
      return { title, link: tag(x, 'link'), source, date: tag(x, 'pubDate') };
    });
    return new Response(JSON.stringify({ items }), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' } });
  } catch (e) {
    return new Response(JSON.stringify({ items: [], error: String(e) }), { status: 502, headers: { 'content-type': 'application/json' } });
  }
};

export const config = { path: '/api/news' };
