'use strict';
/* MyGarage Pro – abonnement.
   En mode test, rien n'est demandé : on essaie librement avec les données fictives.
   Pour les vrais clients, l'appli demande l'e-mail utilisé pour s'abonner sur Stripe, puis le code
   envoyé à cette adresse. L'appareil garde une preuve d'activation (seules informations échangées),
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
  // Téléphone d'un employé : le serveur dit à chaque synchronisation si l'abonnement du garage est actif
  if (COFFRE.distant()) return localStorage.getItem('mgp-abo-employe') === '0' ? 'inactive' : 'ok';
  const l = lireLicence();
  if (!l || !l.email) return 'aucune';
  if (!l.ok) return 'inactive';
  const depuis = Date.now() - new Date(l.verifieLe).getTime();
  return depuis < LICENCE.joursHorsLigne * JOUR_MS ? 'ok' : 'inactive';
}
const lectureSeule = () => !['test', 'ok'].includes(etatLicence());

async function appelLicence(chemin, corps) {
  const r = await fetch(LICENCE.url + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.statut === 'erreur') throw Object.assign(new Error(d.erreur || 'verificateur'), { code: d.erreur || '', d });
  return d;
}
const fabriquerLicence = (email, d, preuve) => ({ email: email.trim().toLowerCase(), ok: !!d.ok, statut: d.statut, fin: d.fin, formule: d.formule || '', verifieLe: new Date().toISOString(), preuve });
// Revérification : seulement pour un appareil déjà activé avec un code. Rien n'est écrit si le serveur ne répond pas.
async function verifierLicence() {
  const l = lireLicence();
  if (!l?.preuve) throw new Error('preuve');
  const neuve = fabriquerLicence(l.email, await appelLicence('', { email: l.email, preuve: l.preuve }), l.preuve);
  ecrireLicence(neuve);
  return neuve;
}
async function activerLicence(email, code) {
  const d = await appelLicence('/licence/activer', { email, code });
  const l = fabriquerLicence(email, d, d.preuve);
  if (l.ok) ecrireLicence(l); // une adresse refusée n'est jamais retenue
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
  if (!COFFRE.proprio()) {
    $('#finAboTitre').textContent = 'L’abonnement du garage a pris fin';
    $('#finAboTexte').textContent = 'Les fiches sont toujours là. Prévenez le propriétaire : dès qu’il réactive l’abonnement, vous pourrez de nouveau les modifier.';
  }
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
  etapeLicence(1);
  // Déjà abonné ou retour de Stripe : seulement la case e-mail. Sinon : 1. s'abonner, 2. activer.
  $('#dlgLicence .licence').classList.toggle('direct', VIENT_DE_SABONNER || etatLicence() === 'ok');
  const d = $('#dlgLicence');
  if (!d.open) d.showModal();
  // Abonnement mémorisé : on revérifie tout de suite (résiliation, renouvellement…)
  if (l && l.email && !MODE_TEST && !VIENT_DE_SABONNER) {
    verifierLicence().then(() => {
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
  if (l && l.email && !MODE_TEST) verifierLicence().then(majAffichageLicence).catch(() => {});
});
$('#bandeauLicenceBtn').addEventListener('click', ouvrirLicence);
$('#licTest').addEventListener('click', () => changerModeTest(true));
$('#licEmploye').addEventListener('click', () => COFFRE.rejoindreGarage());
const MESSAGES_LICENCE = {
  abonnement: 'Aucun abonnement trouvé pour cet e-mail. Vérifiez l’adresse, ou abonnez-vous avec les boutons ci-dessous.',
  email: 'Adresse e-mail invalide.',
  attendre: 'Un code vient d’être envoyé : regardez vos e-mails (et les spams), ou patientez une minute avant d’en demander un autre.',
  tropdecodes: 'Trop de codes demandés aujourd’hui pour cette adresse. Réessayez demain, ou écrivez à contact@mrdigitalsolutions.fr.',
  envoi: 'L’e-mail n’a pas pu partir. Réessayez dans un instant.',
  code: 'Code incorrect. Vérifiez les 6 chiffres reçus par e-mail.',
  expire: 'Code expiré ou trop d’essais : demandez un nouveau code.',
};
function etapeLicence(n) {
  $('#licEtape2').hidden = n !== 2;
  $('#dlgLicence .licence').classList.toggle('etape2', n === 2); // une seule chose à faire : saisir le code
  $('#licCode').required = n === 2;
  if (n === 1) $('#licCode').value = '';
  $('#licActiverTexte').textContent = n === 2 ? 'Activer' : 'Recevoir mon code';
}
function messageLicence(texte, classe = '') { $('#licMessage').className = 'note ' + classe; $('#licMessage').textContent = texte; }
async function demanderCodeLicence() {
  const email = $('#licEmail').value.trim();
  messageLicence('Vérification en cours…');
  try {
    await appelLicence('/licence/code', { email });
    etapeLicence(2);
    messageLicence('Code envoyé à ' + email + '. Regardez vos e-mails (et les spams).', 'lic-ok');
    $('#licCode').focus();
  } catch (e) {
    if (e.code === 'attendre') etapeLicence(2);
    if (e.code === 'abonnement') $('#dlgLicence .licence').classList.remove('direct'); // montrer les formules
    messageLicence(MESSAGES_LICENCE[e.code] || 'Impossible de vérifier pour l’instant : vérifiez la connexion Internet et réessayez.', 'lic-ko');
  }
}
$('#licEmail').addEventListener('input', () => { if (!$('#licEtape2').hidden) { etapeLicence(1); messageLicence(''); } });
$('#licRenvoyer').addEventListener('click', demanderCodeLicence);
$('#formLicence').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#licActiver');
  btn.disabled = true;
  try {
    if ($('#licEtape2').hidden) return await demanderCodeLicence();
    messageLicence('Vérification en cours…');
    const l = await activerLicence($('#licEmail').value, $('#licCode').value);
    majAffichageLicence();
    if (!l.ok) {
      etapeLicence(1);
      return messageLicence((LIBELLE_STATUT[l.statut] || l.statut) + '. Vérifiez l’adresse, ou abonnez-vous avec les boutons ci-dessous.', 'lic-ko');
    }
    messageLicence('C’est bon : ' + texteLicence(true) + (MODE_TEST ? '. Passage sur vos vrais clients…' : ''), 'lic-ok');
    // Activé depuis le mode test : on passe directement sur les vrais clients.
    if (MODE_TEST) return void setTimeout(() => { $('#dlgLicence').close(); changerModeTest(false); }, 1800);
    // Directement la Bienvenue (ou un simple message si le garage est déjà renseigné)
    $('#dlgLicence').close();
    if (!COFFRE.actif()) return void location.reload(); // d'abord choisir le mot de passe, puis la Bienvenue
    if (!proposerBienvenue()) grandMessage('Abonnement activé', texteLicence(true));
    if (syncConnecte()) syncPlanifier(300);
  } catch (err) {
    if (err.code === 'expire') $('#licCode').value = '';
    messageLicence(MESSAGES_LICENCE[err.code] || 'Impossible de vérifier pour l’instant : vérifiez la connexion Internet et réessayez.', 'lic-ko');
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
  // Appeler reste possible : seul l'ajout à l'historique est arrêté
  if (e.target.closest('a[data-action="appel"], a[data-appel-client]')) return void e.stopImmediatePropagation();
  const b = e.target.closest('#btnAjouter, [data-action="rappel-fait"], [data-action="reporter"], [data-action="ajouter"], [data-action="ajouterV"], [data-action="importer"], #mImporter, #mRestaurer, #mCorbeille,'
    + ' #hAjouter, #btnSupprimer, #btnSupprimerV, #btnSupprimerD, #btnCreerReprise, #btnNouvelleDepense, #btnFixes, [data-dep-cat], [data-justif], [data-justif-d]');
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
      $('#licMessage').textContent = 'Merci pour votre inscription ! Dernière étape : saisissez l’adresse e-mail utilisée pour le paiement. Un code vous y sera envoyé.';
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
    if (due) verifierLicence().then(majAffichageLicence).catch(() => {});
    setTimeout(proposerBienvenue, 500);
  }
}
