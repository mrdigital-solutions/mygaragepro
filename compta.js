'use strict';
/* Elite Autos Signature – onglet « Compta » : tout ce qu'il faut donner au comptable, par mois, trimestre ou année.
   Ventes, achats de véhicules, frais (avec suivi des factures fournisseurs), règlements, TVA estimée et pièces manquantes. */

const SEUIL_ESPECES = 1000; // paiement en espèces plafonné à 1 000 € entre un professionnel et un particulier résidant en France
const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/* ---------- Périodes ---------- */
function choixPeriodes() {
  const auj = aujourdhui();
  const annee = Number(auj.slice(0, 4));
  const mois = Number(auj.slice(5, 7));
  const dates = vehicules.flatMap((v) => [v.dateAchat, v.dateVente, v.avoir?.date, ...(v.frais || []).map((f) => f.date)]).filter(Boolean).sort();
  const premiere = dates[0] ? Number(dates[0].slice(0, 4)) : annee;
  const options = { 'Mois': [], 'Trimestres': [], 'Années': [] };
  for (let a = annee, m = mois, n = 0; n < 24 && (a > premiere || (a === premiere && m >= 1)); n++) {
    options['Mois'].push([`${a}-${String(m).padStart(2, '0')}`, `${MOIS_FR[m - 1]} ${a}`]);
    if (--m === 0) { m = 12; a--; }
  }
  for (let a = annee, t = Math.ceil(mois / 3), n = 0; n < 8 && a >= premiere; n++) {
    options['Trimestres'].push([`${a}-T${t}`, `${t === 1 ? '1er' : t + 'e'} trimestre ${a}`]);
    if (--t === 0) { t = 4; a--; }
  }
  for (let a = annee; a >= premiere; a--) options['Années'].push([String(a), `Année ${a}`]);
  return options;
}
function intervalle(p) {
  if (/^\d{4}-\d{2}$/.test(p)) {
    const [a, m] = p.split('-').map(Number);
    return [`${p}-01`, `${p}-${String(new Date(a, m, 0).getDate()).padStart(2, '0')}`];
  }
  if (/^\d{4}-T\d$/.test(p)) {
    const a = p.slice(0, 4); const t = Number(p.slice(6));
    const fin = t * 3;
    return [`${a}-${String(fin - 2).padStart(2, '0')}-01`, `${a}-${String(fin).padStart(2, '0')}-${String(new Date(Number(a), fin, 0).getDate()).padStart(2, '0')}`];
  }
  return [`${p}-01-01`, `${p}-12-31`];
}
function libellePeriode(p) {
  for (const liste of Object.values(choixPeriodes())) for (const [val, lib] of liste) if (val === p) return lib;
  return p;
}

/* ---------- Calculs ---------- */
const prixVenteFinal = (v) => nombre(v.prixVendu) || nombre(v.prixVente);
function tvaVente(v) {
  const prix = prixVenteFinal(v);
  if (v.regimeTVA === 'normal') return { base: prix / 1.2, tva: prix - prix / 1.2, regime: 'Normal (20 %)' };
  const marge = Math.max(0, prix - nombre(v.prixAchat)); // marge calculée véhicule par véhicule, une marge négative ne donne pas de TVA
  return { base: marge / 1.2, tva: marge - marge / 1.2, regime: 'Marge' };
}
function donneesCompta(p) {
  const [debut, fin] = intervalle(p);
  const dans = (d) => d && d >= debut && d <= fin;
  // Les factures conservent leur prix et leur date même si le stock est corrigé ensuite.
  const factures = vehicules.map(v=>v.archiveFacture ? {...v,...v.archiveFacture.vehicule,
    statut:'vendu',dateVente:v.archiveFacture.vehicule.dateVente || v.factureDate} : v);
  const avoirs = factures.filter(v=>v.avoir && dans(v.avoir.date)).sort((a,b)=>a.avoir.date.localeCompare(b.avoir.date));
  const ventes = factures.filter((v) => v.statut === 'vendu' && dans(v.dateVente)).sort((a, b) => a.dateVente.localeCompare(b.dateVente));
  const achats = vehicules.filter((v) => v.statut !== 'a-acheter' && dans(v.dateAchat)).sort((a, b) => a.dateAchat.localeCompare(b.dateAchat));
  const frais = vehicules.flatMap((v) => (v.frais || []).map((f, index) => ({ ...f, v, index, date: f.date || v.dateAchat })))
    .filter((f) => nombre(f.montant) && dans(f.date)).sort((a, b) => a.date.localeCompare(b.date));
  const credits = avoirs.reduce((t,v)=>t+v.avoir.montant,0);
  const caBrut = ventes.reduce((t, v) => t + prixVenteFinal(v), 0);
  const ca = caBrut-credits;
  const totalAchats = achats.reduce((t, v) => t + nombre(v.prixAchat), 0);
  const totalFraisP = frais.reduce((t, f) => t + nombre(f.montant), 0);
  const margeVentes = ventes.reduce((t, v) => t + prixVenteFinal(v) - coutRevient(v), 0);
  const margeBrute = margeVentes - avoirs.reduce((t,v)=>t+v.avoir.montant-coutRevient(v),0);
  const tvaBrute = ventes.reduce((t, v) => t + tvaVente(v).tva, 0);
  const tva = tvaBrute - avoirs.reduce((t,v)=>t+tvaVente(v).tva,0);
  const deps = depenses.filter((x) => nombre(x.montant) && dans(x.date)).sort((a, b) => a.date.localeCompare(b.date));
  const totalDepenses = deps.reduce((t, x) => t + nombre(x.montant), 0);
  const tvaDepenses = deps.reduce((t, x) => t + nombre(x.tva), 0);
  // Les notes de frais d'un véhicule vendu sur la période sont déjà dans sa marge : on ne les retire pas une 2e fois
  const idsVendus = new Set(ventes.map((v) => v.id));
  const depsHorsMarge = deps.filter((x) => !idsVendus.has(x.vehiculeId)).reduce((t, x) => t + nombre(x.montant), 0);
  const reste = margeBrute - depsHorsMarge;
  return { debut, fin, ventes, avoirs, credits, caBrut, margeVentes, tvaBrute, achats, frais, ca, totalAchats, totalFraisP, margeBrute, tva, deps, totalDepenses, tvaDepenses, reste };
}
function piecesManquantes(d) {
  const m = [];
  for (const v of d.ventes) {
    if (!v.factureNo) m.push({ v, txt: `${titreVehicule(v)} vendu le ${dateFr(v.dateVente)} : facture de vente pas encore éditée (onglet Documents)` });
    if (!v.paiementVente) m.push({ v, txt: `${titreVehicule(v)} : mode de règlement de la vente non indiqué` });
    const especes = (v.paiementVente === 'Espèces' ? prixVenteFinal(v) - nombre(v.repriseMontant) - nombre(v.acompte) : 0) + (v.paiementAcompte === 'Espèces' ? nombre(v.acompte) : 0);
    if (especes > SEUIL_ESPECES) m.push({ v, txt: `${titreVehicule(v)} : vente payée en espèces au-delà de ${SEUIL_ESPECES} € (plafond légal pour un particulier résidant en France)`, grave: true });
    if (!client(v.acheteurId)) m.push({ v, txt: `${titreVehicule(v)} : acheteur non indiqué` });
  }
  for (const v of d.achats) {
    const vd = client(v.vendeurId);
    if (!nombre(v.prixAchat)) m.push({ v, txt: `${titreVehicule(v)} : prix d’achat manquant` });
    if (!v.paiementAchat) m.push({ v, txt: `${titreVehicule(v)} : mode de paiement de l’achat non indiqué` });
    if (v.paiementAchat === 'Espèces' && nombre(v.prixAchat) > SEUIL_ESPECES) m.push({ v, txt: `${titreVehicule(v)} : achat payé en espèces au-delà de ${SEUIL_ESPECES} €`, grave: true });
    if (!vd) m.push({ v, txt: `${titreVehicule(v)} : vendeur non indiqué (justificatif d’achat)` });
    else if (!vd.pieceType || !vd.pieceNumero) m.push({ v, txt: `${titreVehicule(v)} : pièce d’identité du vendeur ${nomComplet(vd)} manquante` });
  }
  for (const f of d.frais) if (!f.justificatif) m.push({ v: f.v, txt: `Facture fournisseur à récupérer : ${f.libelle || 'frais'} ${prixFr(f.montant)} (${titreVehicule(f.v)}, ${dateFr(f.date)})` });
  for (const x of d.deps) if (!x.justificatif) m.push({ dep: x.id, txt: `Ticket / facture à récupérer : ${x.categorie}${x.libelle ? ' – ' + x.libelle : ''}, ${prixFr(x.montant)} le ${dateFr(x.date)}` });
  for (const x of d.deps) if (x.paiement === 'Espèces (caisse)' && nombre(x.montant) > SEUIL_ESPECES) m.push({ dep: x.id, txt: `${x.categorie} ${prixFr(x.montant)} payé en espèces au-delà de ${SEUIL_ESPECES} €`, grave: true });
  return m;
}
function reglements(d) {
  const t = {};
  const ajout = (mode, sens, montant) => { const k = mode || 'Non indiqué'; t[k] = t[k] || { entree: 0, sortie: 0 }; t[k][sens] += montant; };
  d.ventes.forEach((v) => {
    const reprise = nombre(v.repriseMontant), acompte = nombre(v.acompte);
    if (reprise) ajout('Reprise (déduite de la vente)', 'entree', reprise);
    if (acompte) ajout(v.paiementAcompte || 'Acompte (mode non indiqué)', 'entree', acompte);
    ajout(v.paiementVente, 'entree', prixVenteFinal(v) - reprise - acompte);
  });
  d.achats.forEach((v) => ajout(v.paiementAchat, 'sortie', nombre(v.prixAchat)));
  d.deps.forEach((x) => ajout(libellePaiement(x.paiement), 'sortie', nombre(x.montant)));
  return t;
}

/* ---------- Tableaux (écran et dossier imprimé) ---------- */
const euros = (n) => prixDoc(Math.round(n * 100) / 100);
function tableAvoirs(d) {
  if (!d.avoirs.length) return '';
  const lignes=d.avoirs.map(({avoir:a})=>'<tr><td>'+esc(dateFr(a.date))+'</td><td>'+esc(a.numero)+'</td><td>'+esc(a.factureNo)+'</td><td>'+esc(a.motif)+'</td><td class="droite">'+euros(-a.montant)+'</td></tr>').join('');
  return '<div class="doc police"><h2>Avoirs de la période</h2><table><tr><th>Date</th><th>Avoir</th><th>Facture</th><th>Motif</th><th>TTC</th></tr>'+lignes+
    '<tr class="total"><td colspan="4">Ventes après avoirs</td><td class="droite">'+euros(d.ca)+'</td></tr></table></div>';
}
function tableVentes(d, ecran) {
  if (!d.ventes.length) return '<p class="note">Aucune vente sur la période.</p>';
  return `<div class="doc police"><table>
    <tr><th>Date</th><th>Facture</th><th>Véhicule</th><th>Immat.</th><th>Acheteur</th><th>Règlement</th><th>Prix de vente TTC</th><th>Prix d’achat</th><th>Frais (atelier + déplacements)</th><th>Marge</th><th>Régime TVA</th><th>TVA estimée</th></tr>
    ${d.ventes.map((v) => { const t = tvaVente(v); const marge = prixVenteFinal(v) - coutRevient(v); return `<tr${ecran ? ` data-ouvrir-v="${v.id}" style="cursor:pointer"` : ''}>
      <td>${esc(dateFr(v.dateVente))}</td><td>${v.factureNo ? esc(v.factureNo) : '<span class="manque">à éditer</span>'}</td><td>${esc(titreVehicule(v))}</td><td>${esc((v.immat || '').toUpperCase())}</td>
      <td>${esc(nomComplet(client(v.acheteurId)))}</td><td>${val(v.paiementVente)}</td><td class="droite">${euros(prixVenteFinal(v))}</td><td class="droite">${euros(nombre(v.prixAchat))}</td>
      <td class="droite">${euros(fraisTotaux(v))}</td><td class="droite ${marge >= 0 ? 'marge-pos' : 'marge-neg'}">${euros(marge)}</td><td>${t.regime}</td><td class="droite">${euros(t.tva)}</td></tr>`; }).join('')}
    <tr class="total"><td colspan="6">Total avant avoirs</td><td class="droite">${euros(d.caBrut)}</td><td class="droite">${euros(d.ventes.reduce((t, v) => t + nombre(v.prixAchat), 0))}</td>
      <td class="droite">${euros(d.ventes.reduce((t, v) => t + fraisTotaux(v), 0))}</td><td class="droite">${euros(d.margeVentes)}</td><td></td><td class="droite">${euros(d.tvaBrute)}</td></tr>
  </table></div>`;
}
function tableAchats(d, ecran) {
  if (!d.achats.length) return '<p class="note">Aucun achat de véhicule sur la période.</p>';
  return `<div class="doc police"><table>
    <tr><th>Date</th><th>N° police</th><th>Véhicule</th><th>Immat.</th><th>Provenance</th><th>Vendeur</th><th>Paiement</th><th>Récépissé SIV</th><th>Prix d’achat</th></tr>
    ${d.achats.map((v) => `<tr${ecran ? ` data-ouvrir-v="${v.id}" style="cursor:pointer"` : ''}>
      <td>${esc(dateFr(v.dateAchat))}</td><td>${v.numPolice || ''}</td><td>${esc(titreVehicule(v))}</td><td>${esc((v.immat || '').toUpperCase())}</td>
      <td>${esc(PROVENANCES[v.provenance] || '')}</td><td>${val(nomComplet(client(v.vendeurId)))}</td><td>${val(v.paiementAchat)}</td><td>${esc(v.recepisseAchat || '')}</td><td class="droite">${euros(nombre(v.prixAchat))}</td></tr>`).join('')}
    <tr class="total"><td colspan="8">Total</td><td class="droite">${euros(d.totalAchats)}</td></tr>
  </table></div>`;
}
function tableFrais(d, ecran) {
  if (!d.frais.length) return '<p class="note">Aucun frais sur la période.</p>';
  return `<div class="doc police"><table>
    <tr><th>Date</th><th>Nature</th><th>Véhicule</th><th>Montant TTC</th><th>Facture reçue</th></tr>
    ${d.frais.map((f) => `<tr>
      <td>${esc(dateFr(f.date))}</td><td>${esc(f.libelle || '')}</td><td>${esc(titreVehicule(f.v))}${f.v.immat ? ` · ${esc(f.v.immat.toUpperCase())}` : ''}</td><td class="droite">${euros(nombre(f.montant))}</td>
      <td>${ecran ? `<label class="justif-c"><input type="checkbox" data-justif="${f.v.id}|${f.index}" ${f.justificatif ? 'checked' : ''}> ${f.justificatif ? 'Oui' : '<span class="manque">à récupérer</span>'}</label>` : (f.justificatif ? 'Oui' : 'NON')}</td></tr>`).join('')}
    <tr class="total"><td colspan="3">Total</td><td class="droite">${euros(d.totalFraisP)}</td><td></td></tr>
  </table></div>`;
}
function tableDepenses(d, ecran) {
  if (!d.deps.length) return '<p class="note">Aucune note de frais sur la période.</p>';
  return `<div class="doc police"><table>
    <tr><th>Date</th><th>Catégorie</th><th>Détail</th><th>Véhicule</th><th>Payé avec</th><th>Montant TTC</th><th>dont TVA</th><th>Justificatif</th></tr>
    ${d.deps.map((x) => { const v = vehicules.find((y) => y.id === x.vehiculeId); return `<tr${ecran ? ` data-depense="${x.id}" style="cursor:pointer"` : ''}>
      <td>${esc(dateFr(x.date))}</td><td>${esc(x.categorie)}${x.fixe ? ' ' + ic('repeat') : ''}</td><td>${esc(x.libelle || '')}</td><td>${v ? esc(titreVehicule(v)) : ''}</td>
      <td>${esc(libellePaiement(x.paiement))}${x.paiement === 'perso' ? ` (${esc(x.payePar || '?')}${x.rembourse ? ', remboursé' : ', <b>à rembourser</b>'})` : ''}</td>
      <td class="droite">${euros(nombre(x.montant))}</td><td class="droite">${x.tva !== '' && x.tva !== undefined ? euros(nombre(x.tva)) : ''}</td>
      <td>${ecran ? `<label class="justif-c"><input type="checkbox" data-justif-d="${x.id}" ${x.justificatif ? 'checked' : ''}> ${x.justificatif ? 'Oui' : '<span class="manque">à récupérer</span>'}</label>` : (x.justificatif ? 'Oui' : 'NON')}</td></tr>`; }).join('')}
    <tr class="total"><td colspan="5">Total</td><td class="droite">${euros(d.totalDepenses)}</td><td class="droite">${euros(d.tvaDepenses)}</td><td></td></tr>
  </table></div>`;
}
function resumeDepenses(d) {
  if (!d.deps.length) return '';
  const parCat = {};
  d.deps.forEach((x) => { parCat[x.categorie] = (parCat[x.categorie] || 0) + nombre(x.montant); });
  const dus = {};
  d.deps.filter(aRembourser).forEach((x) => { const k = x.payePar || 'Non indiqué'; dus[k] = (dus[k] || 0) + nombre(x.montant); });
  return `<p class="resume-depenses">${Object.entries(parCat).sort((a, b) => b[1] - a[1]).map(([c, t]) => `<span class="puce-info">${esc(c)} <b>${prixFr(Math.round(t))}</b></span>`).join('')}</p>
    ${Object.keys(dus).length ? `<div class="alerte-doc">À rembourser : ${Object.entries(dus).map(([n, t]) => `<b>${esc(n)}</b> ${euros(t)}`).join(' · ')} (cochez « Déjà remboursé » dans la dépense une fois fait)</div>` : ''}`;
}
function tablePaiements(d) {
  const t = Object.entries(reglements(d));
  if (!t.length) return '<p class="note">Aucun règlement sur la période.</p>';
  return `<div class="doc police"><table><tr><th>Mode</th><th>Encaissé (ventes)</th><th>Payé (achats de véhicules et notes de frais)</th></tr>
    ${t.map(([mode, x]) => `<tr><td>${esc(mode)}</td><td class="droite">${euros(x.entree)}</td><td class="droite">${euros(x.sortie)}</td></tr>`).join('')}</table></div>`;
}

/* ---------- Affichage de l'onglet ---------- */
function rendreCompta() {
  numeroterPolice();
  const sel = $('#comptaPeriode');
  const ancien = sel.value || aujourdhui().slice(0, 7);
  sel.innerHTML = Object.entries(choixPeriodes()).map(([groupe, liste]) =>
    `<optgroup label="${groupe}">${liste.map(([v, l]) => `<option value="${v}" ${v === ancien ? 'selected' : ''}>${l}</option>`).join('')}</optgroup>`).join('');
  const d = donneesCompta(sel.value);
  $('#comptaChiffres').innerHTML = `
    <div class="chiffre t-vert"><b>${d.ventes.length} · ${prixFr(d.ca)}</b><span>ventes · TTC après avoirs</span></div>
    <div class="chiffre t-bleu"><b>${d.achats.length} · ${prixFr(d.totalAchats)}</b><span>véhicules achetés</span></div>
    <div class="chiffre t-orange"><b>${prixFr(d.totalFraisP)}</b><span>frais (préparation, pièces…)</span></div>
    <div class="chiffre t-or"><b class="${d.margeBrute >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(d.margeBrute)}</b><span>marge sur les véhicules vendus</span></div>
    <div class="chiffre t-violet"><b>${prixFr(Math.round(d.totalDepenses))}</b><span>notes de frais (loyer, essence, repas…)</span></div>
    <div class="chiffre t-or"><b class="${d.reste >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(Math.round(d.reste))}</b><span>reste après notes de frais (avant impôts)</span></div>
    <div class="chiffre t-or"><b>${prixFr(Math.round(d.tva))}</b><span>TVA estimée sur les ventes</span></div>`;
  const m = piecesManquantes(d);
  $('#comptaManques').innerHTML = `<h3>${ic('clipboard-list')} À réunir pour le comptable <span class="nb">${m.length}</span></h3>
    ${m.length ? `<p class="aide">Cliquez sur une ligne pour compléter la fiche du véhicule.</p><ul class="liste-manques">${m.map((x) =>
      `<li ${x.dep ? `data-depense="${x.dep}"` : `data-ouvrir-v="${x.v.id}"`} class="${x.grave ? 'grave' : ''}">${x.grave ? ic('circle-x') + ' ' : ''}${esc(x.txt)}</li>`).join('')}</ul>`
    : `<p class="ok-jour">${ic('circle-check')} Tout est complet pour cette période : le dossier peut partir chez le comptable.</p>`}`;
  $('#nbVentesC').textContent = d.ventes.length;
  $('#nbAchatsC').textContent = d.achats.length;
  $('#nbFraisC').textContent = d.frais.length;
  $('#comptaVentes').innerHTML = tableVentes(d, true)+tableAvoirs(d);
  $('#comptaAchats').innerHTML = tableAchats(d, true);
  $('#comptaFrais').innerHTML = tableFrais(d, true);
  $('#comptaPaiements').innerHTML = tablePaiements(d);
  $('#nbDepensesC').textContent = d.deps.length;
  $('#comptaDepensesResume').innerHTML = resumeDepenses(d);
  $('#comptaDepenses').innerHTML = tableDepenses(d, true);
  // Même ligne, mêmes contrôles et mêmes événements sur téléphone et ordinateur.
  for (const table of document.querySelectorAll('#vueCompta .tableau-police table')) {
    const [entete,...lignes] = table.rows;
    if (!entete || !entete.querySelector('th')) continue;
    table.classList.add('operations');
    entete.classList.add('colonnes');
    const noms = Array.from(entete.cells, c => c.textContent.trim());
    for (const ligne of lignes) {
      ligne.classList.add('operation');
      let colonne = 0;
      for (const cellule of ligne.cells) {
        cellule.dataset.libelle = cellule.colSpan > 1 ? '' : noms[colonne] || '';
        if (!cellule.textContent.trim() && !cellule.children.length) cellule.classList.add('sans-valeur');
        colonne += cellule.colSpan;
      }
    }
  }
  $('#btnFixes').hidden = !/^\d{4}-\d{2}$/.test($('#comptaPeriode').value);
}

$('#comptaPeriode').addEventListener('change', rendreCompta);
$('#vueCompta').addEventListener('click', (e) => {
  if (e.target.closest('input, label')) return;
  if (e.target.closest('#btnNouvelleDepense')) { ouvrirDepense(null); return; }
  if (e.target.closest('#btnFixes')) {
    const mois = $('#comptaPeriode').value;
    const r = reprendreFixes(mois);
    if (!r.trouvees) { GarageUI.informer('Aucune dépense fixe le mois précédent.\nCochez « Dépense fixe chaque mois » sur le loyer, l’assurance, les abonnements…'); return; }
    enregistrerDepenses();
    toast(r.ajoutees ? `${r.ajoutees} dépense(s) fixe(s) ajoutée(s) pour ${libellePeriode(mois)}` : 'Les dépenses fixes sont déjà là pour ce mois');
    return;
  }
  const dep = e.target.closest('[data-depense]');
  if (dep) { ouvrirDepense(dep.dataset.depense); return; }
  const l = e.target.closest('[data-ouvrir-v]');
  if (l) ouvrirVehicule(l.dataset.ouvrirV);
});
$('#vueCompta').addEventListener('change', (e) => {
  const cd = e.target.closest('[data-justif-d]');
  if (cd) {
    const x = depenses.find((y) => y.id === cd.dataset.justifD);
    if (x) { x.justificatif = cd.checked; enregistrerDepenses(); }
    return;
  }
  const c = e.target.closest('[data-justif]');
  if (!c) return;
  const [id, index] = c.dataset.justif.split('|');
  const v = vehicules.find((x) => x.id === id);
  if (!v || !v.frais[index]) return;
  v.frais[index].justificatif = c.checked;
  enregistrerVehicules();
});

/* ---------- Dossier imprimé et export ---------- */
$('#comptaDossier').addEventListener('click', () => {
  const p = $('#comptaPeriode').value;
  const d = donneesCompta(p);
  const m = piecesManquantes(d);
  const html = `<div class="doc police">
    ${enteteSociete(`Dossier comptable – ${esc(libellePeriode(p))}`, `Du ${esc(dateFr(d.debut))} au ${esc(dateFr(d.fin))}<br>Édité le ${esc(dateFr(aujourdhui()))}`)}
    <h2>Synthèse</h2>
    <table style="width:auto">
      <tr><th>Ventes après avoirs</th><td>${d.ventes.length} véhicule(s)</td><td class="droite">${euros(d.ca)} TTC</td></tr>
      <tr><th>Achats de véhicules</th><td>${d.achats.length} véhicule(s)</td><td class="droite">${euros(d.totalAchats)}</td></tr>
      <tr><th>Frais</th><td>${d.frais.length} dépense(s)</td><td class="droite">${euros(d.totalFraisP)} TTC</td></tr>
      <tr><th>Marge sur les véhicules vendus</th><td></td><td class="droite">${euros(d.margeBrute)}</td></tr>
      <tr><th>Notes de frais</th><td>${d.deps.length} dépense(s)</td><td class="droite">${euros(d.totalDepenses)} TTC (dont TVA ${euros(d.tvaDepenses)})</td></tr>
      <tr><th>TVA estimée sur les ventes</th><td></td><td class="droite">${euros(d.tva)}</td></tr>
    </table>
    <h2>Ventes</h2>${tableVentes(d, false)}${tableAvoirs(d)}
    <h2>Achats de véhicules</h2>${tableAchats(d, false)}
    <h2>Frais</h2>${tableFrais(d, false)}
    <h2>Notes de frais</h2>${tableDepenses(d, false)}
    <h2>Règlements par mode de paiement</h2>${tablePaiements(d)}
    ${m.length ? `<h2>Pièces manquantes ou points à vérifier</h2><ul>${m.map((x) => `<li>${esc(x.txt)}</li>`).join('')}</ul>` : ''}
    ${EDITE_PAR}
    <p class="petit">TVA estimée : régime de la marge = 20/120 de (prix de vente − prix d’achat), véhicule par véhicule, frais non inclus ; régime normal = 20/120 du prix TTC. Chiffres à vérifier par l’expert-comptable.</p>
  </div>`;
  apercu(`Dossier comptable – ${libellePeriode(p)}`, html, true);
});

const dateCourte = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
$('#comptaExcel').addEventListener('click', () => {
  const p = $('#comptaPeriode').value;
  const d = donneesCompta(p);
  const cellule = (x) => { const s = typeof x === 'number' ? String(Math.round(x * 100) / 100).replace('.', ',') : String(x ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const ligne = (arr) => arr.map(cellule).join(';');
  const L = [ligne([`Dossier comptable ${societe.nom || ''} – ${libellePeriode(p)} (du ${dateCourte(d.debut)} au ${dateCourte(d.fin)})`]), ''];
  L.push(ligne(['VENTES']), ligne(['Date', 'N° facture', 'Véhicule', 'Immatriculation', 'N° de série', 'Acheteur', 'Règlement', 'Prix de vente TTC', 'Prix d\'achat', 'Frais', 'Marge', 'Régime TVA', 'Base TVA', 'TVA estimée', 'Code de cession (SIV)']));
  for (const v of d.ventes) {
    const t = tvaVente(v);
    L.push(ligne([dateCourte(v.dateVente), v.factureNo || '', titreVehicule(v), (v.immat || '').toUpperCase(), v.vin, nomComplet(client(v.acheteurId)), v.paiementVente,
      prixVenteFinal(v), nombre(v.prixAchat), fraisTotaux(v), prixVenteFinal(v) - coutRevient(v), t.regime, t.base, t.tva, v.codeCession || '']));
  }
  L.push('',ligne(['AVOIRS']),ligne(['Date','Avoir','Facture','Motif','TTC','TVA estimée']));
  for(const v of d.avoirs) L.push(ligne([dateCourte(v.avoir.date),v.avoir.numero,v.avoir.factureNo,v.avoir.motif,-v.avoir.montant,-tvaVente(v).tva]));
  L.push(ligne(['Ventes après avoirs TTC',d.ca]));
  L.push('', ligne(['ACHATS DE VÉHICULES']), ligne(['Date', 'N° livre de police', 'Véhicule', 'Immatriculation', 'N° de série', 'Provenance', 'Vendeur', 'Paiement', 'Prix d\'achat', 'Récépissé déclaration d\'achat (SIV)']));
  for (const v of d.achats) L.push(ligne([dateCourte(v.dateAchat), v.numPolice || '', titreVehicule(v), (v.immat || '').toUpperCase(), v.vin, PROVENANCES[v.provenance] || '', nomComplet(client(v.vendeurId)), v.paiementAchat, nombre(v.prixAchat), v.recepisseAchat || '']));
  L.push('', ligne(['FRAIS']), ligne(['Date', 'Nature', 'Véhicule', 'Immatriculation', 'Montant TTC', 'Facture reçue']));
  for (const f of d.frais) L.push(ligne([dateCourte(f.date), f.libelle, titreVehicule(f.v), (f.v.immat || '').toUpperCase(), nombre(f.montant), f.justificatif ? 'Oui' : 'Non']));
  L.push('', ligne(['NOTES DE FRAIS']), ligne(['Date', 'Catégorie', 'Détail', 'Véhicule', 'Payé avec', 'Payé par', 'Montant TTC', 'dont TVA', 'Justificatif', 'Dépense fixe']));
  for (const x of d.deps) {
    const v = vehicules.find((y) => y.id === x.vehiculeId);
    L.push(ligne([dateCourte(x.date), x.categorie, x.libelle, v ? titreVehicule(v) : '', libellePaiement(x.paiement), x.payePar, nombre(x.montant), x.tva === '' ? '' : nombre(x.tva), x.justificatif ? 'Oui' : 'Non', x.fixe ? 'Oui' : '']));
  }
  telecharger(`compta-${p}.csv`, '﻿' + L.join('\r\n'), 'text/csv;charset=utf-8');
  toast('Export Excel prêt pour le comptable');
});
