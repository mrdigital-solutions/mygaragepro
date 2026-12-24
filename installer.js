'use strict';
/* MyGarage Pro – proposer d'installer l'appli (icône sur le bureau ou l'écran d'accueil).
   Ordinateur (Chrome, Edge) et Android : le navigateur donne un vrai bouton d'installation (window.mgpInstaller,
   retenu dès l'ouverture par coffre.js). iPhone et iPad : Apple ne le permet pas, on montre les étapes.
   Proposé une seule fois au propriétaire (et à l'employé sur son téléphone) ; ensuite, le bouton reste dans Paramètres. */
const CLE_INSTALL_VU = 'mgp-installer-vu';
const installee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const surIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const surTelephone = surIphone || /Android/.test(navigator.userAgent);
// iPhone d'un employé déjà connecté dans Safari : l'appli installée démarrerait vide, il lui faudrait une nouvelle invitation
const installPossible = () => !installee() && (surIphone ? !COFFRE.distant() : !!window.mgpInstaller);
let apresInstall = null; // suite donnée à « Plus tard »

function majBoutonInstaller() { $('#mInstaller').hidden = !installPossible(); }

/* avant = iPhone qui revient de l'inscription : on installe d'abord, on active ensuite dans l'appli installée */
function ouvrirInstaller({ avant = false, suite = null } = {}) {
  apresInstall = suite;
  if (!MODE_TEST) localStorage.setItem(CLE_INSTALL_VU, '1');
  $('#instBouton').hidden = surIphone;
  $('#instEtapes').hidden = !surIphone;
  $('#instTexte').textContent = avant
    ? 'Merci pour votre inscription ! Mettez d’abord MyGarage Pro sur votre écran d’accueil :'
    : surIphone ? 'Vous l’ouvrirez avec son icône, comme une vraie application :'
      : `Vous aurez son icône sur votre ${surTelephone ? 'téléphone' : 'ordinateur'}, comme une vraie application. Plus besoin de chercher la page.`;
  $('#instFin').textContent = avant
    ? 'Ouvrez MyGarage Pro avec sa nouvelle icône, puis tapez l’e-mail de votre inscription.'
    : 'Ouvrez MyGarage Pro avec sa nouvelle icône.';
  $('#instNote').hidden = !surIphone || avant || MODE_TEST;
  $('#instPlusTard').textContent = avant ? 'Continuer sans l’installer' : 'Plus tard';
  $('#dlgInstaller').showModal();
}

/* Attend que l'écran soit libre (Bienvenue, import…) ; sinon ce sera à la prochaine ouverture */
function proposerInstaller() {
  if (MODE_TEST || !(COFFRE.proprio() || COFFRE.distant()) || etatLicence() !== 'ok' || installee() || localStorage.getItem(CLE_INSTALL_VU)) return;
  let essais = 0;
  const t = setInterval(() => {
    const libre = !document.querySelector('dialog[open], .grand-message.visible') && !document.documentElement.classList.contains('verrouille');
    if (++essais > 60 || installee()) return clearInterval(t);
    if (!libre || !installPossible()) return;
    clearInterval(t); ouvrirInstaller();
  }, 1000);
}

$('#instBouton').addEventListener('click', async () => {
  const p = window.mgpInstaller;
  if (!p) return $('#dlgInstaller').close();
  window.mgpInstaller = null; // ne sert qu'une fois : le navigateur en redonne un autre après un refus
  p.prompt();
  const { outcome } = await p.userChoice;
  if (outcome !== 'accepted') $('#dlgInstaller').close();
  majBoutonInstaller();
});
$('#dlgInstaller').addEventListener('close', () => { const s = apresInstall; apresInstall = null; if (s) s(); });
window.addEventListener('mgp-installable', majBoutonInstaller);
window.addEventListener('appinstalled', () => {
  window.mgpInstaller = null; majBoutonInstaller();
  if ($('#dlgInstaller').open) $('#dlgInstaller').close();
  grandMessage('C’est installé !', surTelephone ? 'Fermez cette page, puis ouvrez MyGarage Pro avec sa nouvelle icône.' : 'Ouvrez maintenant MyGarage Pro avec sa nouvelle icône.');
});
$('#mInstaller').addEventListener('click', () => { $('#dlgMenu').close(); ouvrirInstaller(); });
majBoutonInstaller();
setTimeout(proposerInstaller, 1500);
