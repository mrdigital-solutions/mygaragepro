// MyGarage Pro – l'employé sur son propre téléphone.
// Le tri se fait ici, sur le serveur : ce qu'un employé n'a pas le droit de voir ne lui est jamais envoyé,
// et ce qu'il envoie est fusionné avec la fiche du garage, champ par champ. Il ne supprime rien.
import { abonnementOk, ecrireFiche, empreinte, json, nomAppareil, nouveauJeton, PAR_PAGE, TAILLE_MAX } from './sync.js';

export const DROITS = ['clients', 'vehicules', 'documents', 'ventes', 'compta'];
const VALIDITE = 24 * 3600 * 1000, MAX_EMPLOYES = 30;

/* ---------- Ce que chaque droit permet de voir ----------
   Seuls les champs écrits ici sortent du serveur : un champ oublié reste caché. */
const liste = (t) => t.trim().split(/\s+/);
export const CHAMPS = {
  clients: {
    // Sans le droit Clients : le nom, pour choisir un vendeur ou un acheteur ; avec Documents, ce qu'il faut pour les remplir
    nom: liste('id nom prenom type tel'),
    documents: liste('adresse cp ville email siren naissance pieceType pieceNumero pieceDate pieceAutorite'),
    commun: liste('id creeLe nom prenom tel tel2 email ville type rappel vehicule notes historique dernierContact siren adresse cp naissance pieceType pieceNumero pieceDate pieceAutorite'),
    ventes: ['prix'],
  },
  vehicules: {
    commun: liste(`id creeLe repriseId marque modele version annee km immat vin energie boite couleur provenance statut dateAchat ct dateMEC paiementAchat annonce
      vendeurId acheteurId dateVente paiementVente regimeTVA notes recepisseAchat codeCession factureNo factureDate
      deposeLumineux deposeTaximetre deposeTerminal deposeMarquage batterieControlee chkHistovec chkCT chkCarteGrise chkCession chkFacture chkCles`),
    ventes: liste('prixVente prixVendu acompte dateAcompte paiementAcompte repriseMontant repriseDesc archiveFacture avoir facturesPassees echeanceFacture conditionsFacture'),
    compta: liste('prixAchat frais police numPolice'),
  },
  depenses: { compta: liste('id date categorie libelle montant tva paiement payePar vehiculeId notes justificatif rembourse fixe') },
  societe: { commun: liste('nom enseigne slogan theme logo regimeDefaut') }, // avec Documents : la fiche entière (en-tête des documents)
};
// Tenus par le propriétaire ou par le serveur : jamais modifiés par un employé
const FIGES = new Set(liste('id creeLe factureNo factureDate archiveFacture avoir facturesPassees police numPolice'));
const a = (droits, ...x) => x.some((d) => droits.includes(d));

function champsVisibles(cle, droits) {
  const c = CHAMPS[cle];
  if (cle === 'clients') return a(droits, 'clients') ? [...c.commun, ...(a(droits, 'ventes') ? c.ventes : [])] : [...c.nom, ...(a(droits, 'documents') ? c.documents : [])];
  if (cle === 'vehicules' && a(droits, 'vehicules', 'documents', 'compta')) return [...c.commun, ...(a(droits, 'ventes') ? c.ventes : []), ...(a(droits, 'compta') ? c.compta : [])];
  if (cle === 'depenses' && a(droits, 'compta')) return c.compta;
  return null;
}
const peutEcrire = (cle, droits) => (cle === 'clients' ? a(droits, 'clients') : cle === 'vehicules' ? a(droits, 'vehicules', 'compta') : cle === 'depenses' && a(droits, 'compta'));

// La fiche telle que cet employé a le droit de la voir, ou null
export function vue(cle, data, droits) {
  if (!data || typeof data !== 'object') return null;
  if (cle === 'societe' && a(droits, 'documents')) return data;
  const noms = cle === 'societe' ? CHAMPS.societe.commun : champsVisibles(cle, droits);
  if (!noms) return null;
  const f = {};
  for (const k of noms) if (Object.hasOwn(data, k)) f[k] = data[k];
  // Une facture garde une copie du véhicule vendu : même tri à l'intérieur
  const archive = (x) => (x?.vehicule ? { ...x, vehicule: vue('vehicules', x.vehicule, droits) } : x);
  if (f.archiveFacture) f.archiveFacture = archive(f.archiveFacture);
  if (Array.isArray(f.facturesPassees)) f.facturesPassees = f.facturesPassees.map((p) => ({ ...p, archiveFacture: archive(p?.archiveFacture) }));
  return f;
}

/* ---------- Ce qu'un employé a le droit d'écrire ---------- */
const simple = (x) => x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && x.length <= 20000);
const lignes = (x, noms) => Array.isArray(x) && x.length <= 2000 && x.every((l) => l && typeof l === 'object' && !Array.isArray(l) && Object.entries(l).every(([k, v]) => noms.includes(k) && simple(v)));
const valide = (k, x) => (k === 'historique' ? lignes(x, ['date', 'texte']) && x.every((l) => typeof l.date === 'string' && typeof l.texte === 'string')
  : k === 'frais' ? lignes(x, ['libelle', 'montant', 'date', 'justificatif']) : simple(x));
// L'historique d'un client ne fait que grandir
function joindre(avant, recu) {
  const deja = new Set((avant || []).map((l) => l.date + '|' + l.texte));
  const ajouts = recu.filter((l) => !deja.has(l.date + '|' + l.texte));
  return ajouts.length ? [...(avant || []), ...ajouts].sort((x, y) => String(x.date).localeCompare(String(y.date))) : avant || [];
}
// Rend la fiche complète à enregistrer : celle du garage, avec seulement les champs que cet employé voit et peut changer.
// null = refusé.
export function fusionner(cle, id, avant, recu, droits) {
  if (!recu || typeof recu !== 'object' || Array.isArray(recu)) return null;
  const f = avant ? { ...avant } : { id };
  if (!avant) {
    f.creeLe = typeof recu.creeLe === 'string' ? recu.creeLe.slice(0, 40) : new Date().toISOString();
    if (cle === 'depenses') delete f.creeLe;
    if (cle === 'vehicules') f.frais = [];
  }
  // Annuler un véhicule (ou revenir dessus) revient à le retirer du stock : réservé au propriétaire
  if (cle === 'vehicules' && recu.statut !== undefined && (recu.statut === 'annule') !== (avant?.statut === 'annule')) return null;
  const figes = avant?.factureNo ? ['echeanceFacture', 'conditionsFacture'] : [];
  for (const k of champsVisibles(cle, droits)) {
    if (FIGES.has(k) || figes.includes(k) || !Object.hasOwn(recu, k)) continue;
    if (!valide(k, recu[k])) return null;
    f[k] = k === 'historique' ? joindre(avant?.historique, recu[k]) : recu[k];
  }
  // Reprise créée pendant une vente : le montant convenu devient le prix d'achat, que l'employé ne reverra pas
  if (!avant && cle === 'vehicules' && !a(droits, 'compta') && a(droits, 'ventes') && recu.provenance === 'reprise' && recu.prixAchat > 0 && simple(recu.prixAchat)) f.prixAchat = recu.prixAchat;
  return f;
}
const trier = (x) => (Array.isArray(x) ? x.map(trier) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, trier(x[k])])) : x);
const pareil = (x, y) => JSON.stringify(trier(x)) === JSON.stringify(trier(y));

/* ---------- Synchronisation d'un téléphone d'employé ---------- */
async function lireFiches(env, compte, voulues) {
  const parCle = {}, trouvees = new Map();
  for (const ch of voulues) (parCle[ch.cle] ||= []).push(ch.id);
  for (const [cle, ids] of Object.entries(parCle)) for (let i = 0; i < ids.length; i += 90) {
    const lot = ids.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT id, data, supprime, seq FROM fiches WHERE compte = ? AND cle = ? AND id IN (${lot.map(() => '?').join(',')})`).bind(compte, cle, ...lot).all();
    for (const r of results) trouvees.set(cle + '|' + r.id, { ...r, data: r.data ? JSON.parse(r.data) : null, texte: r.data });
  }
  return trouvees;
}

export async function synchroniserEmploye(env, app, corps) {
  const { compte, droits } = app;
  // Numéros du livre de police, factures et avoirs : donnés au propriétaire seulement
  if (corps.action) return json({ ok: false, erreur: 'interdit' }, 403);
  const uniques = new Map();
  for (const ch of (Array.isArray(corps.changements) ? corps.changements : []).slice(0, 200))
    if (ch && typeof ch.cle === 'string' && typeof ch.id === 'string' && ch.id && ch.id.length <= 80) uniques.set(ch.cle + '|' + ch.id, ch);
  const conflits = [], refuses = [], interdits = [];
  const montrer = (ch, r) => {
    const data = r && !r.supprime ? vue(ch.cle, r.data, droits) : null;
    return { cle: ch.cle, id: ch.id, seq: r?.seq || 0, supprime: !data, data };
  };
  let reste = [];
  for (const ch of uniques.values()) if (Object.hasOwn(CHAMPS, ch.cle)) reste.push(ch); else interdits.push(montrer(ch, null));
  // Une autre écriture peut passer entre la lecture et l'enregistrement : la fiche est alors relue, trois fois au plus
  for (let tour = 0; reste.length && tour < 3; tour++) {
    const fiches = await lireFiches(env, compte, reste), ecritures = [];
    for (const ch of reste) {
      const r = fiches.get(ch.cle + '|' + ch.id), avant = r && !r.supprime ? r.data : null;
      if (ch.supprime) { if (avant) interdits.push(montrer(ch, r)); continue; }
      if (!peutEcrire(ch.cle, droits) || r?.supprime || (!r && !/^[A-Za-z0-9_-]+$/.test(ch.id))) { interdits.push(montrer(ch, r)); continue; }
      if (JSON.stringify(ch.data ?? null).length > TAILLE_MAX) { refuses.push({ cle: ch.cle, id: ch.id }); continue; }
      const neuve = fusionner(ch.cle, ch.id, avant, ch.data, droits);
      if (!neuve) { interdits.push(montrer(ch, r)); continue; }
      const texte = JSON.stringify(neuve);
      if (r && texte === r.texte) continue; // rien de changé dans ce qu'il peut modifier
      if (texte.length > TAILLE_MAX) { refuses.push({ cle: ch.cle, id: ch.id }); continue; }
      const base = Number.isSafeInteger(ch.base) ? ch.base : Number(corps.depuis) || 0;
      if (r && r.seq > base) {
        // Modifiée ailleurs depuis. Si rien n'a bougé dans ce qu'il voit (un prix d'achat ajouté…), ce n'est pas un conflit pour lui.
        const v = await env.DB.prepare('SELECT data, supprime FROM historique WHERE compte = ? AND cle = ? AND id = ? AND seq <= ? ORDER BY seq DESC LIMIT 1').bind(compte, ch.cle, ch.id, base).first();
        const connue = v && !v.supprime && v.data ? vue(ch.cle, JSON.parse(v.data), droits) : null;
        if (!connue || !pareil(connue, vue(ch.cle, avant, droits))) { conflits.push(montrer(ch, r)); continue; }
      }
      ecritures.push([ch, ecrireFiche(env, compte, ch.cle, ch.id, texte, false, r ? r.seq : 0)]);
    }
    if (!ecritures.length) { reste = []; break; }
    const bilan = await env.DB.batch(ecritures.map(([, e]) => e));
    reste = ecritures.filter((_, i) => (bilan[i].meta?.changes ?? bilan[i].changes) === 0).map(([ch]) => ch);
  }
  if (reste.length) { const f = await lireFiches(env, compte, reste); for (const ch of reste) conflits.push(montrer(ch, f.get(ch.cle + '|' + ch.id))); }

  await env.DB.prepare('UPDATE appareils SET vu = ? WHERE empreinte = ?').bind(Date.now(), app.empreinte).run();
  const depuis = Number(corps.depuis) || 0;
  const { results } = await env.DB.prepare('SELECT cle, id, data, supprime, seq FROM fiches WHERE compte = ? AND seq > ? ORDER BY seq LIMIT ?').bind(compte, depuis, PAR_PAGE + 1).all();
  const page = results.slice(0, PAR_PAGE), changements = [];
  for (const r of page) {
    if (r.cle !== 'societe' && !(Object.hasOwn(CHAMPS, r.cle) && champsVisibles(r.cle, droits))) continue;
    changements.push({ ...montrer(r, { ...r, data: r.data ? JSON.parse(r.data) : null }), seq: r.seq });
  }
  return json({ ok: true, encore: results.length > PAR_PAGE, conflits, refuses, interdits, seq: page.length ? page.at(-1).seq : depuis, changements, employe: { nom: app.nom, droits } });
}

/* ---------- Gestion par le propriétaire ---------- */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 signes, sans I, O, 0 ni 1
const nouveauCode = () => { const b = new Uint8Array(12); crypto.getRandomValues(b); return [...b].map((x) => ALPHABET[x & 31]).join(''); };
const empreinteCode = (c) => empreinte('invitation:' + String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

export async function gererEmployes(env, moi, corps) {
  const { compte } = moi, { action } = corps, q = (sql, ...v) => env.DB.prepare(sql).bind(...v);
  if (action) {
    const id = String(corps.id || '');
    if (!/^[0-9a-f]{16}$/.test(id)) return json({ ok: false, erreur: 'invalide' }, 400);
    const nom = typeof corps.nom === 'string' ? corps.nom.trim().slice(0, 30) : '';
    const droits = Array.isArray(corps.droits) ? DROITS.filter((d) => corps.droits.includes(d) || (d === 'ventes' && corps.droits.includes('compta'))) : [];
    if (['inviter', 'modifier'].includes(action) && (!nom || !droits.some((d) => d !== 'ventes'))) return json({ ok: false, erreur: 'invalide' }, 400);
    if (action === 'inviter') {
      if (!(await abonnementOk(env, compte, false))) return json({ ok: false, erreur: 'abonnement' }, 403);
      const { n } = await q('SELECT COUNT(*) AS n FROM employes WHERE compte = ? AND id != ?', compte, id).first();
      if (n >= MAX_EMPLOYES) return json({ ok: false, erreur: 'trop' }, 409);
      const code = nouveauCode(), maintenant = Date.now(), expire = maintenant + VALIDITE;
      await env.DB.batch([
        q('INSERT INTO employes (compte, id, nom, droits, cree) VALUES (?, ?, ?, ?, ?) ON CONFLICT(compte, id) DO UPDATE SET nom = excluded.nom, droits = excluded.droits', compte, id, nom, JSON.stringify(droits), maintenant),
        q('DELETE FROM invitations WHERE expire < ? OR (compte = ? AND employe = ?)', maintenant, compte, id),
        q('INSERT INTO invitations (empreinte, compte, employe, expire, cree) VALUES (?, ?, ?, ?, ?)', await empreinteCode(code), compte, id, expire, maintenant),
      ]);
      return json({ ok: true, code, expire });
    }
    if (action === 'modifier') await q('UPDATE employes SET nom = ?, droits = ? WHERE compte = ? AND id = ?', nom, JSON.stringify(droits), compte, id).run();
    else if (action === 'deconnecter' || action === 'retirer') {
      const lot = [q('DELETE FROM appareils WHERE email = ? AND employe = ?', compte, id), q('DELETE FROM invitations WHERE compte = ? AND employe = ?', compte, id)];
      if (action === 'retirer') lot.push(q('DELETE FROM employes WHERE compte = ? AND id = ?', compte, id));
      await env.DB.batch(lot);
    } else return json({ ok: false, erreur: 'invalide' }, 400);
  }
  const { results } = await q(`SELECT e.id, e.nom, e.droits, a.nom AS appareil, a.vu, a.cree AS depuis, i.expire FROM employes e
    LEFT JOIN appareils a ON a.email = e.compte AND a.employe = e.id
    LEFT JOIN invitations i ON i.compte = e.compte AND i.employe = e.id AND i.expire > ?
    WHERE e.compte = ? ORDER BY e.nom`, Date.now(), compte).all();
  return json({ ok: true, employes: results.map((e) => ({ id: e.id, nom: e.nom, droits: JSON.parse(e.droits),
    telephone: e.vu ? { nom: e.appareil || '', vu: e.vu, cree: e.depuis } : null, invitation: e.expire || null })) });
}

// L'employé tape son code (ou ouvre le lien). « voir » : à qui est ce code ? Sinon : il est utilisé, et ne servira plus.
export async function accepterInvitation(env, corps) {
  const emp = await empreinteCode(corps.code), maintenant = Date.now();
  const i = await env.DB.prepare('SELECT i.compte, e.id, e.nom, e.droits FROM invitations i JOIN employes e ON e.compte = i.compte AND e.id = i.employe WHERE i.empreinte = ? AND i.expire > ?').bind(emp, maintenant).first();
  if (!i) return json({ ok: false, erreur: 'invitation' }, 400);
  if (!(await abonnementOk(env, i.compte, false))) return json({ ok: false, erreur: 'abonnement' }, 403);
  const s = await env.DB.prepare("SELECT data FROM fiches WHERE compte = ? AND cle = 'societe' AND supprime = 0 LIMIT 1").bind(i.compte).first();
  const societe = s?.data ? JSON.parse(s.data) : {};
  const reponse = { ok: true, id: i.id, nom: i.nom, droits: JSON.parse(i.droits), garage: String(societe.enseigne || societe.nom || '') };
  if (corps.voir) return json(reponse);
  const pris = await env.DB.prepare('DELETE FROM invitations WHERE empreinte = ? RETURNING employe').bind(emp).first();
  if (!pris) return json({ ok: false, erreur: 'invitation' }, 400);
  const jeton = nouveauJeton();
  // Un seul téléphone par employé : le nouveau remplace l'ancien
  await env.DB.batch([
    env.DB.prepare('DELETE FROM appareils WHERE email = ? AND employe = ?').bind(i.compte, i.id),
    env.DB.prepare('INSERT INTO appareils (empreinte, email, cree, vu, nom, employe) VALUES (?, ?, ?, ?, ?, ?)').bind(await empreinte(jeton), i.compte, maintenant, maintenant, nomAppareil(corps.appareil), i.id),
  ]);
  return json({ ...reponse, jeton });
}
