// Serveur d'essai complet sur le PC : node verificateur/essai.mjs
// Le vrai code du serveur, mais avec une base en mémoire, un faux Stripe (toute adresse est abonnée,
// sauf celles qui commencent par « non ») et aucun e-mail envoyé : le code s'affiche ici.
// Rien ne sort du PC. Tout est oublié à l'arrêt.
import http from 'node:http';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { PRODUITS } from './bienvenue.js';
import worker from './worker.js';

const db = new DatabaseSync(':memory:');
const dossier = new URL('./schema/', import.meta.url);
for (const f of fs.readdirSync(dossier).sort()) db.exec(fs.readFileSync(new URL(f, dossier), 'utf8'));
const prep = (sql, args = []) => ({
  bind: (...a) => prep(sql, a),
  first: async () => db.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: db.prepare(sql).all(...args) }),
  run: async () => db.prepare(sql).run(...args),
});
const DB = { prepare: (sql) => prep(sql), batch: async (l) => { const r = []; for (const x of l) r.push(await x.run()); return r; } };

const rep = (d) => new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, opts) => {
  const u = new URL(String(url));
  if (u.hostname === 'api.stripe.com') {
    if (u.pathname.endsWith('/search')) return rep({ data: [] });
    if (u.pathname.endsWith('/customers')) return rep({ data: u.searchParams.get('email').startsWith('non') ? [] : [{ id: 'cus_essai' }] });
    return rep({ data: [{ status: 'active', items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, price: { product: PRODUITS[0], recurring: { interval: 'month' } } }] } }] });
  }
  if (u.hostname === 'mail.test') { const d = JSON.parse(opts.body); console.log(`CODE pour ${d.email} : ${d.code}${d.motif ? ' (' + d.motif + ')' : ''}`); return rep({ ok: true }); }
  throw new Error('Adresse bloquée pendant les essais : ' + u.hostname);
};

const env = { DB, STRIPE_CLE: 'essai', MAIL_URL: 'http://mail.test/', MAIL_SECRET: 'essai' };
http.createServer(async (req, res) => {
  const morceaux = [];
  for await (const m of req) morceaux.push(m);
  const corps = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(morceaux);
  const r = await worker.fetch(new Request('http://localhost:8831' + req.url, { method: req.method, headers: req.headers, body: corps }), env);
  console.log(req.method, req.url, r.status);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8831, '127.0.0.1', () => console.log('Serveur d’essai sur http://localhost:8831'));
