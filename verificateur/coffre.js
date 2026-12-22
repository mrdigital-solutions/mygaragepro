// MyGarage Pro – mot de passe oublié.
// Chaque appareil dépose ici une clé de secours. Elle n'ouvre rien toute seule : il faut aussi
// les données chiffrées, qui restent sur l'appareil (ou dans ses sauvegardes).
// Elle est remise contre un code à 6 chiffres envoyé à l'e-mail de l'abonnement.
import { ENTETES } from './verifier.js';
import { abonnementOk, empreinte, json, normEmail } from './sync.js';

const idValide = (id) => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
const CODES_PAR_JOUR = 10;

// 1. L'appareil dépose sa clé (abonnement actif exigé). Une clé déposée n'est jamais remplacée.
async function deposer(env, corps) {
  const email = normEmail(corps.email);
  if (!idValide(corps.id) || !/^[0-9a-f]{64}$/.test(String(corps.cle))) return json({ ok: false, erreur: 'invalide' }, 400);
  if (!(await abonnementOk(env, email, false)) && !(await abonnementOk(env, email, true))) return json({ ok: false, erreur: 'abonnement' }, 403);
  await env.DB.prepare('INSERT INTO secours (id, email, cle, cree) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
    .bind(corps.id, email, corps.cle, Date.now()).run();
  const r = await env.DB.prepare('SELECT email, cle FROM secours WHERE id = ?').bind(corps.id).first();
  return r && r.email === email && r.cle === corps.cle ? json({ ok: true }) : json({ ok: false, erreur: 'invalide' }, 409);
}

// 2. Envoi du code. Pas d'abonnement exigé : un ancien abonné doit pouvoir relire ses données.
async function demanderCode(env, corps) {
  const email = normEmail(corps.email);
  const s = idValide(corps.id) && await env.DB.prepare('SELECT code_cree, jour, codes_jour FROM secours WHERE id = ? AND email = ?').bind(corps.id, email).first();
  if (!s) return json({ ok: false, erreur: 'inconnu' }, 404);
  const maintenant = Date.now(), jour = Math.floor(maintenant / 86_400_000);
  if (maintenant - (s.code_cree || 0) < 60_000) return json({ ok: false, erreur: 'attendre' }, 429);
  const deja = s.jour === jour ? s.codes_jour : 0;
  if (deja >= CODES_PAR_JOUR) return json({ ok: false, erreur: 'tropdecodes' }, 429);

  const n = new Uint32Array(1); crypto.getRandomValues(n);
  const code = String(n[0] % 1_000_000).padStart(6, '0');
  // Écrit seulement si aucune autre demande n'est passée entre-temps
  const reserve = await env.DB.prepare('UPDATE secours SET code = ?, code_expire = ?, code_cree = ?, essais = 0, jour = ?, codes_jour = ? WHERE id = ? AND COALESCE(code_cree, 0) = ? RETURNING id')
    .bind(await empreinte(corps.id + ':' + code), maintenant + 10 * 60_000, maintenant, jour, deja + 1, corps.id, s.code_cree || 0).first();
  if (!reserve) return json({ ok: false, erreur: 'attendre' }, 429);

  const r = await fetch((env.MAIL_URL || '').trim(), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow',
    body: JSON.stringify({ secret: (env.MAIL_SECRET || '').trim(), type: 'code', motif: 'motdepasse', email, code }),
  });
  const t = await r.text();
  if (!r.ok || !/"ok"\s*:\s*true/.test(t)) { console.error('coffre code', r.status, t.slice(0, 200)); return json({ ok: false, erreur: 'envoi' }, 502); }
  return json({ ok: true });
}

// 3. Code juste → clé de secours. L'essai est compté avant la comparaison (5 au plus par code).
async function ouvrir(env, corps) {
  const email = normEmail(corps.email);
  if (!idValide(corps.id)) return json({ ok: false, erreur: 'expire' }, 400);
  const s = await env.DB.prepare('UPDATE secours SET essais = essais + 1 WHERE id = ? AND email = ? AND code IS NOT NULL AND code_expire > ? AND essais < 5 RETURNING code, cle')
    .bind(corps.id, email, Date.now()).first();
  if (!s) return json({ ok: false, erreur: 'expire' }, 400);
  if ((await empreinte(corps.id + ':' + String(corps.code || '').replace(/\D/g, ''))) !== s.code) return json({ ok: false, erreur: 'code' }, 400);
  await env.DB.prepare('UPDATE secours SET code = NULL WHERE id = ?').bind(corps.id).run(); // un code ne sert qu'une fois
  return json({ ok: true, cle: s.cle });
}

export async function routeCoffre(req, env, chemin) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: ENTETES });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  let corps = {};
  try { corps = (await req.json()) || {}; } catch { /* corps vide */ }
  try {
    if (chemin === '/coffre/depot') return await deposer(env, corps);
    if (chemin === '/coffre/code') return await demanderCode(env, corps);
    if (chemin === '/coffre/ouvrir') return await ouvrir(env, corps);
    return json({ ok: false }, 404);
  } catch (e) {
    console.error(chemin, e.message);
    return json({ ok: false, erreur: 'serveur' }, 500);
  }
}
