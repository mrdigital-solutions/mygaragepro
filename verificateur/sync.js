// MyGarage Pro – synchronisation des données entre les appareils d'un même abonné.
// Connexion : code à 6 chiffres envoyé à l'e-mail de l'abonnement, puis jeton par appareil.
// Données : une ligne par fiche dans D1 (UE), numérotée (seq) pour ne renvoyer que les nouveautés.
import { verifierAcces, ENTETES } from './verifier.js';

const CLES = ['clients', 'vehicules', 'depenses', 'societe', 'compteurs'];
const TAILLE_MAX = 1_800_000;      // octets par fiche (limite D1 : 2 Mo)
const PAR_PAGE = 300;
const REVERIF = 6 * 3600 * 1000;   // abonnement revérifié auprès de Stripe toutes les 6 h

export const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: ENTETES });
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const empreinte = async (t) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
export const normEmail = (e) => String(e || '').trim().toLowerCase();

export async function abonnementOk(env, email, forcer) {
  const now = Date.now();
  if (!forcer) {
    const r = await env.DB.prepare('SELECT ok, verifie FROM abonnes WHERE email = ?').bind(email).first();
    if (r && now - r.verifie < REVERIF) return !!r.ok;
  }
  const v = await verifierAcces(env, email);
  await env.DB.prepare('INSERT INTO abonnes (email, ok, verifie) VALUES (?, ?, ?) ON CONFLICT(email) DO UPDATE SET ok = excluded.ok, verifie = excluded.verifie')
    .bind(email, v.ok ? 1 : 0, now).run();
  return v.ok;
}

// 1. Demande de code
async function demanderCode(env, corps) {
  const email = normEmail(corps.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, erreur: 'email' }, 400);
  const prec = await env.DB.prepare('SELECT cree FROM codes WHERE email = ?').bind(email).first();
  if (prec && Date.now() - prec.cree < 60_000) return json({ ok: false, erreur: 'attendre' }, 429);
  if (!(await abonnementOk(env, email, true))) return json({ ok: false, erreur: 'abonnement' }, 403);

  const n = new Uint32Array(1); crypto.getRandomValues(n);
  const code = String(n[0] % 1_000_000).padStart(6, '0');
  await env.DB.prepare('INSERT INTO codes (email, empreinte, expire, essais, cree) VALUES (?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET empreinte = excluded.empreinte, expire = excluded.expire, essais = 0, cree = excluded.cree')
    .bind(email, await empreinte(email + ':' + code), Date.now() + 10 * 60_000, Date.now()).run();

  const r = await fetch((env.MAIL_URL || '').trim(), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow',
    body: JSON.stringify({ secret: (env.MAIL_SECRET || '').trim(), type: 'code', email, code }),
  });
  const t = await r.text();
  if (!r.ok || !/"ok"\s*:\s*true/.test(t)) { console.error('code', r.status, t.slice(0, 200)); return json({ ok: false, erreur: 'envoi' }, 502); }
  return json({ ok: true });
}

// 2. Code saisi → jeton pour cet appareil
async function connecter(env, corps) {
  const email = normEmail(corps.email);
  const code = String(corps.code || '').replace(/\D/g, '');
  const c = await env.DB.prepare('SELECT empreinte, expire, essais FROM codes WHERE email = ?').bind(email).first();
  if (!c || c.expire < Date.now() || c.essais >= 5) return json({ ok: false, erreur: 'expire' }, 400);
  if ((await empreinte(email + ':' + code)) !== c.empreinte) {
    await env.DB.prepare('UPDATE codes SET essais = essais + 1 WHERE email = ?').bind(email).run();
    return json({ ok: false, erreur: 'code', restants: 4 - c.essais }, 400);
  }
  const b = new Uint8Array(32); crypto.getRandomValues(b);
  const jeton = hex(b);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM codes WHERE email = ?').bind(email),
    env.DB.prepare('INSERT INTO appareils (empreinte, email, cree, vu) VALUES (?, ?, ?, ?)').bind(await empreinte(jeton), email, Date.now(), Date.now()),
  ]);
  return json({ ok: true, jeton, email });
}

// 3. Synchro : envoie les modifications de l'appareil, reçoit celles des autres
async function synchroniser(env, req, corps) {
  const jeton = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[0-9a-f]{64}$/.test(jeton)) return json({ ok: false, erreur: 'jeton' }, 401);
  const emp = await empreinte(jeton);
  const app = await env.DB.prepare('SELECT email FROM appareils WHERE empreinte = ?').bind(emp).first();
  if (!app) return json({ ok: false, erreur: 'jeton' }, 401);
  const compte = app.email;
  if (!(await abonnementOk(env, compte, false))) return json({ ok: false, erreur: 'abonnement' }, 403);

  if (corps.action === 'avoir') {
    const {id,motif,factureNo} = corps;
    if (typeof id!=='string' || typeof motif!=='string' || !motif.trim() || motif.length>200)
      return json({ok:false,erreur:'motif'},400);
    const f=await env.DB.prepare('SELECT * FROM factures WHERE compte=? AND vehicule=?').bind(compte,id).first();
    if (!f || factureNo!=='F'+f.annee+'-'+String(f.numero).padStart(4,'0'))
      return json({ok:false,erreur:'facture'},409);
    const jour=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
    const an=jour.slice(0,4);
    await env.DB.prepare(
      'INSERT INTO avoirs(compte,vehicule,annee,numero,jour,motif) '+
      'SELECT ?1,?2,?3,COALESCE(MAX(numero),0)+1,?4,?5 FROM avoirs WHERE compte=?1 AND annee=?3 '+
      'ON CONFLICT(compte,vehicule) DO NOTHING'
    ).bind(compte,id,an,jour,motif.trim()).run();
    const a=await env.DB.prepare('SELECT * FROM avoirs WHERE compte=? AND vehicule=?').bind(compte,id).first();
    const v=JSON.parse(f.contenu).vehicule;
    return json({ok:true,avoir:{numero:'A'+a.annee+'-'+String(a.numero).padStart(4,'0'),date:a.jour,
      motif:a.motif,factureNo,montant:Number(v.prixVendu || v.prixVente)}});
  }
  if (corps.action === 'facturer') {
    const { id, contenu } = corps;
    if (!id || typeof id !== 'string' || id.length > 80 || contenu?.vehicule?.id !== id ||
        !contenu.acheteur || !contenu.societe || !(Number(contenu.vehicule.prixVendu || contenu.vehicule.prixVente) > 0))
      return json({ ok: false, erreur: 'vente' }, 400);
    const texte = JSON.stringify(contenu);
    if (new TextEncoder().encode(texte).length > 1400000) return json({ ok:false, erreur:'trop_gros' },413);
    const jour = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Paris' }).format(new Date());
    const an = jour.slice(0,4);
    await env.DB.prepare(
      "INSERT INTO factures(compte,vehicule,annee,numero,jour,contenu) " +
      "SELECT ?1,?2,?3,MAX(COALESCE(MAX(numero),0),?4)+1,?5,?6 FROM factures WHERE compte=?1 AND annee=?3 " +
      "ON CONFLICT(compte,vehicule) DO NOTHING"
    ).bind(compte,id,an,Number.isSafeInteger(corps.minimum) && corps.minimum > 0 ? corps.minimum : 0,jour,texte).run();
    const f = await env.DB.prepare('SELECT * FROM factures WHERE compte=? AND vehicule=?').bind(compte,id).first();
    return json({ok:true, factureNo:'F'+f.annee+'-'+String(f.numero).padStart(4,'0'), factureDate:f.jour, archiveFacture:JSON.parse(f.contenu)});
  }

  const changements = Array.isArray(corps.changements) ? corps.changements : [];
  const envoyes = [];
  const req1 = [env.DB.prepare('UPDATE appareils SET vu = ? WHERE empreinte = ?').bind(Date.now(), emp)];
  for (const ch of changements.slice(0, 500)) {
    if (!CLES.includes(ch.cle) || typeof ch.id !== 'string' || !ch.id || ch.id.length > 80) continue;
    const data = ch.supprime ? null : JSON.stringify(ch.data ?? null);
    if (data && data.length > TAILLE_MAX) return json({ ok: false, erreur: 'trop_gros', cle: ch.cle, id: ch.id }, 413);
    envoyes.push(ch);
    req1.push(env.DB.prepare(
      `INSERT INTO fiches (compte, cle, id, data, supprime, seq)
       VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(seq), 0) + 1 FROM fiches WHERE compte = ?1))
       ON CONFLICT(compte, cle, id) DO UPDATE SET data = excluded.data, supprime = excluded.supprime, seq = excluded.seq
       WHERE fiches.seq <= ?6
         AND (fiches.cle != 'vehicules' OR json_extract(fiches.data, '$.archiveFacture') IS NULL OR
              (json_extract(fiches.data, '$.archiveFacture') IS json_extract(excluded.data, '$.archiveFacture')
               AND json_extract(fiches.data, '$.factureNo') IS json_extract(excluded.data, '$.factureNo')
               AND json_extract(fiches.data, '$.factureDate') IS json_extract(excluded.data, '$.factureDate')))
         AND (fiches.cle != 'vehicules' OR json_extract(fiches.data,'$.avoir') IS NULL OR
              json_extract(fiches.data,'$.avoir') IS json_extract(excluded.data,'$.avoir'))
         AND (fiches.data IS NOT excluded.data OR fiches.supprime != excluded.supprime)`,
    ).bind(compte, ch.cle, ch.id, data, ch.supprime ? 1 : 0, Number(ch.base ?? corps.depuis) || 0));
  }
  const bilan = await env.DB.batch(req1);
  for (const [i,ch] of envoyes.entries()) {
    const ligne = bilan[i+1];
    if ((ligne.meta?.changes ?? ligne.changes) !== 0) continue;
    const r = await env.DB.prepare('SELECT data, supprime, seq FROM fiches WHERE compte=? AND cle=? AND id=?')
      .bind(compte,ch.cle,ch.id).first();
    if (r && (r.data !== (ch.supprime ? null : JSON.stringify(ch.data)) || !!r.supprime !== !!ch.supprime)) {
      return json({ok:false, erreur:'conflit', distant:{cle:ch.cle,id:ch.id,seq:r.seq,supprime:!!r.supprime,data:JSON.parse(r.data)}},409);
    }
  }

  const depuis = Number(corps.depuis) || 0;
  const { results } = await env.DB.prepare('SELECT cle, id, data, supprime, seq FROM fiches WHERE compte = ? AND seq > ? ORDER BY seq LIMIT ?')
    .bind(compte, depuis, PAR_PAGE + 1).all();
  const encore = results.length > PAR_PAGE;
  const page = results.slice(0, PAR_PAGE);
  return json({
    ok: true, compte, encore,
    seq: page.length ? page[page.length - 1].seq : depuis,
    changements: page.map((r) => ({ cle: r.cle, id: r.id, seq:r.seq, supprime: !!r.supprime, data: r.supprime ? null : JSON.parse(r.data) })),
  });
}

// 4. Déconnexion de cet appareil
async function deconnecter(env, req) {
  const jeton = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (/^[0-9a-f]{64}$/.test(jeton)) await env.DB.prepare('DELETE FROM appareils WHERE empreinte = ?').bind(await empreinte(jeton)).run();
  return json({ ok: true });
}

export async function routeSync(req, env, chemin) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: ENTETES });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  let corps = {};
  try { corps = await req.json(); } catch { /* corps vide */ }
  try {
    if (chemin === '/sync/code') return await demanderCode(env, corps);
    if (chemin === '/sync/connexion') return await connecter(env, corps);
    if (chemin === '/sync') return await synchroniser(env, req, corps);
    if (chemin === '/sync/deconnexion') return await deconnecter(env, req);
    return json({ ok: false }, 404);
  } catch (e) {
    console.error(chemin, e.message);
    return json({ ok: false, erreur: 'serveur' }, 500);
  }
}
