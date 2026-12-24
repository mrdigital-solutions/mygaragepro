// MyGarage Pro – synchronisation des données entre les appareils d'un même abonné.
// Connexion : code à 6 chiffres envoyé à l'e-mail de l'abonnement, puis jeton par appareil.
// Données : une ligne par fiche dans D1 (UE), numérotée (seq) pour ne renvoyer que les nouveautés.
import { envoyerCode } from './courrier.js';
import { verifierAcces, ENTETES } from './verifier.js';
import { accepterInvitation, gererEmployes, synchroniserEmploye } from './employes.js';

const CLES = ['clients', 'vehicules', 'depenses', 'societe', 'compteurs'];
export const TAILLE_MAX = 1_800_000;    // octets par fiche (limite D1 : 2 Mo)
export const PAR_PAGE = 300;
const CODES_PAR_JOUR = 10;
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

// 1. Demande de code (10 par jour et par adresse, un par minute). Le contrôle et l'écriture
// tiennent dans une seule instruction : des demandes simultanées ne peuvent pas le contourner.
export async function demanderCode(env, corps, motif) {
  const email = normEmail(corps.email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, erreur: 'email' }, 400);
  const maintenant = Date.now(), jour = Math.floor(maintenant / 86_400_000);
  const prec = await env.DB.prepare('SELECT cree, jour, codes_jour FROM codes WHERE email = ?').bind(email).first();
  if (prec && maintenant - prec.cree < 60_000) return json({ ok: false, erreur: 'attendre' }, 429);
  if (prec && prec.jour === jour && prec.codes_jour >= CODES_PAR_JOUR) return json({ ok: false, erreur: 'tropdecodes' }, 429);
  if (!(await abonnementOk(env, email, true))) return json({ ok: false, erreur: 'abonnement' }, 403);

  const n = new Uint32Array(1); crypto.getRandomValues(n);
  const code = String(n[0] % 1_000_000).padStart(6, '0');
  const reserve = await env.DB.prepare(
    `INSERT INTO codes (email, empreinte, expire, essais, cree, jour, codes_jour) VALUES (?1, ?2, ?3, 0, ?4, ?5, 1)
     ON CONFLICT(email) DO UPDATE SET empreinte = excluded.empreinte, expire = excluded.expire, essais = 0, cree = excluded.cree,
       codes_jour = CASE WHEN codes.jour = excluded.jour THEN codes.codes_jour + 1 ELSE 1 END, jour = excluded.jour
     WHERE codes.cree <= ?4 - 60000 AND (codes.jour IS NOT excluded.jour OR codes.codes_jour < ${CODES_PAR_JOUR})
     RETURNING email`,
  ).bind(email, await empreinte(email + ':' + code), maintenant + 10 * 60_000, maintenant, jour).first();
  if (!reserve) return json({ ok: false, erreur: 'attendre' }, 429);

  try { await envoyerCode(env, { email, code, motif: motif || '' }); }
  catch (e) { console.error('code', e.message); return json({ ok: false, erreur: 'envoi' }, 502); }
  return json({ ok: true });
}

// Code juste ? L'essai est compté avant la comparaison (5 au plus par code), et un code ne sert qu'une fois.
// La ligne est gardée pour le compte des codes de la journée. Rend null si c'est bon, sinon la réponse d'erreur.
export async function refusCode(env, email, saisi) {
  const code = String(saisi || '').replace(/\D/g, '');
  const c = await env.DB.prepare("UPDATE codes SET essais = essais + 1 WHERE email = ? AND empreinte != '' AND expire > ? AND essais < 5 RETURNING empreinte, essais")
    .bind(email, Date.now()).first();
  if (!c) return json({ ok: false, erreur: 'expire' }, 400);
  if ((await empreinte(email + ':' + code)) !== c.empreinte) return json({ ok: false, erreur: 'code', restants: 5 - c.essais }, 400);
  const pris = await env.DB.prepare("UPDATE codes SET empreinte = '', expire = 0, cree = 0 WHERE email = ? AND empreinte = ? RETURNING email").bind(email, c.empreinte).first();
  return pris ? null : json({ ok: false, erreur: 'expire' }, 400);
}
export function nouveauJeton() { const b = new Uint8Array(32); crypto.getRandomValues(b); return hex(b); }
export const nomAppareil = (x) => (typeof x === 'string' ? x.replace(/[^\p{L}\p{N} ·.()-]/gu, '').slice(0, 60) : '');

// 2. Code saisi → jeton pour cet appareil
async function connecter(env, corps) {
  const email = normEmail(corps.email);
  const refus = await refusCode(env, email, corps.code);
  if (refus) return refus;
  const jeton = nouveauJeton();
  await env.DB.prepare('INSERT INTO appareils (empreinte, email, cree, vu, nom) VALUES (?, ?, ?, ?, ?)')
    .bind(await empreinte(jeton), email, Date.now(), Date.now(), nomAppareil(corps.nom)).run();
  return json({ ok: true, jeton, email });
}

// À qui est ce jeton ? { empreinte, compte } pour un appareil du propriétaire ; avec { employe, nom, droits } pour
// le téléphone d'un employé. Ses droits sont relus à chaque demande : un retrait compte tout de suite. null = inconnu ou retiré.
async function quiAppelle(env, req) {
  const jeton = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[0-9a-f]{64}$/.test(jeton)) return null;
  const emp = await empreinte(jeton);
  const a = await env.DB.prepare('SELECT a.email, a.employe, e.nom, e.droits FROM appareils a LEFT JOIN employes e ON e.compte = a.email AND e.id = a.employe WHERE a.empreinte = ?').bind(emp).first();
  if (!a || (a.employe && !a.droits)) return null;
  return a.employe ? { empreinte: emp, compte: a.email, employe: a.employe, nom: a.nom, droits: JSON.parse(a.droits) } : { empreinte: emp, compte: a.email };
}

// Appareils connectés au compte : liste, et déconnexion à distance (téléphone perdu, vendu…)
async function appareils(env, moi, corps) {
  if (corps.retirer !== undefined) {
    if (!/^[0-9a-f]{64}$/.test(String(corps.retirer))) return json({ ok: false, erreur: 'invalide' }, 400);
    await env.DB.prepare('DELETE FROM appareils WHERE empreinte = ? AND email = ?').bind(corps.retirer, moi.compte).run();
  }
  const { results } = await env.DB.prepare('SELECT a.empreinte, a.nom, a.cree, a.vu, e.nom AS employe FROM appareils a LEFT JOIN employes e ON e.compte = a.email AND e.id = a.employe WHERE a.email = ? ORDER BY a.vu DESC LIMIT 50').bind(moi.compte).all();
  return json({ ok: true, appareils: results.map((a) => ({ id: a.empreinte, nom: a.nom || '', cree: a.cree, vu: a.vu, ici: a.empreinte === moi.empreinte, ...(a.employe ? { employe: a.employe } : {}) })) });
}

// Enregistre une fiche, sauf si elle a changé depuis « base ». Une facture ou un avoir déjà enregistré ne peut pas disparaître.
export function ecrireFiche(env, compte, cle, id, data, supprime, base) {
  return env.DB.prepare(
    `INSERT INTO fiches (compte, cle, id, data, supprime, seq)
     VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MAX(seq), 0) + 1 FROM fiches WHERE compte = ?1))
     ON CONFLICT(compte, cle, id) DO UPDATE SET data = excluded.data, supprime = excluded.supprime, seq = excluded.seq
     WHERE fiches.seq <= ?6
       AND (fiches.cle != 'vehicules' OR (
            (json_extract(fiches.data, '$.archiveFacture') IS NULL OR
             (json_extract(fiches.data, '$.archiveFacture') IS json_extract(excluded.data, '$.archiveFacture')
              AND json_extract(fiches.data, '$.factureNo') IS json_extract(excluded.data, '$.factureNo')
              AND json_extract(fiches.data, '$.factureDate') IS json_extract(excluded.data, '$.factureDate')))
            AND (json_extract(fiches.data,'$.avoir') IS NULL OR json_extract(fiches.data,'$.avoir') IS json_extract(excluded.data,'$.avoir'))
            AND json_extract(fiches.data,'$.facturesPassees') IS json_extract(excluded.data,'$.facturesPassees'))
         -- Remise en vente après un avoir : la facture et son avoir passent, inchangés, dans les ventes passées
         OR (json_extract(fiches.data,'$.avoir') IS NOT NULL
            AND json_extract(excluded.data,'$.facturesPassees[#-1].factureNo') IS json_extract(fiches.data,'$.factureNo')
            AND json_extract(excluded.data,'$.facturesPassees[#-1].factureDate') IS json_extract(fiches.data,'$.factureDate')
            AND json_extract(excluded.data,'$.facturesPassees[#-1].archiveFacture') IS json_extract(fiches.data,'$.archiveFacture')
            AND json_extract(excluded.data,'$.facturesPassees[#-1].avoir') IS json_extract(fiches.data,'$.avoir')
            AND json_remove(json_extract(excluded.data,'$.facturesPassees'),'$[#-1]') IS COALESCE(json_extract(fiches.data,'$.facturesPassees'),'[]')))
       AND (fiches.data IS NOT excluded.data OR fiches.supprime != excluded.supprime)`,
  ).bind(compte, cle, id, data, supprime ? 1 : 0, base);
}

// Livre de police : un seul numéro par véhicule, une seule suite par année d'achat, quel que soit l'appareil.
// Les numéros déjà donnés sur un appareil sont repris s'ils sont libres.
async function police(env, compte, corps) {
  const lignes = (Array.isArray(corps.lignes) ? corps.lignes : []).slice(0, 20)
    .filter((l) => l && typeof l.id === 'string' && l.id && l.id.length <= 80 && /^\d{4}$/.test(l.annee));
  if (!lignes.length) return json({ ok: true, lignes: [] });
  const entier = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);
  const req1 = lignes.filter((l) => entier(l.numero)).map((l) =>
    env.DB.prepare('INSERT INTO police (compte, vehicule, annee, numero) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(compte, l.id, l.annee, l.numero));
  for (const l of lignes) req1.push(env.DB.prepare(
    `INSERT INTO police (compte, vehicule, annee, numero)
     SELECT ?1, ?2, ?3, MAX(COALESCE(MAX(numero), 0), ?4) + 1 FROM police WHERE compte = ?1 AND annee = ?3
     ON CONFLICT(compte, vehicule) DO NOTHING`).bind(compte, l.id, l.annee, entier(l.minimum)));
  await env.DB.batch(req1);
  const { results } = await env.DB.prepare(`SELECT vehicule, annee, numero FROM police WHERE compte = ? AND vehicule IN (${lignes.map(() => '?').join(',')})`)
    .bind(compte, ...lignes.map((l) => l.id)).all();
  return json({ ok: true, lignes: results.map((r) => ({ id: r.vehicule, annee: r.annee, numero: r.numero })) });
}

// 3. Synchro : envoie les modifications de l'appareil, reçoit celles des autres
async function synchroniser(env, moi, corps) {
  const { compte, empreinte: emp } = moi;
  if (!(await abonnementOk(env, compte, false))) return json({ ok: false, erreur: 'abonnement' }, 403);
  if (moi.employe) return synchroniserEmploye(env, moi, corps);

  if (corps.action === 'police') return police(env, compte, corps);
  // Un véhicule repris après un avoir peut être revendu : chaque vente a sa propre clé (id, id#2, id#3…)
  const vente = Number.isSafeInteger(corps.vente) && corps.vente > 1 && corps.vente < 100 ? corps.vente : 1;
  const cleVente = (id, n) => (n > 1 ? id + '#' + n : id);
  if (corps.action === 'avoir') {
    const {id,motif,factureNo} = corps;
    if (typeof id!=='string' || typeof motif!=='string' || !motif.trim() || motif.length>200)
      return json({ok:false,erreur:'motif'},400);
    const f=await env.DB.prepare('SELECT * FROM factures WHERE compte=? AND vehicule=?').bind(compte,cleVente(id,vente)).first();
    if (!f || factureNo!=='F'+f.annee+'-'+String(f.numero).padStart(4,'0'))
      return json({ok:false,erreur:'facture'},409);
    const jour=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(new Date());
    const an=jour.slice(0,4);
    await env.DB.prepare(
      'INSERT INTO avoirs(compte,vehicule,annee,numero,jour,motif) '+
      'SELECT ?1,?2,?3,COALESCE(MAX(numero),0)+1,?4,?5 FROM avoirs WHERE compte=?1 AND annee=?3 '+
      'ON CONFLICT(compte,vehicule) DO NOTHING'
    ).bind(compte,cleVente(id,vente),an,jour,motif.trim()).run();
    const a=await env.DB.prepare('SELECT * FROM avoirs WHERE compte=? AND vehicule=?').bind(compte,cleVente(id,vente)).first();
    const v=JSON.parse(f.contenu).vehicule;
    return json({ok:true,avoir:{numero:'A'+a.annee+'-'+String(a.numero).padStart(4,'0'),date:a.jour,
      motif:a.motif,factureNo,montant:Number(v.prixVendu || v.prixVente)}});
  }
  if (corps.action === 'facturer') {
    const { id, contenu } = corps;
    if (!id || typeof id !== 'string' || id.length > 80 || contenu?.vehicule?.id !== id ||
        !contenu.acheteur || !contenu.societe || !(Number(contenu.vehicule.prixVendu || contenu.vehicule.prixVente) > 0))
      return json({ ok: false, erreur: 'vente' }, 400);
    if (vente > 1 && !(await env.DB.prepare('SELECT 1 AS x FROM avoirs WHERE compte=? AND vehicule=?').bind(compte,cleVente(id,vente-1)).first()))
      return json({ ok:false, erreur:'avoir' },409);
    const texte = JSON.stringify(contenu);
    if (new TextEncoder().encode(texte).length > 1400000) return json({ ok:false, erreur:'trop_gros' },413);
    const jour = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Paris' }).format(new Date());
    const an = jour.slice(0,4);
    await env.DB.prepare(
      "INSERT INTO factures(compte,vehicule,annee,numero,jour,contenu) " +
      "SELECT ?1,?2,?3,MAX(COALESCE(MAX(numero),0),?4)+1,?5,?6 FROM factures WHERE compte=?1 AND annee=?3 " +
      "ON CONFLICT(compte,vehicule) DO NOTHING"
    ).bind(compte,cleVente(id,vente),an,Number.isSafeInteger(corps.minimum) && corps.minimum > 0 ? corps.minimum : 0,jour,texte).run();
    const f = await env.DB.prepare('SELECT * FROM factures WHERE compte=? AND vehicule=?').bind(compte,cleVente(id,vente)).first();
    return json({ok:true, factureNo:'F'+f.annee+'-'+String(f.numero).padStart(4,'0'), factureDate:f.jour, archiveFacture:JSON.parse(f.contenu)});
  }

  const changements = Array.isArray(corps.changements) ? corps.changements : [];
  const envoyes = [], refuses = [];
  const req1 = [env.DB.prepare('UPDATE appareils SET vu = ? WHERE empreinte = ?').bind(Date.now(), emp)];
  for (const ch of changements.slice(0, 500)) {
    if (!CLES.includes(ch.cle) || typeof ch.id !== 'string' || !ch.id || ch.id.length > 80) continue;
    const data = ch.supprime ? null : JSON.stringify(ch.data ?? null);
    if (data && data.length > TAILLE_MAX && corps.conflits) { refuses.push({ cle: ch.cle, id: ch.id }); continue; }
    if (data && data.length > TAILLE_MAX) return json({ ok: false, erreur: 'trop_gros', cle: ch.cle, id: ch.id }, 413);
    envoyes.push(ch);
    req1.push(ecrireFiche(env, compte, ch.cle, ch.id, data, ch.supprime, Number(ch.base ?? corps.depuis) || 0));
  }
  const bilan = await env.DB.batch(req1), conflits = [];
  for (const [i,ch] of envoyes.entries()) {
    const ligne = bilan[i+1];
    if ((ligne.meta?.changes ?? ligne.changes) !== 0) continue;
    const r = await env.DB.prepare('SELECT data, supprime, seq FROM fiches WHERE compte=? AND cle=? AND id=?')
      .bind(compte,ch.cle,ch.id).first();
    if (r && (r.data !== (ch.supprime ? null : JSON.stringify(ch.data)) || !!r.supprime !== !!ch.supprime)) {
      const distant = {cle:ch.cle,id:ch.id,seq:r.seq,supprime:!!r.supprime,data:JSON.parse(r.data)};
      if (!corps.conflits) return json({ok:false, erreur:'conflit', distant},409); // ancienne version de l'appli
      conflits.push(distant); // le reste continue de passer
    }
  }

  const depuis = Number(corps.depuis) || 0;
  const { results } = await env.DB.prepare('SELECT cle, id, data, supprime, seq FROM fiches WHERE compte = ? AND seq > ? ORDER BY seq LIMIT ?')
    .bind(compte, depuis, PAR_PAGE + 1).all();
  const encore = results.length > PAR_PAGE;
  const page = results.slice(0, PAR_PAGE);
  return json({
    ok: true, compte, encore, conflits, refuses,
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
    if (chemin === '/sync/invitation') return await accepterInvitation(env, corps);
    if (chemin === '/sync/deconnexion') return await deconnecter(env, req);
    const reservees = { '/sync/appareils': appareils, '/sync/employes': gererEmployes }; // au propriétaire
    if (chemin !== '/sync' && !Object.hasOwn(reservees, chemin)) return json({ ok: false }, 404);
    const moi = await quiAppelle(env, req);
    if (!moi) return json({ ok: false, erreur: 'jeton' }, 401);
    if (chemin === '/sync') return await synchroniser(env, moi, corps);
    if (moi.employe) return json({ ok: false, erreur: 'interdit' }, 403);
    return await reservees[chemin](env, moi, corps);
  } catch (e) {
    console.error(chemin, e.message);
    return json({ ok: false, erreur: 'serveur' }, 500);
  }
}
