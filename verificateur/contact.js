// Formulaire de contact du site MR Digital Solutions → e-mail via le script Google (type 'contact').
// Rien n'est conservé, sauf l'empreinte de l'adresse IP et l'heure pendant 24 h (limite anti-abus).
const ORIGINES = ['https://mrdigitalsolutions.fr', 'https://www.mrdigitalsolutions.fr', 'https://mrdigital-solutions.github.io', 'https://mici.mrdigitalsolutions.fr', 'http://localhost:8851', 'http://localhost:8881', 'http://localhost:8885'];

function entetes(req) {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ORIGINES.includes(o) ? o : ORIGINES[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
    Vary: 'Origin',
  };
}

async function empreinte(t) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// « MICI Compagnon » : formulaire du site de l'appli (mici.mrdigitalsolutions.fr)
const PROJETS = ['Application mobile', 'Logiciel', 'Site internet', 'MICI Compagnon', 'Kapto', 'Autre'];
const nettoie = (v, max) => String(v || '').replace(/\r/g, '').trim().slice(0, max);

export async function routeContact(req, env) {
  const H = entetes(req);
  const rep = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
  if (req.method === 'OPTIONS') return new Response(null, { headers: H });
  if (req.method !== 'POST') return rep({ ok: false }, 405);

  let c;
  try { c = await req.json(); } catch { return rep({ ok: false, erreur: 'json' }, 400); }

  // Pièges à robots : champ caché rempli ou envoi trop rapide → on fait comme si tout allait bien
  if (c.site || (Number(c.duree) || 0) < 3000) return rep({ ok: true });

  const d = {
    nom: nettoie(c.nom, 100), email: nettoie(c.email, 160).toLowerCase(), tel: nettoie(c.tel, 30),
    projet: PROJETS.includes(c.projet) ? c.projet : 'Autre', message: nettoie(c.message, 4000),
  };
  if (d.nom.length < 2) return rep({ ok: false, erreur: 'nom' }, 400);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return rep({ ok: false, erreur: 'email' }, 400);
  if (d.message.length < 10) return rep({ ok: false, erreur: 'message' }, 400);

  // Limites : 3 messages par heure et par connexion, 40 par jour au total
  const maintenant = Date.now();
  const ip = await empreinte('contact:' + (req.headers.get('CF-Connecting-IP') || '?'));
  await env.DB.prepare('DELETE FROM contacts WHERE quand < ?').bind(maintenant - 864e5).run();
  const parIp = await env.DB.prepare('SELECT COUNT(*) n FROM contacts WHERE ip = ? AND quand > ?').bind(ip, maintenant - 36e5).first();
  const total = await env.DB.prepare('SELECT COUNT(*) n FROM contacts').first();
  if (parIp.n >= 3 || total.n >= 40) return rep({ ok: false, erreur: 'limite' }, 429);

  const r = await fetch((env.MAIL_URL || '').trim(), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow',
    body: JSON.stringify({ secret: (env.MAIL_SECRET || '').trim(), type: 'contact', ...d }),
  });
  const t = await r.text();
  if (!r.ok || !/"ok"\s*:\s*true/.test(t)) { console.error('contact', r.status, t.slice(0, 200)); return rep({ ok: false, erreur: 'envoi' }, 502); }
  await env.DB.prepare('INSERT INTO contacts (ip, quand) VALUES (?, ?)').bind(ip, maintenant).run();
  return rep({ ok: true });
}
