// L'employé sur son téléphone : droits, champs filtrés, suppression refusée, accès retiré, garages séparés.
// Vrai code du serveur, base en mémoire, faux Stripe, faux e-mails : rien ne sort du PC. Données fictives.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';
import { CHAMPS, vue } from './employes.js';
import { PRODUITS } from './bienvenue.js';

const db = new DatabaseSync(':memory:');
const schema = new URL('./schema/', import.meta.url);
for (const f of fs.readdirSync(schema).sort()) db.exec(fs.readFileSync(new URL(f, schema), 'utf8'));
const pause = () => new Promise((r) => setImmediate(r));
let avantLot = null; // pour glisser une écriture entre la lecture et l'enregistrement
const prep = (sql, args = []) => ({
  bind: (...a) => prep(sql, a), sync: () => db.prepare(sql).run(...args),
  first: async () => { await pause(); return db.prepare(sql).get(...args) ?? null; },
  all: async () => { await pause(); return { results: db.prepare(sql).all(...args) }; },
  run: async () => { await pause(); return db.prepare(sql).run(...args); },
});
const env = { DB: { prepare: (s) => prep(s), batch: async (l) => { await pause(); const f = avantLot; avantLot = null; f?.(); return l.map((x) => x.sync()); } }, STRIPE_CLE: 'x', MAIL_URL: 'https://mail.invalid/' };
let code = '', abonne = true;
globalThis.fetch = async (url, o) => {
  const u = new URL(url);
  if (u.hostname === 'mail.invalid') { code = JSON.parse(o.body).code; return Response.json({ ok: true }); }
  assert.equal(u.hostname, 'api.stripe.com');
  if (u.pathname.endsWith('/search')) return Response.json({ data: [] });
  if (u.pathname.endsWith('/customers')) return Response.json({ data: abonne ? [{ id: 'c' }] : [] });
  return Response.json({ data: [{ status: 'active', items: { data: [{ price: { product: PRODUITS[0], recurring: { interval: 'month' } } }] } }] });
};
const brut = (chemin, corps, jeton) => worker.fetch(new Request('https://essai.invalid' + chemin, { method: 'POST', headers: jeton ? { Authorization: 'Bearer ' + jeton } : {}, body: JSON.stringify(corps) }), env);
const appel = async (...x) => (await brut(...x)).json();
const patron = async (email) => { assert.ok((await appel('/sync/code', { email })).ok); return (await appel('/sync/connexion', { email, code, nom: 'Ordinateur' })).jeton; };
let numero = 0;
const embaucher = async (jeton, droits, nom = 'Karim') => {
  const id = String(++numero).padStart(16, '0');
  const i = await appel('/sync/employes', { action: 'inviter', id, nom, droits }, jeton);
  assert.ok(i.ok, JSON.stringify(i));
  const c = await appel('/sync/invitation', { code: i.code, appareil: 'Chrome · Android' });
  assert.ok(/^[0-9a-f]{64}$/.test(c.jeton), JSON.stringify(c));
  return { id, jeton: c.jeton, connexion: c };
};
const sync = (jeton, changements = [], depuis = 0) => appel('/sync', { depuis, changements, conflits: true }, jeton);
const fiche = (compte, cle, id) => { const r = db.prepare('SELECT data, supprime, seq FROM fiches WHERE compte = ? AND cle = ? AND id = ?').get(compte, cle, id); return r && { ...r, data: r.data && JSON.parse(r.data) }; };
const trouver = (r, cle, id) => r.changements.find((x) => x.cle === cle && x.id === id);

const CLIENT = { id: 'c1', nom: 'DUPONT', prenom: 'Léa', tel: '+33639980001', type: 'acheteur', prix: 9999, notes: 'Rappeler lundi', adresse: '3 rue Test', pieceNumero: 'X123', historique: [{ date: '2026-12-01', texte: 'Premier contact' }] };
const VENDU = { id: 'v0', marque: 'Renault', statut: 'vendu', prixVendu: 8181 };
const VEHICULE = { id: 'v1', marque: 'Peugeot', modele: '208', statut: 'en-vente', km: 61000, prixAchat: 6543, prixVente: 8765, frais: [{ libelle: 'Pneus', montant: 321, date: '2026-12-01', justificatif: true }],
  numPolice: 7, police: { annee: '2026', confirme: true, ligne: { prixAchat: 6543, vendeur: 'VENDEUR Marc' } }, champInconnu: 'marge 2222' };
const FACTURE = { vehicule: { id: 'v2', marque: 'Audi', prixVendu: 13131, prixAchat: 6543, frais: [{ libelle: 'Pneus', montant: 321 }] }, societe: { nom: 'Garage Essai' }, acheteur: { nom: 'DUPONT' } };
const VEHICULE2 = { id: 'v2', marque: 'Audi', statut: 'vendu', prixVendu: 13131, prixAchat: 6543, frais: [], factureNo: 'F2026-0001', factureDate: '2026-12-02', archiveFacture: FACTURE,
  facturesPassees: [{ factureNo: 'F2026-0000', archiveFacture: FACTURE, avoir: { numero: 'A2026-0001', montant: 13131 } }] };
const SOCIETE = { nom: 'Garage Essai', siret: '12345678900011', iban: 'FR7600001111', adresse: '12 rue des Essais' };
const DEPENSE = { id: 'd1', date: '2026-12-01', categorie: 'Loyer', montant: 1200, notes: 'loyer' };
const garage = async (email) => {
  const jeton = await patron(email);
  const l = [['clients', CLIENT], ['vehicules', VENDU], ['vehicules', VEHICULE], ['vehicules', VEHICULE2], ['depenses', DEPENSE], ['societe', SOCIETE, '_'], ['compteurs', { 'facture-2026': 1 }, '_']];
  const r = await sync(jeton, l.map(([cle, data, id]) => ({ cle, id: id || data.id, data })));
  assert.ok(r.ok);
  return jeton;
};
// Rien d'interdit ne doit figurer, même caché quelque part, dans TOUT ce que le serveur répond
const SECRETS_COMPTA = ['6543', '321', '2222', 'prixAchat', 'frais', 'police', 'Loyer', 'loyer', '1200', 'compteurs', '@example.test'];
const SECRETS_VENTES = ['9999', '8765', '13131', '8181', 'archiveFacture', 'facturesPassees', 'avoir'];
const sansTrace = (reponse, secrets) => { const t = JSON.stringify(reponse); for (const s of secrets) assert.ok(!t.includes(s), `« ${s} » est sorti du serveur : ${t.slice(Math.max(0, t.indexOf(s) - 80), t.indexOf(s) + 40)}`); };

test('invitation : 24 h, une seule fois, code faux refusé, l’adresse du patron n’est pas donnée', async () => {
  const p = await garage('invitation@example.test');
  const id = 'a'.repeat(16), droits = ['clients'];
  const i = await appel('/sync/employes', { action: 'inviter', id, nom: 'Karim', droits }, p);
  assert.match(i.code, /^[A-HJ-NP-Z2-9]{12}$/);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM invitations').all()).includes(i.code), 'le code n’est jamais écrit en clair');
  assert.equal((await appel('/sync/invitation', { code: 'ABCDEFGHJKLM' })).erreur, 'invitation');
  // Regarder ne consomme pas ; minuscules et tirets acceptés
  const v = await appel('/sync/invitation', { voir: true, code: i.code.toLowerCase().replace(/(.{4})/g, '$1-') });
  assert.deepEqual([v.ok, v.nom, v.garage, v.jeton], [true, 'Karim', 'Garage Essai', undefined]);
  sansTrace(v, ['@']);
  // Dix téléphones au même moment : un seul entre
  const r = await Promise.all(Array.from({ length: 10 }, () => appel('/sync/invitation', { code: i.code })));
  assert.equal(r.filter((x) => x.ok).length, 1);
  assert.equal((await appel('/sync/invitation', { code: i.code })).erreur, 'invitation');
  // Une nouvelle invitation annule la précédente ; passé 24 h, elle ne vaut plus rien
  const a = await appel('/sync/employes', { action: 'inviter', id, nom: 'Karim', droits }, p), b = await appel('/sync/employes', { action: 'inviter', id, nom: 'Karim', droits }, p);
  assert.equal((await appel('/sync/invitation', { code: a.code })).erreur, 'invitation');
  db.prepare('UPDATE invitations SET expire = ?').run(Date.now() - 1);
  assert.equal((await appel('/sync/invitation', { code: b.code })).erreur, 'invitation');
  // Demandes mal formées
  for (const x of [{ id: 'x' }, { id, nom: '' }, { id, nom: 'K', droits: [] }, { id, nom: 'K', droits: ['ventes'] }, { id, nom: 'K', droits: ['tout'] }])
    assert.equal((await appel('/sync/employes', { action: 'inviter', nom: 'K', droits, ...x }, p)).erreur, 'invalide');
});

test('sans Compta : ni prix d’achat, ni frais, ni livre de police, ni dépenses, nulle part dans la réponse', async () => {
  const p = await garage('filtre@example.test');
  const e = await embaucher(p, ['clients', 'vehicules', 'documents', 'ventes']);
  const r = await sync(e.jeton);
  sansTrace(r, SECRETS_COMPTA); sansTrace(e.connexion, SECRETS_COMPTA);
  assert.equal(trouver(r, 'vehicules', 'v1').data.prixVente, 8765);
  assert.equal(trouver(r, 'vehicules', 'v2').data.archiveFacture.vehicule.prixVendu, 13131);
  assert.equal(trouver(r, 'clients', 'c1').data.prix, 9999);
  assert.equal(trouver(r, 'societe', '_').data.siret, SOCIETE.siret);
  // Tout est lu, même ce qui ne lui est pas envoyé : il ne redemande pas sans fin
  assert.equal(r.seq, db.prepare("SELECT MAX(seq) AS m FROM fiches WHERE compte = 'filtre@example.test'").get().m);
});

test('chaque droit ouvre seulement ce qu’il doit', async () => {
  const p = await garage('droits@example.test');
  const voit = async (droits) => sync((await embaucher(p, droits, 'E' + numero)).jeton);
  const prepa = await voit(['vehicules']); // sans prix de vente
  sansTrace(prepa, [...SECRETS_COMPTA, ...SECRETS_VENTES, 'FR76', 'Rappeler', 'X123', '3 rue Test', 'Premier contact']);
  assert.deepEqual(trouver(prepa, 'clients', 'c1').data, { id: 'c1', nom: 'DUPONT', prenom: 'Léa', tel: '+33639980001', type: 'acheteur' });
  assert.equal(trouver(prepa, 'vehicules', 'v1').data.km, 61000);
  const accueil = await voit(['clients']);
  sansTrace(accueil, [...SECRETS_COMPTA, ...SECRETS_VENTES, 'Peugeot', 'FR76']);
  assert.equal(trouver(accueil, 'clients', 'c1').data.notes, 'Rappeler lundi');
  const papiers = await voit(['documents']);
  sansTrace(papiers, [...SECRETS_COMPTA, ...SECRETS_VENTES, 'Rappeler', 'Premier contact']);
  assert.equal(trouver(papiers, 'clients', 'c1').data.adresse, '3 rue Test');
  const comptable = await voit(['compta']); // Compta inclut les prix de vente
  assert.equal(trouver(comptable, 'vehicules', 'v1').data.prixAchat, 6543);
  assert.equal(trouver(comptable, 'vehicules', 'v1').data.police.annee, '2026');
  assert.equal(trouver(comptable, 'depenses', 'd1').data.montant, 1200);
  sansTrace(comptable, ['compteurs', '@example.test', 'champInconnu']);
});

test('une modification d’un employé n’efface jamais ce qu’il ne voit pas', async () => {
  const c = 'fusion@example.test', p = await garage(c);
  const e = await embaucher(p, ['vehicules', 'clients']);
  let r = await sync(e.jeton);
  // Comme le formulaire de l'appli : champs cachés envoyés vides, valeurs glissées à la main, pièces effacées
  const v = trouver(r, 'vehicules', 'v1').data;
  r = await sync(e.jeton, [
    { cle: 'vehicules', id: 'v1', base: r.seq, data: { ...v, km: 61500, notes: 'Pneus faits', prixAchat: '', prixVente: 1, frais: [], police: {}, numPolice: 99, champInconnu: 'non' } },
    { cle: 'vehicules', id: 'v2', base: r.seq, data: { id: 'v2', marque: 'Audi', modele: 'A3', statut: 'vendu', factureNo: '', archiveFacture: null, facturesPassees: [] } },
    { cle: 'clients', id: 'c1', base: r.seq, data: { id: 'c1', nom: 'DUPOND', prix: 1, historique: [{ date: '2026-12-20', texte: 'Appel passé' }] } },
  ], r.seq);
  assert.deepEqual([r.conflits, r.interdits, r.refuses], [[], [], []]);
  sansTrace(r, [...SECRETS_COMPTA, ...SECRETS_VENTES]);
  assert.deepEqual(fiche(c, 'vehicules', 'v1').data, { ...VEHICULE, km: 61500, notes: 'Pneus faits' });
  assert.deepEqual(fiche(c, 'vehicules', 'v2').data, { ...VEHICULE2, modele: 'A3' });
  assert.deepEqual(fiche(c, 'clients', 'c1').data, { ...CLIENT, nom: 'DUPOND', historique: [CLIENT.historique[0], { date: '2026-12-20', texte: 'Appel passé' }] }, 'l’historique du client ne fait que grandir');
  // Le propriétaire reçoit la fiche entière
  assert.equal(trouver(await sync(p), 'vehicules', 'v1').data.prixAchat, 6543);
  // Envoyer seulement des champs interdits ne change rien
  const avant = fiche(c, 'vehicules', 'v1').seq;
  r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base: 999, data: { prixAchat: 1, frais: [], factureNo: 'F1' } }], r.seq);
  assert.equal(fiche(c, 'vehicules', 'v1').seq, avant);
});

test('création : reprise reprise au bon prix sans que l’employé le revoie, numéro de police jamais accepté', async () => {
  const c = 'creation@example.test', p = await garage(c);
  const e = await embaucher(p, ['vehicules', 'ventes']);
  const r = await sync(e.jeton, [
    { cle: 'vehicules', id: 'n1', base: 0, data: { id: 'autre', marque: 'Fiat', provenance: 'reprise', statut: 'preparation', prixAchat: 3456, prixVente: 5000, numPolice: 1, police: { x: 1 }, factureNo: 'F1' } },
    { cle: 'vehicules', id: 'n2', base: 0, data: { marque: 'Seat', provenance: 'particulier', prixAchat: 3456 } },
    { cle: 'vehicules', id: '../n3', base: 0, data: { marque: 'Seat' } },
    { cle: 'clients', id: 'n4', base: 0, data: { nom: 'Pas le droit' } },
  ]);
  const { creeLe, ...n1 } = fiche(c, 'vehicules', 'n1').data;
  assert.deepEqual(n1, { id: 'n1', marque: 'Fiat', provenance: 'reprise', statut: 'preparation', prixAchat: 3456, prixVente: 5000, frais: [] });
  assert.equal(fiche(c, 'vehicules', 'n2').data.prixAchat, undefined);
  assert.deepEqual(r.interdits.map((x) => x.id), ['../n3', 'n4']);
  sansTrace(r, ['3456', '6543']);
});

test('suppression et annulation refusées, y compris par un appel direct au serveur', async () => {
  const c = 'suppression@example.test', p = await garage(c);
  const e = await embaucher(p, ['clients', 'vehicules', 'documents', 'ventes', 'compta']); // tous les droits
  const avant = db.prepare('SELECT * FROM fiches WHERE compte = ?').all(c);
  const r = await sync(e.jeton, [
    ...[['clients', 'c1'], ['vehicules', 'v1'], ['depenses', 'd1'], ['societe', '_'], ['compteurs', '_']].map(([cle, id]) => ({ cle, id, base: 999, supprime: true })),
    { cle: 'vehicules', id: 'v0', base: 999, data: { ...VENDU, statut: 'annule' } },
    { cle: 'societe', id: '_', base: 999, data: { nom: 'Pirate' } }, { cle: 'compteurs', id: '_', base: 999, data: {} }, { cle: 'inconnu', id: 'x', data: {} },
  ]);
  assert.deepEqual(db.prepare('SELECT * FROM fiches WHERE compte = ?').all(c), avant, 'rien n’a bougé');
  assert.equal(r.interdits.length, 7); // société et compteurs, envoyés deux fois, n'ont qu'une réponse
  assert.equal(r.interdits.find((x) => x.id === 'v1').data.marque, 'Peugeot', 'la fiche est renvoyée pour être remise en place');
  // Ancienne façon d'envoyer (sans « conflits ») et autres portes d'entrée
  await appel('/sync', { depuis: 0, changements: [{ cle: 'clients', id: 'c1', supprime: true }] }, e.jeton);
  assert.deepEqual(db.prepare('SELECT * FROM fiches WHERE compte = ?').all(c), avant);
  for (const [chemin, corps] of [['/sync', { action: 'police', lignes: [{ id: 'v1', annee: '2026' }] }], ['/sync', { action: 'avoir', id: 'v2', motif: 'x', factureNo: 'F2026-0001' }],
    ['/sync', { action: 'facturer', id: 'v1', contenu: { vehicule: { id: 'v1', prixVendu: 1 }, acheteur: {}, societe: {} } }], ['/sync/appareils', {}], ['/sync/employes', {}],
    ['/sync/employes', { action: 'modifier', id: e.id, nom: 'Chef', droits: ['compta'] }]]) {
    const x = await brut(chemin, corps, e.jeton);
    assert.equal(x.status, 403, chemin); assert.deepEqual(await x.json(), { ok: false, erreur: 'interdit' });
  }
  for (const t of ['police', 'factures', 'avoirs']) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE compte = ?`).get(c).n, 0);
});

test('valeurs piégées refusées sans abîmer la fiche', async () => {
  const c = 'pieges@example.test', p = await garage(c);
  const e = await embaucher(p, ['clients', 'vehicules', 'compta']);
  const avant = db.prepare('SELECT * FROM fiches WHERE compte = ?').all(c);
  const essais = [{ marque: { a: 1 } }, { notes: 'x'.repeat(20001) }, { frais: 'rien' }, { frais: [{ libelle: 'a', pirate: 1 }] }, { statut: 'annule' }];
  for (const data of essais) assert.equal((await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base: 999, data }])).interdits.length, 1, JSON.stringify(data).slice(0, 60));
  for (const data of [{ historique: 'x' }, { historique: [{ date: 1, texte: 'x' }] }, { historique: [null] }, 'texte', null, [1]]) assert.equal((await sync(e.jeton, [{ cle: 'clients', id: 'c1', base: 999, data }])).interdits.length, 1);
  for (const x of [{ cle: '__proto__', id: 'x', data: {} }, { cle: 'constructor', id: 'x', data: {} }, null, 3, { cle: 'clients' }]) assert.ok((await sync(e.jeton, [x])).ok);
  assert.deepEqual(db.prepare('SELECT * FROM fiches WHERE compte = ?').all(c), avant);
});

test('conflits : signalés sans rien dévoiler ; un prix d’achat changé par le patron n’en est pas un', async () => {
  const c = 'conflits@example.test', p = await garage(c);
  const e = await embaucher(p, ['vehicules']);
  const { seq } = await sync(e.jeton);
  const maj = (data) => sync(p, [{ cle: 'vehicules', id: 'v1', base: 999, data: { ...fiche(c, 'vehicules', 'v1').data, ...data } }]);
  // Hors ligne, l'employé note le kilométrage ; pendant ce temps le patron ajoute des frais (invisibles pour lui)
  await maj({ prixAchat: 6000, frais: [{ libelle: 'Vidange', montant: 90 }] });
  let r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base: seq, data: { km: 62000 } }], seq);
  assert.deepEqual(r.conflits, []);
  let f = fiche(c, 'vehicules', 'v1').data;
  assert.deepEqual([f.km, f.prixAchat, f.frais[0].montant], [62000, 6000, 90]);
  // Le patron change ce que l'employé voit : là, c'est un vrai conflit
  const base = r.seq;
  await maj({ couleur: 'Rouge', prixAchat: 5999 });
  r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base, data: { km: 63000 } }], base);
  assert.equal(r.conflits.length, 1); assert.equal(r.conflits[0].data.couleur, 'Rouge');
  sansTrace(r, ['5999', 'prixAchat', 'frais', '8765']);
  assert.equal(fiche(c, 'vehicules', 'v1').data.km, 62000);
  // Il garde sa version : seulement ses champs passent
  r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base: r.conflits[0].seq, data: { ...r.conflits[0].data, km: 63000 } }], base);
  f = fiche(c, 'vehicules', 'v1').data;
  assert.deepEqual([r.conflits.length, f.km, f.prixAchat, f.couleur], [0, 63000, 5999, 'Rouge']);
  // Fiche supprimée par le patron entre-temps : elle ne revient pas
  await sync(p, [{ cle: 'vehicules', id: 'v0', base: 999, supprime: true }]);
  r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v0', base: 999, data: { marque: 'Renault', km: 5 } }], r.seq);
  assert.deepEqual([r.interdits[0].supprime, fiche(c, 'vehicules', 'v0').supprime], [true, 1]);
});

test('le patron enregistre au même instant : sa saisie n’est pas perdue', async () => {
  const c = 'course@example.test', p = await garage(c);
  const e = await embaucher(p, ['vehicules']);
  const ecrire = (data) => db.prepare("UPDATE fiches SET data = ?, seq = (SELECT MAX(seq) + 1 FROM fiches WHERE compte = ?) WHERE compte = ? AND id = 'v1'").run(JSON.stringify({ ...fiche(c, 'vehicules', 'v1').data, ...data }), c, c);
  const { seq } = await sync(e.jeton);
  avantLot = () => ecrire({ prixAchat: 7000 });
  let r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base: seq, data: { km: 70000 } }], seq);
  let f = fiche(c, 'vehicules', 'v1').data;
  assert.deepEqual([r.conflits.length, f.km, f.prixAchat], [0, 70000, 7000]);
  avantLot = () => ecrire({ km: 71000 });
  r = await sync(e.jeton, [{ cle: 'vehicules', id: 'v1', base: r.seq, data: { km: 72000 } }], r.seq);
  f = fiche(c, 'vehicules', 'v1').data;
  assert.deepEqual([r.conflits.length, r.conflits[0]?.data.km, f.km], [1, 71000, 71000]);
});

test('accès retiré, téléphone perdu, droits changés : effet dès la demande suivante', async () => {
  const p = await garage('retrait@example.test');
  const e = await embaucher(p, ['clients', 'vehicules', 'ventes', 'compta']);
  assert.equal(trouver(await sync(e.jeton), 'vehicules', 'v1').data.prixAchat, 6543);
  // Droits réduits
  await appel('/sync/employes', { action: 'modifier', id: e.id, nom: 'Karim', droits: ['vehicules'] }, p);
  let r = await sync(e.jeton);
  sansTrace(r, [...SECRETS_COMPTA, ...SECRETS_VENTES]); assert.deepEqual(r.employe, { nom: 'Karim', droits: ['vehicules'] });
  // Téléphone perdu : déconnecté, mais l'employé reste et peut recevoir une nouvelle invitation
  let l = (await appel('/sync/employes', {}, p)).employes;
  assert.equal(l[0].telephone.nom, 'Chrome · Android'); assert.ok(l[0].telephone.vu);
  l = (await appel('/sync/employes', { action: 'deconnecter', id: e.id }, p)).employes;
  assert.equal(l[0].telephone, null);
  assert.equal((await brut('/sync', { depuis: 0 }, e.jeton)).status, 401);
  // Un nouveau téléphone remplace l'ancien
  const inviter = async () => (await appel('/sync/invitation', { code: (await appel('/sync/employes', { action: 'inviter', id: e.id, nom: 'Karim', droits: ['clients'] }, p)).code })).jeton;
  const t1 = await inviter(), t2 = await inviter();
  assert.equal((await sync(t1)).erreur, 'jeton'); assert.ok((await sync(t2)).ok);
  // Retiré par la liste des appareils (depuis un autre appareil du patron)
  const app = (await appel('/sync/appareils', {}, p)).appareils.find((x) => x.employe === 'Karim');
  await appel('/sync/appareils', { retirer: app.id }, p);
  assert.equal((await sync(t2)).erreur, 'jeton');
  // Parti : plus rien ne marche, ni son jeton, ni une invitation encore en route
  const t3 = await inviter(), enRoute = (await appel('/sync/employes', { action: 'inviter', id: e.id, nom: 'Karim', droits: ['clients'] }, p)).code;
  assert.deepEqual((await appel('/sync/employes', { action: 'retirer', id: e.id }, p)).employes, []);
  r = await sync(t3, [{ cle: 'clients', id: 'z', base: 0, data: { nom: 'Z' } }]);
  assert.deepEqual(r, { ok: false, erreur: 'jeton' }); assert.equal(fiche('retrait@example.test', 'clients', 'z'), undefined);
  assert.equal((await appel('/sync/invitation', { code: enRoute })).erreur, 'invitation');
});

test('un garage ne touche jamais aux employés ni aux fiches d’un autre', async () => {
  const p = await garage('garage-a@example.test'), q = await garage('garage-b@example.test');
  const e = await embaucher(p, ['clients', 'vehicules'], 'Alice'), f = await embaucher(q, ['clients', 'vehicules'], 'Bob');
  await appel('/sync/employes', { action: 'retirer', id: e.id }, q); await appel('/sync/employes', { action: 'modifier', id: e.id, nom: 'X', droits: ['compta'] }, q);
  assert.deepEqual((await sync(e.jeton)).employe, { nom: 'Alice', droits: ['clients', 'vehicules'] });
  assert.ok(!JSON.stringify(await appel('/sync/employes', {}, q)).includes('Alice'));
  await sync(f.jeton, [{ cle: 'clients', id: 'c1', base: 999, data: { nom: 'CHANGÉ' } }]);
  assert.equal(fiche('garage-a@example.test', 'clients', 'c1').data.nom, 'DUPONT');
  // Même identifiant d'employé dans deux garages : deux personnes
  const i = await appel('/sync/employes', { action: 'inviter', id: e.id, nom: 'Chloé', droits: ['clients'] }, q);
  await appel('/sync/invitation', { code: i.code });
  assert.equal((await sync(e.jeton)).employe.nom, 'Alice');
});

test('abonnement terminé : le téléphone de l’employé s’arrête, l’invitation n’est pas perdue', async () => {
  const c = 'abo@example.test', p = await garage(c);
  const e = await embaucher(p, ['clients']);
  const i = await appel('/sync/employes', { action: 'inviter', id: 'b'.repeat(16), nom: 'Zoé', droits: ['clients'] }, p);
  db.prepare('UPDATE abonnes SET ok = 0 WHERE email = ?').run(c);
  assert.equal((await sync(e.jeton)).erreur, 'abonnement');
  assert.equal((await appel('/sync/employes', { action: 'inviter', id: 'c'.repeat(16), nom: 'Z', droits: ['clients'] }, p)).erreur, 'abonnement');
  assert.equal((await appel('/sync/invitation', { code: i.code })).erreur, 'abonnement');
  // Couper un accès reste possible
  assert.ok((await appel('/sync/employes', { action: 'deconnecter', id: e.id }, p)).ok);
  db.prepare('UPDATE abonnes SET ok = 1 WHERE email = ?').run(c);
  assert.ok((await appel('/sync/invitation', { code: i.code })).ok);
});

test('beaucoup de fiches : tout arrive, page par page', async () => {
  const c = 'volume@example.test', p = await garage(c);
  for (let k = 0; k < 4; k++) await sync(p, Array.from({ length: 200 }, (_, i) => ({ cle: k % 2 ? 'depenses' : 'vehicules', id: `x${k}-${i}`, base: 0, data: { id: `x${k}-${i}`, marque: 'M', prixAchat: 6543 } })));
  const e = await embaucher(p, ['vehicules']);
  let seq = 0, n = 0, tours = 0;
  for (;;) { const r = await sync(e.jeton, [], seq); sansTrace(r, ['6543']); n += r.changements.filter((x) => x.cle === 'vehicules').length; seq = r.seq; tours++; if (!r.encore) break; }
  assert.deepEqual([n, tours], [403, 3]);
  // Et 200 modifications d'un coup
  const r = await sync(e.jeton, Array.from({ length: 200 }, (_, i) => ({ cle: 'vehicules', id: `x0-${i}`, base: seq, data: { km: i } })), seq);
  assert.deepEqual([r.conflits.length, r.interdits.length, fiche(c, 'vehicules', 'x0-199').data], [0, 0, { id: 'x0-199', marque: 'M', prixAchat: 6543, km: 199 }]);
});

test('chaque champ des formulaires de l’appli est rangé : visible, prix de vente ou compta', () => {
  const lire = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), v = lire('vehicules.js'), cof = lire('coffre.js');
  const mots = (t) => [...t.matchAll(/'([A-Za-z0-9]+)'/g)].map((x) => x[1]);
  const bloc = (t, debut, fin) => t.slice(t.indexOf(debut) + debut.length, t.indexOf(fin, t.indexOf(debut)));
  const tous = (c) => Object.values(CHAMPS[c]).flat();
  const champsV = [...mots(bloc(v, 'const CHAMPS_V = [', '];')), ...mots(bloc(v, 'const CASES_V = [', '];')), ...[...bloc(v, 'const CHECKLIST_V = [', ']];').matchAll(/'(chk\w+)'/g)].map((x) => x[1])];
  assert.ok(champsV.length > 40);
  for (const k of champsV) assert.ok(tous('vehicules').includes(k), 'véhicule : ' + k);
  const page = lire('index.html');
  for (const [cle, debut, fin] of [['clients', 'dlgClient', 'dlgMenu'], ['depenses', 'dlgDepense', 'dlgApercu']]) {
    const noms = [...bloc(page, `<dialog id="${debut}"`, `<dialog id="${fin}"`).matchAll(/ name="(\w+)"/g)].map((x) => x[1]);
    assert.ok(noms.length >= 10, cle);
    for (const k of noms) assert.ok(tous(cle).includes(k), cle + ' : ' + k);
  }
  // Mêmes listes que le coffre de l'ordinateur
  assert.deepEqual(mots(bloc(cof, 'CHAMPS_ARGENT = [', ']')), CHAMPS.vehicules.compta.filter((k) => k !== 'numPolice'));
  const ventes = bloc(cof, 'const VENTES = {', '};');
  assert.deepEqual(mots(ventes), [...CHAMPS.clients.ventes, ...CHAMPS.vehicules.ventes]);
  assert.equal(new Set(tous('vehicules')).size, tous('vehicules').length);
  assert.equal(vue('compteurs', { x: 1 }, ['compta', 'ventes', 'clients', 'vehicules', 'documents']), null);
});
