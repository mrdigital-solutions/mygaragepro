'use strict';
/* MyGarage Pro – abonnement.
   En mode test, rien n'est demandé : on essaie librement avec les données fictives.
   Pour les vrais clients, l'appli demande l'e-mail utilisé pour s'abonner sur Stripe,
   le fait vérifier par le vérificateur (seule information envoyée sur Internet),
   puis revérifie tous les 7 jours. Sans abonnement actif : consultation seule. */

const LICENCE = {
  cle: 'mgp-licence',
  // Vérificateur : sur le PC pendant les tests, en ligne (Cloudflare) une fois déployé.
  url: ['localhost', '127.0.0.1'].includes(location.hostname)
    ? 'http://localhost:8831'
    : 'https://mygaragepro-verif.mrdigitalsolutions.workers.dev',
  // Liens de paiement Stripe (MODE TEST : à remplacer par les liens réels au lancement)
  lienMois: 'https://buy.stripe.com/aFa7sLebU4FN7nY7lq4sE06',
  lienAn: 'https://buy.stripe.com/aFa14n3xg3BJ23EaxC4sE07',
  joursReverif: 7,   // revérification normale
  joursHorsLigne: 21, // sans connexion, l'appli reste utilisable ce temps-là après la dernière vérification
};
const JOUR_MS = 86400000;

function lireLicence() {
  try { return JSON.parse(localStorage.getItem(LICENCE.cle)) || null; } catch { return null; }
}
function ecrireLicence(l) { localStorage.setItem(LICENCE.cle, JSON.stringify(l)); }

/* 'test' | 'ok' | 'aucune' | 'inactive' */
function etatLicence() {
  if (MODE_TEST) return 'test';
  const l = lireLicence();
  if (!l || !l.email) return 'aucune';
  if (!l.ok) return 'inactive';
  const depuis = Date.now() - new Date(l.verifieLe).getTime();
  return depuis < LICENCE.joursHorsLigne * JOUR_MS ? 'ok' : 'inactive';
}
const lectureSeule = () => !['test', 'ok'].includes(etatLicence());

async function verifierLicence(email) {
  const r = await fetch(LICENCE.url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const d = await r.json();
  if (d.statut === 'erreur') throw new Error('verificateur');
  const l = { email: email.trim().toLowerCase(), ok: !!d.ok, statut: d.statut, fin: d.fin, formule: d.formule || '', verifieLe: new Date().toISOString() };
  ecrireLicence(l);
  return l;
}

const LIBELLE_STATUT = {
  active: 'Abonnement actif', offert: 'Accès offert', trialing: 'Période d’essai', past_due: 'Paiement en retard',
  canceled: 'Abonnement résilié', unpaid: 'Abonnement impayé', incomplete: 'Paiement non finalisé',
  incomplete_expired: 'Paiement non finalisé', paused: 'Abonnement en pause',
  aucun_abonnement: 'Aucun abonnement trouvé pour cet e-mail', email_invalide: 'Adresse e-mail invalide',
};

function texteLicence(detail) {
  const e = etatLicence(), l = lireLicence();
  if (e === 'test' && !detail) return 'Mode test : aucun abonnement nécessaire pour essayer.';
  if (!l) return 'Pas encore activée.';
  const fin = l.fin ? new Date(l.fin).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  let t = (LIBELLE_STATUT[l.statut] || l.statut) + (l.formule ? ` (formule ${l.formule})` : '');
  if (l.ok && fin) t += l.statut === 'trialing' ? ` · essai jusqu’au ${fin}` : ` · prochaine échéance le ${fin}`;
  return t + ` · compte : ${l.email}`;
}

function majAffichageLicence() {
  const ro = lectureSeule();
  document.body.classList.toggle('lecture-seule', ro);
  $('#bandeauLicence').hidden = !ro;
  // Jamais activée : message d'accueil plutôt qu'« abonnement inactif »
  const jamais = etatLicence() === 'aucune';
  $('#bandeauLicenceTexte').textContent = jamais
    ? 'MyGarage Pro n’est pas encore activée : abonnez-vous (1 mois gratuit) ou essayez avec des clients fictifs.'
    : 'Abonnement inactif : consultation seule, aucune modification possible.' + (COFFRE.proprio() ? '' : ' Prévenez le propriétaire du garage.');
  $('#bandeauLicenceBtn').textContent = jamais ? 'Activer ou essayer' : 'Activer ou réactiver';
  $('#mLicenceTexte').textContent = texteLicence();
  $('#licEtat').textContent = texteLicence();
  // Abonnement terminé : appli floutée à chaque ouverture (consultation possible via le petit lien)
  $('#finAbo').hidden = !(etatLicence() === 'inactive' && !finAboConsulte);
}
let finAboConsulte = false;
$('#faReactiver').addEventListener('click', ouvrirLicence);
$('#faSauver').addEventListener('click', () => $('#mSauvegarder').click());
$('#faConsulter').addEventListener('click', () => { finAboConsulte = true; majAffichageLicence(); });

function ouvrirLicence() {
  const l = lireLicence();
  $('#licEmail').value = (l && l.email) || '';
  $('#licEtat').textContent = texteLicence();
  $('#licEtat').hidden = !l && !MODE_TEST; // jamais activée : le titre suffit
  $('#licMessage').textContent = '';
  $('#licMessage').className = 'note';
  // Déjà abonné ou retour de Stripe : seulement la case e-mail. Sinon : 1. s'abonner, 2. activer.
  $('#dlgLicence .licence').classList.toggle('direct', VIENT_DE_SABONNER || etatLicence() === 'ok');
  const d = $('#dlgLicence');
  if (!d.open) d.showModal();
  // Abonnement mémorisé : on revérifie tout de suite (résiliation, renouvellement…)
  if (l && l.email && !MODE_TEST && !VIENT_DE_SABONNER) {
    verifierLicence(l.email).then(() => {
      majAffichageLicence();
      if (!d.open) return;
      $('#licEtat').textContent = texteLicence();
      $('#dlgLicence .licence').classList.toggle('direct', etatLicence() === 'ok');
    }).catch(() => {});
  }
}

$('#licLienMois').href = LICENCE.lienMois;
$('#licLienAn').href = LICENCE.lienAn;
$('#mLicence').addEventListener('click', () => { $('#dlgMenu').close(); ouvrirLicence(); });
// Ouverture des Paramètres : l'état de l'abonnement est revérifié en arrière-plan
$('#btnMenu').addEventListener('click', () => {
  const l = lireLicence();
  if (l && l.email && !MODE_TEST) verifierLicence(l.email).then(majAffichageLicence).catch(() => {});
});
$('#bandeauLicenceBtn').addEventListener('click', ouvrirLicence);
$('#licTest').addEventListener('click', () => changerModeTest(true));
$('#formLicence').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#licEmail').value.trim();
  const msg = $('#licMessage'), btn = $('#licActiver');
  btn.disabled = true; msg.className = 'note'; msg.textContent = 'Vérification en cours…';
  try {
    const l = await verifierLicence(email);
    majAffichageLicence();
    if (l.ok) {
      msg.className = 'note lic-ok'; msg.textContent = 'C’est bon : ' + texteLicence(true) + (MODE_TEST ? '. Passage sur vos vrais clients…' : '');
      // Activé depuis le mode test : on passe directement sur les vrais clients.
      if (MODE_TEST) setTimeout(() => { $('#dlgLicence').close(); changerModeTest(false); }, 1800);
      else { // directement la Bienvenue (ou un simple message si le garage est déjà renseigné)
        $('#dlgLicence').close();
        if (!COFFRE.actif()) return void location.reload(); // d'abord choisir le mot de passe, puis la Bienvenue
        if (!proposerBienvenue()) grandMessage('Abonnement activé', texteLicence(true));
      }
    } else {
      msg.className = 'note lic-ko';
      msg.textContent = (LIBELLE_STATUT[l.statut] || l.statut) + '. Vérifiez l’adresse, ou abonnez-vous avec les boutons ci-dessous.';
      $('#dlgLicence .licence').classList.remove('direct'); // montrer les formules
    }
  } catch {
    msg.className = 'note lic-ko';
    msg.textContent = 'Impossible de vérifier pour l’instant : vérifiez la connexion Internet et réessayez.';
  } finally { btn.disabled = false; }
});

/* Bienvenue : juste après l'activation, nom du garage, logo (facultatif) et import du fichier clients. */
let bvLogo = '';
function proposerBienvenue() {
  if (MODE_TEST || !COFFRE.proprio() || etatLicence() !== 'ok' || societe.nom || societe.enseigne || localStorage.getItem('mgp-bienvenue')) return false;
  $('#bvNom').value = ''; $('#bvLogo').value = ''; bvLogo = ''; $('#bvApercuLogo').innerHTML = '';
  $('#dlgBienvenue').showModal();
  return true;
}
$('#bvLogo').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  reduireLogo(f, (url) => { bvLogo = url; $('#bvApercuLogo').innerHTML = `<img src="${url}" alt="Logo">`; });
});
$('#dlgBienvenue').addEventListener('close', () => {
  localStorage.setItem('mgp-bienvenue', '1');
  const nom = $('#bvNom').value.trim();
  if (nom) societe.nom = nom;
  if (bvLogo) societe.logo = bvLogo;
  if (nom || bvLogo) {
    try { localStorage.setItem(CLE_SOCIETE, JSON.stringify(societe)); } catch { GarageUI.informer('Le logo est trop lourd : choisissez une image plus petite.'); }
    majEntete(); rendreDocuments();
  }
  const v = $('#dlgBienvenue').returnValue;
  if (v === 'importer') $('#fichierImport').click();
  else if (v === 'ok') grandMessage(nom ? `C’est parti, ${nom} !` : 'C’est parti !', 'MyGarage Pro est prêt. Ajoutez vos clients et vos véhicules quand vous voulez.');
  proposerInstaller();
});
$('#bvImporter').addEventListener('click', () => $('#dlgBienvenue').close('importer'));

/* Consultation seule : on bloque l'enregistrement des formulaires et les ajouts. */
document.addEventListener('submit', (e) => {
  if (!lectureSeule() || e.target.id === 'formLicence' || e.target.closest('#dlgCoffre')) return;
  const sub = e.submitter;
  if (sub && sub.value === 'annuler') return;
  e.preventDefault(); e.stopImmediatePropagation();
  GarageUI.informer('Abonnement inactif : l’appli est en consultation seule.\nRéactivez votre abonnement pour enregistrer des modifications.');
}, true);
document.addEventListener('click', (e) => {
  if (!lectureSeule()) return;
  const b = e.target.closest('#btnAjouter, [data-action="rappel-fait"], [data-action="reporter"], #mImporter, #mRestaurer');
  if (!b) return;
  e.preventDefault(); e.stopImmediatePropagation();
  GarageUI.informer('Abonnement inactif : l’appli est en consultation seule.\nRéactivez votre abonnement pour ajouter ou modifier.');
}, true);

/* Au démarrage */
majAffichageLicence();
if (!MODE_TEST) {
  const l = lireLicence();
  const activer = () => {
    ouvrirLicence();
    if (VIENT_DE_SABONNER) {
      $('#licMessage').className = 'note lic-ok';
      $('#licMessage').textContent = 'Merci pour votre inscription ! Dernière étape : saisissez l’adresse e-mail utilisée pour le paiement, puis « Activer ».';
      $('#licEmail').focus();
    }
  };
  // iPhone : l'appli installée démarre vierge, on propose donc de l'installer avant de l'activer
  if ((!l || VIENT_DE_SABONNER) && COFFRE.proprio()) setTimeout(() => {
    if (VIENT_DE_SABONNER && !COFFRE.actif() && surIphone && !installee()) ouvrirInstaller({ avant: true, suite: activer });
    else activer();
  }, 400);
  else if (l) {
    const due = Date.now() - new Date(l.verifieLe).getTime() > LICENCE.joursReverif * JOUR_MS
      || (l.fin && new Date(l.fin).getTime() < Date.now());
    if (due) verifierLicence(l.email).then(majAffichageLicence).catch(() => {});
    setTimeout(proposerBienvenue, 500);
  }
}
