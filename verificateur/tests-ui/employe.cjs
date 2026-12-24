// Parcours dans Chrome : le patron sur son ordinateur, l'employé sur son téléphone (384 px).
// Vrai code du serveur (essai.mjs, base en mémoire, faux Stripe, codes affichés ici) et fiches fictives : rien ne sort du PC.
//   NODE_PATH=<dossier contenant playwright-core> CAPTURES=<dossier> node verificateur/tests-ui/employe.cjs [partie…]
const { chromium } = require('playwright-core');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), http = require('node:http'), net = require('node:net'), path = require('node:path');
const RACINE = path.join(__dirname, '..', '..'), URL_APPLI = 'http://localhost:8822/', CAPTURES = process.env.CAPTURES || '';
const TYPES = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const MDP = 'Garage-essai-2026', MDP_KARIM = 'Karim-telephone';
let rates = 0, faits = 0, journal = '';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const libre = (port) => new Promise((ok) => { const s = net.connect(port, '127.0.0.1'); s.on('connect', () => { s.destroy(); ok(false); }); s.on('error', () => ok(true)); });
async function serveurs() {
  for (const p of [8831, 8822]) if (!(await libre(p))) throw new Error('Le port ' + p + ' est déjà pris par un autre programme.');
  const web = http.createServer((q, s) => {
    const f = path.join(RACINE, path.normalize(decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')));
    fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); s.end(d); });
  }).listen(8822, 'localhost');
  const essai = spawn(process.execPath, [path.join(__dirname, '..', 'essai.mjs')], { stdio: ['ignore', 'pipe', 'inherit'] });
  essai.stdout.on('data', (d) => { journal += d; });
  while (!journal.includes('Serveur d’essai')) await pause(50);
  return () => { web.close(); essai.kill(); };
}

const verifier = (partie) => (nom, vrai, detail) => { faits++; if (!vrai) rates++; console.log((vrai ? 'OK     ' : 'ÉCHEC  ') + partie + ' · ' + nom + (vrai ? '' : ' → ' + JSON.stringify(detail ?? vrai))); };
const image = async (p, nom) => { if (CAPTURES) { await pause(350); await p.screenshot({ path: path.join(CAPTURES, nom + '.png') }); } };
async function appareil(b, options = {}) {
  const c = await b.newContext({ viewport: { width: 1366, height: 850 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', ...options });
  c.setDefaultTimeout(15000); c.erreurs = []; c.recu = '';
  const p = await c.newPage();
  p.on('pageerror', (e) => c.erreurs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) c.erreurs.push(m.text()); });
  p.on('response', async (r) => { if (r.url().includes(':8831')) c.recu += await r.text().catch(() => ''); });
  return p;
}
const ANDROID = { viewport: { width: 384, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' };
const IPHONE = { viewport: { width: 384, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
const nbCodes = (email) => journal.split('CODE pour ' + email + ' : ').length - 1;
async function code(email, deja) { for (let i = 0; i < 80 && nbCodes(email) <= deja; i++) await pause(100); return journal.split('CODE pour ' + email + ' : ').at(-1).slice(0, 6); }
const fermer = (p) => p.evaluate(() => { document.querySelectorAll('dialog[open]:not(#dlgCoffre)').forEach((d) => d.close()); document.querySelector('#grandMessage')?.remove(); });
const ouvert = (p) => p.waitForFunction(() => typeof changerVue === 'function' && !document.documentElement.classList.contains('verrouille'));
const dialogue = async (p) => { await p.waitForSelector('.mgp-dialogue[open]'); return (await p.locator('.mgp-dialogue[open]').last().innerText()).replace(/\s+/g, ' '); };
const synchro = async (p) => { await p.evaluate(async () => { syncComparer(syncNoms()); if (syncEnCours) await syncEnCours; await syncMaintenant(); }).catch((e) => { if (!/destroyed|navigation/.test(e.message)) throw e; }); await pause(250); };

// Le patron : abonnement, mot de passe, fiches, synchronisation
async function garage(b, email) {
  const p = await appareil(b);
  await p.goto(URL_APPLI + '?abonne'); await p.waitForSelector('#dlgLicence[open]');
  let n = nbCodes(email);
  await p.fill('#licEmail', email); await p.click('#licActiver'); await p.waitForSelector('#licEtape2:not([hidden])');
  await p.fill('#licCode', await code(email, n)); await p.click('#licActiver');
  await p.waitForSelector('#cofCreer:not([hidden]) #cofCreerMdp'); await p.fill('#cofCreerMdp', MDP); await p.fill('#cofCreerMdp2', MDP); await p.click('#cofCreer button.primaire');
  await p.waitForSelector('#dlgBienvenue[open]');
  await p.evaluate(() => {
    localStorage.setItem('mgp-bienvenue', '1'); localStorage.setItem('mgp-installer-vu', '1'); document.querySelector('#dlgBienvenue').close();
    Object.assign(societe, { nom: 'Garage Essai', forme: 'SARL', adresse: '12 rue des Essais', cp: '69000', ville: 'Lyon', siret: '12345678900011', tva: 'FR00123456789', iban: 'FR7600001111' }); localStorage.setItem(CLE_SOCIETE, JSON.stringify(societe)); majEntete();
    clients.push({ id: 'cA', nom: 'DUPONT', prenom: 'Léa', tel: '+33639980001', type: 'acheteur', prix: 9999, vehicule: 'Peugeot 208', adresse: '3 rue Test', cp: '69001', ville: 'Lyon', historique: [], rappel: aujourdhui() },
      { id: 'cV', nom: 'VENDEUR', prenom: 'Marc', tel: '+33639980002', type: 'vendeur', adresse: '4 rue Test', cp: '69001', ville: 'Lyon', pieceType: 'Passeport', pieceNumero: 'X123', historique: [] }); enregistrer();
    const v = (o) => ({ creeLe: new Date().toISOString(), version: '', annee: 2020, km: 61000, energie: 'Essence', boite: 'Manuelle', provenance: 'particulier', dateMEC: '2020-03-02', dateAchat: aujourdhui(), vendeurId: 'cV', acheteurId: '', paiementAchat: 'Virement', regimeTVA: 'marge', frais: [], ...o });
    vehicules.push(v({ id: 'v1', marque: 'Peugeot', modele: '208', immat: 'AB-123-CD', vin: 'VF3CCHNZ6KT000001', statut: 'en-vente', prixAchat: 6543, prixVente: 8765, frais: [{ libelle: 'Pneus', montant: 321, date: aujourdhui(), justificatif: true }] }),
      v({ id: 'v2', marque: 'Renault', modele: 'Clio', immat: 'EF-456-GH', vin: 'VF1CCHNZ6KT000002', statut: 'vendu', prixAchat: 6543, prixVente: 7777, prixVendu: 7777, dateVente: aujourdhui(), acheteurId: 'cA', paiementVente: 'Virement' })); enregistrerVehicules();
    depenses.push({ id: 'd1', date: aujourdhui(), categorie: 'Loyer', libelle: 'Loyer secret', montant: 1212, paiement: 'Virement' }); enregistrerDepenses();
  });
  await fermer(p);
  await p.evaluate(() => ouvrirSync()); n = nbCodes(email); await p.fill('#syncEmail', email); await p.click('#syncEnvoyer'); await p.waitForSelector('#syncEtape2:not([hidden])');
  await p.fill('#syncCode', await code(email, n)); await p.click('#syncValider'); await p.waitForFunction(() => !document.querySelector('#dlgSync').open && syncEtat()?.derniere);
  await fermer(p); await synchro(p);
  return p;
}
async function embaucher(p, nom, droits) {
  await p.click('#btnMenu'); await p.click('#mEmployes'); await p.click('#cofAjouterEmploye'); await p.fill('#cofEmpNom', nom);
  for (const d of ['clients', 'vehicules', 'documents', 'ventes', 'compta']) await p.setChecked(`#cofEmploye [value=${d}]`, droits.includes(d));
  await p.fill('#cofEmpMdp', 'Mot-du-bureau'); await p.fill('#cofEmpMdp2', 'Mot-du-bureau'); await p.click('#cofEmploye button.primaire'); await p.waitForSelector('.cof-employe');
}
const fiche = async (p, nom) => { if (await p.evaluate(() => !document.querySelector('#dlgCoffre').open)) { await fermer(p); await p.click('#btnMenu'); await p.click('#mEmployes'); } if (await p.locator('#cofEmpRetour').isVisible()) await p.click('#cofEmpRetour'); await p.locator('.cof-employe', { hasText: nom }).click(); await p.waitForFunction(() => !/instant/.test(cofTelEtat.textContent)); };
const inviter = async (p) => { await p.click('#cofTelInviter'); await p.waitForSelector('#cofTelephone:not([hidden])'); return { lien: await p.inputValue('#cofTelLien'), code: await p.innerText('#cofTelCode') }; };
const choisirMdp = async (t) => { await t.waitForSelector('#cofRejoindre:not([hidden])'); await t.fill('#cofRejMdp', MDP_KARIM); await t.fill('#cofRejMdp2', MDP_KARIM); await t.click('#cofRejoindre button.primaire'); await ouvert(t); await t.waitForFunction(() => syncEtat() && !syncEtat().premier); await pause(300); };
async function rejoindre(t, lien) { await t.goto(lien); await t.waitForSelector('#cofInvitation:not([hidden])'); await t.click('#cofInvContinuer'); await choisirMdp(t); await fermer(t); }
// Tout ce que le téléphone contient : mémoire de l'appli, stockage du navigateur, coffre (déchiffré par l'appli elle-même)
const contenu = (t) => t.evaluate(() => JSON.stringify([clients, vehicules, depenses, societe, ['mgp-sync', 'mgp-sync-attente', 'mgp-sync-photo', 'eas-clients-v1', 'eas-vehicules-v1', 'eas-depenses', 'eas-compteurs', 'mgp-corbeille'].map((k) => localStorage.getItem(k)), document.body.innerText]));
const coffre = (t) => t.evaluate(() => new Promise((ok) => { const r = indexedDB.open('mgp-coffre'); r.onsuccess = () => { const q = r.result.transaction('d').objectStore('d').getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result); }; }; }));
const SECRETS = ['6543', '321', '1212', 'Loyer', 'numPolice', 'police-20', '@exemple.fr'];
const trace = (texte, secrets) => secrets.filter((s) => texte.includes(s));
const vehicule = (p, id) => p.evaluate((x) => vehicules.find((v) => v.id === x), id);
const enregistrerV = async (t, id, champs) => { await fermer(t); await t.evaluate((x) => ouvrirVehicule(x), id); for (const [k, v] of Object.entries(champs)) await t.fill(`#formVehicule [name=${k}]`, v); await t.click('#formVehicule button[value=ok]'); await pause(400); };

const PARTIES = {
  // Invitation, travail courant, hors ligne, conflits
  async travail(b) {
    const ok = verifier('travail'), p = await garage(b, 'travail@exemple.fr');
    await embaucher(p, 'Karim', ['clients', 'vehicules', 'documents', 'ventes']);
    await fiche(p, 'Karim'); ok('le patron voit « Inviter sur son téléphone »', /Inviter/.test(await p.innerText('#cofTelInviter'))); await p.locator('#cofEmpTel').scrollIntoViewIfNeeded(); await image(p, '01-patron-fiche-employe');
    const i = await inviter(p); ok('lien et code affichés', /#invitation=[A-Z2-9]{12}$/.test(i.lien) && /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(i.code), i); await image(p, '02-patron-invitation');
    await p.click('#cofTelFini'); await p.waitForFunction(() => /pas encore utilisée/.test(cofTelEtat.textContent)); ok('invitation en attente indiquée', true);

    const t = await appareil(b, ANDROID);
    await t.goto(i.lien); await t.waitForSelector('#cofInvitation:not([hidden])');
    ok('code rempli par le lien, effacé de l’adresse', await t.inputValue('#cofInvCode') === i.code && !t.url().includes('invitation'), t.url()); await image(t, '03-employe-code');
    await t.click('#cofInvContinuer'); await t.waitForSelector('#cofRejoindre:not([hidden])'); ok('prénom et garage reconnus', /Karim/.test(await t.innerText('#cofRejTitre')) && /Garage Essai/.test(await t.innerText('#cofRejTexte')));
    await t.fill('#cofRejMdp', 'court'); await t.fill('#cofRejMdp2', 'court'); await t.click('#cofRejoindre button.primaire'); ok('mot de passe trop court refusé', /8 caractères/.test(await t.innerText('#cofRejoindre .cof-msg'))); await image(t, '04-employe-mot-de-passe');
    await choisirMdp(t); await image(t, '05-employe-bienvenue'); await fermer(t);
    ok('les fiches sont là', await t.evaluate(() => clients.length === 2 && vehicules.length === 2 && vehicules.find((v) => v.id === 'v1').prixVente === 8765 && societe.nom === 'Garage Essai'));
    ok('aucun prix d’achat, frais, dépense ni n° de police sur le téléphone', !trace(await contenu(t), SECRETS).length, trace(await contenu(t), SECRETS));
    ok('ni dans ce que le serveur a envoyé', !trace(t.context().recu, [...SECRETS, 'prixAchat', 'frais']).length, trace(t.context().recu, [...SECRETS, 'prixAchat', 'frais']));
    await image(t, '06-employe-aujourdhui');
    ok('onglet Compta absent', await t.locator('[data-vue=compta]').isHidden());
    await t.click('[data-vue=vehicules]'); await image(t, '07-employe-vehicules'); ok('pas de marge affichée', !/Achat|Marge|Frais/.test(await t.innerText('#listeV')));
    await t.evaluate(() => ouvrirVehicule('v1')); await image(t, '08-employe-fiche-vehicule');
    ok('fiche véhicule : ni supprimer, ni prix d’achat', await t.locator('#btnSupprimerV').isHidden() && await t.locator('#formVehicule [name=prixAchat]').isHidden());
    ok('rien ne déborde sur 384 px', await t.evaluate(() => document.querySelector('#dlgVehicule').scrollWidth <= innerWidth && document.documentElement.scrollWidth <= innerWidth));
    await fermer(t); await t.evaluate(() => ouvrirFiche('cA')); ok('fiche client : pas de suppression', await t.locator('#btnSupprimer').isHidden()); await fermer(t);
    await t.click('#btnMenu'); await image(t, '09-employe-parametres');
    const menu = await t.innerText('#dlgMenu'); ok('paramètres : rien de réservé au propriétaire', !/Mes employés|Ma société|Exporter|sauvegarde|Synchroniser mes|abonnement/i.test(menu) && /Fiches du garage À jour/.test(menu.replace(/\s+/g, ' ')), menu); await fermer(t);

    // Travail courant
    await enregistrerV(t, 'v1', { km: '62000', notes: 'Pneus vérifiés' }); await synchro(t); await synchro(p);
    let v = await vehicule(p, 'v1'); ok('sa modification arrive chez le patron, prix d’achat et frais intacts', v.km === 62000 && v.notes === 'Pneus vérifiés' && v.prixAchat === 6543 && v.frais[0].montant === 321 && !!v.numPolice, v);
    await t.evaluate(() => { clients.push({ id: idNouveau(), creeLe: new Date().toISOString(), nom: 'NOUVEAU', prenom: 'Client', tel: '+33639980009', historique: [] }); enregistrer(); }); await synchro(t); await synchro(p);
    ok('son nouveau client aussi', await p.evaluate(() => clients.some((c) => c.nom === 'NOUVEAU')));
    // Reprise : le montant part au serveur et ne revient pas
    await t.evaluate(() => { ouvrirVehicule('v2'); }); await t.fill('#formVehicule [name=repriseDesc]', 'Fiat Panda GH-789-JK'); await t.fill('#formVehicule [name=repriseMontant]', '1450'); await t.click('#btnCreerReprise'); await t.click('#formVehicule button[value=ok]'); await pause(400); await synchro(t); await synchro(p);
    ok('reprise : prix d’achat chez le patron', await p.evaluate(() => vehicules.find((x) => x.marque === 'Fiat')?.prixAchat === 1450)); ok('reprise : il n’est plus dans la fiche du téléphone', await t.evaluate(() => vehicules.find((x) => x.marque === 'Fiat') && !vehicules.find((x) => x.marque === 'Fiat').prixAchat && !JSON.parse(localStorage.getItem('mgp-sync-attente') || '{}')['vehicules|' + vehicules.find((x) => x.marque === 'Fiat').id]));
    // Facture : brouillon seulement
    await t.click('[data-vue=documents]'); await t.selectOption('#docVehicule', 'v2'); await t.click('[data-doc=facture]'); ok('facture : réservée au propriétaire, brouillon proposé', /Seul le propriétaire/.test(await dialogue(t))); await t.click('.mgp-bas button'); await t.waitForSelector('#dlgApercu[open]'); ok('le brouillon s’affiche', /BROUILLON/.test(await t.innerText('#feuille'))); await image(t, '10-employe-brouillon'); await fermer(t);
    // Suppression forcée depuis la page elle-même
    await t.evaluate(() => { vehicules = vehicules.filter((x) => x.id !== 'v1'); enregistrerVehicules(); }); await synchro(t);
    ok('suppression forcée : refusée, la fiche revient', /pas été acceptée/.test(await dialogue(t)) && !!(await vehicule(t, 'v1'))); await fermer(t); await synchro(p); ok('et rien n’a bougé chez le patron', !!(await vehicule(p, 'v1')));

    // Hors ligne ; le patron change un prix d'achat pendant ce temps : pas de fausse alerte
    await t.context().setOffline(true); await enregistrerV(t, 'v1', { couleur: 'Bleu' }); await synchro(t);
    await t.click('#btnMenu'); ok('hors ligne : modification gardée et annoncée', /Hors connexion.*1 modification à envoyer/.test((await t.innerText('#mSyncEmployeTexte')))); await image(t, '11-employe-hors-ligne'); await fermer(t);
    await p.evaluate(() => { vehicules.find((x) => x.id === 'v1').prixAchat = 6000; enregistrerVehicules(); }); await synchro(p);
    // L'appli s'ouvre sans Internet, avec son mot de passe
    await t.evaluate(() => COFFRE.toutRange()); await t.reload(); await t.waitForSelector('#cofOuvrir:not([hidden])'); ok('sans Internet : l’appli s’ouvre, au nom de l’employé', /Bonjour Karim/.test(await t.innerText('#cofOuvrir')) && await t.locator('#cofEmail').isHidden()); await image(t, '12-employe-ouverture');
    await t.fill('#cofMdp', 'mauvais-mot'); await t.click('#cofOuvrir button.primaire'); await t.waitForFunction(() => /incorrect/.test(document.querySelector('#cofOuvrir .cof-msg').textContent)); ok('mauvais mot de passe refusé', true);
    await t.fill('#cofMdp', MDP_KARIM); await t.click('#cofOuvrir button.primaire'); await ouvert(t); ok('sa modification est toujours là', (await vehicule(t, 'v1')).couleur === 'Bleu');
    await t.context().setOffline(false); await synchro(t); await synchro(p); v = await vehicule(p, 'v1');
    ok('retour d’Internet : les deux modifications sont gardées, sans question', v.couleur === 'Bleu' && v.prixAchat === 6000 && !(await t.evaluate(() => syncConflits().length)), v);
    // Vrai conflit : la même information changée des deux côtés
    await t.context().setOffline(true); await enregistrerV(t, 'v1', { couleur: 'Vert' });
    await p.evaluate(() => { Object.assign(vehicules.find((x) => x.id === 'v1'), { couleur: 'Rouge', prixAchat: 5999 }); enregistrerVehicules(); }); await synchro(p);
    await t.context().setOffline(false); await synchro(t); ok('conflit annoncé à l’employé', /deux appareils/.test(await t.innerText('#bandeauSync')));
    await t.click('#bandeauSyncBtn'); const choix = await dialogue(t); await image(t, '13-employe-conflit'); ok('il compare sans voir le prix d’achat', /Vert/.test(choix) && /Rouge/.test(choix) && !/achat|5999|frais/i.test(choix), choix);
    await t.locator('.mgp-choix button').first().click(); await pause(600); await synchro(t); await synchro(p); v = await vehicule(p, 'v1'); ok('sa version gardée, le prix d’achat du patron aussi', v.couleur === 'Vert' && v.prixAchat === 5999, v);
    ok('toujours aucun secret sur le téléphone', !trace(await contenu(t) + t.context().recu, [...SECRETS, '5999', '6000,']).length, trace(await contenu(t) + t.context().recu, [...SECRETS, '5999']));
    for (const [nom, x] of [['patron', p], ['employé', t]]) ok('aucune erreur, ' + nom, !x.context().erreurs.length, x.context().erreurs);
  },

  // Droits changés, téléphone perdu, employé parti
  async retrait(b) {
    const ok = verifier('retrait'), p = await garage(b, 'retrait@exemple.fr');
    await embaucher(p, 'Karim', ['clients', 'vehicules', 'ventes', 'compta']); await fiche(p, 'Karim'); let i = await inviter(p); await p.click('#cofTelFini');
    const t = await appareil(b, ANDROID); await rejoindre(t, i.lien);
    ok('avec Compta : prix d’achat et dépenses visibles', await t.evaluate(() => vehicules.find((v) => v.id === 'v1').prixAchat === 6543 && depenses.length === 1));
    await t.evaluate(() => { changerVue('compta'); ouvrirDepense('d1'); }); ok('dépense : pas de bouton Supprimer', await t.locator('#btnSupprimerD').isHidden()); await fermer(t);
    await t.evaluate(() => COFFRE.toutRange());
    // Droits réduits depuis la fiche de l'employé
    await fiche(p, 'Karim'); ok('téléphone connecté indiqué', /Connecté : Chrome · Android/.test(await p.innerText('#cofTelEtat'))); await p.locator('#cofEmpTel').scrollIntoViewIfNeeded(); await image(p, '14-patron-telephone-connecte');
    await p.setChecked('#cofEmploye [value=compta]', false); await p.setChecked('#cofEmploye [value=ventes]', false); await p.setChecked('#cofEmploye [value=documents]', true); await p.click('#cofEmploye button.primaire'); await p.waitForFunction(() => /enregistré/.test(document.querySelector('#cofEmployes .cof-msg').textContent));
    t.context().recu = ''; await synchro(t); ok('l’employé est prévenu', /propriétaire a changé/.test(await dialogue(t))); await fermer(t);
    const reste = trace(await contenu(t) + t.context().recu, ['6543', '321', '1212', '8765', '7777', '9999']); ok('prix et dépenses disparus du téléphone', !reste.length, reste);
    await t.evaluate(() => COFFRE.toutRange()); let cles = await coffre(t); ok('et du stockage', !cles.some((k) => /argent|ventes|depenses/.test(k)), cles);
    ok('les autres fiches sont revenues', await t.evaluate(() => vehicules.length === 2 && clients.length === 2 && !document.querySelector('[data-vue=documents]').hidden && document.querySelector('[data-vue=compta]').hidden));
    await t.click('[data-vue=vehicules]'); await image(t, '15-employe-sans-prix');
    await enregistrerV(t, 'v1', { km: '63000' }); await synchro(t); await synchro(p); let v = await vehicule(p, 'v1'); ok('sans les prix : sa modification n’efface aucun montant', v.km === 63000 && v.prixVente === 8765 && v.prixAchat === 6543 && v.frais.length === 1, v);
    await t.evaluate(() => ouvrirFiche('cA')); await t.fill('#formClient [name=notes]', 'Rappelée'); await t.click('#formClient button[value=ok]'); await pause(400); await synchro(t); await synchro(p); ok('budget du client conservé', await p.evaluate(() => { const c = clients.find((x) => x.id === 'cA'); return c.prix === 9999 && c.notes === 'Rappelée'; }));

    // Sept jours sans Internet
    await t.context().setOffline(true); await t.evaluate(() => { localStorage.setItem('mgp-sync', JSON.stringify({ ...syncEtat(), derniere: new Date(Date.now() - 8 * 86400000).toISOString() })); }); await synchro(t);
    ok('8 jours sans Internet : écran bloqué', await t.locator('#cofInfo').isVisible() && await t.evaluate(() => document.documentElement.classList.contains('verrouille'))); await image(t, '16-employe-sans-internet');
    await t.context().setOffline(false); await t.click('#cofInfoBouton').catch(() => {}); await ouvert(t); ok('Internet revenu : l’appli se rouvre', true);

    // Téléphone perdu
    await fiche(p, 'Karim'); await p.click('#cofTelCouper'); ok('le patron est prévenu de l’effet', /effacées dès qu’il aura Internet/.test(await dialogue(p))); await p.locator('.mgp-bas button').last().click(); await p.waitForFunction(() => /propre téléphone/.test(cofTelEtat.textContent)); ok('téléphone déconnecté', true);
    await synchro(t); await t.waitForFunction(() => document.querySelector('#cofInfoTitre')?.textContent === 'Accès retiré'); await image(t, '17-employe-acces-retire');
    cles = await coffre(t); ok('tout est effacé du téléphone', !cles.length && !(await t.evaluate(() => Object.keys(localStorage).some((k) => /^eas-(clients|vehicules|depenses|societe)|mgp-sync|mgp-coffre/.test(k)))), cles);
    // Nouvelle invitation, code tapé à la main
    i = await inviter(p); await t.click('#cofInfoBouton'); await t.waitForSelector('#dlgLicence[open]'); await image(t, '18-employe-premiere-ouverture'); await t.click('#licEmploye'); await t.waitForSelector('#cofInvitation:not([hidden])');
    await t.fill('#cofInvCode', 'aaaa-bbbb-cccc'); await t.click('#cofInvContinuer'); await t.waitForFunction(() => /pas valable/.test(document.querySelector('#cofInvitation .cof-msg').textContent)); ok('mauvais code refusé', true);
    await t.fill('#cofInvCode', i.code.toLowerCase()); await t.click('#cofInvContinuer'); await choisirMdp(t); await fermer(t); ok('nouvelle invitation : les fiches reviennent', await t.evaluate(() => vehicules.length === 2));
    // Mot de passe oublié : une nouvelle invitation le remplace
    await p.click('#cofTelFini'); await p.waitForFunction(() => /Connecté/.test(cofTelEtat.textContent)); i = await inviter(p); await t.evaluate(() => COFFRE.toutRange()); await t.reload(); await t.waitForSelector('#cofOuvrir:not([hidden])'); await t.click('#cofOublie'); await t.waitForSelector('#cofInvitation:not([hidden])');
    await t.fill('#cofInvCode', i.code); await t.click('#cofInvContinuer'); await t.waitForSelector('#cofRejRemplace:not([hidden])'); await choisirMdp(t); await fermer(t); ok('mot de passe oublié : réglé par une nouvelle invitation', await t.evaluate(() => vehicules.length === 2));

    // Parti, alors que le patron n'a pas Internet : l'ordre part dès que possible
    await p.click('#cofTelFini'); await p.waitForFunction(() => /Connecté/.test(cofTelEtat.textContent)); await p.context().setOffline(true); await p.click('#cofEmpRetirer'); await p.locator('.mgp-bas button').last().click(); await p.waitForFunction(() => /garde l’ancien accès/.test(document.querySelector('#cofEmployes .cof-msg').textContent)); await image(p, '19-patron-retrait-sans-internet');
    ok('sans Internet : le patron est averti que l’accès n’est pas encore coupé', true); await synchro(t); ok('l’employé a encore accès', await t.evaluate(() => !!syncEtat()));
    await p.context().setOffline(false); await p.click('#cofEmployes [data-cof-fermer]'); await synchro(p); await pause(500); await synchro(t); await t.waitForFunction(() => document.querySelector('#cofInfoTitre')?.textContent === 'Accès retiré'); ok('Internet revenu : accès coupé, téléphone vidé', !(await coffre(t)).length);
    for (const [nom, x] of [['patron', p], ['employé', t]]) ok('aucune erreur, ' + nom, !x.context().erreurs.length, x.context().erreurs);
  },

  // iPhone, appareil du patron, abonnement terminé, deux garages, liste des appareils
  async divers(b) {
    const ok = verifier('divers'), p = await garage(b, 'divers@exemple.fr');
    await embaucher(p, 'Zoé', ['vehicules']); await fiche(p, 'Zoé'); let i = await inviter(p);
    const ip = await appareil(b, IPHONE); await ip.goto(i.lien); await ip.waitForSelector('#cofInvIphone:not([hidden])'); ok('iPhone : installer d’abord, avec le code à retenir', (await ip.innerText('#cofInvCodeIphone')) === i.code); await image(ip, '20-iphone-invitation');
    ok('iPhone : rien ne déborde', await ip.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    // Le lien ouvert sur l'ordinateur du patron ne touche à rien
    await p.click('#cofTelFini'); await p.evaluate(() => COFFRE.toutRange()); await p.goto('about:blank'); await p.goto(i.lien); await p.waitForFunction(() => /contient déjà un garage/.test(document.querySelector('#cofInfoTitre').textContent)); ok('lien ouvert chez le patron : refusé, données gardées', (await coffre(p)).length > 5); await image(p, '21-patron-lien-refuse');
    await p.click('#cofInfoBouton'); await p.waitForSelector('#cofOuvrir:not([hidden])'); await p.fill('#cofMdp', MDP); await p.selectOption('#cofQui', 'proprio'); await p.click('#cofOuvrir button.primaire'); await ouvert(p); ok('et le patron rouvre son appli', await p.evaluate(() => vehicules.length === 2));
    // Droit Véhicules seul
    const t = await appareil(b, ANDROID); await rejoindre(t, i.lien); const c = await contenu(t) + t.context().recu, vus = trace(c, [...SECRETS, '8765', '7777', '9999', 'FR76', '3 rue Test', 'X123']); ok('Véhicules seul : ni prix, ni adresse des clients, ni IBAN', !vus.length, vus);
    ok('il peut quand même choisir le vendeur', await t.evaluate(() => { ouvrirVehicule('v1'); return document.querySelector('#formVehicule [name=vendeurId]').selectedOptions[0].textContent.includes('VENDEUR'); })); await fermer(t);
    // Liste des appareils du patron
    await p.evaluate(() => ouvrirSync()); await p.waitForSelector('.sync-appareil'); ok('appareils : téléphone de Zoé reconnaissable', /Téléphone de Zoé/.test(await p.innerText('#syncListeAppareils'))); await image(p, '22-patron-appareils'); await fermer(p);
    // Sans synchronisation, l'invitation explique quoi faire
    const seul = await p.evaluate(async () => { const e = syncEtat(); localStorage.setItem('mgp-sync', JSON.stringify({ ...e, jeton: '' })); document.querySelector('#mEmployes').click(); await new Promise((r) => setTimeout(r, 300)); document.querySelector('.cof-employe').click(); await new Promise((r) => setTimeout(r, 300)); const x = [document.querySelector('#cofTelEtat').textContent, document.querySelector('#cofTelInviter').hidden]; localStorage.setItem('mgp-sync', JSON.stringify(e)); return x; });
    ok('sans synchronisation : explication, pas de bouton', /activez d’abord la synchronisation/.test(seul[0]) && seul[1], seul);
    // Abonnement du garage terminé (réponse du serveur simulée)
    await t.route('**/sync', (r) => r.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'application/json', body: '{"ok":false,"erreur":"abonnement"}' })); await synchro(t); ok('abonnement terminé : consultation seule', await t.evaluate(() => lectureSeule() && !document.querySelector('#finAbo').hidden) && /Prévenez le propriétaire/.test(await t.innerText('#finAbo'))); await image(t, '23-employe-abonnement-termine');
    await t.unroute('**/sync'); await synchro(t); ok('abonnement repris : tout remarche', await t.evaluate(() => !lectureSeule() && document.querySelector('#finAbo').hidden));
    for (const [nom, x] of [['patron', p], ['employé', t], ['iPhone', ip]]) ok('aucune erreur, ' + nom, !x.context().erreurs.length, x.context().erreurs);
  },
};

(async () => {
  const arreter = await serveurs(), debut = Date.now(), voulues = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'chrome', headless: true });
  const garde = setTimeout(() => { console.log('ÉCHEC  délai de 110 s dépassé'); arreter(); process.exit(2); }, 110000);
  try {
    await Promise.all(Object.entries(PARTIES).filter(([n]) => !voulues.length || voulues.includes(n)).map(([n, f]) => f(b).catch((e) => { rates++; console.log('ÉCHEC  ' + n + ' · arrêt : ' + e.stack.split('\n').slice(0, 6).join(' | ')); })));
  } finally { clearTimeout(garde); await b.close(); arreter(); }
  console.log(`${faits - rates} vérifications bonnes, ${rates} ratée${rates > 1 ? 's' : ''}, en ${Math.round((Date.now() - debut) / 1000)} s`);
  process.exit(rates ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
