'use strict';
/* Elite Autos Signature – notes de frais : toutes les dépenses hors prix d'achat des véhicules
   (essence, repas, péages, transport, loyer, assurance, abonnements…), avec suivi des justificatifs et des remboursements. */

const CLE_DEPENSES = MODE_TEST ? 'eas-depenses-test' : 'eas-depenses';
const VERSION_DEPENSES_TEST = '1';
const CATEGORIES_DEPENSE = ['Carburant', 'Repas', 'Péage / parking', 'Transport (train, taxi, avion…)', 'Hôtel', 'Pièces / fournitures',
  'Outillage / matériel', 'Annonces (Leboncoin…)', 'Téléphone / internet', 'Loyer', 'Électricité / eau', 'Assurance', 'Banque / frais bancaires',
  'Comptable / juridique', 'Cartes grises / démarches', 'Autre'];

let depenses = (() => { try { return JSON.parse(localStorage.getItem(CLE_DEPENSES)) || []; } catch { return []; } })();
let depenseOuverte = null;

function enregistrerDepenses() {
  localStorage.setItem(CLE_DEPENSES, JSON.stringify(depenses));
  rafraichir();
}
const aRembourser = (d) => d.paiement === 'perso' && !d.rembourse;
const libellePaiement = (p) => (p === 'perso' ? 'Payé personnellement' : p || '');

/* ---------- Fenêtre de saisie ---------- */
function ouvrirDepense(id, modele = null) {
  const d = depenses.find((x) => x.id === id) || modele || { date: aujourdhui(), categorie: 'Carburant', paiement: 'Carte de la société' };
  depenseOuverte = id && depenses.some((x) => x.id === id) ? id : null;
  const f = $('#formDepense');
  f.elements.categorie.innerHTML = CATEGORIES_DEPENSE.map((c) => `<option>${esc(c)}</option>`).join('');
  f.elements.vehiculeId.innerHTML = '<option value="">— Aucun —</option>' + vehicules
    .map((v) => `<option value="${esc(v.id)}">${esc(titreVehicule(v))}${v.immat ? ` · ${esc(v.immat.toUpperCase())}` : ''}</option>`).join('');
  for (const k of ['date', 'categorie', 'libelle', 'montant', 'tva', 'paiement', 'payePar', 'vehiculeId', 'notes']) f.elements[k].value = d[k] ?? '';
  if (!f.elements.categorie.value) f.elements.categorie.value = 'Autre';
  for (const k of ['justificatif', 'rembourse', 'fixe']) f.elements[k].checked = !!d[k];
  $('#titreDepense').innerHTML = ic('receipt') + (depenseOuverte ? ' Modifier la dépense' : ' Nouvelle dépense');
  $('#btnSupprimerD').hidden = !depenseOuverte;
  majFormDepense();
  $('#dlgDepense').returnValue = '';
  $('#dlgDepense').showModal();
}
function majFormDepense() {
  const perso = $('#formDepense').elements.paiement.value === 'perso';
  $('#blocPayePar').hidden = !perso;
  $('#blocRembourse').hidden = !perso;
}
$('#formDepense').elements.paiement.addEventListener('change', majFormDepense);
$('#formDepense').elements.categorie.addEventListener('change', (e) => {
  const fixe = ['Loyer', 'Électricité / eau', 'Assurance', 'Téléphone / internet', 'Banque / frais bancaires'].includes(e.target.value);
  if (fixe && !depenseOuverte) $('#formDepense').elements.fixe.checked = true;
});
$('#dlgDepense').addEventListener('close', () => {
  if ($('#dlgDepense').returnValue !== 'ok') return;
  const f = $('#formDepense');
  const d = { id: depenseOuverte || 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
  for (const k of ['date', 'categorie', 'libelle', 'paiement', 'payePar', 'vehiculeId', 'notes']) d[k] = f.elements[k].value.trim();
  d.montant = f.elements.montant.value === '' ? '' : Number(f.elements.montant.value);
  d.tva = f.elements.tva.value === '' ? '' : Number(f.elements.tva.value);
  for (const k of ['justificatif', 'rembourse', 'fixe']) d[k] = f.elements[k].checked;
  if (d.paiement !== 'perso') { d.payePar = ''; d.rembourse = false; }
  const i = depenses.findIndex((x) => x.id === d.id);
  if (i >= 0) depenses[i] = d; else depenses.push(d);
  enregistrerDepenses();
  toast(i >= 0 ? 'Dépense modifiée' : 'Dépense ajoutée');
});
$('#btnSupprimerD').addEventListener('click', async () => {
  if (!depenseOuverte || !await GarageUI.confirmer('Supprimer cette dépense ?')) return;
  const fiche = depenses.find(x => x.id === depenseOuverte);
  versCorbeille('depenses',fiche,fiche.libelle || fiche.date);
  depenses = depenses.filter((x) => x.id !== depenseOuverte);
  $('#dlgDepense').close('supprime');
  enregistrerDepenses();
  toast('Dépense supprimée');
});

/* ---------- Dépenses fixes : recopier celles du mois précédent ---------- */
function reprendreFixes(mois) { // mois = 'AAAA-MM'
  const [a, m] = mois.split('-').map(Number);
  const prec = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
  const fixes = depenses.filter((d) => d.fixe && (d.date || '').startsWith(prec));
  const dejaLa = (d) => depenses.some((x) => x.fixe && (x.date || '').startsWith(mois) && x.categorie === d.categorie && x.libelle === d.libelle);
  const nouvelles = fixes.filter((d) => !dejaLa(d)).map((d) => {
    const jour = Math.min(Number(d.date.slice(8, 10)), new Date(a, m, 0).getDate());
    return { ...d, id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: `${mois}-${String(jour).padStart(2, '0')}`, justificatif: false, rembourse: false };
  });
  depenses.push(...nouvelles);
  return { trouvees: fixes.length, ajoutees: nouvelles.length };
}

/* ---------- Données de démonstration ---------- */
function depensesTest() {
  const jour = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const debutMois = (decalage, j) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + decalage); d.setDate(j); return d.toISOString().slice(0, 10); };
  const L = [
    [debutMois(0, 1), 'Loyer', 'Loyer du local (exemple)', 1200, 200, 'Virement', '', true, true],
    [debutMois(-1, 1), 'Loyer', 'Loyer du local (exemple)', 1200, 200, 'Virement', '', true, true],
    [debutMois(-1, 5), 'Assurance', 'Assurance garage W (exemple)', 310, 0, 'Virement', '', true, true],
    [debutMois(-1, 8), 'Téléphone / internet', 'Box + forfait mobile (exemple)', 65, 10.83, 'Carte de la société', '', true, true],
    [debutMois(-1, 10), 'Annonces (Leboncoin…)', 'Pack annonces pro (exemple)', 149, 24.83, 'Carte de la société', '', true, true],
    [jour(-6), 'Carburant', 'Plein pour aller chercher la Prius+ (exemple)', 78.4, 13.07, 'Carte de la société', '', true, false, 'vtest1'],
    [jour(-6), 'Repas', 'Déjeuner sur la route (exemple)', 24.5, 2.23, 'perso', 'Karim', false, false],
    [jour(-6), 'Péage / parking', 'Péage A7 (exemple)', 18.7, 3.12, 'Carte de la société', '', true, false, 'vtest1'],
    [jour(-3), 'Transport (train, taxi, avion…)', 'Billet de train aller pour récupérer la Golf (exemple)', 59, 5.36, 'perso', 'Karim', true, false, 'vtest8'],
    [jour(-2), 'Pièces / fournitures', 'Produits de nettoyage (exemple)', 42.9, 7.15, 'Espèces (caisse)', '', false, false],
  ];
  return L.map(([date, categorie, libelle, montant, tva, paiement, payePar, justificatif, fixe, vehiculeId], i) => ({
    id: 'dtest' + i, date, categorie, libelle, montant, tva, paiement, payePar, justificatif, fixe, vehiculeId: vehiculeId || '', rembourse: false, notes: '',
  }));
}
if (MODE_TEST && localStorage.getItem('eas-depenses-test-version') !== VERSION_DEPENSES_TEST) {
  depenses = depensesTest();
  localStorage.setItem('eas-depenses-test-version', VERSION_DEPENSES_TEST);
  localStorage.setItem(CLE_DEPENSES, JSON.stringify(depenses));
}

/* ---------- Depuis la fiche d'un véhicule ---------- */
$('#dlgVehicule').addEventListener('click', (e) => {
  const cat = e.target.closest('[data-dep-cat]');
  if (cat) { ouvrirDepense(null, { date: aujourdhui(), categorie: cat.dataset.depCat, paiement: 'Carte de la société', vehiculeId: enEditionV }); return; }
  const ligne = e.target.closest('[data-depense-v]');
  if (ligne) ouvrirDepense(ligne.dataset.depenseV);
});
// Après l'ajout / la modification d'une note de frais, la fiche véhicule ouverte se met à jour (coût de revient, marge)
$('#dlgDepense').addEventListener('close', () => {
  if ($('#dlgVehicule').open) { rendreDepensesV(); majFormulaireV(); }
});
