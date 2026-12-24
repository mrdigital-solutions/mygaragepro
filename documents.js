'use strict';
/* Elite Autos Signature – onglet « Documents » :
   fiche société, livre de police, bon de commande, facture, récapitulatifs cession / déclaration d'achat.
   Les documents sont générés sur l'appareil puis imprimés ou enregistrés en PDF par le navigateur. */

const CLE_SOCIETE = MODE_TEST ? 'eas-societe-test' : 'eas-societe';
const CLE_COMPTEURS = MODE_TEST ? 'eas-compteurs-test' : 'eas-compteurs';

let societe = (() => { try { return JSON.parse(localStorage.getItem(CLE_SOCIETE)) || {}; } catch { return {}; } })();
if (MODE_TEST && !societe.nom) {
  societe = { nom: 'Garage du Centre', forme: 'SAS (exemple)', adresse: '1 rue de l’Exemple', cp: '69000', ville: 'Lyon',
    siret: '000 000 000 00000 (exemple)', rcs: 'RCS Lyon (exemple)', tva: 'FR00000000000 (exemple)', capital: '1 000 € (exemple)',
    tel: '04 00 00 00 00', email: 'contact@exemple.fr', iban: '', enseigne: 'Garage du Centre', slogan: '', theme: 'mgp' };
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

function enteteSociete(titre, meta, s = societe) {
  return `<div class="entete">
    <div class="soc">${s.logo ? `<img class="logo-doc" src="${esc(s.logo)}" alt="">` : ''}<b>${val(s.nom)}</b>${s.forme ? ` – ${esc(s.forme)}` : ''}<br>
      ${val(adresseComplete(s))}<br>
      ${s.tel ? `Tél. ${esc(s.tel)}` : ''}${s.email ? ` · ${esc(s.email)}` : ''}<br>
      SIRET ${val(s.siret)}${s.rcs ? ` · ${esc(s.rcs)}` : ''}</div>
    <div class="meta">${meta}</div>
  </div>
  <h1>${titre}</h1>`;
}
function piedSociete(s = societe) {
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
    <tr><th>Énergie / boîte</th><td>${esc([v.energie, v.boite].filter(Boolean).join(' · ')) || '—'}</td></tr>
    ${v.couleur ? `<tr><th>Couleur</th><td>${esc(v.couleur)}</td></tr>` : ''}
    <tr><th>Dernier contrôle technique</th><td>${v.ct ? esc(dateFr(v.ct)) : '—'}</td></tr>
  </table>`;
}
function blocPersonne(titre, c) {
  return `<div class="cadre"><b>${titre}</b><br>
    ${c ? `${esc(nomComplet(c))}<br>${val(adresseComplete(c))}<br>${c.tel ? `Tél. ${esc(telLisible(c.tel))}` : ''}${c.email ? ` · ${esc(c.email)}` : ''}${c.siren ? `<br>${c.siren.replace(/\D/g, '').length === 14 ? 'SIRET' : 'SIREN'} ${esc(c.siren)}` : ''}` : val('')}
  </div>`;
}

/* ---------- Les documents ---------- */
const EDITE_PAR = '<p class="edite-par">Édité avec MyGarage Pro · © 2026 MR Digital Solutions</p>';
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
      ${nombre(v.repriseMontant) ? `<tr><th>Reprise de votre véhicule${v.repriseDesc ? ` (${esc(v.repriseDesc)})` : ''}</th><td>− ${prixDoc(nombre(v.repriseMontant))}</td></tr>` : ''}
      <tr><th>Acompte versé à la commande</th><td>${nombre(v.acompte) ? `${prixDoc(nombre(v.acompte))}${v.paiementAcompte ? ` (${esc(v.paiementAcompte)})` : ''}${v.dateAcompte ? ` le ${esc(dateFr(v.dateAcompte))}` : ''}` : '…………………… €'}</td></tr>
      <tr><th>Reste à payer à la livraison</th><td>${prix && (nombre(v.acompte) || nombre(v.repriseMontant)) ? `<b>${prixDoc(resteAPayer(v))}</b>` : '…………………… €'}</td></tr>
      <tr><th>Mode de règlement</th><td>${val(v.paiementVente)}</td></tr>
      <tr><th>Date de livraison prévue</th><td>…… / …… / ……………</td></tr>
    </table>
    <p class="petit">Le véhicule est vendu avec les garanties légales applicables à la vente par un professionnel. Le kilométrage indiqué est celui relevé au compteur.
      Toute modification de la présente commande doit faire l’objet d’un accord écrit des deux parties.</p>
    <div class="signatures"><div>Le vendeur<br><span class="petit">Date, cachet et signature</span></div><div>L’acheteur<br><span class="petit">« Bon pour commande », date et signature</span></div></div>
    ${piedSociete()}
  </div>`;
}

function contenuFacture(v) {
  const champs = 'id marque modele version immat vin dateMEC km energie boite couleur ct prixVendu prixVente dateVente regimeTVA repriseMontant repriseDesc acompte dateAcompte paiementAcompte statut paiementVente acheteurId chkFacture echeanceFacture conditionsFacture'.split(' ');
  const extrait = (o, noms) => Object.fromEntries(noms.map(k => [k, o[k]]));
  const a = client(v.acheteurId);
  return JSON.parse(JSON.stringify({
    vehicule: extrait(v, champs), societe,
    acheteur: a ? extrait(a, ['nom','prenom','adresse','cp','ville','tel','email','siren']) : null
  }));
}

/* Mention de TVA selon le régime de la vente */
const mentionTVA = (regime) => (regime === 'normal' ? '' : regime === 'franchise' ? '<p><b>TVA non applicable, art. 293 B du CGI.</b></p>'
  : '<p><b>Régime particulier – Biens d’occasion</b> (TVA sur la marge). La TVA n’est pas mentionnée sur cette facture.</p>');
/* Client professionnel : mentions obligatoires, ajoutées si le garage n'a pas écrit les siennes */
const mentionsPro = (a, conditions) => (a?.siren && !/40\s*(€|euros)/i.test(conditions || '')
  ? `<p class="petit">Livraison de biens. Pas d’escompte pour paiement anticipé. En cas de retard de paiement : pénalités au taux de trois fois le taux d’intérêt légal,
      exigibles sans rappel, et indemnité forfaitaire de 40 € pour frais de recouvrement (art. L. 441-10 et D. 441-5 du code de commerce).</p>` : '');

/* Ce qui empêche une validation définitive : une facture figée ne doit rien laisser « à compléter » */
function manquesFacture(v) {
  const a = client(v.acheteurId), s = societe, m = [];
  const siVide = (x, nom) => { if (!x) m.push(nom); };
  siVide(s.nom && s.siret && s.adresse && s.cp && s.ville, 'votre société : nom, SIRET, adresse, code postal et ville');
  siVide(v.regimeTVA, 'le régime de TVA de la vente');
  if (v.regimeTVA && v.regimeTVA !== 'franchise') siVide(s.tva, 'votre n° de TVA intracommunautaire (Ma société)');
  if (!a) m.push('l’acheteur');
  else siVide(a.adresse && a.cp && a.ville, 'l’adresse complète de l’acheteur (rue, code postal, ville)');
  siVide(prixFinalV(v) > 0, 'le prix de vente');
  siVide(v.immat, 'l’immatriculation');
  siVide(v.vin, 'le n° de série (VIN)');
  siVide(v.dateMEC, 'la date de 1re mise en circulation');
  siVide(v.km, 'le kilométrage');
  siVide(v.dateVente, 'la date de vente');
  siVide(v.paiementVente, 'le mode de règlement');
  if (a?.siren && !v.chkFacture) siVide(v.echeanceFacture, 'l’échéance de paiement (client professionnel)');
  return m;
}

function docFacture(source) {
  const { vehicule, acheteur: a, societe: entreprise } = source.archiveFacture || contenuFacture(source);
  const v = { ...vehicule, factureNo: source.factureNo, factureDate: source.factureDate };
  const prix = nombre(v.prixVendu) || nombre(v.prixVente);
  const normal = v.regimeTVA === 'normal';
  const ht = normal ? Math.round(prix * 100 / 1.2) / 100 : null;
  const paiementConfirme = !!v.chkFacture;
  return `<div class="doc">
    ${enteteSociete('Facture', `<b>Facture n° ${esc(v.factureNo)}</b><br>Date : ${esc(dateFr(v.factureDate))}${v.dateVente ? `<br>Date de la vente : ${esc(dateFr(v.dateVente))}` : ''}`, entreprise)}
    <div class="deux"><div></div>${blocPersonne('Facturé à', a)}</div>
    <h2>Désignation</h2>${tableauVehicule(v)}
    <h2>Montant</h2>
    <table>
      ${normal ? `<tr><th style="width:60%">Prix hors taxes</th><td class="droite">${prixDoc(ht)}</td></tr>
        <tr><th>TVA 20 %</th><td class="droite">${prixDoc(prix - ht)}</td></tr>
        <tr class="total"><td>Total TTC</td><td class="droite">${prixDoc(prix)}</td></tr>`
      : `<tr class="total"><td style="width:60%">${v.regimeTVA === 'franchise' ? 'Prix de vente' : 'Prix de vente TTC'}</td><td class="droite">${prix ? prixDoc(prix) : val('')}</td></tr>`}
    </table>
    <h2>Règlement</h2>
    <table>
      ${nombre(v.repriseMontant) ? `<tr><th style="width:60%">Reprise de votre véhicule${v.repriseDesc ? ` (${esc(v.repriseDesc)})` : ''}, déduite</th><td class="droite">− ${prixDoc(nombre(v.repriseMontant))}</td></tr>` : ''}
      ${nombre(v.acompte) ? `<tr><th style="width:60%">Acompte reçu${v.dateAcompte ? ` le ${esc(dateFr(v.dateAcompte))}` : ''}${v.paiementAcompte ? ` (${esc(v.paiementAcompte)})` : ''}</th><td class="droite">− ${prixDoc(nombre(v.acompte))}</td></tr>` : ''}
      ${nombre(v.repriseMontant) || nombre(v.acompte) ? `<tr class="total"><td>${paiementConfirme ? 'Solde réglé' : 'Solde après déductions'}</td><td class="droite">${prixDoc(resteAPayer(v))}</td></tr>` : ''}
      <tr><th style="width:60%">Mode de règlement${nombre(v.repriseMontant) || nombre(v.acompte) ? ' du solde' : ''}</th><td>${val(v.paiementVente)}</td></tr>
      ${v.echeanceFacture ? '<tr><th>Échéance de paiement</th><td>'+esc(dateFr(v.echeanceFacture))+'</td></tr>' : ''}
      ${paiementConfirme ? '<tr><th>Statut</th><td>Payée</td></tr>' : ''}
    </table>
    ${mentionTVA(v.regimeTVA)}
    ${mentionsPro(a, v.conditionsFacture)}
    ${entreprise.iban && v.paiementVente === 'Virement' ? `<p class="petit">Règlement par virement : IBAN ${esc(entreprise.iban)}</p>` : ''}
    ${v.conditionsFacture ? '<p class="petit" style="white-space:pre-line">'+esc(v.conditionsFacture)+'</p>' : ''}
    ${piedSociete(entreprise)}
  </div>`;
}

/* Cerfa 15776*02 officiel (certificat de cession), rempli par-dessus l'image des 2 exemplaires.
   Coordonnées relevées sur une image de 1654 × 2339 px (affichée à 1624 px : facteur 1,0185). */
const K_CERFA = 1654 / 1624;
const posX = (x) => (x * K_CERFA / 16.54).toFixed(2) + '%';
const posY = (y) => (y * K_CERFA / 23.39).toFixed(2) + '%';
const texteCerfa = (txt, x, y, classe = '') => (txt ? `<span class="${classe}" style="left:${posX(x)};top:${posY(y)}">${esc(txt)}</span>` : '');
const casesCerfa = (txt, x0, largeur, y, max) => [...String(txt || '')].slice(0, max)
  .map((ch, k) => texteCerfa(ch, x0 + largeur * (k + 0.5), y, 'c')).join('');
const dateCerfa = (iso, centres, y) => (iso ? iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4) : '').split('')
  .map((ch, k) => texteCerfa(ch, centres[k], y, 'c')).join('');
const croix = (x, y) => texteCerfa('X', x, y, 'c x');
const CENTRES_DATE = (debut) => [0, 1, 2.25, 3.25, 4.5, 5.5, 6.5, 7.5].map((k) => debut + 15.5 + k * 31);

// « 12 bis rue de la Paix » → numéro, extension, type de voie, nom de la voie
function decouperAdresse(adr) {
  const m = String(adr || '').trim().match(/^(\d+)\s*(bis|ter|quater)?\s*,?\s*(rue|avenue|av\.?|boulevard|bd|chemin|place|allée|allee|impasse|route|quai|cours|square|rond-point|lieu-dit|cité|cite|résidence|residence)?\s+(.*)$/i);
  if (!m) return { num: '', ext: '', type: '', nom: String(adr || '') };
  return { num: m[1], ext: m[2] || '', type: m[3] || '', nom: m[4] };
}
function adresseCerfa(o, y1, y2) {
  const a = decouperAdresse(o?.adresse);
  return texteCerfa(a.num, 298, y1) + texteCerfa(a.ext, 430, y1) + texteCerfa(a.type, 562, y1) + texteCerfa(a.nom, 772, y1)
    + casesCerfa(o?.cp, 293, 38.8, y2, 5) + texteCerfa(o?.ville, 524, y2);
}

function docCession(v) {
  const a = client(v.acheteurId);
  const s = societe;
  const dateV = v.dateVente || aujourdhui();
  const immat = (v.immat || '').toUpperCase().replace(/\s/g, '');
  const commun = [
    // Le véhicule
    casesCerfa(immat, 98, 38.6, 327, 9), casesCerfa((v.vin || '').toUpperCase(), 474, 38.65, 327, 17),
    dateCerfa(v.dateMEC, [1218, 1249, 1288, 1319, 1358, 1389, 1420, 1451], 327),
    texteCerfa(v.marque, 102, 394), texteCerfa(v.version, 480, 394), texteCerfa('VP', 882, 394), texteCerfa(v.modele, 1209, 394),
    texteCerfa(v.km ? Number(v.km).toLocaleString('fr-FR') : '', 570, 461),
    // Ancien propriétaire : la société
    croix(108, 761), texteCerfa(s.nom ? `${s.nom}${s.forme ? ' – ' + s.forme.replace(/\s*\(exemple\)/, '') : ''}` : '', 252, 809),
    casesCerfa((s.siret || '').replace(/\D/g, ''), 1076, 31, 809, 14),
    adresseCerfa(s, 893, 948),
    croix(514, 1022), dateCerfa(dateV, CENTRES_DATE(128), 1066),
    texteCerfa(s.ville, 182, 1396), texteCerfa(dateFr(dateV), 530, 1396),
    // Nouveau propriétaire : l'acheteur
    a ? croix(108, 1639) : '', texteCerfa(nomComplet(a), 252, 1715),
    a ? dateCerfa(a.naissance, CENTRES_DATE(193), 1774) : '',
    adresseCerfa(a, 1832, 1887),
    texteCerfa(s.ville, 182, 2085), texteCerfa(dateFr(dateV), 530, 2085),
  ].join('');
  return [1, 2].map((n) => `<div class="cerfa-page"><img src="cerfa15776-${n}.jpg" alt="Cerfa 15776 – exemplaire ${n}">${commun}</div>`).join('');
}

function docSivCession(v) {
  const a = client(v.acheteurId);
  return `<div class="doc">
    ${enteteSociete('Aide-mémoire SIV – déclaration de cession', `Préparé le ${esc(dateFr(aujourdhui()))}`)}
    <p class="interne">Aide-mémoire interne – document non officiel, à ne pas transmettre.</p>
    <p class="petit">Informations à saisir dans votre espace professionnel d’immatriculation (SIV) pour déclarer la cession. Le certificat de cession (Cerfa 15776) reste à faire signer par l’acheteur. Notez ensuite le code de cession donné par le SIV dans la fiche du véhicule.</p>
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
    ${EDITE_PAR}
  </div>`;
}


/* Cerfa 13751*02 officiel (déclaration d'achat + certificat de vente du vendeur), même repère que le 15776. */
const centresDate = (j, m, a, l) => [j + l / 2, j + 1.5 * l, m + l / 2, m + 1.5 * l, a + l / 2, a + 1.5 * l, a + 2.5 * l, a + 3.5 * l];
function adresseCerfaAchat(o, xs, y1, y2) {
  const a = decouperAdresse(o?.adresse);
  return texteCerfa(a.num, xs[0], y1) + texteCerfa(a.ext, xs[1], y1) + texteCerfa(a.type, xs[2], y1) + texteCerfa(a.nom, xs[3], y1)
    + casesCerfa(o?.cp, 236, 38.8, y2, 5) + texteCerfa(o?.ville, 475, y2);
}
function docCerfaAchat(v) {
  const vd = client(v.vendeurId);
  const s = societe;
  const siren = (s.siret || '').replace(/\D/g, '').slice(0, 9);
  const dateA = v.dateAchat || aujourdhui();
  const html = [
    croix(470, 249),
    texteCerfa(s.nom ? `${s.nom}${s.forme ? ' – ' + s.forme.replace(/\s*\(exemple\)/, '') : ''}` : '', 295, 310),
    casesCerfa(siren, 1268, 31.1, 310, 9),
    adresseCerfaAchat(s, [280, 406, 550, 764], 379, 444),
    dateCerfa(dateA, centresDate(348, 441, 533, 38.75), 520),
    texteCerfa((v.immat || '').toUpperCase(), 95, 624), texteCerfa((v.vin || '').toUpperCase(), 590, 628), texteCerfa(v.marque, 1092, 628),
    texteCerfa(v.version, 84, 698), texteCerfa(v.modele, 777, 698), texteCerfa('VP', 1242, 698),
    texteCerfa(s.ville, 155, 1118), dateCerfa(dateA, centresDate(753, 846, 939, 38.6), 1111),
    // Certificat de vente : le vendeur du véhicule
    texteCerfa(nomComplet(vd), 295, 1598),
    adresseCerfaAchat(vd, [242, 383, 527, 747], 1680, 1755),
    dateCerfa(dateA, centresDate(978, 1071, 1164, 38.6), 1841),
    texteCerfa(s.ville, 172, 1941), dateCerfa(dateA, centresDate(552, 645, 738, 38.6), 1936),
  ].join('');
  return `<div class="cerfa-page"><img src="cerfa13751.jpg" alt="Cerfa 13751 – déclaration d’achat">${html}</div>`;
}

function docSivAchat(v) {
  const vd = client(v.vendeurId);
  return `<div class="doc">
    ${enteteSociete('Aide-mémoire SIV – déclaration d’achat', `Préparé le ${esc(dateFr(aujourdhui()))}`)}
    <p class="interne">Aide-mémoire interne – document non officiel, à ne pas transmettre.</p>
    <p class="petit">Informations à saisir dans votre espace professionnel d’immatriculation (SIV) pour déclarer l’achat, dans les 15 jours. Notez ensuite le n° du récépissé de déclaration d’achat dans la fiche du véhicule.</p>
    <h2>Véhicule acheté</h2>
    <table>
      <tr><th style="width:40%">Numéro d’immatriculation</th><td>${val((v.immat || '').toUpperCase())}</td></tr>
      <tr><th>Numéro d’identification (VIN)</th><td>${val(v.vin)}</td></tr>
      <tr><th>Date de 1re immatriculation</th><td>${val(dateOuVide(v.dateMEC))}</td></tr>
      <tr><th>Marque / modèle</th><td>${val(titreVehicule(v))}</td></tr>
      <tr><th>Kilométrage</th><td>${v.km ? esc(kmFr(v.km)) : val('')}</td></tr>
      <tr><th>Date d’achat</th><td>${val(dateOuVide(v.dateAchat))}</td></tr>
      ${COFFRE.droit('compta') ? `<tr><th>Prix d’achat</th><td>${v.prixAchat ? prixDoc(v.prixAchat) : val('')}</td></tr>` : ''}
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
    ${EDITE_PAR}
  </div>`;
}

/* ---------- Livre de police ----------
   Chaque véhicule entré en stock reçoit un numéro d'ordre définitif : une suite par année d'achat.
   Appareils synchronisés : c'est le serveur qui donne le numéro (sync.js), pour qu'il soit unique.
   La ligne du registre est une copie rangée avec le véhicule (v.police). Elle survit à la suppression du
   client, et une information déjà inscrite ne change qu'en laissant une trace (date, avant, après). */
const CHAMPS_POLICE = { date: 'date d’achat', vehicule: 'véhicule', immat: 'immatriculation', vin: 'n° de série', km: 'kilométrage', prixAchat: 'prix d’achat',
  paiement: 'paiement', vendeur: 'vendeur', adresse: 'adresse du vendeur', piece: 'pièce d’identité', sortie: 'date de sortie', acheteur: 'acheteur', prixVente: 'prix de vente',
  recepisse: 'récépissé d’achat', cession: 'code de cession' };
const POLICE_SORTIE = ['sortie', 'acheteur', 'prixVente', 'cession'];
const anneeRegistre = (v) => v.police?.annee || (v.dateAchat || '').slice(0, 4);
const attendNumero = (v) => !v.numPolice && !['a-acheter', 'annule'].includes(v.statut) && !!v.dateAchat;
const parDateAchat = (a, b) => a.dateAchat.localeCompare(b.dateAchat) || (a.creeLe || '').localeCompare(b.creeLe || '');

function ligneActuelle(v, parId) {
  const vd = parId.get(v.vendeurId), ac = parId.get(v.acheteurId), vendu = v.statut === 'vendu';
  return { date: v.dateAchat || '', vehicule: titreVehicule(v) + (v.couleur ? ', ' + v.couleur : ''), immat: (v.immat || '').toUpperCase(), vin: v.vin || '', km: v.km || '',
    prixAchat: v.prixAchat || '', paiement: v.paiementAchat || '', vendeur: nomComplet(vd), adresse: adresseComplete(vd), piece: pieceComplete(vd),
    sortie: vendu ? v.dateVente || '' : '', acheteur: vendu ? nomComplet(ac) : '', prixVente: vendu ? v.prixVendu || v.prixVente || '' : '',
    recepisse: v.recepisseAchat || '', cession: vendu ? v.codeCession || '' : '' };
}
// Met la ligne à jour sans rien effacer en silence. Rend vrai si quelque chose a changé.
function majLignePolice(v, parId) {
  const neuve = ligneActuelle(v, parId);
  if (!v.police?.ligne) { v.police = { ...v.police, annee: anneeRegistre(v), ligne: neuve }; return true; }
  const p = v.police;
  let change = false;
  const tracer = (champ, avant, apres) => { (p.corrections ||= []).push({ le: aujourdhui(), champ, avant, apres }); change = true; };
  for (const [k, nom] of Object.entries(CHAMPS_POLICE)) {
    const avant = p.ligne[k] ?? '', apres = neuve[k];
    if (avant === apres) continue;
    // Client supprimé ou case vidée : l'information inscrite reste (sauf une sortie annulée)
    if (apres === '' && !(POLICE_SORTIE.includes(k) && v.statut !== 'vendu')) continue;
    if (avant !== '') tracer(nom, avant, apres);
    p.ligne[k] = apres; change = true;
  }
  if (v.statut === 'annule' && !p.annule) { p.annule = aujourdhui(); change = true; }
  if (v.statut !== 'annule' && p.annule) { tracer('ligne', 'annulée le ' + dateFr(p.annule), 'rétablie'); delete p.annule; }
  return change;
}
function numeroterPolice() {
  // Le registre est tenu par le propriétaire : un employé ne voit ni les prix d'achat, ni si l'appli est synchronisée
  if (!COFFRE.proprio() || typeof lectureSeule === 'undefined' || typeof syncConnecte === 'undefined' || lectureSeule()) return;
  let change = false;
  const aNumeroter = MODE_TEST || !syncConnecte() ? vehicules.filter(attendNumero).sort(parDateAchat) : [];
  if (aNumeroter.length) {
    const c = compteurs();
    for (const v of vehicules) if (v.numPolice) { const k = 'police-' + anneeRegistre(v); c[k] = Math.max(c[k] || 0, v.numPolice); }
    for (const v of aNumeroter) { const k = 'police-' + v.dateAchat.slice(0, 4); v.numPolice = c[k] = (c[k] || 0) + 1; }
    localStorage.setItem(CLE_COMPTEURS, JSON.stringify(c));
    change = true;
  }
  const parId = new Map(clients.map((c) => [c.id, c]));
  for (const v of vehicules) if (v.numPolice) change = majLignePolice(v, parId) || change;
  if (change) localStorage.setItem(CLE_V, JSON.stringify(vehicules));
}
function entreesPolice(annee) {
  numeroterPolice();
  return vehicules.filter((v) => v.numPolice && anneeRegistre(v) === annee).sort((a, b) => a.numPolice - b.numPolice);
}
const lignePolice = (v) => v.police?.ligne || ligneActuelle(v, new Map(clients.map((c) => [c.id, c])));
function manquesPolice(v) {
  if (v.police?.annule) return [];
  const p = lignePolice(v);
  return [['vendeur', 'vendeur non indiqué'], ['piece', 'pièce d’identité du vendeur'], ['adresse', 'adresse du vendeur'], ['immat', 'immatriculation'], ['vin', 'n° de série'],
    ['prixAchat', 'prix d’achat'], ['paiement', 'mode de paiement']].filter(([k]) => !p[k] && (p.vendeur || !['piece', 'adresse'].includes(k))).map(([, nom]) => nom);
}
const valeurPolice = (champ, x) => (x === '' ? '(vide)' : /date/.test(champ) ? dateFr(x) : /prix/.test(champ) ? prixDoc(x) : String(x));
const correctionsPolice = (v) => (v.police?.corrections || []).map((c) => `${dateFr(c.le)}, ${c.champ} : ${valeurPolice(c.champ, c.avant)} → ${valeurPolice(c.champ, c.apres)}`);
function docPolice(annee, ecran = false) {
  const lignes = entreesPolice(annee);
  const tableau = `<table>
    <tr><th>N°</th><th>Date d’achat</th><th>Véhicule</th><th>Immat.</th><th>N° de série</th><th>Km</th><th>Prix d’achat</th><th>Paiement</th>
      <th>Vendeur (nom, adresse)</th><th>Pièce d’identité du vendeur</th><th>Date de sortie</th><th>Acheteur</th><th>Prix de vente</th><th>Déclarations SIV</th></tr>
    ${lignes.map((v) => {
      const p = lignePolice(v), annule = v.police?.annule;
      return `<tr class="${annule ? 'annule' : ''}"${ecran ? ` data-ouvrir-v="${esc(v.id)}" style="cursor:pointer"` : ''}>
        <td>${esc(v.numPolice)}</td><td>${esc(dateOuVide(p.date))}</td><td>${esc(p.vehicule)}</td>
        <td>${val(p.immat)}</td><td>${val(p.vin)}</td><td style="white-space:nowrap">${p.km ? esc(Number(p.km).toLocaleString('fr-FR')) : ''}</td>
        <td>${p.prixAchat ? prixDoc(p.prixAchat) : val('')}</td><td>${val(p.paiement)}</td>
        <td>${p.vendeur ? `${esc(p.vendeur)}<br>${val(p.adresse)}` : val('')}</td><td>${val(p.piece)}</td>
        ${annule ? `<td class="motif" colspan="4">Ligne annulée le ${esc(dateFr(annule))}</td>` : `<td>${esc(dateOuVide(p.sortie))}</td><td>${esc(p.acheteur)}</td>
        <td>${p.prixVente ? prixDoc(p.prixVente) : ''}</td>
        <td>${[p.recepisse ? `Achat : ${esc(p.recepisse)}` : '', p.cession ? `Cession : ${esc(p.cession)}` : ''].filter(Boolean).join('<br>')}</td>`}</tr>`;
    }).join('')}
  </table>`;
  const corrigees = lignes.filter((v) => v.police?.corrections?.length);
  const corrections = corrigees.length ? `<h2>Corrections</h2><ul class="petit">${corrigees.map((v) => correctionsPolice(v).map((t) => `<li>N° ${esc(v.numPolice)} – ${esc(t)}</li>`).join('')).join('')}</ul>` : '';
  if (ecran) return lignes.length ? `<div class="doc police">${tableau}${corrections}</div>` : '<p class="note">Aucun véhicule acheté sur cette année.</p>';
  return `<div class="doc police">
    ${enteteSociete(`Livre de police – registre des véhicules d’occasion ${annee}`, `Édité le ${esc(dateFr(aujourdhui()))}`)}
    ${tableau}${corrections}
    ${EDITE_PAR}
  </div>`;
}

/* ---------- Aperçu et impression ---------- */
let pageLarge = false;
let pageCerfa = false;
function apercu(titre, html, paysage = false) {
  pageLarge = paysage;
  pageCerfa = html.includes('cerfa-page');
  $('#titreApercu').textContent = titre;
  $('#feuille').innerHTML = html;
  $('#feuille').style.maxWidth = paysage ? '1100px' : '820px';
  $('#dlgApercu').showModal();
}
$('#btnPdf').addEventListener('click', () => telechargerPdf($('#titreApercu').textContent, $('#feuille').innerHTML, pageLarge));
$('#btnImprimer').addEventListener('click', async () => {
  $('#impression').innerHTML = `<style>@page { size: A4 ${pageLarge ? 'landscape' : 'portrait'}; margin: ${pageCerfa ? 0 : '12mm'}; }</style>` + $('#feuille').innerHTML;
  $('#dlgApercu').close();
  document.body.classList.add('impression');
  // Attendre que les images du Cerfa soient chargées avant d'imprimer
  await Promise.all($$('#impression img').map((img) => (img.complete ? null : new Promise((fin) => { img.onload = fin; img.onerror = fin; }))));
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
  if (COFFRE.droit('ventes') && !v.factureNo && ['reserve','vendu'].includes(v.statut) && (!v.echeanceFacture || !v.conditionsFacture))
    m.push('Vérifier l’échéance et les mentions de facturation dans Vente / réservation.');
  if (a && !a.siren && /Kbis/i.test(a.pieceType || '')) m.push('Client professionnel : ajoutez son SIREN dans la fiche client, les mentions obligatoires suivront');
  if (COFFRE.droit('ventes') && !v.factureNo && a?.siren) m.push('Client professionnel : MyGarage Pro n’émet pas encore de facture au format électronique. Voyez avec votre comptable quelle plateforme agréée utiliser.');
  if (!v.immat) m.push('Immatriculation');
  if (!v.vin) m.push('Numéro de série (VIN)');
  if (!v.dateMEC) m.push('Date de 1re mise en circulation');
  if (COFFRE.droit('ventes') && !(v.prixVendu || v.prixVente)) m.push('Prix de vente');
  if (!societe.nom || !societe.siret || !societe.adresse) m.push('Informations de votre société (bloc « Ma société »)');
  if (['reserve', 'vendu'].includes(v.statut)) checklistManquante(v).forEach((l) => m.push(`À remettre à l’acheteur : ${l} (fiche du véhicule, « Avant de remettre les clés »)`));
  return m.length ? `<div class="alerte-doc">À compléter pour des documents complets :<ul>${m.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
}

function rendreDocuments() {
  // Ma société
  const s = societe;
  const complet = s.nom && s.siret && s.adresse;
  $('#carteSociete').innerHTML = `<h3>${ic('building-2')} Ma société</h3>
    <div class="societe-resume">${s.nom ? `<b>${esc(s.nom)}</b>${s.forme ? ` – ${esc(s.forme)}` : ''}<br>${esc(adresseComplete(s))}<br>SIRET ${esc(s.siret || '—')}${s.tva ? ` · TVA ${esc(s.tva)}` : ''}` : '<span class="note">Pas encore renseignée.</span>'}</div>
    ${complet ? '' : '<div class="alerte-doc">Renseignez le nom, l’adresse et le SIRET : ils figurent sur tous les documents.</div>'}
    <button class="btn proprio" id="modifierSociete" style="margin-top:10px">${ic('pencil')} ${s.nom ? 'Modifier' : 'Renseigner'}</button>`;

  // Choix du véhicule : vendus et réservés d'abord
  const ancien = $('#docVehicule').value;
  const ordre = { vendu: 0, reserve: 1, 'en-vente': 2, preparation: 3, 'a-acheter': 4, annule: 5 };
  const liste = vehicules.slice().sort((a, b) => ordre[a.statut] - ordre[b.statut] || (b.dateVente || b.dateAchat || '').localeCompare(a.dateVente || a.dateAchat || ''));
  $('#docVehicule').innerHTML = '<option value="">— Choisir un véhicule —</option>' + liste.map((v) =>
    `<option value="${esc(v.id)}">${esc(titreVehicule(v))}${v.immat ? ` · ${esc(v.immat.toUpperCase())}` : ''} — ${STATUTS[v.statut]}${v.acheteurId ? ` · ${esc(nomClient(v.acheteurId))}` : ''}</option>`).join('');
  if (ancien && vehicules.some((v) => v.id === ancien)) $('#docVehicule').value = ancien;
  majChoixDoc();

  // Livre de police
  numeroterPolice();
  const annees = [...new Set(vehicules.filter((v) => v.numPolice).map(anneeRegistre))].sort().reverse();
  if (!annees.includes(aujourdhui().slice(0, 4))) annees.unshift(aujourdhui().slice(0, 4));
  const anneeChoisie = $('#anneePolice').value || annees[0];
  $('#anneePolice').innerHTML = annees.map((a) => `<option ${a === anneeChoisie ? 'selected' : ''}>${a}</option>`).join('');
  rendrePolice();
}

function majChoixDoc() {
  const v = vehiculeDoc();
  $('#docAlertes').innerHTML = alertesVente(v);
  $('#etatArchive').textContent = v?.avoir ? 'Avoir total '+v.avoir.numero+' · facture '+v.factureNo : '';
  $('#outilsDossier').hidden = !v || !COFFRE.proprio();
  $('#creerAvoir').hidden = !v?.archiveFacture || !COFFRE.proprio();
  $('#creerAvoir').textContent = v?.avoir ? 'Voir l’avoir '+v.avoir.numero : 'Créer un avoir total';
  $('#remettreEnVente').hidden = !v?.avoir || !COFFRE.proprio();
  const passees = COFFRE.droit('ventes') ? v?.facturesPassees || [] : [];
  $('#ventesPassees').hidden = !passees.length;
  $('#ventesPassees').innerHTML = passees.map((p, i) => `<button type="button" class="btn" data-passee="${i}|facture">Vente annulée · facture ${esc(p.factureNo)}</button><button type="button" class="btn" data-passee="${i}|avoir">Avoir ${esc(p.avoir.numero)}</button>`).join('');
  $$('#docBoutons button').forEach((b) => { b.disabled = !v; });
}

function rendrePolice() {
  const annee = $('#anneePolice').value;
  const lignes = entreesPolice(annee);
  $('#nbPolice').textContent = lignes.length;
  const incomplets = lignes.map((v) => ({ v, m: manquesPolice(v) })).filter((x) => x.m.length);
  const enAttente = vehicules.filter(attendNumero).length;
  const numeros = lignes.map((v) => v.numPolice), doubles = [...new Set(numeros.filter((n, i) => numeros.indexOf(n) !== i))];
  $('#alertesPolice').innerHTML = (enAttente ? `<div class="alerte-doc">${enAttente} véhicule${enAttente > 1 ? 's attendent leur' : ' attend son'} numéro : il est donné par le serveur dès que le propriétaire ouvre l’appli avec Internet.</div>` : '')
    + (doubles.length ? `<div class="alerte-doc">Numéro en double dans ce registre : ${doubles.join(', ')}. Signalez-le à contact@mrdigitalsolutions.fr.</div>` : '')
    + (incomplets.length
    ? `<div class="alerte-doc">${incomplets.length} ligne${incomplets.length > 1 ? 's' : ''} incomplète${incomplets.length > 1 ? 's' : ''} (cliquez sur une ligne pour compléter la fiche) :<ul>${incomplets.slice(0, 6).map(({ v, m }) => `<li>N° ${v.numPolice} ${esc(titreVehicule(v))} : ${esc(m.join(', '))}</li>`).join('')}${incomplets.length > 6 ? `<li>… et ${incomplets.length - 6} autres</li>` : ''}</ul></div>`
    : '');
  $('#tableauPolice').innerHTML = docPolice(annee, true);
}

function ouvrirSociete() {
  const f = $('#formSociete');
  for (const k of CHAMPS_SOCIETE) f.elements[k].value = societe[k] || (k === 'theme' ? 'mgp' : '');
  logoEnCours = societe.logo || '';
  $('#fichierLogo').value = '';
  apercuLogo();
  $('#dlgSociete').showModal();
}
$('#mSociete').addEventListener('click', () => { $('#dlgMenu').close(); ouvrirSociete(); });
$('#vueDocuments').addEventListener('click', async (e) => {
  if (e.target.closest('#modifierSociete')) { ouvrirSociete(); return; }
  const ligne = e.target.closest('[data-ouvrir-v]');
  if (ligne) { ouvrirVehicule(ligne.dataset.ouvrirV); return; }
  const bouton = e.target.closest('[data-doc]');
  if (!bouton) return;
  const v = vehiculeDoc();
  if (!v) return;
  const type = bouton.dataset.doc;
  if (!COFFRE.droit('ventes') && ['commande','brouillon','facture'].includes(type)) return;
  if (type === 'commande') apercu(`Bon de commande – ${titreVehicule(v)}`, docCommande(v));
  if (type === 'cession') apercu(`Certificat de cession (Cerfa 15776) – ${titreVehicule(v)}`, docCession(v));
  if (type === 'achat') apercu(`Déclaration d’achat (Cerfa 13751) – ${titreVehicule(v)}`, docCerfaAchat(v));
  if (type === 'siv-achat') apercu(`Aide-mémoire SIV – achat – ${titreVehicule(v)}`, docSivAchat(v));
  if (type === 'siv-cession') apercu(`Aide-mémoire SIV – cession – ${titreVehicule(v)}`, docSivCession(v));
  const brouillon = () => apercu('Brouillon de facture', docFacture({ ...v, archiveFacture:null, factureNo:'BROUILLON — sans valeur définitive', factureDate:aujourdhui() }));
  if (type === 'brouillon') return brouillon();
  if (type !== 'facture') return;
  if (v.factureNo) return afficherFacture(v);
  if (!COFFRE.proprio()) {
    await GarageUI.informer('Seul le propriétaire peut valider une facture : elle reçoit un numéro définitif. Voici le brouillon.');
    return brouillon();
  }
  if (lectureSeule()) return GarageUI.informer('Abonnement inactif : l’appli est en consultation seule. Réactivez votre abonnement pour valider une facture.');
  const contenu = contenuFacture(v), manques = manquesFacture(v), vente = (v.facturesPassees || []).length + 1;
  if (manques.length) {
    await GarageUI.informer('Cette facture ne peut pas encore être validée. Il manque : ' + manques.join(' ; ') + '. Voici le brouillon.');
    return brouillon();
  }
  if (!MODE_TEST && (!syncConnecte() || !navigator.onLine)) {
    await GarageUI.informer('Pour obtenir un numéro unique, activez la synchronisation et connectez-vous à Internet. Le brouillon reste disponible.');
    return brouillon();
  }
  if (Math.round(resteAPayer(v)*100)<0) return GarageUI.informer('Le total de la reprise et de l’acompte dépasse le prix de vente. Vérifiez les montants avant de valider.');
  if (!await GarageUI.confirmer('Valider définitivement la facture de ' + titreVehicule(v) + ' pour ' + prixDoc(prixFinalV(v)) + ' ? Les informations seront figées.')) return;
  bouton.disabled = true;
  try {
    const an = aujourdhui().slice(0,4);
    const cle = 'facture-' + an;
    const minimum = compteurs()[cle] || 0;
    const f = MODE_TEST ? {
      factureNo:'TEST-F' + an + '-' + String(prochainNumero('facture').n).padStart(4,'0'),
      factureDate:aujourdhui(), archiveFacture:contenu
    } : await syncAppel('', {action:'facturer', id:v.id, vente, contenu, minimum}, syncEtat().jeton);
    if (!f.archiveFacture || !f.factureNo) throw Error('serveur');
    const actuel = vehicules.find(x => x.id === v.id);
    if (!actuel) throw Error('fiche');
    Object.assign(actuel,{ factureNo:f.factureNo, factureDate:f.factureDate, archiveFacture:f.archiveFacture });
    localStorage.setItem(CLE_V, JSON.stringify(vehicules));
    const c = compteurs(), k = 'facture-' + f.factureDate.slice(0,4);
    c[k] = Math.max(c[k] || 0, Number(f.factureNo.split('-').pop()));
    localStorage.setItem(CLE_COMPTEURS,JSON.stringify(c));
    if (JSON.stringify(f.archiveFacture) !== JSON.stringify(contenu)) await GarageUI.informer('Une facture existe déjà pour ce véhicule. Voici la version enregistrée.');
    majChoixDoc();
    afficherFacture(actuel);
  } catch {
    GarageUI.informer('Validation non confirmée. Vérifiez la connexion et réessayez sur cette même fiche pour récupérer le numéro. Ne créez pas de deuxième fiche.');
  } finally { bouton.disabled = false; }
});
$('#docVehicule').addEventListener('change', majChoixDoc);
$('#anneePolice').addEventListener('change', rendrePolice);
$('#imprimerPolice').addEventListener('click', () => apercu(`Livre de police ${$('#anneePolice').value}`, docPolice($('#anneePolice').value), true));

$('#excelPolice').addEventListener('click', () => {
  const annee = $('#anneePolice').value;
  const cellule = (x) => { const s = String(x ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lignes = ['N°;Date d\'achat;Véhicule;Immatriculation;N° de série;Kilométrage;Prix d\'achat;Paiement;Vendeur;Adresse du vendeur;Pièce d\'identité du vendeur;Date de sortie;Acheteur;Prix de vente;Récépissé déclaration d\'achat (SIV);Code de cession (SIV);Corrections et annulation'];
  for (const v of entreesPolice(annee)) {
    const p = lignePolice(v);
    lignes.push([v.numPolice, dateOuVide(p.date), p.vehicule, p.immat, p.vin, p.km, p.prixAchat, p.paiement, p.vendeur, p.adresse, p.piece, dateOuVide(p.sortie), p.acheteur, p.prixVente,
      p.recepisse, p.cession, [v.police?.annule ? 'Ligne annulée le ' + dateFr(v.police.annule) : '', ...correctionsPolice(v)].filter(Boolean).join(' | ')].map(cellule).join(';'));
  }
  telecharger(`livre-de-police-${annee}.csv`, '﻿' + lignes.join('\r\n'), 'text/csv;charset=utf-8');
  toast('Livre de police exporté pour Excel');
});

$('#dlgSociete').addEventListener('close', () => {
  if ($('#dlgSociete').returnValue !== 'ok') return;
  const f = $('#formSociete');
  for (const k of CHAMPS_SOCIETE) societe[k] = f.elements[k].value.trim();
  societe.logo = logoEnCours;
  try { localStorage.setItem(CLE_SOCIETE, JSON.stringify(societe)); } catch { GarageUI.informer('Le logo est trop lourd : choisissez une image plus petite.'); }
  majEntete();
  toast('Informations de la société enregistrées');
  rendreDocuments();
});

/* ---------- Personnalisation : nom et logo du garage en haut de l'appli (MyGarage Pro) ---------- */
const CHAMPS_SOCIETE = ['nom', 'forme', 'adresse', 'cp', 'ville', 'siret', 'rcs', 'tva', 'capital', 'tel', 'email', 'iban', 'regimeDefaut', 'enseigne', 'slogan', 'theme'];
const PRODUIT = 'MyGarage Pro';
let logoEnCours = '';
function majEntete() {
  const l1 = (societe.enseigne || societe.nom || PRODUIT).toUpperCase();
  const l2 = (societe.enseigne || societe.nom) ? (societe.slogan || '').toUpperCase() : 'GESTION DU GARAGE';
  // Sans nom de garage : « MYGARAGE PRO » avec « PRO » à la couleur du logo
  if (l1 === PRODUIT.toUpperCase()) $('#ligne1').innerHTML = 'MYGARAGE <span class="pro-marque">PRO</span>';
  else $('#ligne1').textContent = l1;
  $('#ligne1').className = 'elite' + (l1.length > 20 ? ' tres-long' : l1.length > 13 ? ' long' : '');
  $('#ligne2').textContent = l2;
  $('#ligne2').hidden = !l2;
  const noirOr = societe.theme === 'or';
  document.body.classList.toggle('theme-mgp', !noirOr);
  document.querySelector('meta[name="theme-color"]').content = noirOr ? '#0c0c0c' : '#0f1b2d';
  // Logo par défaut : la voiture dorée en « Noir et or », l'icône MyGarage Pro sinon
  $('#imgLogo').src = societe.logo || (noirOr ? 'voiture.png' : 'icon-192.png');
  $('#imgLogo').classList.toggle('perso', !!societe.logo);
  $('#imgLogo').classList.toggle('defaut', !societe.logo && !noirOr);
  const nom = societe.enseigne || societe.nom;
  $('#logoApp').title = nom ? `${nom} – ${PRODUIT}` : PRODUIT;
  document.title = (MODE_TEST ? '🧪 TEST – ' : '') + (nom ? `${nom} – ${PRODUIT}` : PRODUIT);
}
function apercuLogo() {
  $('#apercuLogo').innerHTML = logoEnCours ? `<img src="${logoEnCours}" alt="Logo"><button type="button" class="btn" id="retirerLogo">Retirer le logo</button>` : '';
}
// Réduit le logo (400 px de large au plus) pour ne pas alourdir les sauvegardes
function reduireLogo(f, fini) {
  const img = new Image();
  img.onload = () => {
    const k = Math.min(1, 400 / img.width, 200 / img.height);
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(img.src);
    fini(c.toDataURL('image/png'));
  };
  img.src = URL.createObjectURL(f);
}
$('#fichierLogo').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  reduireLogo(f, (url) => { logoEnCours = url; apercuLogo(); });
});
$('#apercuLogo').addEventListener('click', (e) => { if (e.target.id === 'retirerLogo') { logoEnCours = ''; $('#fichierLogo').value = ''; apercuLogo(); } });
majEntete();

function afficherFacture(v) {
  const html = docFacture(v);
  apercu('Facture '+v.factureNo,html);
  if (v.archiveFacture) Dossiers.archiver(v,v.factureNo,html);
}

function docAvoir(v) {
  const {societe:s,acheteur,vehicule:vente}=v.archiveFacture;
  const a=v.avoir, normal=vente.regimeTVA==='normal';
  const ttc=Math.round(a.montant*100), ht=Math.round(ttc/1.2);
  const ligne=(libelle,centimes,classe='')=>'<tr class="'+classe+'"><td>'+libelle+'</td><td class="droite">'+prixDoc(centimes/100)+'</td></tr>';
  return '<div class="doc">'+enteteSociete('Avoir intégral','<b>Avoir n° '+esc(a.numero)+'</b><br>Émis le '+esc(dateFr(a.date)),s)+
    '<div class="deux"><div>Facture d’origine <b>'+esc(a.factureNo)+'</b><br>Du '+esc(dateFr(v.factureDate))+'</div>'+blocPersonne('Client',acheteur)+'</div>'+
    '<h2>Annulation intégrale</h2><p>'+esc(a.motif)+'</p>'+tableauVehicule(vente)+
    '<h2>Montant de l’avoir</h2><table>'+(normal ? ligne('Montant HT',ht)+ligne('TVA 20 %',ttc-ht) : '')+
    ligne('Total TTC à déduire',ttc,'total')+'</table>'+
    mentionTVA(vente.regimeTVA).replace('cette facture','cet avoir')+
    '<p class="petit">Ce document ne constitue pas un justificatif de remboursement.</p>'+piedSociete(s)+'</div>';
}
$('#creerAvoir').addEventListener('click',async()=>{
  const v=vehiculeDoc();
  if (!v?.archiveFacture || !COFFRE.proprio()) return;
  const montrer = fiche=>{
    const html=docAvoir(fiche);
    apercu('Avoir '+fiche.avoir.numero,html);
    Dossiers.archiver(fiche,fiche.avoir.numero,html);
  };
  if(v.avoir) return montrer(v);
  if(lectureSeule() || (!MODE_TEST && (!syncConnecte() || !navigator.onLine)))
    return GarageUI.informer('Activez la synchronisation et connectez-vous pour numéroter l’avoir.');
  const vente=v.archiveFacture.vehicule, montant=nombre(vente.prixVendu) || nombre(vente.prixVente);
  const bloc=GarageUI.creer('div');
  const label=GarageUI.creer('label','Motif de l’annulation');
  const motif=GarageUI.creer('input');
  motif.maxLength=200;motif.type='text';motif.placeholder='Ex. retour du véhicule';
  label.append(motif);
  bloc.append(GarageUI.creer('p','Crédit intégral de '+prixDoc(montant)+' sur la facture '+v.factureNo+'. Cette opération définitive conserve la facture. Elle ne rembourse pas le client et ne modifie pas le stock. Vous pourrez ensuite remettre le véhicule en vente.'),label);
  const accord=await GarageUI.fenetre('Créer un avoir total',bloc,[['Valider l’avoir',true,'mgp-danger']],'Annuler');
  if(!accord)return;
  if(!motif.value.trim())return GarageUI.informer('Saisissez un motif pour créer l’avoir. Aucun avoir n’a été émis.');
  $('#creerAvoir').disabled=true;
  try {
    const a=MODE_TEST ? {numero:'TEST-A'+aujourdhui().slice(0,4)+'-'+String(prochainNumero('avoir').n).padStart(4,'0'),date:aujourdhui(),factureNo:v.factureNo,motif:motif.value.trim(),montant} :
      (await syncAppel('',{action:'avoir',id:v.id,vente:(v.facturesPassees || []).length+1,motif:motif.value.trim(),factureNo:v.factureNo},syncEtat().jeton)).avoir;
    const actuel=vehicules.find(x=>x.id===v.id);
    if(!a || a.factureNo!==actuel.factureNo || a.montant!==montant)throw Error('facture');
    actuel.avoir=a;
    localStorage.setItem(CLE_V,JSON.stringify(vehicules));
    majChoixDoc();
    montrer(actuel);
  }catch{
    GarageUI.informer('Avoir non confirmé. Rouvrez cette même facture et réessayez pour récupérer son numéro.');
  }finally{$('#creerAvoir').disabled=false;}
});

/* Après un avoir : la vente annulée est rangée telle quelle, et le véhicule peut être revendu avec une nouvelle facture. */
$('#remettreEnVente').addEventListener('click', async () => {
  const v = vehiculeDoc();
  if (!v?.avoir || !COFFRE.proprio()) return;
  if (lectureSeule()) return GarageUI.informer('Abonnement inactif : l’appli est en consultation seule.');
  if (!await GarageUI.confirmer(titreVehicule(v) + ' revient en stock, « En vente ».\nLa facture ' + v.factureNo + ' et l’avoir ' + v.avoir.numero + ' restent conservés. L’acheteur, le prix final et les règlements de l’ancienne vente sont retirés de la fiche.')) return;
  const actuel = vehicules.find((x) => x.id === v.id);
  if (!actuel?.avoir) return;
  const { factureNo, factureDate, archiveFacture, avoir } = actuel;
  actuel.facturesPassees = [...(actuel.facturesPassees || []), { factureNo, factureDate, archiveFacture, avoir }];
  for (const k of ['factureNo', 'factureDate', 'archiveFacture', 'avoir', 'repriseId']) delete actuel[k];
  for (const k of ['acheteurId', 'prixVendu', 'dateVente', 'paiementVente', 'echeanceFacture', 'conditionsFacture', 'codeCession', 'acompte', 'dateAcompte', 'paiementAcompte', 'repriseDesc', 'repriseMontant']) actuel[k] = '';
  for (const [k] of CHECKLIST_V) actuel[k] = false;
  actuel.statut = 'en-vente';
  enregistrerVehicules();
  toast('Véhicule remis en vente');
});
$('#ventesPassees').addEventListener('click', (e) => {
  const b = e.target.closest('[data-passee]'), v = vehiculeDoc();
  if (!b || !v) return;
  const [i, quoi] = b.dataset.passee.split('|'), fiche = { ...v, ...v.facturesPassees[i] };
  if (quoi === 'facture') return afficherFacture(fiche);
  const html = docAvoir(fiche);
  apercu('Avoir ' + fiche.avoir.numero, html);
  Dossiers.archiver(fiche, fiche.avoir.numero, html);
});
