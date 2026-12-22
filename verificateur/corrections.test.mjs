// Serveur : codes, activation, appareils, livre de police, revente après avoir, conflits.
// Base en mémoire, faux Stripe, faux e-mails : rien ne sort du PC.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';
import { PRODUITS } from './bienvenue.js';
import { verifierAbonnement } from './verifier.js';

const db = new DatabaseSync(':memory:');
const schema = new URL('./schema/', import.meta.url);
for (const f of fs.readdirSync(schema).sort()) db.exec(fs.readFileSync(new URL(f, schema), 'utf8'));
const pause = () => new Promise((r) => setImmediate(r)); // laisse les demandes simultanées se croiser
const prep = (sql, args = []) => ({
  bind: (...a) => prep(sql, a), sync: () => db.prepare(sql).run(...args),
  first: async () => { await pause(); return db.prepare(sql).get(...args) ?? null; },
  all: async () => { await pause(); return { results: db.prepare(sql).all(...args) }; },
  run: async () => { await pause(); return db.prepare(sql).run(...args); },
});
const env = { DB: { prepare: (s) => prep(s), batch: async (l) => { await pause(); return l.map((x) => x.sync()); } }, STRIPE_CLE: 'x', MAIL_URL: 'https://mail.invalid/' };
const courriers = [];
let clientsStripe = [{ id: 'c' }], recherche = [];
const abo = { status: 'active', items: { data: [{ price: { product: PRODUITS[0], recurring: { interval: 'month' } } }] } };
globalThis.fetch = async (url, o) => {
  const u = new URL(url);
  if (u.hostname === 'mail.invalid') { courriers.push(JSON.parse(o.body)); return Response.json({ ok: true }); }
  assert.equal(u.hostname, 'api.stripe.com');
  if (u.pathname.endsWith('/customers/search')) return Response.json({ data: recherche });
  if (u.pathname.endsWith('/customers')) return Response.json({ data: clientsStripe });
  return Response.json({ data: [abo] });
};
const appel = async (chemin, corps, jeton) => (await worker.fetch(new Request('https://essai.invalid' + chemin, { method: 'POST', headers: jeton ? { Authorization: 'Bearer ' + jeton } : {}, body: JSON.stringify(corps) }), env)).json();
const dernier = () => courriers.at(-1).code;
const connecter = async (email, nom) => {
  assert.ok((await appel('/sync/code', { email })).ok);
  const r = await appel('/sync/connexion', { email, code: dernier(), nom });
  assert.ok(r.ok); return r.jeton;
};
const autre = (code) => String((Number(code) + 1) % 1e6).padStart(6, '0');

test('codes : une seule demande passe parmi 20 simultanées, 10 par jour au plus', async () => {
  const email = 'codes@example.test';
  let r = await Promise.all(Array.from({ length: 20 }, () => appel('/sync/code', { email })));
  assert.equal(r.filter((x) => x.ok).length, 1);
  assert.equal(courriers.length, 1);
  for (let i = 0; i < 9; i++) { db.prepare('UPDATE codes SET cree = cree - 61000 WHERE email = ?').run(email); assert.ok((await appel('/sync/code', { email })).ok); }
  db.prepare('UPDATE codes SET cree = cree - 61000 WHERE email = ?').run(email);
  assert.equal((await appel('/sync/code', { email })).erreur, 'tropdecodes');
  db.prepare('UPDATE codes SET jour = jour - 1 WHERE email = ?').run(email);
  assert.ok((await appel('/sync/code', { email })).ok);
});
test('codes : 5 essais au plus, même simultanés, et un code ne sert qu’une fois', async () => {
  const email = 'essais@example.test';
  await appel('/sync/code', { email });
  const bon = dernier(), faux = autre(bon);
  const r = await Promise.all(Array.from({ length: 30 }, () => appel('/sync/connexion', { email, code: faux })));
  assert.equal(r.filter((x) => x.erreur === 'code').length, 5);
  assert.equal((await appel('/sync/connexion', { email, code: bon })).erreur, 'expire');
  const e2 = 'unique@example.test';
  await appel('/sync/code', { email: e2 });
  const d = await Promise.all([1, 2, 3].map(() => appel('/sync/connexion', { email: e2, code: dernier() })));
  assert.equal(d.filter((x) => x.ok).length, 1);
});
test('activation : code obligatoire, preuve liée à l’adresse, rien sans preuve', async () => {
  const email = 'activation@example.test';
  assert.equal((await appel('/', { email })).statut, 'erreur');
  assert.ok((await appel('/licence/code', { email })).ok);
  assert.equal(courriers.at(-1).motif, 'activation');
  assert.equal((await appel('/licence/activer', { email, code: autre(dernier()) })).ok, false);
  const r = await appel('/licence/activer', { email, code: dernier() });
  assert.ok(r.ok && /^[0-9a-f]{64}$/.test(r.preuve));
  assert.ok((await appel('/', { email, preuve: r.preuve })).ok);
  assert.equal((await appel('/', { email: 'autre@example.test', preuve: r.preuve })).statut, 'erreur');
  // Juste après, un code de synchronisation peut être demandé sans attendre
  assert.ok((await appel('/sync/code', { email })).ok);
});
test('abonnement souscrit avec des majuscules dans l’adresse', async () => {
  clientsStripe = []; recherche = [{ id: 'c', email: 'Garage@Example.test' }];
  assert.equal((await verifierAbonnement('garage@example.test', 'x')).ok, true);
  recherche = [{ id: 'c', email: 'autre.garage@example.test' }];
  assert.equal((await verifierAbonnement('garage@example.test', 'x')).ok, false);
  clientsStripe = [{ id: 'c' }];
});
test('appareils : liste, déconnexion à distance, comptes séparés', async () => {
  const a = await connecter('app@example.test', 'Chrome · Windows'), b = await connecter('app@example.test', 'Safari · iPhone<script>');
  const x = await connecter('voisin@example.test', 'Voisin');
  let l = (await appel('/sync/appareils', {}, a)).appareils;
  assert.equal(l.length, 2);
  assert.equal(l.filter((e) => e.ici).length, 1);
  assert.ok(l.every((e) => !/[<>]/.test(e.nom)));
  const id = l.find((e) => !e.ici).id;
  assert.equal((await appel('/sync/appareils', { retirer: id }, x)).appareils.length, 1);
  assert.equal((await appel('/sync/appareils', {}, a)).appareils.length, 2); // le voisin n'a rien pu retirer
  assert.equal((await appel('/sync/appareils', { retirer: id }, a)).appareils.length, 1);
  assert.equal((await appel('/sync', { depuis: 0 }, b)).erreur, 'jeton');
});
test('livre de police : numéros uniques entre appareils, reprise des anciens, une suite par année', async () => {
  const j = await connecter('police@example.test');
  const demande = (...lignes) => appel('/sync', { action: 'police', lignes }, j);
  const [a, b] = await Promise.all([demande({ id: 'a', annee: '2026', numero: 1 }), demande({ id: 'b', annee: '2026', numero: 1 })]);
  assert.deepEqual([a.lignes[0].numero, b.lignes[0].numero].sort(), [1, 2]);
  const c = await demande({ id: 'c', annee: '2026', minimum: 7 }, { id: 'd', annee: '2027', minimum: 0 });
  assert.equal(c.lignes.find((l) => l.id === 'c').numero, 8);
  assert.equal(c.lignes.find((l) => l.id === 'd').numero, 1);
  assert.equal((await demande({ id: 'c', annee: '2027', numero: 5 })).lignes[0].numero, 8); // définitif
});
const push = (j, base, data, plus = {}) => appel('/sync', { depuis: base, conflits: true, changements: [{ cle: 'vehicules', id: data.id, base, data }], ...plus }, j);
test('revente après avoir : nouvelle facture, anciennes pièces impossibles à perdre', async () => {
  const j = await connecter('revente@example.test');
  const contenu = (prixVendu) => ({ vehicule: { id: 'v', prixVendu }, acheteur: { nom: 'X' }, societe: { nom: 'G' } });
  const f1 = await appel('/sync', { action: 'facturer', id: 'v', contenu: contenu(9000) }, j);
  assert.equal((await appel('/sync', { action: 'facturer', id: 'v', vente: 2, contenu: contenu(8500) }, j)).erreur, 'avoir');
  const a1 = await appel('/sync', { action: 'avoir', id: 'v', factureNo: f1.factureNo, motif: 'Retour' }, j);
  const fige = { factureNo: f1.factureNo, factureDate: f1.factureDate, archiveFacture: f1.archiveFacture };
  let r = await push(j, 0, { id: 'v', statut: 'vendu', ...fige });
  assert.ok(r.ok && !r.conflits.length);
  // Sans avoir, impossible de ranger la facture
  assert.equal((await push(j, r.seq, { id: 'v', facturesPassees: [fige] })).conflits.length, 1);
  r = await push(j, r.seq, { id: 'v', statut: 'vendu', ...fige, avoir: a1.avoir });
  assert.equal(r.conflits.length, 0);
  assert.equal((await push(j, r.seq, { id: 'v' })).conflits.length, 1); // effacer
  assert.equal((await push(j, r.seq, { id: 'v', facturesPassees: [{ ...fige, factureNo: 'F1', avoir: a1.avoir }] })).conflits.length, 1); // truquer
  const passees = [{ ...fige, avoir: a1.avoir }];
  r = await push(j, r.seq, { id: 'v', statut: 'en-vente', facturesPassees: passees });
  assert.equal(r.conflits.length, 0);
  assert.equal((await push(j, r.seq, { id: 'v', statut: 'en-vente' })).conflits.length, 1);
  const f2 = await appel('/sync', { action: 'facturer', id: 'v', vente: 2, contenu: contenu(8500) }, j);
  assert.notEqual(f2.factureNo, f1.factureNo);
  assert.equal(f2.archiveFacture.vehicule.prixVendu, 8500);
  const a2 = await appel('/sync', { action: 'avoir', id: 'v', vente: 2, factureNo: f2.factureNo, motif: 'Retour' }, j);
  assert.equal(a2.avoir.montant, 8500);
  const v2 = { id: 'v', statut: 'vendu', facturesPassees: passees, factureNo: f2.factureNo, factureDate: f2.factureDate, archiveFacture: f2.archiveFacture, avoir: a2.avoir };
  r = await push(j, r.seq, v2);
  assert.equal(r.conflits.length, 0);
  const { factureNo, factureDate, archiveFacture, avoir } = v2;
  r = await push(j, r.seq, { id: 'v', facturesPassees: [...passees, { factureNo, factureDate, archiveFacture, avoir }] });
  assert.equal(r.conflits.length, 0);
});
test('conflit et fiche trop lourde : le reste continue de passer', async () => {
  const j = await connecter('conflit@example.test');
  const envoi = (depuis, ch, conflits = true) => appel('/sync', { depuis, conflits, changements: ch.map(([id, nom, base]) => ({ cle: 'clients', id, base, data: { id, nom } })) }, j);
  const a = await envoi(0, [['1', 'A', 0]]);
  await envoi(a.seq, [['1', 'B', a.seq]]);
  const c = await envoi(a.seq, [['1', 'C', a.seq], ['2', 'Nouveau', a.seq], ['3', 'x'.repeat(2_500_000), a.seq]]);
  assert.ok(c.ok);
  assert.equal(c.conflits[0].data.nom, 'B');
  assert.deepEqual(c.refuses, [{ cle: 'clients', id: '3' }]);
  assert.ok(db.prepare("SELECT 1 AS x FROM fiches WHERE compte='conflit@example.test' AND id='2'").get());
  // Ancienne version de l'appli : même réponse qu'avant
  assert.equal((await envoi(a.seq, [['1', 'D', a.seq]], false)).erreur, 'conflit');
});
