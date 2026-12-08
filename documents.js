'use strict';
/* Elite Autos Signature – onglet « Documents » :
   fiche société, livre de police, bon de commande, facture, récapitulatifs cession / déclaration d'achat.
   Les documents sont générés sur l'appareil puis imprimés ou enregistrés en PDF par le navigateur. */

const CLE_SOCIETE = MODE_TEST ? 'eas-societe-test' : 'eas-societe';
const CLE_COMPTEURS = MODE_TEST ? 'eas-compteurs-test' : 'eas-compteurs';

let societe = (() => { try { return JSON.parse(localStorage.getItem(CLE_SOCIETE)) || {}; } catch { return {}; } })();
if (MODE_TEST && !societe.nom) {
  societe = { nom: 'Elite Autos Signature', forme: 'SAS (exemple)', adresse: '1 rue de l’Exemple', cp: '69000', ville: 'Lyon',
    siret: '000 000 000 00000 (exemple)', rcs: 'RCS Lyon (exemple)', tva: 'FR00000000000 (exemple)', capital: '1 000 € (exemple)',
    tel: '04 00 00 00 00', email: 'contact@exemple.fr', iban: '' };
  localStorage.setItem(CLE_SOCIETE, JSON.stringify(societe));
}

function compteurs() { try { return JSON.parse(localStorage.getItem(CLE_COMPTEURS)) || {}; } catch { return {}; } }
function prochainNumero(type) {
  const c = compteurs();
  const annee = aujourdhui().slice(0, 4);
  const cle = `${type}-${annee}`;
  c[cle] = (c[cle] || 0) + 1;
  localStorage.setItem(CLE_COMPTEURS, JSON.stringify(c));
  return { annee, n: c[cle] };
}

/* ---------- Outils d'affichage ---------- */
const val = (x) => (x === undefined || x === null || x === '' ? '<span class="manque">à compléter</span>' : esc(x));
const dateOuVide = (iso) => (iso ? dateFr(iso) : '');
const client = (id) => clients.find((x) => x.id === id) || null;
const nomComplet = (c) => (c ? `${(c.nom || '').toUpperCase()} ${c.prenom || ''}`.trim() : '');
const adresseComplete = (o) => [o?.adresse, [o?.cp, o?.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const pieceComplete = (c) => (c && c.pieceType
  ? `${c.pieceType} n° ${c.pieceNumero || '?'}${c.pieceDate ? ` du ${dateFr(c.pieceDate)}` : ''}${c.pieceAutorite ? `, ${c.pieceAutorite}` : ''}` : '');
const prixDoc = (n) => (n || n === 0 ? Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €' : '');

function enteteSociete(titre, meta) {
  const s = societe;
  return `<div class="entete">
    <div class="soc"><b>${val(s.nom)}</b>${s.forme ? ` – ${esc(s.forme)}` : ''}<br>
      ${val(adresseComplete(s))}<br>
      ${s.tel ? `Tél. ${esc(s.tel)}` : ''}${s.email ? ` · ${esc(s.email)}` : ''}<br>
      SIRET ${val(s.siret)}${s.rcs ? ` · ${esc(s.rcs)}` : ''}</div>
    <div class="meta">${meta}</div>
  </div>
  <h1>${titre}</h1>`;
}
function piedSociete() {
  const s = societe;
  return `<p class="petit" style="margin-top:18px;border-top:1px solid #ccc;padding-top:6px">
    ${esc(s.nom || '')}${s.forme ? ` – ${esc(s.forme)}` : ''}${s.capital ? ` au capital de ${esc(s.capital)}` : ''} · SIRET ${esc(s.siret || '')}
    ${s.rcs ? ` · ${esc(s.rcs)}` : ''}${s.tva ? ` · TVA intracommunautaire ${esc(s.tva)}` : ''}</p>`;
}
function tableauVehicule(v) {
  return `<table>
    <tr><th style="width:28%">Marque / modèle</th><td>${val(titreVehicule(v))}</td></tr>
    <tr><th>Immatriculation</th><td>${val((v.immat || '').toUpperCase())}</td></tr>
    <tr><th>N° de série (VIN)</th><td>${val(v.vin)}</td></tr>
    <tr><th>1re mise en circulation</th><td>${val(dateOuVide(v.dateMEC))}</td></tr>
    <tr><th>Kilométrage au compteur</th><td>${v.km ? esc(kmFr(v.km)) + ' (non garanti)' : val('')}</td></tr>
    <tr><th>Énergie / boîte</th><td>${esc([v.energie, v.boite].filter(Boolean).join(' · ')) || val('')}</td></tr>
    ${v.couleur ? `<tr><th>Couleur</th><td>${esc(v.couleur)}</td></tr>` : ''}
    <tr><th>Dernier contrôle technique</th><td>${v.ct ? esc(dateFr(v.ct)) : '—'}</td></tr>
  </table>`;
}
function blocPersonne(titre, c) {
  return `<div class="cadre"><b>${titre}</b><br>
    ${c ? `${esc(nomComplet(c))}<br>${val(adresseComplete(c))}<br>${c.tel ? `Tél. ${esc(telLisible(c.tel))}` : ''}${c.email ? ` · ${esc(c.email)}` : ''}` : val('')}
  </div>`;
}

/* ---------- Les documents ---------- */
function docCommande(v) {
  const a = client(v.acheteurId);
  const prix = nombre(v.prixVendu) || nombre(v.prixVente);
  return `<div class="doc">
    ${enteteSociete('Bon de commande – véhicule d’occasion', `Date : ${esc(dateFr(aujourdhui()))}`)}
    <div class="deux">${blocPersonne('Vendeur', { nom: societe.nom, adresse: societe.adresse, cp: societe.cp, ville: societe.ville, tel: societe.tel, email: societe.email })}
      ${blocPersonne('Acheteur', a)}</div>
    <h2>Véhicule</h2>${tableauVehicule(v)}
    <h2>Prix et règlement</h2>
    <table>
      <tr><th style="width:40%">Prix de vente TTC</th><td><b>${prix ? prixDoc(prix) : val('')}</b></td></tr>
      <tr><th>Acompte versé à la commande</th><td>…………………… €</td></tr>
      <tr><th>Reste à payer à la livraison</th><td>…………………… €</td></tr>
      <tr><th>Mode de règlement</th><td>${val(v.paiementVente)}</td></tr>
      <tr><th>Date de livraison prévue</th><td>…… / …… / ……………</td></tr>
    </table>
    <p class="petit">Le véhicule est vendu avec les garanties légales applicables à la vente par un professionnel. Le kilométrage indiqué est celui relevé au compteur.
      Toute modification de la présente commande doit faire l’objet d’un accord écrit des deux parties.</p>
    <div class="signatures"><div>Le vendeur<br><span class="petit">Date, cachet et signature</span></div><div>L’acheteur<br><span class="petit">« Bon pour commande », date et signature</span></div></div>
    ${piedSociete()}
  </div>`;
}

function docFacture(v) {
  const a = client(v.acheteurId);
  const prix = nombre(v.prixVendu) || nombre(v.prixVente);
  const normal = v.regimeTVA === 'normal';
  const ht = normal ? prix / 1.2 : null;
  return `<div class="doc">
    ${enteteSociete('Facture', `<b>Facture n° ${esc(v.factureNo)}</b><br>Date : ${esc(dateFr(v.factureDate))}${v.dateVente ? `<br>Date de la vente : ${esc(dateFr(v.dateVente))}` : ''}`)}
    <div class="deux"><div></div>${blocPersonne('Facturé à', a)}</div>
    <h2>Désignation</h2>${tableauVehicule(v)}
    <h2>Montant</h2>
    <table>
      ${normal ? `<tr><th style="width:60%">Prix hors taxes</th><td class="droite">${prixDoc(ht)}</td></tr>
        <tr><th>TVA 20 %</th><td class="droite">${prixDoc(prix - ht)}</td></tr>
        <tr class="total"><td>Total TTC</td><td class="droite">${prixDoc(prix)}</td></tr>`
      : `<tr class="total"><td style="width:60%">Prix de vente TTC</td><td class="droite">${prix ? prixDoc(prix) : val('')}</td></tr>`}
      <tr><th>Mode de règlement</th><td>${val(v.paiementVente)}</td></tr>
      <tr><th>Statut</th><td>${v.statut === 'vendu' ? 'Payée' : 'À régler'}</td></tr>
    </table>
    ${normal ? '' : '<p><b>Régime particulier – Biens d’occasion</b> (TVA sur la marge). La TVA n’est pas mentionnée sur cette facture.</p>'}
    ${societe.iban && v.paiementVente === 'Virement' ? `<p class="petit">Règlement par virement : IBAN ${esc(societe.iban)}</p>` : ''}
    ${piedSociete()}
  </div>`;
}

function docCession(v) {
  const a = client(v.acheteurId);
  return `<div class="doc">
    ${enteteSociete('Récapitulatif pour la déclaration de cession', `Préparé le ${esc(dateFr(aujourdhui()))}`)}
    <p class="petit">Informations à reporter sur le certificat de cession officiel (cerfa n° 15776, disponible sur service-public.fr) ou dans votre espace professionnel d’immatriculation (SIV). Ce récapitulatif ne remplace pas le formulaire officiel.</p>
    <h2>Véhicule</h2>
    <table>
      <tr><th style="width:40%">Numéro d’immatriculation</th><td>${val((v.immat || '').toUpperCase())}</td></tr>
      <tr><th>Numéro d’identification (VIN)</th><td>${val(v.vin)}</td></tr>
      <tr><th>Date de 1re immatriculation</th><td>${val(dateOuVide(v.dateMEC))}</td></tr>
      <tr><th>Marque / dénomination commerciale</th><td>${val(titreVehicule(v))}</td></tr>
      <tr><th>Kilométrage</th><td>${v.km ? esc(kmFr(v.km)) : val('')}</td></tr>
    </table>
    <h2>Cession</h2>
    <table>
      <tr><th style="width:40%">Date de la vente</th><td>${val(dateOuVide(v.dateVente))}</td></tr>
      <tr><th>Heure de la vente</th><td>…… h ……</td></tr>
    </table>
    <h2>Ancien propriétaire (vendeur)</h2>
    <table>
      <tr><th style="width:40%">Société</th><td>${val(societe.nom)}</td></tr>
      <tr><th>SIRET</th><td>${val(societe.siret)}</td></tr>
      <tr><th>Adresse</th><td>${val(adresseComplete(societe))}</td></tr>
    </table>
    <h2>Nouveau propriétaire (acheteur)</h2>
    <table>
      <tr><th style="width:40%">Nom, prénom</th><td>${val(nomComplet(a))}</td></tr>
      <tr><th>Date de naissance</th><td>${val(a ? dateOuVide(a.naissance) : '')}</td></tr>
      <tr><th>Adresse</th><td>${val(adresseComplete(a))}</td></tr>
    </table>
  </div>`;
}

function docAchat(v) {
  const vd = client(v.vendeurId);
  return `<div class="doc">
    ${enteteSociete('Récapitulatif pour la déclaration d’achat', `Préparé le ${esc(dateFr(aujourdhui()))}`)}
    <p class="petit">Informations à reporter sur la déclaration d’achat officielle (cerfa n° 13751, disponible sur service-public.fr) ou dans votre espace professionnel d’immatriculation (SIV). Ce récapitulatif ne remplace pas le formulaire officiel.</p>
    <h2>Véhicule acheté</h2>
    <table>
      <tr><th style="width:40%">Numéro d’immatriculation</th><td>${val((v.immat || '').toUpperCase())}</td></tr>
      <tr><th>Numéro d’identification (VIN)</th><td>${val(v.vin)}</td></tr>
      <tr><th>Date de 1re immatriculation</th><td>${val(dateOuVide(v.dateMEC))}</td></tr>
      <tr><th>Marque / modèle</th><td>${val(titreVehicule(v))}</td></tr>
      <tr><th>Kilométrage</th><td>${v.km ? esc(kmFr(v.km)) : val('')}</td></tr>
      <tr><th>Date d’achat</th><td>${val(dateOuVide(v.dateAchat))}</td></tr>
      <tr><th>Prix d’achat</th><td>${v.prixAchat ? prixDoc(v.prixAchat) : val('')}</td></tr>
    </table>
    <h2>Vendeur (ancien propriétaire)</h2>
    <table>
      <tr><th style="width:40%">Nom, prénom ou société</th><td>${val(nomComplet(vd))}</td></tr>
      <tr><th>Adresse</th><td>${val(adresseComplete(vd))}</td></tr>
      <tr><th>Pièce d’identité</th><td>${val(pieceComplete(vd))}</td></tr>
    </table>
    <h2>Acheteur (professionnel)</h2>
    <table>
      <tr><th style="width:40%">Société</th><td>${val(societe.nom)}</td></tr>
      <tr><th>SIRET</th><td>${val(societe.siret)}</td></tr>
      <tr><th>Adresse</th><td>${val(adresseComplete(societe))}</td></tr>
    </table>
  </div>`;
}

/* ---------- Livre de police ---------- */
// Chaque véhicule entré en stock reçoit un numéro d'ordre définitif, dans l'ordre des dates d'achat.
function numeroterPolice() {
  const aNumeroter = vehicules.filter((v) => v.statut !== 'a-acheter' && v.dateAchat && !v.numPolice)
    .sort((a, b) => a.dateAchat.localeCompare(b.dateAchat) || (a.creeLe || '').localeCompare(b.creeLe || ''));
  if (!aNumeroter.length) return;
  for (const v of aNumeroter) v.numPolice = prochainNumero('police').n;
  localStorage.setItem(CLE_V, JSON.stringify(vehicules));
}
function entreesPolice(annee) {
  numeroterPolice();
  return vehicules.filter((v) => v.numPolice && (v.dateAchat || '').startsWith(annee))
    .sort((a, b) => a.numPolice - b.numPolice);
}
function manquesPolice(v) {
  const vd = client(v.vendeurId);
  const m = [];
  if (!vd) m.push('vendeur non indiqué');
  else {
    if (!vd.pieceType || !vd.pieceNumero) m.push('pièce d’identité du vendeur');
    if (!vd.adresse) m.push('adresse du vendeur');
  }
  if (!v.immat) m.push('immatriculation');
  if (!v.vin) m.push('n° de série');
  if (!v.prixAchat) m.push('prix d’achat');
  if (!v.paiementAchat) m.push('mode de paiement');
  return m;
}
function docPolice(annee, ecran = false) {
  const lignes = entreesPolice(annee);
  const tableau = `<table>
    <tr><th>N°</th><th>Date d’achat</th><th>Véhicule</th><th>Immat.</th><th>N° de série</th><th>Km</th><th>Prix d’achat</th><th>Paiement</th>
      <th>Vendeur (nom, adresse)</th><th>Pièce d’identité du vendeur</th><th>Date de sortie</th><th>Acheteur</th><th>Prix de vente</th></tr>
    ${lignes.map((v) => {
      const vd = client(v.vendeurId);
      const ac = client(v.acheteurId);
      return `<tr${ecran ? ` data-ouvrir-v="${v.id}" style="cursor:pointer"` : ''}>
        <td>${v.numPolice}</td><td>${esc(dateOuVide(v.dateAchat))}</td><td>${esc(titreVehicule(v))}${v.couleur ? `, ${esc(v.couleur)}` : ''}</td>
        <td>${val((v.immat || '').toUpperCase())}</td><td>${val(v.vin)}</td><td>${v.km ? esc(Number(v.km).toLocaleString('fr-FR')) : ''}</td>
        <td>${v.prixAchat ? prixDoc(v.prixAchat) : val('')}</td><td>${val(v.paiementAchat)}</td>
        <td>${vd ? `${esc(nomComplet(vd))}<br>${val(adresseComplete(vd))}` : val('')}</td><td>${val(pieceComplete(vd))}</td>
        <td>${v.statut === 'vendu' ? esc(dateOuVide(v.dateVente)) : ''}</td><td>${v.statut === 'vendu' ? esc(nomComplet(ac)) : ''}</td>
        <td>${v.statut === 'vendu' && (v.prixVendu || v.prixVente) ? prixDoc(v.prixVendu || v.prixVente) : ''}</td></tr>`;
    }).join('')}
  </table>`;
  if (ecran) return lignes.length ? `<div class="doc police">${tableau}</div>` : '<p class="note">Aucun véhicule acheté sur cette année.</p>';
  return `<div class="doc police">
    ${enteteSociete(`Livre de police – registre des véhicules d’occasion ${annee}`, `Édité le ${esc(dateFr(aujourdhui()))}`)}
    ${tableau}
  </div>`;
}

/* ---------- Aperçu et impression ---------- */
let pageLarge = false;
function apercu(titre, html, paysage = false) {
  pageLarge = paysage;
  $('#titreApercu').textContent = titre;
  $('#feuille').innerHTML = html;
  $('#feuille').style.maxWidth = paysage ? '1100px' : '820px';
  $('#dlgApercu').showModal();
}
$('#btnImprimer').addEventListener('click', () => {
  $('#impression').innerHTML = `<style>@page { size: A4 ${pageLarge ? 'landscape' : 'portrait'}; margin: 12mm; }</style>` + $('#feuille').innerHTML;
  $('#dlgApercu').close();
  document.body.classList.add('impression');
  window.print();
});
window.addEventListener('afterprint', () => {
  document.body.classList.remove('impression');
  $('#impression').innerHTML = '';
});

/* ---------- Onglet Documents ---------- */
function vehiculeDoc() { return vehicules.find((v) => v.id === $('#docVehicule').value) || null; }

function alertesVente(v) {
  if (!v) return '';
  const a = client(v.acheteurId);
  const m = [];
  if (!a) m.push('Acheteur non indiqué (fiche du véhicule, « Vendu à » ou « Réservé par »)');
  else if (!a.adresse) m.push(`Adresse de ${nomComplet(a)} (fiche client, « Adresse et pièce d’identité »)`);
  if (!v.immat) m.push('Immatriculation');
  if (!v.vin) m.push('Numéro de série (VIN)');
  if (!v.dateMEC) m.push('Date de 1re mise en circulation');
  if (!(v.prixVendu || v.prixVente)) m.push('Prix de vente');
  if (!societe.nom || !societe.siret || !societe.adresse) m.push('Informations de votre société (bloc « Ma société »)');
  return m.length ? `<div class="alerte-doc">À compléter pour des documents complets :<ul>${m.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
}

function rendreDocuments() {
  // Ma société
  const s = societe;
  const complet = s.nom && s.siret && s.adresse;
  $('#carteSociete').innerHTML = `<h3>🏢 Ma société</h3>
    <div class="societe-resume">${s.nom ? `<b>${esc(s.nom)}</b>${s.forme ? ` – ${esc(s.forme)}` : ''}<br>${esc(adresseComplete(s))}<br>SIRET ${esc(s.siret || '—')}${s.tva ? ` · TVA ${esc(s.tva)}` : ''}` : '<span class="note">Pas encore renseignée.</span>'}</div>
    ${complet ? '' : '<div class="alerte-doc">Renseignez le nom, l’adresse et le SIRET : ils figurent sur tous les documents.</div>'}
    <button class="btn" id="modifierSociete" style="margin-top:10px">✏️ ${s.nom ? 'Modifier' : 'Renseigner'}</button>`;

  // Choix du véhicule : vendus et réservés d'abord
  const ancien = $('#docVehicule').value;
  const ordre = { vendu: 0, reserve: 1, 'en-vente': 2, preparation: 3, 'a-acheter': 4 };
  const liste = vehicules.slice().sort((a, b) => ordre[a.statut] - ordre[b.statut] || (b.dateVente || b.dateAchat || '').localeCompare(a.dateVente || a.dateAchat || ''));
  $('#docVehicule').innerHTML = '<option value="">— Choisir un véhicule —</option>' + liste.map((v) =>
    `<option value="${v.id}">${esc(titreVehicule(v))}${v.immat ? ` · ${esc(v.immat.toUpperCase())}` : ''} — ${STATUTS[v.statut]}${v.acheteurId ? ` · ${esc(nomClient(v.acheteurId))}` : ''}</option>`).join('');
  if (ancien && vehicules.some((v) => v.id === ancien)) $('#docVehicule').value = ancien;
  majChoixDoc();

  // Livre de police
  numeroterPolice();
  const annees = [...new Set(vehicules.filter((v) => v.numPolice).map((v) => v.dateAchat.slice(0, 4)))].sort().reverse();
  if (!annees.includes(aujourdhui().slice(0, 4))) annees.unshift(aujourdhui().slice(0, 4));
  const anneeChoisie = $('#anneePolice').value || annees[0];
  $('#anneePolice').innerHTML = annees.map((a) => `<option ${a === anneeChoisie ? 'selected' : ''}>${a}</option>`).join('');
  rendrePolice();
}

function majChoixDoc() {
  const v = vehiculeDoc();
  $('#docAlertes').innerHTML = alertesVente(v);
  $$('#docBoutons button').forEach((b) => { b.disabled = !v; });
}

function rendrePolice() {
  const annee = $('#anneePolice').value;
  const lignes = entreesPolice(annee);
  $('#nbPolice').textContent = lignes.length;
  const incomplets = lignes.map((v) => ({ v, m: manquesPolice(v) })).filter((x) => x.m.length);
  $('#alertesPolice').innerHTML = incomplets.length
    ? `<div class="alerte-doc">${incomplets.length} ligne${incomplets.length > 1 ? 's' : ''} incomplète${incomplets.length > 1 ? 's' : ''} (cliquez sur une ligne pour compléter la fiche) :<ul>${incomplets.slice(0, 6).map(({ v, m }) => `<li>N° ${v.numPolice} ${esc(titreVehicule(v))} : ${esc(m.join(', '))}</li>`).join('')}${incomplets.length > 6 ? `<li>… et ${incomplets.length - 6} autres</li>` : ''}</ul></div>`
    : '';
  $('#tableauPolice').innerHTML = docPolice(annee, true);
}

$('#vueDocuments').addEventListener('click', (e) => {
  if (e.target.closest('#modifierSociete')) {
    const f = $('#formSociete');
    for (const k of ['nom', 'forme', 'adresse', 'cp', 'ville', 'siret', 'rcs', 'tva', 'capital', 'tel', 'email', 'iban']) f.elements[k].value = societe[k] || '';
    $('#dlgSociete').showModal();
    return;
  }
  const ligne = e.target.closest('[data-ouvrir-v]');
  if (ligne) { ouvrirVehicule(ligne.dataset.ouvrirV); return; }
  const bouton = e.target.closest('[data-doc]');
  if (!bouton) return;
  const v = vehiculeDoc();
  if (!v) return;
  const type = bouton.dataset.doc;
  if (type === 'commande') apercu(`Bon de commande – ${titreVehicule(v)}`, docCommande(v));
  if (type === 'cession') apercu(`Cession – ${titreVehicule(v)}`, docCession(v));
  if (type === 'achat') apercu(`Déclaration d’achat – ${titreVehicule(v)}`, docAchat(v));
  if (type === 'facture') {
    if (!v.factureNo) {
      if (!confirm(`Créer la facture de ${titreVehicule(v)} ?\nUn numéro de facture définitif va lui être attribué.`)) return;
      const { annee, n } = prochainNumero('facture');
      v.factureNo = `F${annee}-${String(n).padStart(4, '0')}`;
      v.factureDate = aujourdhui();
      localStorage.setItem(CLE_V, JSON.stringify(vehicules));
    }
    apercu(`Facture ${v.factureNo}`, docFacture(v));
  }
});
$('#docVehicule').addEventListener('change', majChoixDoc);
$('#anneePolice').addEventListener('change', rendrePolice);
$('#imprimerPolice').addEventListener('click', () => apercu(`Livre de police ${$('#anneePolice').value}`, docPolice($('#anneePolice').value), true));

$('#excelPolice').addEventListener('click', () => {
  const annee = $('#anneePolice').value;
  const cellule = (x) => { const s = String(x ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lignes = ['N°;Date d\'achat;Véhicule;Immatriculation;N° de série;Kilométrage;Prix d\'achat;Paiement;Vendeur;Adresse du vendeur;Pièce d\'identité du vendeur;Date de sortie;Acheteur;Prix de vente'];
  for (const v of entreesPolice(annee)) {
    const vd = client(v.vendeurId);
    lignes.push([v.numPolice, dateOuVide(v.dateAchat), titreVehicule(v), (v.immat || '').toUpperCase(), v.vin, v.km, v.prixAchat, v.paiementAchat,
      nomComplet(vd), adresseComplete(vd), pieceComplete(vd), v.statut === 'vendu' ? dateOuVide(v.dateVente) : '',
      v.statut === 'vendu' ? nomComplet(client(v.acheteurId)) : '', v.statut === 'vendu' ? (v.prixVendu || v.prixVente) : ''].map(cellule).join(';'));
  }
  telecharger(`livre-de-police-${annee}.csv`, '﻿' + lignes.join('\r\n'), 'text/csv;charset=utf-8');
  toast('Livre de police exporté pour Excel');
});

$('#dlgSociete').addEventListener('close', () => {
  if ($('#dlgSociete').returnValue !== 'ok') return;
  const f = $('#formSociete');
  for (const k of ['nom', 'forme', 'adresse', 'cp', 'ville', 'siret', 'rcs', 'tva', 'capital', 'tel', 'email', 'iban']) societe[k] = f.elements[k].value.trim();
  localStorage.setItem(CLE_SOCIETE, JSON.stringify(societe));
  toast('Informations de la société enregistrées');
  rendreDocuments();
});
