'use strict';
/* Icône au trait (jeu Lucide intégré en haut de index.html) */
const ic = (nom) => `<svg class="ic" aria-hidden="true"><use href="#i-${nom}"/></svg>`;
/* Elite Autos Signature – fichier clients.
   Les données restent sur l'appareil (localStorage). Rien n'est envoyé sur Internet. */

// Lien direct vers le mode test : …/?test (pratique pour faire essayer l'appli).
if (new URLSearchParams(location.search).has('test')) {
  localStorage.setItem('eas-mode-test', '1');
  history.replaceState(null, '', location.pathname);
}
// Retour de Stripe après l'inscription : …/?abonne → appli vierge (vrais clients) et fenêtre d'activation ouverte.
const VIENT_DE_SABONNER = new URLSearchParams(location.search).has('abonne');
if (VIENT_DE_SABONNER) {
  localStorage.setItem('eas-mode-test', '0');
  history.replaceState(null, '', location.pathname);
}
// L'appli s'ouvre vierge (vrais clients). Le mode test se choisit : bouton « Juste essayer » ou lien …/?test.
const TEST_PAR_DEFAUT = false;
const choixTest = localStorage.getItem('eas-mode-test');
const MODE_TEST = choixTest === '1' || (choixTest === null && TEST_PAR_DEFAUT);
const CLE = MODE_TEST ? 'eas-clients-test' : 'eas-clients-v1';
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

let clients = charger();
let filtre = 'tous';
let enEdition = null; // id du client ouvert dans la fiche
let vue = 'aujourdhui'; // onglet affiché : aujourdhui, clients ou vehicules

/* ---------- Stockage ---------- */
function charger() {
  try { return JSON.parse(localStorage.getItem(CLE)) || []; } catch { return []; }
}
function enregistrer() {
  localStorage.setItem(CLE, JSON.stringify(clients));
  numeroterPolice(); // nom, adresse ou pièce d'identité d'un vendeur : le registre suit
  rafraichir();
}
/* Réaffiche l'onglet ouvert */
function rafraichir() {
  if (vue === 'aujourdhui') rendreAujourdhui();
  else if (vue === 'vehicules') rendreVehicules();
  else if (vue === 'documents') rendreDocuments();
  else if (vue === 'compta') rendreCompta();
  else rendre();
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- Outils ---------- */
const idNouveau = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sansAccent = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dateFr = (iso) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};
const dateHeureFr = (iso) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('visible'), 2600);
}

// Grand message au centre de l'écran (moments importants : bienvenue, activation). Un clic le ferme.
function grandMessage(titre, texte) {
  let m = $('#grandMessage');
  if (!m) {
    m = document.createElement('div');
    m.id = 'grandMessage'; m.className = 'grand-message'; m.setAttribute('role', 'status');
    m.addEventListener('click', () => m.classList.remove('visible'));
    document.body.append(m);
  }
  m.innerHTML = `<div class="gm-carte"><div class="gm-icone">${ic('circle-check')}</div><b>${esc(titre)}</b>${texte ? `<p>${esc(texte)}</p>` : ''}</div>`;
  requestAnimationFrame(() => m.classList.add('visible'));
  clearTimeout(grandMessage.t);
  grandMessage.t = setTimeout(() => m.classList.remove('visible'), 4500);
}

const prixFr = (n) => { const x = Number(n); return x.toLocaleString('fr-FR', Number.isInteger(Math.round(x * 100) / 100) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'; };
const libellePrix = (type) => ({ acheteur: 'Budget', vendeur: 'Prix demandé' }[type] || 'Prix');
const lirePrix = (s) => {
  let t = String(s).replace(/[^\d,.]/g, '');
  if (/\.\d{3}(\D|$)/.test(t)) t = t.replace(/\./g, ''); // 8.500 = huit mille cinq cents
  const n = Number(t.replace(',', '.'));
  return n > 0 ? Math.round(n) : '';
};

/* Numéro au format international (+33…) pour le lien d'appel. */
function telInternational(brut) {
  let s = String(brut ?? '').trim();
  if (!s) return '';
  s = s.replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (s.startsWith('+')) return s;
  if (s.length === 10 && s.startsWith('0')) return '+33' + s.slice(1);
  if (s.length === 9 && /^[1-9]/.test(s)) return '+33' + s; // zéro perdu par Excel
  return s;
}
/* Numéro lisible : 06 12 34 56 78 pour la France. */
function telLisible(brut) {
  const i = telInternational(brut);
  if (i.startsWith('+33') && i.length === 12) return ('0' + i.slice(3)).replace(/(\d{2})(?=\d)/g, '$1 ');
  return String(brut ?? '').trim();
}

/* Carte d'un client (liste Clients et onglet Aujourd'hui) */
function carteClient(c) {
  const intl = telInternational(c.tel);
  const badges = [];
  if (c.type) badges.push(`<span class="badge b-${esc(c.type)}">${esc(c.type[0].toUpperCase() + c.type.slice(1))}</span>`);
  if (c.rappel) {
    const retard = c.rappel < aujourdhui();
    const auj = c.rappel === aujourdhui();
    badges.push(`<span class="badge ${retard ? 'b-retard' : 'b-rappel'}">${ic('bell')} ${auj ? "Aujourd'hui" : (retard ? 'En retard · ' : '') + dateFr(c.rappel)}</span>`);
    if (estARappeler(c)) {
      badges.push(`<span class="rappel-actions">
        <button class="mini fait" data-action="rappel-fait" title="Le rappel est fait : il sort de la liste">${ic('check')} Fait</button>
        <button class="mini" data-action="reporter" title="Choisir une nouvelle date de rappel">${ic('calendar-clock')} Reporter</button>
      </span>`);
    }
  }
  const infos = [
    c.vehicule ? `${ic('car')} ${esc(c.vehicule)}` : '',
    c.prix ? `${ic('euro')} ${libellePrix(c.type)} : <b>${prixFr(c.prix)}</b>` : '',
    c.ville ? `${ic('map-pin')} ${esc(c.ville)}` : '',
    c.dernierContact ? `Dernier appel : ${dateFr(c.dernierContact)}` : '',
  ].filter(Boolean).map((x) => `<span>${x}</span>`).join('');
  const wa = intl.startsWith('+') ? `<a class="wa" href="https://wa.me/${intl.slice(1)}" target="_blank" rel="noopener" title="Appeler ou écrire sur WhatsApp">${ic('message-circle')}<span class="b-txt">WhatsApp</span></a>` : '';
  return `<div class="client${c.type ? ` c-${esc(c.type)}` : ''}" data-id="${esc(c.id)}">
    <div><span class="nom" data-action="ouvrir">${esc((c.nom || '').toUpperCase())} ${esc(c.prenom || '')}</span> ${badges.join(' ')}</div>
    <div class="actions">
      ${intl ? `<a class="appel" href="tel:${esc(intl)}" data-action="appel" title="Appel normal depuis votre téléphone">${ic('phone')} <span class="b-txt">${esc(telLisible(c.tel))}</span></a>` : ''}
      ${wa}
      <button class="btn" data-action="ouvrir" aria-label="Modifier la fiche client" title="Ouvrir la fiche">${ic('pencil')}</button>
    </div>
    <div class="infos">${infos}</div>
  </div>`;
}

/* ---------- Affichage de la liste ---------- */
function estARappeler(c) { return c.rappel && c.rappel <= aujourdhui(); }

function afficherPage(zone,liste,taille,critere,carte,rafraichirListe) {
  const etat = zone.dataset;
  if (etat.critere !== critere) { etat.critere = critere; etat.page = '0'; }
  const pages = Math.ceil(liste.length / taille);
  const page = Math.min(Number(etat.page)||0,Math.max(0,pages-1));
  etat.page = String(page);
  const debut = page*taille;
  zone.innerHTML = liste.slice(debut,debut+taille).map(carte).join('');
  if (pages <= 1) return;
  const nav = document.createElement('div');
  nav.className = 'pagination';
  function bouton(label,cible) {
    const b = document.createElement('button');
    b.className = 'btn'; b.type = 'button'; b.textContent = label;
    b.disabled = cible<0 || cible>=pages;
    b.onclick = () => {
      etat.page = String(cible);
      rafraichirListe();
      zone.scrollIntoView({block:'start'});
      zone.querySelector('[data-action="ouvrir"],[data-action="ouvrirV"]')?.closest('.client')?.querySelector('button')?.focus({preventScroll:true});
    };
    return b;
  }
  const info = document.createElement('span');
  info.textContent = (page+1)+' / '+pages;
  nav.append(bouton('Précédent',page-1),info,bouton('Suivant',page+1));
  zone.append(nav);
}

function rendre() {
  const q = sansAccent($('#recherche').value.trim());
  const qChiffres = q.replace(/\D/g, '');
  let liste = clients.filter((c) => {
    if (filtre === 'rappel' && !estARappeler(c)) return false;
    if (['acheteur', 'vendeur', 'prospect'].includes(filtre) && c.type !== filtre) return false;
    if (!q) return true;
    const texte = sansAccent([c.nom, c.prenom, c.ville, c.vehicule, c.notes, c.email, c.prix].join(' '));
    if (texte.includes(q)) return true;
    if (qChiffres.length >= 3) {
      const tels = [c.tel, c.tel2].map((t) => String(t || '').replace(/\D/g, '') + ' ' + telLisible(t).replace(/\D/g, '')).join(' ');
      if (tels.includes(qChiffres)) return true;
    }
    return false;
  });

  const noms = new Map(liste.map(c=>[c,sansAccent(c.nom + ' ' + c.prenom)]));
  liste.sort((a, b) => {
    if (filtre === 'rappel') return (a.rappel || '').localeCompare(b.rappel || '');
    return noms.get(a).localeCompare(noms.get(b));
  });

  $('#compteur').textContent = `${liste.length} client${liste.length > 1 ? 's' : ''}` + (liste.length !== clients.length ? ` sur ${clients.length}` : '');

  const nbRappel = clients.filter(estARappeler).length;
  const alerte = $('#alerteRappels');
  alerte.hidden = nbRappel === 0 || filtre === 'rappel';
  alerte.innerHTML = `${ic('bell')} ${nbRappel} client${nbRappel > 1 ? 's' : ''} à rappeler aujourd'hui — cliquez pour voir la liste`;

  const zone = $('#liste');
  if (clients.length === 0) {
    zone.innerHTML = `<div class="vide"><p><b>Aucun client pour l'instant.</b></p>
      <p>Importez votre fichier Excel ou ajoutez un premier client.</p>
      <button class="btn primaire proprio" data-action="importer">${ic('import')} Importer mon fichier Excel</button>
      <button class="btn" data-action="ajouter">${ic('plus')} Ajouter un client</button></div>`;
    return;
  }
  if (liste.length === 0) {
    zone.innerHTML = `<div class="vide">Aucun client ne correspond.</div>`;
    return;
  }

  afficherPage(zone,liste,50,filtre+'|'+q,carteClient,rendre);
}

/* ---------- Fiche client ---------- */
// Identité : utile pour le livre de police et les documents de vente
const CHAMPS_IDENTITE = ['siren', 'adresse', 'cp', 'naissance', 'pieceType', 'pieceNumero', 'pieceDate', 'pieceAutorite'];
function ouvrirFiche(id) {
  enEdition = id || null;
  const c = id ? clients.find((x) => x.id === id) : {};
  const f = $('#formClient');
  for (const champ of ['nom', 'prenom', 'tel', 'tel2', 'email', 'ville', 'type', 'rappel', 'vehicule', 'prix', 'notes', ...CHAMPS_IDENTITE]) {
    f.elements[champ].value = c[champ] || '';
  }
  if (id) f.elements.tel.value = telLisible(c.tel);
  for (const r of f.querySelectorAll('[name=type]')) r.checked = r.value === (c.type || '');
  $('#libellePrix').textContent = libellePrix(c.type) + ' (€)';
  $('#titreFiche').textContent = id ? `${(c.nom || '').toUpperCase()} ${c.prenom || ''}` : 'Nouveau client';
  $('#btnSupprimer').hidden = !id;
  $('#blocHistorique').hidden = !id;
  $('#hTexte').value = '';
  rendreHistorique(c);
  $('#dlgClient').showModal();
  if (!id) f.elements.nom.focus();
}

function rendreHistorique(c) {
  const h = (c.historique || []).slice().reverse();
  $('#hListe').innerHTML = h.length
    ? h.map((e) => `<div class="h-ligne"><b>${dateHeureFr(e.date)}</b>${esc(e.texte)}</div>`).join('')
    : '<p class="note">Rien pour l\'instant. Chaque appel passé depuis l\'appli est noté ici.</p>';
}

$('#dlgClient').addEventListener('close', async () => {
  if ($('#dlgClient').returnValue !== 'ok') return;
  const f = $('#formClient');
  const v = (n) => f.elements[n].value.trim();
  const donnees = {
    nom: v('nom'), prenom: v('prenom'), tel: telInternational(v('tel')) || v('tel'), tel2: v('tel2') ? telInternational(v('tel2')) : '',
    email: v('email'), ville: v('ville'), type: v('type'), rappel: v('rappel'), vehicule: v('vehicule'), prix: v('prix') ? Number(v('prix')) : '', notes: v('notes'),
    ...Object.fromEntries(CHAMPS_IDENTITE.map((k) => [k, v(k)])),
  };
  if (!COFFRE.droit('ventes')) delete donnees.prix; // budget caché à cet employé : il reste dans la fiche
  if (enEdition) {
    Object.assign(clients.find((x) => x.id === enEdition), donnees);
    toast('Fiche enregistrée');
  } else {
    const doublon = clients.find((x) => donnees.tel && telInternational(x.tel) === donnees.tel);
    if (doublon && !await GarageUI.confirmer(`Ce numéro existe déjà pour ${doublon.nom} ${doublon.prenom || ''}. Ajouter quand même ?`)) {
      $('#dlgClient').returnValue='annuler';
      $('#dlgClient').showModal();
      f.elements.tel.focus();
      return;
    }
    clients.push({ id: idNouveau(), creeLe: new Date().toISOString(), historique: [], ...donnees });
    toast('Client ajouté');
  }
  enregistrer();
});

$('#formClient').addEventListener('change', (e) => {
  if (e.target.name === 'type') $('#libellePrix').textContent = libellePrix(e.target.value) + ' (€)';
});

$('#hAjouter').addEventListener('click', () => {
  const texte = $('#hTexte').value.trim();
  if (!texte || !enEdition) return;
  const c = clients.find((x) => x.id === enEdition);
  (c.historique ||= []).push({ date: new Date().toISOString(), texte });
  $('#hTexte').value = '';
  enregistrer();
  rendreHistorique(c);
});
$('#hTexte').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#hAjouter').click(); } });

$('#btnSupprimer').addEventListener('click', async () => {
  const c = clients.find((x) => x.id === enEdition);
  if (!c) return;
  const lies = vehicules.filter((v) => v.vendeurId === c.id || v.acheteurId === c.id).length;
  if (!await GarageUI.confirmer(`Supprimer ${c.nom} ${c.prenom || ''} ?` + (lies ? `\nCe client est lié à ${lies} véhicule${lies > 1 ? 's' : ''}. Le livre de police et les factures gardent ses informations, mais la fiche du véhicule ne les affichera plus.` : ''))) return;
  versCorbeille('clients',c,c.nom);
  clients = clients.filter((x) => x.id !== enEdition);
  $('#dlgClient').close('supprime');
  enregistrer();
  toast('Client supprimé');
});

/* ---------- Événements de la liste ---------- */
function gererClicClient(e) {
  const cible = e.target.closest('[data-action]');
  if (!cible) return;
  const action = cible.dataset.action;
  const id = cible.closest('.client')?.dataset.id;
  if (action === 'ouvrir') ouvrirFiche(id);
  if (action === 'ajouter') ouvrirFiche(null);
  if (action === 'importer') $('#fichierImport').click();
  if (action === 'appel') {
    // Le lien tel: lance l'appel (Mobile connecté sur PC, le téléphone sur mobile). On note l'appel.
    const c = clients.find((x) => x.id === id);
    c.dernierContact = new Date().toISOString();
    (c.historique ||= []).push({ date: c.dernierContact, texte: '📞 Appel passé' });
    localStorage.setItem(CLE, JSON.stringify(clients));
    setTimeout(rafraichir, 300);
  }
  if (action === 'rappel-fait') {
    const c = clients.find((x) => x.id === id);
    c.rappel = '';
    (c.historique ||= []).push({ date: new Date().toISOString(), texte: '✓ Rappel fait' });
    enregistrer();
    toast(`Rappel fait : ${c.nom} ${c.prenom || ''}`);
  }
  if (action === 'reporter') ouvrirReport(id);
}
$('#liste').addEventListener('click', gererClicClient);

/* Reporter un rappel à la date choisie */
let enReport = null;
function ouvrirReport(id) {
  enReport = clients.find((x) => x.id === id);
  const d = new Date(); d.setDate(d.getDate() + 1);
  const demain = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  $('#reportNom').textContent = `${(enReport.nom || '').toUpperCase()} ${enReport.prenom || ''}`;
  $('#reportDate').min = demain;
  $('#reportDate').value = demain;
  $('#dlgReport').showModal();
  $('#reportDate').focus();
}
$('#reportValider').addEventListener('click', () => {
  const v = $('#reportDate').value;
  if (!v || !enReport) return;
  enReport.rappel = v;
  (enReport.historique ||= []).push({ date: new Date().toISOString(), texte: `Rappel reporté au ${dateFr(v)}` });
  $('#dlgReport').close();
  enregistrer();
  toast(`${enReport.nom} ${enReport.prenom || ''} : rappel reporté au ${dateFr(v)}`);
});

$('#recherche').addEventListener('input', () => { if (vue === 'clients') rendre(); });
$('#filtres').addEventListener('click', (e) => {
  const p = e.target.closest('.puce');
  if (!p) return;
  filtre = p.dataset.filtre;
  $$('.puce').forEach((x) => x.classList.toggle('actif', x === p));
  rendre();
});
$('#alerteRappels').addEventListener('click', () => $('[data-filtre="rappel"]').click());
$('#btnAjouter').addEventListener('click', () => (vue === 'vehicules' ? ouvrirVehicule(null) : vue === 'compta' ? ouvrirDepense(null) : ouvrirFiche(null)));
$('#btnPrive').addEventListener('click', () => $('#dlgPrive').showModal());
$('#btnMentions').addEventListener('click', () => $('#dlgMentions').showModal());
$('#mMentions').addEventListener('click', () => { $('#dlgMenu').close(); $('#dlgMentions').showModal(); });
$$('[data-fermer]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

/* ---------- Menu Fichier ---------- */
$('#btnMenu').addEventListener('click', () => {
  const taille = new Blob([localStorage.getItem(CLE) || '']).size;
  const derniere = localStorage.getItem(CLE + '-derniere-sauvegarde');
  $('#infoStockage').textContent = `${clients.length} clients enregistrés sur cet appareil (${Math.ceil(taille / 1024)} Ko). `
    + (derniere ? `Dernière sauvegarde : ${dateFr(derniere)}.` : 'Aucune sauvegarde faite pour l\'instant.');
  $('#dlgMenu').showModal();
});
$('#mImporter').addEventListener('click', () => { $('#dlgMenu').close(); $('#fichierImport').click(); });
$('#mRestaurer').addEventListener('click', () => { $('#dlgMenu').close(); $('#fichierRestaurer').click(); });

function telecharger(nom, contenu, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: nom });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- Sauvegardes ---------- */
const JOURS_RAPPEL_SAUVEGARDE = 7;
const contenuSauvegarde = () => JSON.stringify({ application: 'elite-autos-clients', version: 3, date: new Date().toISOString(), clients, vehicules, depenses, societe, compteurs: compteurs() }, null, 1);
const nomSauvegarde = () => `${MODE_TEST ? 'TEST-' : ''}sauvegarde-garage-${aujourdhui()}.json`;
function noterSauvegarde() {
  localStorage.setItem(CLE + '-derniere-sauvegarde',new Date().toISOString());
  window.dispatchEvent(new Event('mgp-sauvegarde'));
}

async function sauvegarderMaintenant() {
  if (!COFFRE.proprio()) return; // un employé n'a pas toutes les données : sa copie serait incomplète
  try {
    telecharger(nomSauvegarde(),await COFFRE.protegerSauvegarde(contenuSauvegarde()),'application/json');
  } catch {
    return GarageUI.informer('Impossible de préparer la sauvegarde. Gardez cette fenêtre ouverte, vérifiez l’espace disponible et réessayez.');
  }
  noterSauvegarde();
  majBandeauSauvegarde();
  toast('Sauvegarde téléchargée (dossier Téléchargements)');
}
$('#mSauvegarder').addEventListener('click', () => { $('#dlgMenu').close(); sauvegarderMaintenant(); });
$('#sauvMaintenant').addEventListener('click', sauvegarderMaintenant);

/* Sauvegarde automatique : le dossier choisi est mémorisé (IndexedDB) et l'appli y écrit
   un fichier par jour, mis à jour dès que les données changent. Chrome / Edge uniquement. */
const AUTO_DISPO = 'showDirectoryPicker' in window;
let dossierAuto = null, autoActive = false, dernierEcrit = '';
function baseAuto() {
  return new Promise((ok, ko) => { const r = indexedDB.open('eas-sauvegarde-auto', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
}
async function memoAuto(valeur) {
  const db = await baseAuto();
  return new Promise((ok) => { const t = db.transaction('h', 'readwrite'); valeur === undefined ? t.objectStore('h').get(CLE).onsuccess = (e) => ok(e.target.result) : (t.objectStore('h').put(valeur, CLE), t.oncomplete = () => ok(valeur)); });
}
async function ecrireAuto(forcer = false) {
  if (!dossierAuto || !autoActive || !COFFRE.proprio()) return;
  const contenu = contenuSauvegarde();
  const sansDate = contenu.replace(/"date": "[^"]*"/, '');
  if (!forcer && sansDate === dernierEcrit) return;
  try {
    const f = await dossierAuto.getFileHandle(nomSauvegarde(), { create: true });
    const w = await f.createWritable(); await w.write(await COFFRE.protegerSauvegarde(contenu)); await w.close();
    dernierEcrit = sansDate; noterSauvegarde(); majBandeauSauvegarde();
  } catch (e) { autoActive = false; majBandeauSauvegarde(); }
}
async function activerAuto(choisir) {
  try {
    if (choisir || !dossierAuto) { dossierAuto = await window.showDirectoryPicker({ id: 'sauvegarde-garage', mode: 'readwrite' }); await memoAuto(dossierAuto); }
    autoActive = (await dossierAuto.requestPermission({ mode: 'readwrite' })) === 'granted';
    if (autoActive) { await ecrireAuto(true); toast(`Sauvegarde automatique activée dans « ${dossierAuto.name} »`); }
  } catch { /* fenêtre fermée */ }
  majBandeauSauvegarde();
}
$('#mAuto').addEventListener('click', () => { $('#dlgMenu').close(); activerAuto(true); });
$('#sauvAuto').addEventListener('click', () => activerAuto(false));

function majBandeauSauvegarde() {
  const derniere = localStorage.getItem(CLE + '-derniere-sauvegarde');
  const jours = derniere ? Math.floor((Date.now() - new Date(derniere)) / 86400000) : null;
  const vide = !clients.length && !vehicules.length;
  let texte = '';
  if (dossierAuto && !autoActive) texte = `Sauvegarde automatique en pause : cliquez pour la réactiver (dossier « ${dossierAuto.name} »).`;
  else if (!autoActive && !vide && (jours === null || jours >= JOURS_RAPPEL_SAUVEGARDE))
    texte = jours === null ? 'Protégez vos données. Enregistrez une première copie sur un autre support.' : `Dernière sauvegarde il y a ${jours} jours.`;
  $('#bandeauSauv').hidden = MODE_TEST || !texte || !COFFRE.proprio();
  $('#texteSauv').textContent = texte;
  $('#sauvAuto').hidden = !AUTO_DISPO;
  $('#sauvAuto').innerHTML = dossierAuto ? `${ic('play')} Réactiver` : `${ic('folder-sync')} Sauvegarde automatique`;
  $('#mAuto').hidden = !AUTO_DISPO;
  $('#mAutoTitre').textContent = autoActive ? `Sauvegarde automatique : active (« ${dossierAuto.name} »)` : 'Sauvegarde automatique dans un dossier';
  if (autoActive) $('#mAutoTexte').textContent = 'Une copie par jour est rangée dans ce dossier. Cliquez pour choisir un autre dossier.';
}
// Attendre que tous les scripts (dont vehicules.js) soient chargés par coffre.js.
window.addEventListener('mgp-pret', async () => {
  if (AUTO_DISPO) {
    try {
      dossierAuto = (await memoAuto()) || null;
      if (dossierAuto) autoActive = (await dossierAuto.queryPermission({ mode: 'readwrite' })) === 'granted';
    } catch { dossierAuto = null; }
  }
  majBandeauSauvegarde();
  ecrireAuto();
});
setInterval(() => ecrireAuto(), 60000);
document.addEventListener('visibilitychange', () => { if (document.hidden) ecrireAuto(); });

const cleCorbeille = MODE_TEST ? 'mgp-corbeille-test' : 'mgp-corbeille';
function versCorbeille(type, fiche, nom) {
  if (!COFFRE.proprio() || !fiche) return;
  const liste = JSON.parse(localStorage.getItem(cleCorbeille) || '[]');
  liste.unshift({ type, fiche, nom, date:aujourdhui() });
  localStorage.setItem(cleCorbeille, JSON.stringify(liste.slice(0,50)));
}
$('#mCorbeille').addEventListener('click', async () => {
  if (!COFFRE.proprio()) return;
  const liste = JSON.parse(localStorage.getItem(cleCorbeille) || '[]');
  if (!liste.length) return GarageUI.informer('La corbeille est vide.');
  const choix = await GarageUI.choisir('Récupérer une fiche',liste.map((x,i)=>[x.nom || 'Sans nom',dateFr(x.date)+' · '+x.type,String(i+1)]));
  const i = Number(choix)-1;
  if (!liste[i]) return;
  const { type, fiche } = liste[i];
  const [tab, sauver] = {clients:[clients,enregistrer], vehicules:[vehicules,enregistrerVehicules], depenses:[depenses,enregistrerDepenses]}[type];
  if (tab.some(x => x.id === fiche.id)) return GarageUI.informer('Cette fiche existe déjà.');
  tab.push(fiche); sauver();
  liste.splice(i,1);
  localStorage.setItem(cleCorbeille, JSON.stringify(liste));
  toast('Fiche récupérée');
});

function preparerRestauration(actuel, d, fusion) {
  if (!Array.isArray(d?.clients)) throw Error('clients');
  const resultat = {}, lignes = [];
  for (const nom of ['clients','vehicules','depenses']) {
    const avant = actuel[nom], lot = d[nom] === undefined ? avant : d[nom];
    if (!Array.isArray(lot) || lot.some(x => typeof x?.id !== 'string' || !x.id || !/^[a-zA-Z0-9_-]{1,80}$/.test(x.id) || x.id in Object.prototype)
        || new Set(lot.map(x => x.id)).size !== lot.length) throw Error(nom);
    const ids = new Set(avant.map(x => x.id));
    const ajouts = lot.filter(x => !ids.has(x.id));
    const importes = new Map(lot.map(x => [x.id,x]));
    const retraits = avant.filter(x => !importes.has(x.id));
    const modifies = avant.filter(x => importes.has(x.id) && JSON.stringify(x) !== JSON.stringify(importes.get(x.id)));
    if (!fusion && nom === 'vehicules' && ([...retraits,...modifies].some(x => x.factureNo || x.facturesPassees) || retraits.some(x => x.numPolice))) throw Error('facture');
    resultat[nom] = fusion ? avant.concat(ajouts) : lot;
    lignes.push(nom + ' : +' + ajouts.length + ', ' + (fusion ? 'conservés ' + avant.length : 'modifiés ' + modifies.length + ', retirés ' + retraits.length));
  }
  for (const k of ['societe','compteurs']) if (d[k] !== undefined && (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k]))) throw Error(k);
  resultat.societe = fusion && Object.keys(actuel.societe).length ? actuel.societe : d.societe || actuel.societe;
  resultat.compteurs = {...actuel.compteurs};
  for (const [k,v] of Object.entries(d.compteurs || {})) {
    if (!Number.isSafeInteger(v) || v < 0 || k in Object.prototype) throw Error('compteurs');
    resultat.compteurs[k] = Math.max(v,resultat.compteurs[k] || 0);
  }
  return { resultat, resume:lignes.join('\n') };
}

let restaurationEnCours = false;
$('#fichierRestaurer').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f || !COFFRE.proprio() || restaurationEnCours) return;
  try {
    const d = await COFFRE.ouvrirSauvegarde(JSON.parse(await f.text()));
    if (!d) return;
    if (syncEnCours) await syncEnCours;
    restaurationEnCours = true;
    const choix = syncConnecte() ? '1' : await GarageUI.choisir('Restaurer la sauvegarde',[
      ['Fusionner','Ajouter les fiches absentes et conserver les fiches actuelles.','1'],
      ['Remplacer','Remplacer les listes présentes dans le fichier et les informations du garage.','2']
    ]);
    if (!['1','2'].includes(choix)) return;
    const avant = contenuSauvegarde();
    const {resultat, resume} = preparerRestauration(JSON.parse(avant),d,choix === '1');
    if (!await GarageUI.confirmer((choix === '1' ? 'Fusion sans suppression' : 'Remplacement') + '\n' + resume + '\nUne copie de sécurité sera téléchargée avant de continuer.')) return;
    const copie = await COFFRE.protegerSauvegarde(avant);
    const ancien = JSON.parse(avant);
    const maintenant = JSON.parse(contenuSauvegarde());
    if (['clients','vehicules','depenses','societe','compteurs'].some(k => JSON.stringify(ancien[k]) !== JSON.stringify(maintenant[k]))) throw Error('modification');
    telecharger('avant-restauration-' + Date.now() + '.json',copie,'application/json');
    const appliquer = obj => {
      for (const [k,cle] of Object.entries({clients:CLE,vehicules:CLE_V,depenses:CLE_DEPENSES,societe:CLE_SOCIETE,compteurs:CLE_COMPTEURS}))
        localStorage.setItem(cle,JSON.stringify(obj[k]));
    };
    try {
      appliquer(resultat);
      if (!(await COFFRE.toutRange())) throw Error('stockage');
    } catch { appliquer(ancien); throw Error('stockage'); }
    syncRafraichirAppli();
    majBandeauSauvegarde();
    toast('Sauvegarde restaurée');
  } catch (err) {
    GarageUI.informer(err.message === 'modification' ? 'Les fiches ont changé pendant la préparation. Relancez la restauration pour actualiser le récapitulatif.' :
      err.message === 'facture' ? 'Remplacement bloqué pour préserver les factures et le livre de police. Utilisez la fusion.' :
      err.message === 'stockage' ? 'Écriture impossible. Vérifiez le stockage et conservez la copie de sécurité.' :
      'Restauration interrompue. Vérifiez le fichier et réessayez sans modifier les données.');
  } finally { restaurationEnCours = false; }
});

const COLONNES_EXPORT = [['nom', 'Nom'], ['prenom', 'Prénom'], ['tel', 'Téléphone'], ['tel2', 'Autre téléphone'], ['email', 'E-mail'], ['ville', 'Ville'],
  ['type', 'Type'], ['vehicule', 'Véhicule'], ['prix', 'Prix / budget (€)'], ['rappel', 'À rappeler le'], ['dernierContact', 'Dernier appel'], ['notes', 'Notes']];

$('#mExporter').addEventListener('click', () => {
  const cellule = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lignes = [COLONNES_EXPORT.map((c) => c[1]).join(';')];
  for (const c of clients) {
    lignes.push(COLONNES_EXPORT.map(([k]) => {
      if (k === 'tel' || k === 'tel2') return cellule(telLisible(c[k]));
      if (k === 'dernierContact' || k === 'rappel') return cellule(c[k] ? dateFr(c[k]) : '');
      return cellule(c[k]);
    }).join(';'));
  }
  telecharger(`clients-${aujourdhui()}.csv`, '﻿' + lignes.join('\r\n'), 'text/csv;charset=utf-8');
  $('#dlgMenu').close();
  toast('Fichier Excel téléchargé');
});

/* ---------- Import Excel / CSV ---------- */
const CHAMPS_IMPORT = [
  ['nom', 'Nom', /^(nom|name|nom ?client|client|nom de famille|raison sociale)$/],
  ['prenom', 'Prénom', /^(prenom|first ?name)$/],
  ['tel', 'Téléphone', /(tel|phone|portable|mobile|gsm|numero|num)/],
  ['tel2', 'Autre téléphone', /^$/],
  ['email', 'E-mail', /(mail|courriel)/],
  ['ville', 'Ville', /(ville|city|commune|cp|adresse)/],
  ['vehicule', 'Véhicule', /(vehicule|voiture|auto|modele|marque|immat)/],
  ['prix', 'Prix / budget', /(prix|budget|montant|tarif)/],
  ['notes', 'Notes', /(note|remarque|commentaire|observation|info)/],
];
let importLignes = null;

$('#fichierImport').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    let lignes;
    if (/\.xlsx$/i.test(f.name)) lignes = await lireXlsx(await f.arrayBuffer());
    else if (/\.xls$/i.test(f.name)) throw new Error('Ancien format .xls : dans Excel, faites « Enregistrer sous » au format .xlsx, puis réessayez.');
    else lignes = lireCsv(await lireTexte(f));
    lignes = lignes.filter((l) => l.some((x) => String(x).trim() !== ''));
    if (lignes.length < 2) throw new Error('Le fichier semble vide.');
    preparerImport(lignes, f.name);
  } catch (err) {
    GarageUI.informer("Impossible de lire ce fichier.\n" + (err.message || ''));
  }
});

function preparerImport(lignes, nomFichier) {
  // La première ligne du fichier sert d'en-tête.
  const entetes = lignes[0].map((x) => String(x).trim());
  importLignes = lignes;
  const norm = entetes.map((h) => sansAccent(h).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim());
  const pris = new Set();
  const choix = {};
  for (const [cle, , re] of CHAMPS_IMPORT) {
    let i = norm.findIndex((h, idx) => !pris.has(idx) && h && re.test(h));
    if (cle === 'tel2') {
      i = norm.findIndex((h, idx) => !pris.has(idx) && /(tel|phone|portable|mobile|gsm|numero)/.test(h));
    }
    if (i >= 0) { pris.add(i); choix[cle] = i; } else choix[cle] = -1;
  }
  // Si aucune colonne téléphone n'est trouvée par son nom, on prend celle qui contient le plus de numéros.
  if (choix.tel < 0) {
    let meilleur = -1, score = 0;
    entetes.forEach((_, i) => {
      const s = lignes.slice(1, 50).filter((l) => /^\+?[\d .\-()]{9,}$/.test(String(l[i] ?? '').trim())).length;
      if (s > score) { score = s; meilleur = i; }
    });
    choix.tel = meilleur;
  }

  const options = (sel) => `<option value="-1">— ne pas importer —</option>` + entetes.map((h, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${esc(h || 'Colonne ' + (i + 1))}</option>`).join('');
  $('#importColonnes').innerHTML = CHAMPS_IMPORT.map(([cle, libelle]) => `<label>${libelle}<select data-champ="${cle}">${options(choix[cle])}</select></label>`).join('');
  $('#importApercu').innerHTML = `<tr>${entetes.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>` +
    lignes.slice(1, 6).map((l) => `<tr>${entetes.map((_, i) => `<td>${esc(l[i] ?? '')}</td>`).join('')}</tr>`).join('');
  $('#importResume').textContent = `« ${nomFichier} » : ${lignes.length - 1} lignes trouvées. Vérifiez que chaque information correspond à la bonne colonne de votre fichier, puis cliquez sur Importer.`;
  $('#dlgImport').showModal();
}

$('#importValider').addEventListener('click', () => {
  const col = {};
  $$('#importColonnes select').forEach((s) => { col[s.dataset.champ] = Number(s.value); });
  if (col.nom < 0 && col.tel < 0) { GarageUI.informer('Choisissez au moins la colonne du nom ou celle du téléphone.'); return; }
  const existants = new Set(clients.map((c) => telInternational(c.tel)).filter(Boolean));
  let ajoutes = 0, doublons = 0, ignores = 0;
  for (const l of importLignes.slice(1)) {
    const v = (k) => (col[k] >= 0 ? String(l[col[k]] ?? '').trim() : '');
    const nom = v('nom'), prenom = v('prenom');
    const tel = telInternational(v('tel'));
    if (!nom && !tel) { ignores++; continue; }
    if (tel && existants.has(tel)) { doublons++; continue; }
    clients.push({
      id: idNouveau(), creeLe: new Date().toISOString(), historique: [],
      nom: nom || '(sans nom)', prenom, tel: tel || v('tel'), tel2: telInternational(v('tel2')),
      email: v('email'), ville: v('ville'), type: '', rappel: '', vehicule: v('vehicule'), prix: lirePrix(v('prix')), notes: v('notes'),
    });
    if (tel) existants.add(tel);
    ajoutes++;
  }
  $('#dlgImport').close();
  importLignes = null;
  enregistrer();
  GarageUI.informer(`${ajoutes} client${ajoutes > 1 ? 's' : ''} importé${ajoutes > 1 ? 's' : ''}.` +
    (doublons ? `\n${doublons} déjà présent${doublons > 1 ? 's' : ''} (même numéro), non ajouté${doublons > 1 ? 's' : ''}.` : '') +
    (ignores ? `\n${ignores} ligne${ignores > 1 ? 's' : ''} vide${ignores > 1 ? 's' : ''} ignorée${ignores > 1 ? 's' : ''}.` : ''));
});

/* Texte d'un CSV : UTF-8, sinon Windows-1252 (CSV enregistré par Excel en français). */
async function lireTexte(f) {
  const buf = await f.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buf);
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8.replace(/^﻿/, '');
}

function lireCsv(texte) {
  const premiere = texte.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].sort((a, b) => premiere.split(b).length - premiere.split(a).length)[0];
  const lignes = []; let ligne = []; let cell = ''; let guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const ch = texte[i];
    if (guillemets) {
      if (ch === '"') { if (texte[i + 1] === '"') { cell += '"'; i++; } else guillemets = false; }
      else cell += ch;
    } else if (ch === '"') guillemets = true;
    else if (ch === sep) { ligne.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texte[i + 1] === '\n') i++;
      ligne.push(cell); lignes.push(ligne); ligne = []; cell = '';
    } else cell += ch;
  }
  if (cell || ligne.length) { ligne.push(cell); lignes.push(ligne); }
  return lignes;
}

/* Lecture d'un .xlsx sans bibliothèque : c'est un ZIP de fichiers XML. On lit la première feuille. */
async function lireXlsx(buffer) {
  const fichiers = await dezipper(buffer);
  const xml = (nom) => fichiers[nom] ? new DOMParser().parseFromString(fichiers[nom], 'application/xml') : null;
  const partages = [];
  const ss = xml('xl/sharedStrings.xml');
  if (ss) for (const si of ss.getElementsByTagName('si')) {
    partages.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent).join(''));
  }
  // Première feuille du classeur
  let cheminFeuille = 'xl/worksheets/sheet1.xml';
  const wb = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  if (wb && rels) {
    const feuille = wb.getElementsByTagName('sheet')[0];
    const rid = feuille && (feuille.getAttribute('r:id') || feuille.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id'));
    for (const r of rels.getElementsByTagName('Relationship')) {
      if (r.getAttribute('Id') === rid) {
        const cible = r.getAttribute('Target').replace(/^\//, '');
        cheminFeuille = cible.startsWith('xl/') ? cible : 'xl/' + cible;
      }
    }
  }
  const sh = xml(cheminFeuille);
  if (!sh) throw new Error('Feuille introuvable dans le classeur.');
  const lignes = [];
  for (const row of sh.getElementsByTagName('row')) {
    const ligne = [];
    let auto = 0;
    for (const c of row.getElementsByTagName('c')) {
      const ref = c.getAttribute('r');
      const col = ref ? colonneIndex(ref) : auto;
      auto = col + 1;
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = partages[Number(v)] ?? '';
      else if (t === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'VRAI' : 'FAUX';
      else val = /^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(v) && /E/i.test(v) ? String(Number(v)) : v;
      ligne[col] = val;
    }
    for (let i = 0; i < ligne.length; i++) if (ligne[i] === undefined) ligne[i] = '';
    const r = Number(row.getAttribute('r')) - 1;
    if (r >= 0) lignes[r] = ligne; else lignes.push(ligne);
  }
  return lignes.filter(Boolean);
}
function colonneIndex(ref) {
  const lettres = ref.match(/^[A-Z]+/i)[0].toUpperCase();
  let n = 0;
  for (const ch of lettres) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
async function dezipper(buffer) {
  const dv = new DataView(buffer);
  const octets = new Uint8Array(buffer);
  let fin = -1;
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error("Ce n'est pas un fichier .xlsx valide.");
  const nb = dv.getUint16(fin + 10, true);
  let p = dv.getUint32(fin + 16, true);
  const res = {};
  const dec = new TextDecoder('utf-8');
  for (let k = 0; k < nb; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const methode = dv.getUint16(p + 10, true);
    const taille = dv.getUint32(p + 20, true);
    const lNom = dv.getUint16(p + 28, true), lExtra = dv.getUint16(p + 30, true), lCom = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const nom = dec.decode(octets.subarray(p + 46, p + 46 + lNom));
    p += 46 + lNom + lExtra + lCom;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(nom)) continue;
    const debut = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const brut = octets.subarray(debut, debut + taille);
    let data;
    if (methode === 0) data = brut;
    else if (methode === 8) data = new Uint8Array(await new Response(new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    res[nom] = dec.decode(data);
  }
  return res;
}

/* ---------- Mode test ---------- */
// Numéros en 06 39 98 xx xx : tranche réservée par l'ARCEP aux œuvres de fiction, ils n'appellent personne.
function clientsTest() {
  const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const quand = (n, h = 10) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, 15, 0, 0); return d.toISOString(); };
  const L = [
    ['MARTIN', 'Paul', 'acheteur', 'Lyon', 'Cherche Clio 4 ou 208, diesel, < 100 000 km', 9000, 0, -3, 'Veut une reprise de sa Twingo.', [[-10, 'Premier contact, passé au garage'], [-3, '📞 Appel passé'], [-3, 'Attend une proposition avec reprise']]],
    ['DURAND', 'Léa', 'acheteur', 'Vénissieux', 'Golf 7 TDI, boîte auto', 14500, -2, -9, 'Financement par crédit, accord de principe.', [[-9, '📞 Appel passé'], [-9, 'Envoyer photos de la Golf grise']]],
    ['PETIT', 'Ali', 'vendeur', 'Villeurbanne', 'Vend Peugeot 3008 GT Line 2019, 78 000 km', 18500, 1, -1, 'Prix négociable, contrôle technique OK.', [[-1, 'A envoyé les photos par WhatsApp']]],
    ['BERNARD', 'Sophie', 'prospect', 'Bron', 'Intéressée par un SUV, rien de précis', 12000, 5, -20, '', [[-20, 'Vue sur Leboncoin, à relancer']]],
    ['ROUSSEAU', 'Karim', 'vendeur', 'Lyon 8e', 'Vend Audi A3 Sportback 2017, 120 000 km', 13900, null, -4, 'Offre proposée, il réfléchit.', [[-6, '📞 Appel passé'], [-4, 'Offre transmise']]],
    ['MOREAU', 'Julie', 'acheteur', 'Caluire', 'Citadine automatique pour jeune conductrice', 7500, 0, -7, 'Pour sa fille.', [[-7, '📞 Appel passé']]],
    ['LAMBERT', 'Yanis', 'prospect', 'Saint-Priest', 'Hésite entre achat et LOA', 20000, 10, -2, '', [[-2, 'Rappeler quand il a sa réponse banque']]],
    ['GIRARD', 'Nadia', 'vendeur', 'Décines', 'Vend Renault Captur 2020, 45 000 km', 15900, -5, -15, 'Pas de nouvelles depuis 2 semaines.', [[-15, 'Estimation donnée']]],
    ['FONTAINE', 'Marc', 'acheteur', 'Oullins', 'BMW Série 1, essence, après 2018', 17000, 3, -1, 'Client sérieux, a déjà acheté chez nous en 2023.', [[-1, '📞 Appel passé'], [-1, 'Viendra essayer samedi']]],
    ['CHEVALIER', 'Inès', 'prospect', 'Villeurbanne', '', '', null, null, 'Laissé son numéro au salon auto.', []],
    ['NGUYEN', 'Thomas', 'vendeur', 'Lyon 3e', 'Vend Toyota Yaris hybride 2021', 16500, 2, -3, '', [[-3, '📞 Appel passé']]],
    ['BENALI', 'Sarah', 'acheteur', 'Vaulx-en-Velin', 'Dacia Duster ou Sandero Stepway', 11000, null, -30, 'A acheté ailleurs ?', [[-30, '📞 Appel passé']]],
    ['LEFEBVRE', 'Antoine', 'acheteur', 'Villeurbanne', 'Mercedes Classe A 180d, 2019 ou plus', 21000, 1, -2, 'Paiement comptant.', [[-2, '📞 Appel passé'], [-2, 'Lui envoyer la Classe A noire dès qu’elle arrive']]],
    ['HAMIDI', 'Yasmine', 'vendeur', 'Saint-Fons', 'Vend Peugeot 208 GT 2021, 32 000 km', 16900, 0, -5, 'Voiture très propre, un seul propriétaire.', [[-5, 'Photos reçues'], [-5, 'Estimation réalisée']]],
    ['ROUX', 'Damien', 'prospect', 'Meyzieu', 'Utilitaire pour son entreprise (Trafic, Vivaro)', 18000, 7, -12, 'Artisan, veut une facture HT.', [[-12, 'Premier contact par téléphone']]],
    ['FAURE', 'Camille', 'acheteur', 'Lyon 7e', 'Fiat 500 ou Toyota Aygo, petite conso', 6500, -1, -8, 'Étudiante, budget serré.', [[-8, '📞 Appel passé']]],
    ['MERCIER', 'Laurent', 'vendeur', 'Écully', 'Vend Volvo XC60 D4 2018, 98 000 km', 22500, 4, -3, 'Veut racheter un véhicule chez nous en même temps.', [[-3, 'Passé au garage pour expertise']]],
    ['DIALLO', 'Moussa', 'acheteur', 'Vénissieux', 'Renault Mégane 4 Estate, diesel', 13000, null, -6, 'A réservé la Mégane grise, attente financement.', [[-6, 'Acompte versé']]],
    ['GARNIER', 'Élodie', 'prospect', 'Tassin', 'Première voiture hybride', 19000, 14, -1, '', [[-1, 'A rempli le formulaire du site']]],
    ['BOYER', 'Kevin', 'vendeur', 'Rillieux', 'Vend Seat Leon Cupra 2017, 85 000 km', 17500, -3, -10, 'Prix trop élevé pour nous, à renégocier.', [[-10, 'Offre refusée']]],
    ['CHAOUI', 'Mehdi', 'acheteur', 'Lyon 9e', 'Audi Q3 ou BMW X1, automatique', 24000, 2, -4, 'Vient avec sa femme pour l’essai.', [[-4, '📞 Appel passé'], [-4, 'Essai prévu jeudi 18 h']]],
    ['PERRIN', 'Isabelle', 'prospect', 'Francheville', 'Rien de précis, veut être prévenue des arrivages', '', 21, -25, '', [[-25, 'Inscrite sur la liste des nouveautés']]],
    ['TRAN', 'Kim', 'vendeur', 'Lyon 6e', 'Vend Mini Cooper S 2019, 41 000 km', 18900, null, -2, 'Vendu au garage, en préparation.', [[-7, 'Expertise'], [-2, 'Achat conclu']]],
    ['ROBIN', 'Sébastien', 'acheteur', 'Bron', 'Peugeot 5008 7 places', 23000, 0, -1, 'Famille nombreuse, besoin rapide.', [[-1, '📞 Appel passé'], [-1, 'Lui proposer le 5008 blanc']]],
    ['ABDELLI', 'Rania', 'prospect', 'Givors', 'Citadine automatique', 10000, 6, -9, '', [[-9, 'Contact via Instagram']]],
    ['COLIN', 'Pierre', 'vendeur', 'Saint-Genis-Laval', 'Vend Ford Kuga 2016, 140 000 km', 9900, 1, -6, 'Pneus à changer.', [[-6, '📞 Appel passé']]],
    ['NAVARRO', 'Lucas', 'acheteur', 'Décines', 'Golf GTI ou Mégane RS', 26000, -6, -14, 'Passionné, très exigeant sur l’historique.', [[-14, 'Envoyé 3 annonces']]],
    ['BLANC', 'Chloé', 'prospect', 'Lyon 2e', 'LOA ou crédit, SUV compact', 15000, 9, -3, 'Préfère un financement mensuel.', [[-3, 'Simulation de financement à faire']]],
  ];
  return L.map(([nom, prenom, type, ville, vehicule, prix, rappel, contact, notes, hist], i) => ({
    id: 'test' + i, creeLe: quand(-40), nom, prenom, type, ville, vehicule, prix, notes,
    tel: '+3363998' + String(11 + i * 31).padStart(4, '0'), tel2: '', email: '',
    // Identité fictive (une sur trois sans pièce d'identité, pour voir les alertes)
    adresse: `${3 + i * 7} rue des Exemples`, cp: '690' + String(i % 10).padStart(2, '0'), naissance: '',
    pieceType: i % 3 === 2 ? '' : 'Carte d’identité', pieceNumero: i % 3 === 2 ? '' : `EXEMPLE${1000 + i}`,
    pieceDate: i % 3 === 2 ? '' : quand(-900 - i * 40).slice(0, 10), pieceAutorite: i % 3 === 2 ? '' : 'Préfecture (exemple)',
    rappel: rappel === null ? '' : jour(rappel),
    dernierContact: contact === null ? '' : quand(contact),
    historique: hist.map(([j, texte]) => ({ date: quand(j, 9 + (texte.length % 8)), texte })),
  }));
}

function changerModeTest(actif) {
  if (actif) {
    localStorage.setItem('eas-mode-test', '1');
  } else {
    localStorage.setItem('eas-mode-test', '0');
  }
  location.reload();
}
$('#mTest').addEventListener('click', () => changerModeTest(!MODE_TEST));
$('#quitterTest').addEventListener('click', () => changerModeTest(false));
$('#mTestReset').addEventListener('click', async () => {
  if (!MODE_TEST || !COFFRE.proprio()) return;
  if (!await GarageUI.confirmer('Remettre les fiches fictives de départ et supprimer les photos et PDF de la démo ? Les données du garage réel restent intactes.')) return;
  Dossiers.arreter();
  try { if (typeof indexedDB !== 'undefined') await COFFRE.viderDossiersTest(); }
  catch { return GarageUI.informer('Impossible de réinitialiser les pièces de démonstration. Réessayez après avoir rouvert l’application.'); }
  clients = clientsTest();
  localStorage.setItem('eas-clients-test-version', VERSION_TEST);
  vehicules = vehiculesTest();
  localStorage.removeItem('eas-compteurs-test');
  localStorage.removeItem('mgp-corbeille-test');
  localStorage.removeItem('mgp-test-employes');
  depenses = depensesTest();
  localStorage.setItem(CLE_DEPENSES, JSON.stringify(depenses));
  enregistrerVehicules();
  enregistrer();
  $('#dlgMenu').close();
  localStorage.removeItem('mgp-journal-test');
  toast('Clients de test recréés');
});
const VERSION_TEST = '4';
if (MODE_TEST) {
  if (!localStorage.getItem('eas-clients-test') || localStorage.getItem('eas-clients-test-version') !== VERSION_TEST) {
    localStorage.setItem('eas-clients-test-version', VERSION_TEST);
    clients = clientsTest();
    localStorage.setItem(CLE, JSON.stringify(clients));
  }
  $('#bandeauTest').hidden = false;
  $('#mTestTitre').textContent = 'Quitter le mode test';
  $('#mTestTexte').textContent = 'Revenir aux vrais clients. Les clients de test restent de côté pour la prochaine fois.';
  $('#mTestReset').hidden = false;
  document.title = '🧪 TEST – ' + document.title;
}

/* ---------- Démarrage ---------- */
// L'affichage de départ (onglet Aujourd'hui) est lancé par aujourdhui.js
if (location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
