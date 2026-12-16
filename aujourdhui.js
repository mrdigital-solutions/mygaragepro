'use strict';
/* Elite Autos Signature – onglet « Aujourd'hui » : tout ce qu'il y a à faire dans la journée. */

const JOURS_STOCK_DORMANT = 45; // au-delà, on suggère de baisser le prix ou de relancer l'annonce
const MOIS_VALIDITE_CT = 6;     // pour vendre un véhicule de plus de 4 ans, le CT doit avoir moins de 6 mois

function ajouterMois(iso, mois) {
  const d = new Date(iso + 'T12:00:00');
  d.setMonth(d.getMonth() + mois);
  return d.toISOString().slice(0, 10);
}
const JOURS_PAPIERS_VENDU = 30; // une vente plus ancienne ne remonte plus dans « Aujourd'hui »
function ajouterJours(iso, jours) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + jours);
  return d.toISOString().slice(0, 10);
}
function ecartJours(isoA, isoB) {
  return Math.round((new Date(isoB + 'T12:00:00') - new Date(isoA + 'T12:00:00')) / 86400000);
}

/* Bouton d'appel vers un client lié à un véhicule */
function boutonAppelClient(id, contexte) {
  const c = clients.find((x) => x.id === id);
  if (!c) return '';
  const intl = telInternational(c.tel);
  if (!intl) return '';
  return `<a class="appel" href="tel:${esc(intl)}" data-appel-client="${c.id}" data-contexte="${esc(contexte)}" title="Appeler ${esc(c.nom)}">${ic('phone')} <span class="b-txt"><small>${esc((c.nom || '').toUpperCase())} ${esc(c.prenom || '')}</small>${esc(telLisible(c.tel))}</span></a>`;
}

function ligneVehicule(v, detail, alerte = '', boutons = '', alerteRouge = false) {
  return `<div class="ligne-v" data-id="${v.id}">
    <span class="quoi"><b data-ouvrir-v="${v.id}">${esc(titreVehicule(v))}</b> <span class="badge s-${v.statut}">${STATUTS[v.statut]}</span>
      ${v.provenance && v.provenance !== 'particulier' ? `<span class="badge b-prov">${PROVENANCES[v.provenance]}</span>` : ''}
      <small>${detail}</small>${alerte ? `<span class="alerte-v${alerteRouge ? ' rouge' : ''}">${alerte}</span>` : ''}</span>
    ${boutons}
    <button class="btn" data-ouvrir-v="${v.id}" title="Ouvrir la fiche">${ic('pencil')}</button>
  </div>`;
}

function section(icone, titre, aide, nb, contenu, rienAFaire, teinte = '') {
  return `<div class="section-jour ${teinte}">
    <h3>${ic(icone)} ${titre} <span class="nb">${nb}</span></h3>
    ${nb ? `<p class="aide">${aide}</p>${contenu}` : `<p class="ok-jour">${ic('circle-check')} ${rienAFaire}</p>`}
  </div>`;
}

const tousVehicules = () => vehicules;
function indicateursGarage(vehicules,stock,depenses,jour) {
  const mois = jour.slice(0,7);
  const duMois = date => !!date && date.startsWith(mois) && date <= jour;
  const ventesFigees = vehicules.map(v=>v.archiveFacture ? {...v,...v.archiveFacture.vehicule,statut:'vendu',dateVente:v.archiveFacture.vehicule.dateVente || v.factureDate} : v);
  const ventes = ventesFigees.filter(v => v.statut === 'vendu' && duMois(v.dateVente));
  const avoirs = ventesFigees.filter(v=>v.avoir && duMois(v.avoir.date));
  const somme = (liste, valeur) => liste.reduce((total,x) => total + valeur(x),0);
  const marges = ventes.map(margeVehicule).filter(m => m !== null);
  const ages = stock.map(joursEnStock).filter(Number.isFinite);
  return [
    ['Ventes du mois',ventes.length],
    ['Ventes après avoirs',prixFr(somme(ventes,prixFinalV)-somme(avoirs,v=>v.avoir.montant))],
    ['Marge sur ventes',marges.length === ventes.length && avoirs.every(v=>margeVehicule(v)!==null) ? prixFr(somme(marges,n=>n)-somme(avoirs,margeVehicule)) : 'À compléter'],
    ['Dépenses du mois',prixFr(somme(depenses.filter(d=>duMois(d.date)),d=>nombre(d.montant)))],
    ['En stock',stock.length],
    ['Coût du stock',stock.some(v=>!v.prixAchat) ? 'À compléter' : prixFr(somme(stock,coutRevient))],
    ['Âge moyen du stock',ages.length ? Math.round(somme(ages,n=>n)/ages.length)+' j' : '—'],
    ['Plus de 90 jours',ages.filter(n=>n>90).length]
  ];
}

function rendreAujourdhui() {
  const auj = aujourdhui();
  const voirV = COFFRE.droit('vehicules'), voirC = COFFRE.droit('clients');
  const vehicules = voirV ? tousVehicules() : [];
  const enStock = vehicules.filter((v) => EN_STOCK.includes(v.statut));
  const infosV = (v) => [v.annee, kmFr(v.km), v.energie, v.immat].filter(Boolean).join(' · ');

  // 1. Clients à rappeler
  const rappels = (voirC ? clients : []).filter(estARappeler).sort((a, b) => (a.rappel || '').localeCompare(b.rappel || ''));
  const MAX_RAPPELS = 5;
  const htmlRappels = `<div class="liste" id="listeJour">${rappels.slice(0, MAX_RAPPELS).map(carteClient).join('')}</div>`
    + (rappels.length > MAX_RAPPELS ? `<button class="btn plus-jour" data-voir="rappel">Voir les ${rappels.length} clients à rappeler</button>` : '');

  // 2. Réservations en cours
  const reserves = vehicules.filter((v) => v.statut === 'reserve');
  const htmlReserves = reserves.map((v) => ligneVehicule(v,
    `${infosV(v)}${COFFRE.droit('ventes') ? ' · Prix <b>' + prixFr(v.prixVente || 0) + '</b>' : ''}${v.acheteurId ? ` · Réservé par ${esc(nomClient(v.acheteurId))}` : ''}${nombre(v.acompte) ? ` · Acompte ${prixFr(nombre(v.acompte))}` : ''}${nombre(v.acompte) || nombre(v.repriseMontant) ? ` · Reste <b>${prixFr(resteAPayer(v))}</b>` : ''}${v.notes ? ` · ${esc(v.notes)}` : ''}`,
    v.acheteurId ? (checklistManquante(v).length ? `Papiers à préparer : ${checklistManquante(v).join(', ')}` : '') : 'Client de la réservation non indiqué',
    v.acheteurId ? boutonAppelClient(v.acheteurId, `réservation ${titreVehicule(v)}`) : '')).join('');

  // 2 bis. Ventes conclues dont les papiers ne sont pas complets (ventes des 30 derniers jours)
  const vendusIncomplets = vehicules.filter((v) => v.statut === 'vendu' && checklistManquante(v).length
    && (!v.dateVente || ecartJours(v.dateVente, auj) <= JOURS_PAPIERS_VENDU));
  const htmlVendusIncomplets = vendusIncomplets.map((v) => {
    const manque = checklistManquante(v);
    let cession = '';
    if (!v.chkCession && v.dateVente) {
      const limite = ajouterJours(v.dateVente, 15);
      const reste = ecartJours(auj, limite);
      cession = reste >= 0 ? ` · Déclaration de cession à faire avant le ${dateFr(limite)} (encore ${reste} j)` : ` · Déclaration de cession en retard (limite le ${dateFr(limite)})`;
    }
    return ligneVehicule(v,
      `${infosV(v)}${v.dateVente ? ` · Vendu le ${dateFr(v.dateVente)}` : ''}${v.acheteurId ? ` à ${esc(nomClient(v.acheteurId))}` : ''}`,
      `Papiers manquants : ${manque.join(', ')}${cession}`,
      v.acheteurId ? boutonAppelClient(v.acheteurId, `papiers ${titreVehicule(v)}`) : '', true);
  }).join('');

  // 3. À préparer : véhicules en préparation ou dépose taxi pas terminée
  const preparer = [];
  for (const v of enStock) {
    const raisons = [];
    if (v.provenance === 'ex-taxi' || v.provenance === 'ex-vtc') {
      const manque = [['deposeLumineux', 'lumineux'], ['deposeTaximetre', 'taximètre'], ['deposeTerminal', 'terminal de paiement'], ['deposeMarquage', 'marquage']]
        .filter(([k]) => !v[k]).map(([, nom]) => nom);
      if (v.provenance === 'ex-taxi' && manque.length) raisons.push(`Dépose à faire : ${manque.join(', ')}`);
    }
    if (/hybride|electrique/i.test(sansAccent(v.energie || '')) && (v.provenance === 'ex-taxi' || v.provenance === 'ex-vtc') && !v.batterieControlee) raisons.push('Batterie hybride à contrôler');
    if (v.statut === 'preparation' && !raisons.length) raisons.push('En préparation');
    if (raisons.length) preparer.push({ v, raisons });
  }
  const htmlPreparer = preparer.map(({ v, raisons }) => ligneVehicule(v,
    `${infosV(v)}${fraisTotaux(v) ? ` · Frais engagés ${prixFr(fraisTotaux(v))}` : ''}`, raisons.join(' · '))).join('');

  // 4. Contrôle technique : véhicules de plus de 4 ans en stock
  const anneeLimite = Number(auj.slice(0, 4)) - 4;
  const ct = [];
  for (const v of enStock) {
    if (v.annee && Number(v.annee) > anneeLimite) continue; // moins de 4 ans : pas de CT exigé pour la vente
    if (!v.ct) { ct.push({ v, texte: 'Date du contrôle technique non renseignée', ordre: 0 }); continue; }
    const fin = ajouterMois(v.ct, MOIS_VALIDITE_CT);
    const reste = ecartJours(auj, fin);
    if (reste < 0) ct.push({ v, texte: `CT de plus de ${MOIS_VALIDITE_CT} mois (fait le ${dateFr(v.ct)}) : à refaire avant la vente`, ordre: 1 });
    else if (reste <= 30) ct.push({ v, texte: `CT valable pour la vente jusqu'au ${dateFr(fin)} (encore ${reste} j)`, ordre: 2 });
  }
  ct.sort((a, b) => a.ordre - b.ordre);
  const htmlCt = ct.map(({ v, texte }) => ligneVehicule(v, infosV(v), texte)).join('');

  // 5. Stock qui dort
  const dormants = vehicules
    .filter((v) => v.statut === 'en-vente' && (joursEnStock(v) ?? 0) > JOURS_STOCK_DORMANT)
    .sort((a, b) => joursEnStock(b) - joursEnStock(a));
  const htmlDormants = dormants.map((v) => {
    const marge = margeVehicule(v);
    return ligneVehicule(v,
      `${infosV(v)}${COFFRE.droit('ventes') ? ' · Prix <b>' + prixFr(v.prixVente || 0) + '</b>' : ''}${marge !== null ? ` · Marge actuelle <b class="${marge >= 0 ? 'marge-pos' : 'marge-neg'}">${prixFr(marge)}</b>` : ''}`,
      `En stock depuis ${joursEnStock(v)} jours : baisser le prix ou relancer l'annonce`, lienAnnonce(v));
  }).join('');

  // 6. Achats à conclure
  const achats = vehicules.filter((v) => v.statut === 'a-acheter');
  const htmlAchats = achats.map((v) => ligneVehicule(v,
    `${infosV(v)}${v.prixAchat ? ` · Achat prévu <b>${prixFr(v.prixAchat)}</b>` : ''}${v.prixVente ? ` · Revente visée <b>${prixFr(v.prixVente)}</b>` : ''}${v.notes ? ` · ${esc(v.notes)}` : ''}`,
    '',
    v.vendeurId ? boutonAppelClient(v.vendeurId, `achat ${titreVehicule(v)}`) : '')).join('');

  // En-tête du jour
  const total = rappels.length + vendusIncomplets.length + reserves.length + preparer.length + ct.length + dormants.length + achats.length;
  const dateLongue = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#titreJour').innerHTML = `Bonjour ${esc(COFFRE.prenom())} <svg class="ic salut" aria-hidden="true"><use href="#i-hand"/></svg> <small>${dateLongue.charAt(0).toUpperCase() + dateLongue.slice(1)} · ${total ? `${total} point${total > 1 ? 's' : ''} à voir aujourd'hui` : 'rien d\'urgent aujourd\'hui'}</small>`;

  const bilan = COFFRE.proprio() ? '<details class="section-jour bilan-jour"><summary>Activité du mois et stock</summary><dl>' +
    indicateursGarage(vehicules,enStock,depenses,auj).map(([lib,valeur]) => '<div><dt>'+lib+'</dt><dd>'+valeur+'</dd></div>').join('') +
    '</dl><small>La marge déduit les frais liés aux véhicules. Ces frais figurent aussi dans les dépenses. Les ventes sans date sont exclues.</small></details>' : '';
  const statsJour = [
    ...(voirC ? [[rappels.length,'À rappeler','phone']] : []),
    ...(voirV ? [[enStock.length,'En stock','car'], [vendusIncomplets.length,'Ventes à compléter','file-text']] : []),
    [total,'Points du jour','clipboard-list']
  ];
  const resumeJour = '<div class="resume-jour">'+ statsJour.map(([n,label,icone]) =>
    '<div>'+ic(icone)+'<strong>'+n+'</strong><span>'+label+'</span></div>').join('')+'</div>';
  $('#jour').innerHTML = [resumeJour,bilan,
    ...(voirC ? [section('bell', 'Clients à rappeler', 'Appelez, puis cliquez sur « Fait » ou « Reporter ».', rappels.length, htmlRappels, 'Aucun rappel prévu aujourd\'hui.', 't-or')] : []),
    ...(vendusIncomplets.length ? [section('triangle-alert', 'Vendus : papiers manquants', 'La voiture est vendue mais des papiers ne sont pas cochés. À régler tout de suite : sans cession déclarée, les amendes de l’acheteur peuvent arriver au garage.', vendusIncomplets.length, `<div class="lignes">${htmlVendusIncomplets}</div>`, '', 't-rouge')] : []),
    ...(voirV ? [section('handshake', 'Réservations en cours', 'Véhicules réservés : relancer le client pour finaliser la vente.', reserves.length, `<div class="lignes">${htmlReserves}</div>`, 'Aucune réservation en cours.', 't-vert'),
    section('wrench', 'À préparer', 'Ce qu\'il reste à faire avant de mettre en vente.', preparer.length, `<div class="lignes">${htmlPreparer}</div>`, 'Aucun véhicule à préparer.', 't-orange'),
    section('clipboard-check', 'Contrôle technique', `Véhicules de plus de 4 ans : le CT doit avoir moins de ${MOIS_VALIDITE_CT} mois le jour de la vente.`, ct.length, `<div class="lignes">${htmlCt}</div>`, 'Tous les contrôles techniques sont en règle.', 't-rouge'),
    section('hourglass', 'Stock qui dort', `En vente depuis plus de ${JOURS_STOCK_DORMANT} jours.`, dormants.length, `<div class="lignes">${htmlDormants}</div>`, 'Aucun véhicule ne traîne en stock.', 't-gris'),
    section('shopping-cart', 'Achats à conclure', 'Véhicules repérés, pas encore achetés.', achats.length, `<div class="lignes">${htmlAchats}</div>`, 'Aucun achat en attente.', 't-bleu')] : []),
  ].join('');
}

/* Clics dans l'onglet Aujourd'hui */
$('#jour').addEventListener('click', (e) => {
  // Les cartes clients (rappels) gardent leur comportement habituel
  if (e.target.closest('#listeJour')) { gererClicClient(e); return; }
  const ouvrir = e.target.closest('[data-ouvrir-v]');
  if (ouvrir) { ouvrirVehicule(ouvrir.dataset.ouvrirV); return; }
  const voir = e.target.closest('[data-voir]');
  if (voir) { changerVue('clients'); $(`[data-filtre="${voir.dataset.voir}"]`).click(); return; }
  const appel = e.target.closest('[data-appel-client]');
  if (appel) {
    const c = clients.find((x) => x.id === appel.dataset.appelClient);
    c.dernierContact = new Date().toISOString();
    (c.historique ||= []).push({ date: c.dernierContact, texte: `📞 Appel passé (${appel.dataset.contexte})` });
    localStorage.setItem(CLE, JSON.stringify(clients));
  }
});

/* Premier affichage : l'onglet Aujourd'hui */
changerVue('aujourdhui');
