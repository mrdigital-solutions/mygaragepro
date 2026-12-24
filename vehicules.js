'use strict';
/* Elite Autos Signature – stock de véhicules.
   Même principe que les clients : tout reste sur l'appareil. */

const CLE_V = MODE_TEST ? 'eas-vehicules-test' : 'eas-vehicules-v1';
const VERSION_VEHICULES_TEST = '7';

const STATUTS = {
  'a-acheter': 'À acheter', preparation: 'En préparation', 'en-vente': 'En vente', reserve: 'Réservé', vendu: 'Vendu', annule: 'Annulé',
};
const PROVENANCES = {
  particulier: 'Particulier', 'ex-taxi': 'Ex-taxi', 'ex-vtc': 'Ex-VTC', flotte: 'Flotte / société', reprise: 'Reprise client', autre: 'Autre',
};
const EN_STOCK = ['preparation', 'en-vente', 'reserve'];

let vehicules = chargerVehicules();
let filtreV = 'stock';
let enEditionV = null;

function chargerVehicules() {
  try { return JSON.parse(localStorage.getItem(CLE_V)) || []; } catch { return []; }
}
function enregistrerVehicules() {
  localStorage.setItem(CLE_V, JSON.stringify(vehicules));
  numeroterPolice(); // le registre suit chaque modification
  rafraichir();
}

/* ---------- Calculs ---------- */
const nombre = (v) => (v === '' || v === null || v === undefined ? 0 : Number(v) || 0);
const totalFrais = (v) => (v.frais || []).reduce((t, f) => t + nombre(f.montant), 0);
// Notes de frais rattachées au véhicule (essence aller-retour, péage, train…), saisies dans la Compta ou la fiche
function depensesVehicule(v) {
  try { return v && v.id ? depenses.filter((d) => d.vehiculeId === v.id && nombre(d.montant)) : []; } catch { return []; }
}
const fraisDeplacement = (v) => depensesVehicule(v).reduce((t, d) => t + nombre(d.montant), 0);
const fraisTotaux = (v) => totalFrais(v) + fraisDeplacement(v);
const coutRevient = (v) => nombre(v.prixAchat) + fraisTotaux(v);
/* TVA à reverser sur une vente. Régime pas encore choisi : estimation prudente, sur la marge. */
function tvaVente(v, prix = nombre(v.prixVendu) || nombre(v.prixVente)) {
  if (v.regimeTVA === 'franchise') return { base: 0, tva: 0, regime: 'Franchise (non applicable)' };
  if (v.regimeTVA === 'normal') return { base: prix / 1.2, tva: prix - prix / 1.2, regime: 'Normal (20 %)' };
  const marge = Math.max(0, prix - nombre(v.prixAchat)); // véhicule par véhicule : une marge négative ne donne pas de TVA
  return { base: marge / 1.2, tva: marge - marge / 1.2, regime: v.regimeTVA ? 'Marge' : 'À choisir (marge ?)' };
}
/* Toutes les ventes, y compris celles annulées par un avoir avant une nouvelle vente du même véhicule.
   Une vente facturée garde le prix et la date de sa facture, même si la fiche change ensuite. */
function ventesFigees(liste) {
  const figer = (v, f) => ({ ...v, ...f.archiveFacture.vehicule, factureNo: f.factureNo, factureDate: f.factureDate, archiveFacture: f.archiveFacture, avoir: f.avoir,
    statut: 'vendu', dateVente: f.archiveFacture.vehicule.dateVente || f.factureDate });
  return liste.flatMap((v) => [...(v.facturesPassees || []).map((f) => figer(v, f)), ...(v.statut === 'annule' ? [] : [v.archiveFacture ? figer(v, v) : v])]);
}
// Marge après TVA et frais
function margeVehicule(v) {
  const vente = v.statut === 'vendu' && v.prixVendu ? nombre(v.prixVendu) : nombre(v.prixVente);
  if (!vente || !v.prixAchat) return null;
  return vente - tvaVente(v, vente).tva - coutRevient(v);
}
function joursEnStock(v) {
  if (!v.dateAchat) return null;
  const fin = v.statut === 'vendu' && v.dateVente ? new Date(v.dateVente + 'T12:00:00') : new Date();
  return Math.max(0, Math.round((fin - new Date(v.dateAchat + 'T12:00:00')) / 86400000));
}
const kmFr = (n) => (n ? Number(n).toLocaleString('fr-FR') + ' km' : '');
const nomClient = (id) => {
  const c = clients.find((x) => x.id === id);
  return c ? `${(c.nom || '').toUpperCase()} ${c.prenom || ''}`.trim() : '';
};
// Lien vers l'annonce, seulement si c'est une vraie adresse web
const lienAnnonce = (v) => (/^https?:\/\//i.test(v.annonce || '') && v.statut !== 'vendu'
  ? `<a class="lien-annonce" href="${esc(v.annonce)}" target="_blank" rel="noopener" title="Ouvrir l'annonce">${ic('external-link')} Annonce</a>` : '');
const titreVehicule = (v) => [v.marque, v.modele, v.version].filter(Boolean).join(' ');

/* ---------- Acheteurs intéressés ----------
   Un acheteur (ou prospect) est proposé si ce qu'il cherche cite la marque ou le modèle,
   ou si son budget correspond au prix et qu'il ne cherche rien de précis. */
const MOTS_VIDES = new Set(['ou', 'et', 'de', 'la', 'le', 'les', 'des', 'une', 'un', 'pour', 'avec', 'sans', 'classe', 'serie']);
// Mots qui décrivent un besoin général, pas un modèle précis
const MOTS_GENERIQUES = new Set(['citadine', 'suv', 'compact', 'automatique', 'auto', 'hybride', 'diesel', 'essence', 'electrique', 'familiale',
  'break', 'rien', 'precis', 'voiture', 'vehicule', 'interessee', 'interesse', 'hesite', 'entre', 'achat', 'loa', 'credit', 'premiere',
  'boite', 'petite', 'conso', 'jeune', 'conductrice', 'conducteur', 'places', 'budget']);
function motsCles(texte) {
  return sansAccent(texte).split(/[^a-z0-9]+/).filter((m) => m.length >= 3 && !MOTS_VIDES.has(m));
}
// Préparer les critères une seule fois pour les véhicules de la page courante.
const espaceRecherche = t => ' '+t.replace(/[^a-z0-9]+/g,' ').trim()+' ';
function profilsAcheteurs() {
  return clients.filter(c=>c.type==='acheteur' || c.type==='prospect').map(c=>{
    const cherche = sansAccent(c.vehicule || '');
    const mots = motsCles(cherche);
    return {c, mots, texte:espaceRecherche(cherche),budget:nombre(c.prix),
      specifiques:mots.filter(m=>!MOTS_GENERIQUES.has(m)),auto:/auto/.test(cherche),
      energies:['diesel','essence','hybride','electrique'].filter(e=>cherche.includes(e))};
  });
}
function acheteursInteresses(v,profils,compter=false) {
  if (v.statut==='vendu') return compter ? 0 : [];
  const prix = nombre(v.prixVente), marque = new Set(motsCles(v.marque)), modele = new Set(motsCles(v.modele));
  const nom = sansAccent(v.modele || '').trim(), expression = espaceRecherche(nom);
  const energie = sansAccent(v.energie || '');
  const resultat = [];
  let total = 0;
  for (const p of profils || profilsAcheteurs()) {
    const ok = !prix || !p.budget || p.budget>=prix*0.9;
    if (!ok) continue;
    const parModele = p.mots.some(m=>modele.has(m)) || (nom.length>=2 && p.texte.includes(expression));
    const parMarque = !parModele && p.mots.some(m=>marque.has(m)) && p.specifiques.every(m=>marque.has(m));
    let score = parModele ? 4 : parMarque ? 3 : (!p.specifiques.length && prix && p.budget && p.budget<=prix*1.35 ? 1 : 0);
    if (!score) continue;
    if (p.energies.length) {
      if (p.energies.some(e=>energie.includes(e))) score++;
      else if (score>=3) score--;
      else continue;
    }
    total++;
    if (compter) continue;
    if (v.boite==='Automatique' && p.auto) score++;
    resultat.push({c:p.c,score,parNom:parModele || parMarque});
  }
  return compter ? total : resultat.sort((a,b)=>b.score-a.score);
}

/* ---------- Affichage ---------- */
function rendreVehicules() {
  const q = sansAccent($('#recherche').value.trim());
  const enStock = vehicules.filter((v) => EN_STOCK.includes(v.statut));
  const debutMois = aujourdhui().slice(0, 7);
  const vendusMois = vehicules.filter((v) => v.statut === 'vendu' && (v.dateVente || '').startsWith(debutMois));
  const valeurStock = enStock.reduce((t, v) => t + coutRevient(v), 0);
  const margePrevue = enStock.reduce((t, v) => t + (margeVehicule(v) || 0), 0);
  const margeMois = vendusMois.reduce((t, v) => t + (margeVehicule(v) || 0), 0);
  const jours = enStock.map(joursEnStock).filter((j) => j !== null);
  const moyenne = jours.length ? Math.round(jours.reduce((a, b) => a + b, 0) / jours.length) : 0;
  $('#chiffresStock').innerHTML = `
    <div class="chiffre"><b>${enStock.length}</b><span>véhicules en stock</span></div>
    ${COFFRE.droit('compta') ? `<div class="chiffre"><b>${prixFr(valeurStock)}</b><span>argent immobilisé (achat + frais)</span></div>
    <div class="chiffre"><b class="${margePrevue >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(margePrevue)}</b><span>marge prévue sur le stock, après TVA</span></div>
    <div class="chiffre"><b>${vendusMois.length} · <span class="${margeMois >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(margeMois)}</span></b><span>vendus ce mois · marge après TVA</span></div>` : `<div class="chiffre"><b>${vendusMois.length}</b><span>vendus ce mois</span></div>`}
    <div class="chiffre"><b>${moyenne} j</b><span>durée moyenne en stock</span></div>`;

  let liste = vehicules.filter((v) => {
    if (filtreV === 'stock' && !EN_STOCK.includes(v.statut)) return false;
    if (!['stock', 'tous'].includes(filtreV) && v.statut !== filtreV) return false;
    if (!q) return true;
    const texte = sansAccent([v.marque, v.modele, v.version, v.immat, v.vin, v.couleur, v.energie, v.annee, v.notes, PROVENANCES[v.provenance], nomClient(v.vendeurId), nomClient(v.acheteurId)].join(' '));
    return texte.includes(q) || sansAccent(v.immat || '').replace(/[^a-z0-9]/g, '').includes(q.replace(/[^a-z0-9]/g, '') || '§');
  });
  const ordre = Object.keys(STATUTS);
  liste.sort((a, b) => ordre.indexOf(a.statut) - ordre.indexOf(b.statut) || (b.dateAchat || '').localeCompare(a.dateAchat || ''));
  $('#compteurV').textContent = `${liste.length} véhicule${liste.length > 1 ? 's' : ''}`;

  const zone = $('#listeV');
  if (!vehicules.length) {
    zone.innerHTML = `<div class="vide"><p><b>Aucun véhicule pour l'instant.</b></p>
      <p>Ajoutez votre premier véhicule : achat, frais, prix de vente, et l'appli calcule la marge.</p>
      <button class="btn primaire" data-action="ajouterV">${ic('plus')} Ajouter un véhicule</button></div>`;
    return;
  }
  if (!liste.length) { zone.innerHTML = '<div class="vide">Aucun véhicule ne correspond.</div>'; return; }

  const profils = COFFRE.droit('clients') ? profilsAcheteurs() : [];
  afficherPage(zone,liste,24,filtreV+'|'+q,(v) => {
    const marge = margeVehicule(v);
    const j = joursEnStock(v);
    const nbInteresses = acheteursInteresses(v,profils,true);
    const badges = [`<span class="badge s-${esc(v.statut)}">${esc(STATUTS[v.statut])}</span>`];
    if (v.provenance && v.provenance !== 'particulier') badges.push(`<span class="badge b-prov">${esc(PROVENANCES[v.provenance])}</span>`);
    if ((v.provenance === 'ex-taxi' || v.provenance === 'ex-vtc') && v.statut !== 'vendu') {
      const aFaire = ['deposeLumineux', 'deposeTaximetre', 'deposeTerminal', 'deposeMarquage'].filter((k) => !v[k]).length;
      if (v.provenance === 'ex-taxi' && aFaire) badges.push(`<span class="badge b-retard">Dépose taxi : ${aFaire} à faire</span>`);
    }
    const infos = [v.annee, kmFr(v.km), v.energie, v.boite, (v.immat || '').toUpperCase()].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join('');
    const prix = [
      v.prixAchat ? `Achat <b>${prixFr(v.prixAchat)}</b>` : '',
      fraisTotaux(v) ? `Frais <b>${prixFr(fraisTotaux(v))}</b>` : '',
      v.statut === 'vendu' && v.prixVendu ? `Vendu <b>${prixFr(v.prixVendu)}</b>` : (v.prixVente ? `Vente <b>${prixFr(v.prixVente)}</b>` : ''),
      marge !== null ? `Marge <b class="${marge >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(marge)}</b>` : '',
      j !== null ? (v.statut === 'vendu' ? `Vendu en ${j} j` : `En stock depuis <b>${j} j</b>`) : '',
      v.statut === 'vendu' && v.acheteurId ? `Acheteur : ${esc(nomClient(v.acheteurId))}` : '',
    ].filter(Boolean).map((x) => `<span>${x}</span>`).join('');
    return `<div class="client vehicule v-${esc(v.statut)}" data-id="${esc(v.id)}">
      <div><span class="titre" data-action="ouvrirV">${esc(titreVehicule(v))}</span> ${badges.join(' ')}</div>
      <div class="actions">
        ${nbInteresses ? `<button class="btn-interesses" data-action="interesses" title="Acheteurs qui cherchent ce type de véhicule">${ic('user-search')} ${nbInteresses} acheteur${nbInteresses > 1 ? 's' : ''}</button>` : ''}
        ${lienAnnonce(v)}
        <button class="btn" data-action="ouvrirV" aria-label="Modifier la fiche véhicule" title="Ouvrir la fiche">${ic('pencil')}</button>
      </div>
      <div class="infos">${infos}</div>
      <div class="prix-ligne">${prix}</div>
    </div>`;
  },rendreVehicules);
}

/* ---------- Fiche véhicule ---------- */
const CHAMPS_V = ['marque', 'modele', 'version', 'annee', 'km', 'immat', 'vin', 'energie', 'boite', 'couleur', 'provenance', 'statut',
  'dateAchat', 'ct', 'dateMEC', 'paiementAchat', 'annonce', 'prixAchat', 'prixVente', 'vendeurId', 'acheteurId', 'prixVendu', 'dateVente',
  'paiementVente', 'echeanceFacture', 'conditionsFacture', 'regimeTVA', 'notes', 'recepisseAchat', 'codeCession', 'acompte', 'dateAcompte', 'paiementAcompte', 'repriseDesc', 'repriseMontant'];
// Ce qu'un employé ne voit pas n'est jamais réécrit : ces champs sont vides dans son formulaire, pas dans la fiche
const CHAMPS_VENTES_V = ['prixVente', 'prixVendu', 'acompte', 'dateAcompte', 'paiementAcompte', 'repriseDesc', 'repriseMontant', 'echeanceFacture', 'conditionsFacture'];
function sansChampsCaches(v) {
  if (!COFFRE.droit('compta')) { delete v.prixAchat; delete v.frais; }
  if (!COFFRE.droit('ventes')) for (const k of CHAMPS_VENTES_V) delete v[k];
  return v;
}
const CASES_V = ['deposeLumineux', 'deposeTaximetre', 'deposeTerminal', 'deposeMarquage', 'batterieControlee'];
const CHECKLIST_V = [['chkHistovec', 'Certificat de situation administrative (HistoVec)'], ['chkCT', 'Contrôle technique de moins de 6 mois'],
  ['chkCarteGrise', 'Carte grise barrée et signée'], ['chkCession', 'Certificat ou code de cession'], ['chkFacture', 'Facture et paiement complet'], ['chkCles', 'Double des clés et carnet']];
CASES_V.push(...CHECKLIST_V.map(([k]) => k));
const checklistManquante = (v) => CHECKLIST_V.filter(([k]) => !v[k]).map(([, l]) => l);
/* Prix final - reprise - acompte = ce que l'acheteur doit encore régler */
const prixFinalV = (v) => nombre(v.prixVendu) || nombre(v.prixVente);
const resteAPayer = (v) => prixFinalV(v) - nombre(v.repriseMontant) - nombre(v.acompte);

function remplirChoixClients(select, typeConseille) {
  const tri = clients.slice().sort((a, b) => sansAccent(a.nom + a.prenom).localeCompare(sansAccent(b.nom + b.prenom)));
  const avant = tri.filter((c) => c.type === typeConseille);
  const autres = tri.filter((c) => c.type !== typeConseille);
  const opt = (c) => `<option value="${esc(c.id)}">${esc(`${(c.nom || '').toUpperCase()} ${c.prenom || ''}`)} — ${esc(telLisible(c.tel))}</option>`;
  select.innerHTML = '<option value="">—</option>'
    + (avant.length ? `<optgroup label="${typeConseille === 'vendeur' ? 'Vendeurs' : 'Acheteurs'}">${avant.map(opt).join('')}</optgroup>` : '')
    + (autres.length ? `<optgroup label="Autres clients">${autres.map(opt).join('')}</optgroup>` : '');
}

function ligneFrais(f = { date: aujourdhui() }) {
  const div = document.createElement('div');
  div.className = 'ligne-frais';
  div.innerHTML = `<input class="libelle" placeholder="Nature des frais" value="${esc(f.libelle || '')}">
    <input class="montant" type="number" min="0" step="0.01" inputmode="decimal" placeholder="€ TTC" value="${esc(f.montant ?? '')}">
    <input class="date" type="date" title="Date de la dépense" value="${esc(f.date || '')}">
    <label class="justif" title="Cochez quand vous avez la facture du fournisseur"><input type="checkbox" class="justificatif" ${f.justificatif ? 'checked' : ''}> facture</label>
    <button type="button" class="btn" data-suppr-frais title="Retirer">${ic('x')}</button>`;
  $('#listeFrais').appendChild(div);
  return div;
}
function lireFrais() {
  return Array.from(document.querySelectorAll('#listeFrais .ligne-frais'))
    .map((l) => ({
      libelle: l.querySelector('.libelle').value.trim(),
      montant: l.querySelector('.montant').value === '' ? '' : Number(l.querySelector('.montant').value),
      date: l.querySelector('.date').value,
      justificatif: l.querySelector('.justificatif').checked,
    }))
    .filter((f) => f.libelle || f.montant !== '');
}

function rendreDepensesV() {
  const bloc = $('#depensesV');
  if (!enEditionV) { bloc.innerHTML = '<p class="note">Essence, péage, train pour aller chercher le véhicule : enregistrez d’abord le véhicule, puis ajoutez ces notes de frais ici.</p>'; return; }
  const liste = depensesVehicule({ id: enEditionV });
  bloc.innerHTML = `<div class="tete-frais"><b>Déplacements et notes de frais</b>
      <span class="raccourcis-frais">${['Carburant', 'Péage / parking', 'Transport (train, taxi, avion…)', 'Repas'].map((c) =>
        `<button type="button" class="mini" data-dep-cat="${esc(c)}">+ ${esc(c.split(' (')[0].split(' /')[0])}</button>`).join('')}</span></div>
    ${liste.length ? `<ul class="liste-dep-v">${liste.map((x) => `<li data-depense-v="${esc(x.id)}">${esc(dateFr(x.date))} · ${esc(x.categorie)}${x.libelle ? ' – ' + esc(x.libelle) : ''} : <b>${prixFr(x.montant)}</b>${x.justificatif ? '' : ' <span class="manque">ticket à récupérer</span>'}</li>`).join('')}</ul>`
      : '<p class="note" style="margin:4px 0">Aucune pour l’instant. Elles comptent dans le coût de revient et la marge.</p>'}`;
}

function majFormulaireV() {
  const f = $('#formVehicule');
  const prov = f.elements.provenance.value;
  $('#blocTaxi').hidden = !(prov === 'ex-taxi' || prov === 'ex-vtc');
  $('#caseBatterie').hidden = !/hybride|electrique/i.test(sansAccent(f.elements.energie.value));
  $('#blocVente').hidden = !['reserve', 'vendu'].includes(f.elements.statut.value);
  for (const k of ['prixVendu', 'dateVente', 'paiementVente', 'codeCession']) f.elements[k].closest('label').hidden = f.elements.statut.value !== 'vendu';
  $('#blocChecklist').hidden = $('#blocVente').hidden;
  $('#cadreVente').hidden = $('#blocVente').hidden;
  $('#btnCreerReprise').closest('label').hidden = !f.elements.repriseDesc.value.trim() || !nombre(f.elements.repriseMontant.value);
  f.elements.acheteurId.closest('label').firstChild.textContent = f.elements.statut.value === 'vendu' ? 'Vendu à (client)' : 'Réservé par (client)';
  // Bilan en direct
  const v = { ...lireFormulaireV(), id: enEditionV };
  const marge = margeVehicule(v);
  const manque = checklistManquante(v);
  const venduIncomplet = f.elements.statut.value === 'vendu' && manque.length > 0;
  $('#etatChecklist').textContent = manque.length ? `– ${CHECKLIST_V.length - manque.length}/${CHECKLIST_V.length} fait${venduIncomplet ? ' · voiture vendue : papiers manquants !' : ''}` : '– tout est prêt 👍';
  $('#etatChecklist').classList.toggle('rouge', venduIncomplet);
  $('#blocChecklist').classList.toggle('etat-rouge', venduIncomplet);
  $('#blocChecklist').classList.toggle('etat-vert', manque.length === 0);
  $('#resteV').hidden = $('#blocVente').hidden || !(nombre(v.repriseMontant) || nombre(v.acompte));
  $('#resteV').innerHTML = `<span>Prix : <b>${prixFr(prixFinalV(v))}</b></span>`
    + (nombre(v.repriseMontant) ? `<span>Reprise déduite : <b>− ${prixFr(nombre(v.repriseMontant))}</b></span>` : '')
    + (nombre(v.acompte) ? `<span>Acompte reçu : <b>− ${prixFr(nombre(v.acompte))}</b></span>` : '')
    + `<span>Reste à payer : <b>${prixFr(resteAPayer(v))}</b></span>`;
  $('#bilanV').innerHTML = `<span>Coût de revient : <b>${prixFr(coutRevient(v))}</b></span>`
    + `<span>Frais : <b>${prixFr(totalFrais(v))}</b></span>`
    + (fraisDeplacement(v) ? `<span>Notes de frais : <b>${prixFr(fraisDeplacement(v))}</b></span>` : '')
    + (marge !== null ? `<span>TVA estimée : <b>${prixFr(tvaVente(v, v.statut === 'vendu' ? prixFinalV(v) : nombre(v.prixVente)).tva)}</b></span><span>${v.statut === 'vendu' ? 'Marge réalisée' : 'Marge prévue'} après TVA : <b class="${marge >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(marge)}</b></span>` : '<span class="note">Indiquez le prix d\'achat et le prix de vente pour voir la marge.</span>');
}

function lireFormulaireV() {
  const f = $('#formVehicule');
  const v = {};
  for (const k of CHAMPS_V) v[k] = f.elements[k].value.trim();
  for (const k of ['annee', 'km', 'prixAchat', 'prixVente', 'prixVendu', 'acompte', 'repriseMontant']) v[k] = v[k] === '' ? '' : Number(v[k]);
  v.immat = v.immat.toUpperCase();
  v.vin = v.vin.toUpperCase();
  for (const k of CASES_V) v[k] = f.elements[k].checked;
  v.frais = lireFrais();
  return v;
}

function rendreInteresses(v) {
  const bloc = $('#blocInteresses');
  if (!v || v.statut === 'vendu' || !COFFRE.droit('clients')) { bloc.hidden = true; return; }
  const liste = acheteursInteresses(v);
  bloc.hidden = false;
  bloc.innerHTML = `<h3 style="margin:0 0 6px;font-size:15px">${ic('user-search')} Acheteurs qui peuvent être intéressés (${liste.length})</h3>`
    + (liste.length ? liste.map(({ c, parNom }) => {
      const intl = telInternational(c.tel);
      return `<div class="interesse" data-client="${esc(c.id)}">
        <span class="qui"><b>${esc((c.nom || '').toUpperCase())} ${esc(c.prenom || '')}</b>
          <small>${parNom ? 'Cherche : ' : 'Budget proche, rien de précis : '}${esc(c.vehicule || '—')}${c.prix ? ` · ${libellePrix(c.type)} ${prixFr(c.prix)}` : ''}</small></span>
        ${intl ? `<a class="appel" href="tel:${esc(intl)}" data-appel-client="${esc(c.id)}">${ic('phone')} <span class="b-txt"><small>Appel normal</small>${esc(telLisible(c.tel))}</span></a>
        <a class="wa" href="https://wa.me/${intl.slice(1)}" target="_blank" rel="noopener">${ic('message-circle')}<span class="b-txt"><small>Appel ou message</small>WhatsApp</span></a>` : ''}
      </div>`;
    }).join('') : '<p class="note" style="margin:0">Aucun acheteur ne correspond pour l\'instant (marque, modèle ou budget).</p>');
}

function ouvrirVehicule(id, versInteresses = false) {
  enEditionV = id || null;
  const v = id ? vehicules.find((x) => x.id === id) : { provenance: 'particulier', statut: 'preparation', dateAchat: aujourdhui(), frais: [] };
  const f = $('#formVehicule');
  remplirChoixClients(f.elements.vendeurId, 'vendeur');
  remplirChoixClients(f.elements.acheteurId, 'acheteur');
  for (const k of CHAMPS_V) f.elements[k].value = v[k] ?? '';
  if (!f.elements.regimeTVA.value) f.elements.regimeTVA.value = societe.regimeDefaut || '';
  for (const k of CASES_V) f.elements[k].checked = !!v[k];
  $('#listeFrais').innerHTML = '';
  (v.frais || []).forEach(ligneFrais);
  $('#titreVehicule').textContent = id ? titreVehicule(v) : 'Nouveau véhicule';
  $('#btnSupprimerV').hidden = !id;
  for (const nom of ['conditionsFacture','echeanceFacture']) f.elements[nom].readOnly=!!v.factureNo;
  $('#piecesVehicule').hidden = !id;
  $('#notePieces').hidden = !!id;
  rendreInteresses(id ? v : null);
  rendreDepensesV();
  majFormulaireV();
  $('#dlgVehicule').returnValue = '';
  $('#dlgVehicule').showModal();
  if (versInteresses) $('#blocInteresses').scrollIntoView({ block: 'start' });
  else if (!id) f.elements.marque.focus();
}

$('#formVehicule').addEventListener('input', majFormulaireV);
$('#formVehicule').addEventListener('change', majFormulaireV);
$('#formVehicule').addEventListener('click', (e) => {
  const rapide = e.target.closest('[data-frais]');
  if (rapide) {
    const l = ligneFrais({ libelle: rapide.dataset.frais, date: aujourdhui() });
    (rapide.dataset.frais ? l.querySelector('.montant') : l.querySelector('.libelle')).focus();
    majFormulaireV();
  }
  const suppr = e.target.closest('[data-suppr-frais]');
  if (suppr) { suppr.closest('.ligne-frais').remove(); majFormulaireV(); }
  const appel = e.target.closest('[data-appel-client]');
  if (appel) {
    const c = clients.find((x) => x.id === appel.dataset.appelClient);
    const v = enEditionV && vehicules.find((x) => x.id === enEditionV);
    c.dernierContact = new Date().toISOString();
    (c.historique ||= []).push({ date: c.dernierContact, texte: `📞 Appel passé (proposition : ${v ? titreVehicule(v) : 'véhicule'})` });
    localStorage.setItem(CLE, JSON.stringify(clients));
  }
});

$('#dlgVehicule').addEventListener('close', () => {
  if ($('#dlgVehicule').returnValue !== 'ok') return;
  const donnees = sansChampsCaches(lireFormulaireV());
  if (donnees.statut === 'vendu' && !donnees.dateVente) donnees.dateVente = aujourdhui();
  if (donnees.statut === 'vendu' && !donnees.prixVendu && donnees.prixVente) donnees.prixVendu = donnees.prixVente;
  if (enEditionV) {
    Object.assign(vehicules.find((x) => x.id === enEditionV), donnees);
    toast('Véhicule enregistré');
  } else {
    vehicules.push({ id: idNouveau(), creeLe: new Date().toISOString(), ...donnees });
    toast('Véhicule ajouté');
  }
  enregistrerVehicules();
});

/* Reprise : crée la fiche du véhicule repris (acheté au client, payé par déduction) */
$('#btnCreerReprise').addEventListener('click', () => {
  const v = lireFormulaireV();
  const deja = enEditionV && vehicules.find((x) => x.id === enEditionV)?.repriseId;
  if (deja && vehicules.some((x) => x.id === deja)) { GarageUI.informer('La fiche du véhicule repris existe déjà.'); return; }
  const desc = v.repriseDesc;
  const immat = (desc.match(/\b[A-Z]{2}-?[0-9]{3}-?[A-Z]{2}\b/i) || [''])[0].toUpperCase();
  const mots = desc.replace(immat, '').replace(immat.replace(/-/g, ''), '').trim().split(/\s+/);
  const id = idNouveau();
  vehicules.push({ id, creeLe: new Date().toISOString(), marque: mots[0] || 'Véhicule', modele: mots.slice(1).join(' '), immat, provenance: 'reprise', statut: 'preparation',
    dateAchat: v.dateVente || aujourdhui(), prixAchat: nombre(v.repriseMontant), paiementAchat: 'Reprise (déduite de la vente)', vendeurId: v.acheteurId, regimeTVA: societe.regimeDefaut || '', frais: [],
    notes: `Repris lors de la vente de ${titreVehicule(v)}.` });
  const actuel = enEditionV && vehicules.find((x) => x.id === enEditionV);
  if (actuel) actuel.repriseId = id;
  enregistrerVehicules();
  toast('Fiche du véhicule repris créée (onglet Véhicules, « En préparation »). Complétez le VIN et les papiers.');
  $('#btnCreerReprise').closest('label').hidden = true;
});

$('#btnSupprimerV').addEventListener('click', async () => {
  const v = vehicules.find((x) => x.id === enEditionV);
  if (v?.factureNo || (v?.facturesPassees && !v.numPolice)) return GarageUI.informer("Ce véhicule est lié à une facture et doit être conservé.");
  if (!v || !COFFRE.proprio()) return;
  if (v.numPolice) { // une ligne du registre ne disparaît jamais
    if (v.statut === 'annule') return GarageUI.informer('Cette fiche est déjà annulée. Elle reste conservée, car elle porte le n° ' + v.numPolice + ' du livre de police.');
    if (!await GarageUI.confirmer('Annuler ' + titreVehicule(v) + ' ?\nCe véhicule porte le n° ' + v.numPolice + ' du livre de police : sa ligne ne peut pas disparaître. Il sortira du stock et de la compta, et sa ligne restera au registre, barrée avec la date.')) return;
    v.statut = 'annule';
    $('#dlgVehicule').close('supprime');
    enregistrerVehicules();
    toast('Véhicule annulé, ligne conservée au livre de police');
    return;
  }
  try {
    if (typeof indexedDB !== 'undefined' && (await COFFRE.lireDossier(v.id)).length)
      return GarageUI.informer('Ce véhicule contient des fichiers locaux. Exportez son dossier, puis retirez ses pièces avant de supprimer la fiche.');
  } catch { return GarageUI.informer('Impossible de vérifier les pièces du véhicule. La fiche a été conservée.'); }
  if (!await GarageUI.confirmer('Supprimer '+titreVehicule(v)+' ?')) return;
  versCorbeille('vehicules',v,titreVehicule(v));
  vehicules = vehicules.filter((x) => x.id !== enEditionV);
  $('#dlgVehicule').close('supprime');
  enregistrerVehicules();
  toast('Véhicule supprimé');
});

$('#listeV').addEventListener('click', (e) => {
  const cible = e.target.closest('[data-action]');
  if (!cible) return;
  const id = cible.closest('.vehicule')?.dataset.id;
  if (cible.dataset.action === 'ouvrirV') ouvrirVehicule(id);
  if (cible.dataset.action === 'interesses') ouvrirVehicule(id, true);
  if (cible.dataset.action === 'ajouterV') ouvrirVehicule(null);
});

$('#filtresV').addEventListener('click', (e) => {
  const p = e.target.closest('.puce');
  if (!p) return;
  filtreV = p.dataset.statut;
  $$('#filtresV .puce').forEach((x) => x.classList.toggle('actif', x === p));
  rendreVehicules();
});

/* ---------- Onglets ---------- */
function changerVue(nouvelle) {
  // Compte employé : seulement les onglets permis par le propriétaire
  const permise = (x) => (x === 'aujourdhui' ? COFFRE.droit('clients') || COFFRE.droit('vehicules') : COFFRE.droit(x));
  $$('.onglet').forEach((o) => { o.hidden = !permise(o.dataset.vue); });
  if (!permise(nouvelle)) nouvelle = ['clients', 'vehicules', 'documents', 'compta'].find(permise);
  vue = nouvelle;
  $$('.onglet').forEach((o) => o.classList.toggle('actif', o.dataset.vue === vue));
  $('#vueAujourdhui').hidden = vue !== 'aujourdhui';
  $('#vueClients').hidden = vue !== 'clients';
  $('#vueVehicules').hidden = vue !== 'vehicules';
  $('#vueDocuments').hidden = vue !== 'documents';
  $('#vueCompta').hidden = vue !== 'compta';
  $('#btnAjouter').hidden = vue === 'documents' || (vue === 'aujourdhui' && !COFFRE.droit('clients'));
  $('#btnAjouter').innerHTML = ic('plus') + ' ' + (vue === 'vehicules' ? 'Nouveau véhicule' : vue === 'compta' ? 'Nouvelle dépense' : 'Nouveau client');
  $('#recherche').placeholder = vue === 'vehicules' ? 'Marque, modèle, immatriculation…' : 'Nom, téléphone, véhicule…';
  $('#btnAjouter').setAttribute('aria-label', $('#btnAjouter').textContent.trim());
  $('#recherche').hidden = vue === 'documents' || vue === 'compta' || (vue === 'aujourdhui' && !COFFRE.droit('clients'));
  $$('.onglet').forEach(o => o.setAttribute('aria-current', o.dataset.vue === vue ? 'page' : 'false'));
  rafraichir();
}
$('#onglets').addEventListener('click', (e) => {
  const o = e.target.closest('.onglet');
  if (o) { changerVue(o.dataset.vue); window.scrollTo(0,0); }
});
$('#recherche').addEventListener('input', () => {
  if (vue === 'aujourdhui') { changerVue('clients'); return; } // taper une recherche ouvre la liste des clients
  if (vue === 'vehicules') rendreVehicules();
});

/* ---------- Export Excel du stock ---------- */
$('#mExporterV').addEventListener('click', () => {
  const cellule = (x) => { const s = String(x ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const entetes = ['Marque', 'Modèle', 'Version', 'Année', 'Kilométrage', 'Immatriculation', 'VIN', 'Énergie', 'Boîte', 'Couleur', 'Provenance', 'Statut',
    'Date d\'achat', 'Prix d\'achat', 'Frais', 'Détail des frais', 'Coût de revient', 'Prix de vente affiché', 'Prix vendu', 'Date de vente', 'Marge', 'Jours en stock', 'Vendeur', 'Acheteur', 'Notes'];
  const lignes = [entetes.join(';')];
  for (const v of vehicules) {
    lignes.push([v.marque, v.modele, v.version, v.annee, v.km, v.immat, v.vin, v.energie, v.boite, v.couleur, PROVENANCES[v.provenance], STATUTS[v.statut],
      v.dateAchat ? dateFr(v.dateAchat) : '', v.prixAchat, fraisTotaux(v) || '', [...(v.frais || []).map((f) => `${f.libelle} ${f.montant} €`), ...depensesVehicule(v).map((x) => `${x.categorie} ${x.montant} €`)].join(' + '),
      coutRevient(v) || '', v.prixVente, v.prixVendu, v.dateVente ? dateFr(v.dateVente) : '', margeVehicule(v) ?? '', joursEnStock(v) ?? '',
      nomClient(v.vendeurId), nomClient(v.acheteurId), v.notes].map(cellule).join(';'));
  }
  telecharger(`stock-vehicules-${aujourdhui()}.csv`, '﻿' + lignes.join('\r\n'), 'text/csv;charset=utf-8');
  $('#dlgMenu').close();
  toast('Stock exporté pour Excel');
});

/* ---------- Véhicules fictifs du mode test ---------- */
// Date du dernier CT de chaque véhicule de test (en jours avant aujourd'hui), null = non renseignée
const CT_TEST = [-30, null, -200, -170, null, -40, -20, -60, null, -15, -50, -70, -90];
function vehiculesTest() {
  const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const L = [
    // marque, modèle, version, année, km, énergie, boîte, provenance, statut, achat(j), prixAchat, prixVente, frais, vendeur, acheteur, prixVendu, vente(j), cases taxi, notes
    ['Toyota', 'Corolla', '1.8 Hybride Design', 2020, 248000, 'Hybride', 'Automatique', 'ex-taxi', 'en-vente', -21, 9500, 13900, [['Dépose équipement taxi', 250], ['Entretien / vidange', 320], ['Pneus', 380]], '', '', '', null, [1, 1, 1, 1, 1], 'Entretien complet chez Toyota, factures disponibles.'],
    ['Toyota', 'Prius+', '1.8 Hybride 7 places', 2019, 312000, 'Hybride', 'Automatique', 'ex-taxi', 'preparation', -6, 7200, 11500, [['Dépose équipement taxi', 250], ['Carrosserie', 600]], '', '', '', null, [1, 1, 0, 0, 0], 'Rayure porte arrière droite à reprendre.'],
    ['Skoda', 'Octavia', '2.0 TDI 150 Style DSG', 2019, 285000, 'Diesel', 'Automatique', 'ex-taxi', 'en-vente', -34, 6300, 9900, [['Dépose équipement taxi', 250], ['Contrôle technique', 79], ['Entretien / vidange', 290]], '', '', '', null, [1, 1, 1, 1, 0], ''],
    ['Mercedes', 'Classe E', '300 de Hybride rechargeable', 2021, 198000, 'Hybride rechargeable', 'Automatique', 'ex-taxi', 'en-vente', -12, 15500, 21900, [['Dépose équipement taxi', 300], ['Pneus', 520]], '', '', '', null, [1, 1, 1, 1, 1], 'Toit ouvrant, sellerie cuir.'],
    ['Kia', 'Niro', '1.6 GDi Hybride Premium', 2021, 176000, 'Hybride', 'Automatique', 'ex-taxi', 'a-acheter', 0, 10800, 15500, [], '', '', '', null, [0, 0, 0, 0, 0], 'Proposé par une société de taxis (3 véhicules dispo).'],
    ['Toyota', 'C-HR', '1.8 Hybride Distinctive', 2020, 142000, 'Hybride', 'Automatique', 'ex-vtc', 'reserve', -15, 12400, 16900, [['Entretien / vidange', 300]], '', 'test6', '', null, [1, 1, 1, 1, 1], 'Acompte de 1 000 € versé.'],
    ['Peugeot', '208', '1.2 PureTech 100 Allure', 2020, 61000, 'Essence', 'Manuelle', 'particulier', 'en-vente', -9, 6800, 8900, [['Contrôle technique', 79], ['Carrosserie', 250]], 'test13', '', '', null, [], 'Première main, carnet à jour.'],
    ['Renault', 'Clio', 'IV 1.5 dCi 90 Intens', 2018, 98000, 'Diesel', 'Manuelle', 'particulier', 'en-vente', -46, 5900, 8500, [['Pneus', 340], ['Entretien / vidange', 210]], '', '', '', null, [], 'Prix à baisser : en stock depuis longtemps.'],
    ['Volkswagen', 'Golf', '7 2.0 TDI 150 Carat DSG', 2018, 112000, 'Diesel', 'Automatique', 'reprise', 'preparation', -3, 10900, 14200, [['Entretien / vidange', 350]], '', '', '', null, [], 'Reprise contre la vente d’un 3008.'],
    ['Peugeot', '5008', '1.5 BlueHDi 130 GT Line EAT8', 2019, 104000, 'Diesel', 'Automatique', 'flotte', 'en-vente', -17, 17600, 22500, [['Contrôle technique', 79], ['Pneus', 560]], '', '', '', null, [], '7 places, attelage.'],
    ['Dacia', 'Sandero', 'Stepway 0.9 TCe 90', 2019, 54000, 'Essence', 'Manuelle', 'particulier', 'vendu', -40, 6900, 9400, [['Entretien / vidange', 180]], '', 'test11', 9200, -3, [], ''],
    ['Toyota', 'Corolla', '1.8 Hybride Dynamic', 2019, 276000, 'Hybride', 'Automatique', 'ex-taxi', 'vendu', -55, 8200, 12500, [['Dépose équipement taxi', 250], ['Pneus', 380]], '', 'test9', 12200, -20, [1, 1, 1, 1, 1], ''],
    ['Audi', 'A3', 'Sportback 1.4 TFSI 150 S line', 2017, 120000, 'Essence', 'Manuelle', 'particulier', 'vendu', -70, 11000, 13900, [['Carrosserie', 420]], 'test4', 'test3', 13500, -45, [], ''],
  ];
  return L.map(([marque, modele, version, annee, km, energie, boite, provenance, statut, achat, prixAchat, prixVente, frais, vendeurId, acheteurId, prixVendu, vente, cases, notes], i) => {
    const [deposeLumineux, deposeTaximetre, deposeTerminal, deposeMarquage, batterieControlee] = (cases || []).map(Boolean);
    return {
      id: 'vtest' + i, creeLe: new Date().toISOString(), marque, modele, version, annee, km, energie, boite, couleur: '', provenance, statut,
      immat: `${'ABCDEFGHJK'[i % 10]}${'LMNPQRSTVW'[(i * 3) % 10]}-${String(100 + i * 37).slice(-3)}-${'XYZ'[i % 3]}${'ABC'[(i * 2) % 3]}`, vin: `EXEMPLE${String(100000000 + i * 7919).slice(-10)}`,
      dateAchat: statut === 'a-acheter' ? '' : jour(achat), ct: CT_TEST[i] === null ? '' : jour(CT_TEST[i]), prixAchat, prixVente, prixVendu: prixVendu || '',
      dateVente: vente === null ? '' : jour(vente), acheteurId, notes,
      vendeurId: vendeurId || (statut === 'a-acheter' ? '' : ['test7', 'test10', 'test16', 'test19', 'test22', 'test25', 'test2'][i % 7]),
      annonce: statut === 'en-vente' ? 'https://www.leboncoin.fr/' : '',
      dateMEC: `${annee}-0${1 + (i % 9)}-15`, paiementAchat: 'Virement', regimeTVA: 'marge', paiementVente: statut === 'vendu' ? 'Virement' : '',
      frais: frais.map(([libelle, montant], k) => ({ libelle, montant, date: jour(Math.min(0, achat + 2 + k * 3)), justificatif: (i + k) % 4 !== 1 })),
      deposeLumineux: !!deposeLumineux, deposeTaximetre: !!deposeTaximetre, deposeTerminal: !!deposeTerminal, deposeMarquage: !!deposeMarquage, batterieControlee: !!batterieControlee,
    };
  });
}

if (MODE_TEST && (!localStorage.getItem(CLE_V) || localStorage.getItem('eas-vehicules-test-version') !== VERSION_VEHICULES_TEST)) {
  vehicules = vehiculesTest();
  localStorage.removeItem('eas-compteurs-test');
  localStorage.setItem('eas-vehicules-test-version', VERSION_VEHICULES_TEST);
  localStorage.setItem(CLE_V, JSON.stringify(vehicules));
}
