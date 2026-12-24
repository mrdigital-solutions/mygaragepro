/* MyGarage Pro – synchronisation entre les appareils d'un même abonné (ordinateur, téléphone, tablette).
   Chaque appareil garde ses données (localStorage) et échange les fiches modifiées avec le serveur
   (Cloudflare D1, UE). Connexion par code à 6 chiffres envoyé à l'e-mail de l'abonnement.
   Règle en cas de modification simultanée : les deux versions sont gardées et le propriétaire choisit,
   fiche par fiche. Le reste des données continue de circuler. */
const SYNC = {
  // Comme dans licence.js : sur le PC, serveur d'essai (verificateur/essai.mjs), jamais les vraies données
  url: (['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:8831' : 'https://mygaragepro-verif.mrdigitalsolutions.workers.dev') + '/sync',
  cleEtat: 'mgp-sync',            // { email, jeton, seq, derniere }
  cleAttente: 'mgp-sync-attente', // modifications pas encore envoyées
  clePhoto: 'mgp-sync-photo',     // empreinte de chaque fiche telle que le serveur la connaît
  intervalle: 15000,
};
// Données synchronisées : nom côté serveur → clé localStorage (jamais en mode test)
const SYNC_CLES = { clients: 'eas-clients-v1', vehicules: 'eas-vehicules-v1', depenses: 'eas-depenses', societe: 'eas-societe', compteurs: 'eas-compteurs' };
const SYNC_OBJETS = ['societe', 'compteurs']; // un seul objet, et non une liste de fiches
// Téléphone d'un employé : il n'envoie que des fiches. Société et numéros de factures sont tenus par le propriétaire.
const syncNoms = () => (COFFRE.distant() ? ['clients', 'vehicules', 'depenses'] : Object.keys(SYNC_CLES));
const SYNC_PAR_CLE_LS = Object.fromEntries(Object.entries(SYNC_CLES).map(([k, v]) => [v, k]));

const syncLire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) || defaut; } catch { return defaut; } };
const syncEtat = () => syncLire(SYNC.cleEtat, null);
const syncConnecte = () => { const e = syncEtat(); return !MODE_TEST && !!(e && e.jeton); };
const syncEmpreinte = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36) + s.length.toString(36); };

// Même contenu = même texte, quel que soit l'ordre des champs (le coffre les range en plusieurs morceaux)
const syncTrier = (x) => (Array.isArray(x) ? x.map(syncTrier) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, syncTrier(x[k])])) : x);
const syncTexte = (f) => JSON.stringify(syncTrier(f)) || '';
// Le numéro et la ligne du livre de police sont tenus par l'appli : une différence là-dessus n'est pas un conflit
function syncMemeFiche(a, b) {
  if (!a.supprime !== !b.supprime) return false;
  const nu = ({ numPolice, police, ...reste } = {}) => reste;
  return !!a.supprime || syncTexte(nu(a.data || {})) === syncTexte(nu(b.data || {}));
}
const syncConflits = () => (syncConnecte() ? Object.values(syncLire(SYNC.cleAttente, {})).filter((x) => x.conflit) : []);
const syncRefusees = () => (syncConnecte() ? Object.values(syncLire(SYNC.cleAttente, {})).filter((x) => x.refus) : []);

/* ---------- Repérer les modifications locales ---------- */
const setItemOrigine = Storage.prototype.setItem;
let syncApplique = false;            // vrai pendant qu'on écrit les données reçues
const syncASurveiller = new Set();
let syncMinuteurDiff = null;
Storage.prototype.setItem = function (cle, valeur) {
  setItemOrigine.call(this, cle, valeur);
  if (this === localStorage && !syncApplique && syncNoms().includes(SYNC_PAR_CLE_LS[cle]) && syncConnecte()) {
    syncASurveiller.add(SYNC_PAR_CLE_LS[cle]);
    clearTimeout(syncMinuteurDiff);
    syncMinuteurDiff = setTimeout(() => { syncComparer(); syncPlanifier(1200); }, 300);
  }
};

function syncFiches(nom) {
  const brut = syncLire(SYNC_CLES[nom], SYNC_OBJETS.includes(nom) ? {} : []);
  if (SYNC_OBJETS.includes(nom)) return Object.keys(brut).length ? { _: brut } : {};
  const m = {};
  for (const f of Array.isArray(brut) ? brut : []) if (f && f.id) m[f.id] = f;
  return m;
}
// Compare chaque fiche à sa dernière version connue du serveur → file d'attente
function syncComparer(noms) {
  const photo = syncLire(SYNC.clePhoto, {});
  const attente = syncLire(SYNC.cleAttente, {});
  const sequence = syncEtat()?.seq ?? 0;
  const noter = (nom, id, quoi) => {
    const k = nom + '|' + id, avant = attente[k];
    // Montant d'une reprise notée par un employé : gardé ici jusqu'à l'envoi, car sa fiche ne le montre plus
    if (COFFRE.distant() && avant?.data?.prixAchat && quoi.data && !quoi.data.prixAchat) quoi = { data: { ...quoi.data, prixAchat: avant.data.prixAchat } };
    attente[k] = { cle: nom, id, base: avant?.base ?? sequence, ...quoi };
    if (avant?.conflit) attente[k].conflit = avant.conflit; // toujours à trancher
    if (avant?.refus && JSON.stringify(avant.data) === JSON.stringify(quoi.data)) attente[k].refus = true;
  };
  for (const nom of (noms || [...syncASurveiller]).filter((n) => syncNoms().includes(n))) {
    const fiches = syncFiches(nom);
    const connues = photo[nom] || {};
    for (const [id, f] of Object.entries(fiches)) {
      // (deuxième comparaison : empreintes écrites par les versions précédentes de l'appli)
      if (connues[id] !== syncEmpreinte(syncTexte(f)) && connues[id] !== syncEmpreinte(JSON.stringify(f))) noter(nom, id, { data: f });
      else delete attente[nom + '|' + id]; // modifiée puis remise comme avant : plus rien à envoyer
    }
    for (const id of Object.keys(connues)) if (!fiches[id]) noter(nom, id, { supprime: true });
  }
  syncASurveiller.clear();
  setItemOrigine.call(localStorage, SYNC.cleAttente, JSON.stringify(attente));
}

/* ---------- Échanges avec le serveur ---------- */
async function syncAppel(chemin, corps, jeton) {
  const r = await fetch(SYNC.url + chemin, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
    body: JSON.stringify(corps || {}),
  });
  let d = {};
  try { d = await r.json(); } catch { /* réponse vide */ }
  if (!r.ok || !d.ok) { const e = new Error(d.erreur || 'http' + r.status); e.code = d.erreur || ''; e.statut = r.status; e.d = d; throw e; }
  return d;
}

/* ---------- Téléphone d'un employé ---------- */
const JOURS_SANS_INTERNET = 7; // au-delà, l'appli attend Internet : ses droits doivent être vérifiés
function syncControlerRetard() {
  const vu = syncEtat()?.derniere;
  if (COFFRE.distant() && vu) COFFRE.bloquerHorsLigne(Date.now() - new Date(vu).getTime() > JOURS_SANS_INTERNET * 86400000);
}
// Droits changés par le propriétaire : on oublie les fiches d'ici et on redemande tout, trié selon les nouveaux droits
function syncRepartir() {
  document.querySelectorAll('dialog[open]:not(#dlgCoffre)').forEach((d) => d.close('annuler'));
  syncApplique = true;
  try {
    for (const nom of ['clients', 'vehicules', 'depenses']) localStorage.setItem(SYNC_CLES[nom], '[]');
    localStorage.setItem(SYNC_CLES.societe, '{}');
  } finally { syncApplique = false; }
  syncASurveiller.clear();
  setItemOrigine.call(localStorage, SYNC.cleAttente, '{}');
  setItemOrigine.call(localStorage, SYNC.clePhoto, '{}');
  setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify({ ...syncEtat(), seq: 0 }));
}
// Le serveur a-t-il gardé tel quel ce que cet appareil vient d'envoyer ?
const syncMemeEnvoi = (echo, ch) => !!echo.supprime === !!ch.supprime && (ch.supprime || (COFFRE.distant()
  ? Object.keys(echo.data).every((k) => !(k in ch.data) || syncTexte(echo.data[k]) === syncTexte(ch.data[k]))
  : JSON.stringify(echo.data) === JSON.stringify(ch.data)));

let syncEnCours = null, syncMinuteur = null, syncErreur = '';
function syncPlanifier(ms) {
  clearTimeout(syncMinuteur);
  if (syncConnecte()) syncMinuteur = setTimeout(() => syncMaintenant(), ms);
}

async function syncMaintenant() {
  if (restaurationEnCours || document.querySelector('.mgp-dialogue[open]')) return syncPlanifier(2000);
  if (!syncConnecte()) return;
  if (syncEnCours) return syncEnCours;
  syncEnCours = (async () => {
    await Promise.resolve();
    let recu = false, droitsChanges = false, refusees = 0;
    try {
      if (!navigator.onLine) throw Object.assign(new Error('horsligne'), { code: 'horsligne' });
      let tour = 0;
      // Premier passage sur cet appareil : on récupère d'abord tout ce qui est en ligne,
      // pour ne pas écraser la fiche Société (SIRET, adresse…) déjà remplie ailleurs.
      if (syncEtat().premier) {
        for (let p = 0; p < 200; p++) {
          const e = syncEtat();
          const d = await syncAppel('', { depuis: e.seq || 0, changements: [] }, e.jeton);
          if (d.changements.length) recu = syncAppliquer(d.changements, true) || recu;
          setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify({ ...syncEtat(), seq: d.seq }));
          if (!d.encore) break;
        }
        const e = syncEtat(); delete e.premier;
        setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify(e));
      }
      syncComparer(syncNoms());
      for (;;) {
        const etat = syncEtat();
        const attente = syncLire(SYNC.cleAttente, {});
        const envoi = Object.values(attente).filter((x) => !x.conflit && !x.refus).slice(0, 200);
        const d = await syncAppel('', { depuis: etat.seq || 0, changements: envoi, conflits: true }, etat.jeton);
        if (d.employe && await COFFRE.majAcces(d.employe)) {
          syncRepartir(); recu = droitsChanges = true;
          if (++tour > 50) break;
          continue;
        }
        let relancer = false;
        // Une saisie peut précéder de quelques millisecondes la réponse réseau.
        if (syncASurveiller.size) syncComparer();
        // Ce qui vient d'être envoyé est désormais connu du serveur
        const photo = syncLire(SYNC.clePhoto, {});
        const reste = syncLire(SYNC.cleAttente, {});
        const enSuspens = new Set();
        for (const r of d.refuses || []) { const k = r.cle + '|' + r.id; enSuspens.add(k); if (reste[k]) reste[k].refus = true; }
        // Employé : fiche supprimée entre-temps, ou réservée au propriétaire. La version du garage est remise.
        for (const r of d.interdits || []) { const k = r.cle + '|' + r.id; enSuspens.add(k); delete reste[k]; d.changements.push(r); refusees++; }
        for (const r of d.conflits || []) {
          const k = r.cle + '|' + r.id, l = reste[k];
          enSuspens.add(k);
          if (!l) continue;
          if (r.cle === 'compteurs' && !r.supprime) { // numéros : on garde toujours le plus grand, sans rien demander
            l.data = { ...l.data };
            for (const [n, x] of Object.entries(r.data || {})) l.data[n] = Math.max(x || 0, l.data[n] || 0);
            l.base = r.seq; relancer = true;
            syncApplique = true;
            try { localStorage.setItem(SYNC_CLES.compteurs, JSON.stringify(l.data)); } finally { syncApplique = false; }
          } else if (syncMemeFiche(l, r)) { delete reste[k]; d.changements.push(r); }
          else l.conflit = r;
        }
        for (const ch of envoi) {
          const k = ch.cle + '|' + ch.id;
          if (enSuspens.has(k)) continue;
          if (JSON.stringify(reste[k]) === JSON.stringify(ch)) delete reste[k];
          else if (reste[k]) {
            const echo = d.changements.find(x => x.cle === ch.cle && x.id === ch.id);
            if (echo && syncMemeEnvoi(echo, ch))
              reste[k].base = echo.seq;
          }
          photo[ch.cle] = photo[ch.cle] || {};
          if (ch.supprime) delete photo[ch.cle][ch.id]; else photo[ch.cle][ch.id] = syncEmpreinte(syncTexte(ch.data));
        }
        setItemOrigine.call(localStorage, SYNC.cleAttente, JSON.stringify(reste));
        setItemOrigine.call(localStorage, SYNC.clePhoto, JSON.stringify(photo));
        if (d.changements.length) recu = syncAppliquer(d.changements) || recu;
        setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify({ ...syncEtat(), seq: d.seq, derniere: new Date().toISOString() }));
        const encoreAEnvoyer = relancer || (envoi.length === 200 && Object.values(syncLire(SYNC.cleAttente, {})).some((x) => !x.conflit && !x.refus));
        if ((!d.encore && !encoreAEnvoyer) || ++tour > 50) break;
      }
      syncErreur = '';
    } catch (e) {
      syncErreur = e.code || 'reseau';
      if (e.code === 'jeton' && COFFRE.distant()) return COFFRE.effacerDistant();
      if (e.code === 'jeton') { syncOublier(); setItemOrigine.call(localStorage, 'mgp-sync-coupee', '1'); } // appareil déconnecté ailleurs
    } finally {
      syncEnCours = null;
      if (recu) syncRafraichirAppli();
      if (!syncErreur) syncPolice().catch(() => { /* nouvel essai à la prochaine synchro */ });
      if (!syncErreur) COFFRE.transmettre().catch(() => { /* idem */ });
      syncMajAffichage();
      if (COFFRE.distant() && syncConnecte()) {
        if (!syncErreur || syncErreur === 'abonnement') { localStorage.setItem('mgp-abo-employe', syncErreur ? '0' : '1'); majAffichageLicence(); }
        syncControlerRetard();
        if (droitsChanges) { changerVue(vue); GarageUI.informer('Le propriétaire a changé ce que vous pouvez voir. L’appli est à jour.'); }
        else if (refusees) GarageUI.informer('Une modification n’a pas été acceptée : la fiche a été supprimée, ou elle est réservée au propriétaire. La version du garage a été remise.');
      }
      if (syncConnecte() && syncErreur !== 'abonnement') syncPlanifier(syncErreur ? 60000 : SYNC.intervalle);
    }
  })();
  return syncEnCours;
}

// Livre de police : le serveur donne les numéros (et reprend ceux déjà donnés sur un appareil seul)
let policeEnCours = false;
async function syncPolice() {
  if (policeEnCours || !COFFRE.proprio() || lectureSeule() || !syncConnecte()) return;
  const lot = [...vehicules.filter((v) => v.numPolice && v.police && !v.police.confirme).sort((a, b) => a.numPolice - b.numPolice),
    ...vehicules.filter(attendNumero).sort(parDateAchat)].slice(0, 20);
  if (!lot.length) return;
  policeEnCours = true;
  try {
    const c = compteurs();
    const d = await syncAppel('', { action: 'police', lignes: lot.map((v) => ({ id: v.id, annee: anneeRegistre(v), numero: v.numPolice || 0, minimum: v.numPolice ? 0 : c['police-' + anneeRegistre(v)] || 0 })) }, syncEtat().jeton);
    if (!Array.isArray(d.lignes)) return;
    for (const r of d.lignes) {
      const v = vehicules.find((x) => x.id === r.id);
      if (!v) continue;
      const ancien = v.numPolice;
      v.numPolice = r.numero;
      v.police = { ...v.police, annee: r.annee, confirme: true };
      if (ancien && ancien !== r.numero) (v.police.corrections ||= []).push({ le: aujourdhui(), champ: 'n° d’ordre (déjà pris sur un autre appareil)', avant: ancien, apres: r.numero });
      const k = 'police-' + r.annee;
      c[k] = Math.max(c[k] || 0, r.numero);
    }
    numeroterPolice(); // complète les lignes du registre
    localStorage.setItem(CLE_V, JSON.stringify(vehicules));
    if (JSON.stringify(c) !== JSON.stringify(compteurs())) localStorage.setItem(CLE_COMPTEURS, JSON.stringify(c));
    if (vue === 'documents' && !document.querySelector('dialog[open]')) rafraichir();
  } finally { policeEnCours = false; }
}

// Écrit les fiches reçues des autres appareils (sauf celles modifiées ici et pas encore envoyées)
function syncAppliquer(changements, premier) {
  const attente = syncLire(SYNC.cleAttente, {});
  const photo = syncLire(SYNC.clePhoto, {});
  const parCle = {};
  for (const ch of changements) (parCle[ch.cle] = parCle[ch.cle] || []).push(ch);
  let modifie = false, toucher = !!premier;
  // Fiche en conflit, encore modifiée ailleurs : on garde la version la plus récente du serveur pour la comparaison
  const enAttente = (nom, ch) => {
    const k = nom + '|' + ch.id, a = attente[k];
    if (!a) return false;
    if (!a.conflit) return true;
    toucher = true;
    const r = { cle: nom, id: ch.id, seq: ch.seq, supprime: !!ch.supprime, data: ch.data };
    if (syncMemeFiche(a, r)) { delete attente[k]; return false; } // déjà tranché ailleurs, dans le même sens
    a.conflit = r;
    return true;
  };
  syncApplique = true;
  try {
    for (const [nom, liste] of Object.entries(parCle)) {
      if (!SYNC_CLES[nom]) continue;
      photo[nom] = photo[nom] || {};
      if (SYNC_OBJETS.includes(nom)) {
        const ch = liste[liste.length - 1];
        photo[nom]._ = ch.supprime ? undefined : syncEmpreinte(syncTexte(ch.data));
        if (enAttente(nom, { ...ch, id: '_' }) || ch.supprime) continue;
        let val = ch.data || {};
        if (premier) val = { ...syncLire(SYNC_CLES[nom], {}), ...val }; // champs remplis seulement ici : gardés
        if (nom === 'compteurs') { // numéros de factures : on garde toujours le plus grand
          const local = syncLire(SYNC_CLES.compteurs, {});
          val = { ...val };
          for (const [k, n] of Object.entries(local)) if ((n || 0) > (val[k] || 0)) val[k] = n;
        }
        localStorage.setItem(SYNC_CLES[nom], JSON.stringify(val));
        modifie = true;
        continue;
      }
      const tab = syncLire(SYNC_CLES[nom], []);
      const index = new Map(tab.map((f, i) => [f && f.id, i]));
      for (const ch of liste) {
        if (ch.supprime) delete photo[nom][ch.id]; else photo[nom][ch.id] = syncEmpreinte(syncTexte(ch.data));
        if (enAttente(nom, ch)) continue; // la version de cet appareil partira au prochain envoi
        const i = index.get(ch.id);
        // Une reconnexion après restauration ne doit pas écraser la copie locale.
        if (premier && i !== undefined && (ch.supprime || syncTexte(tab[i]) !== syncTexte(ch.data))) {
          attente[nom+'|'+ch.id] = {cle:nom,id:ch.id,data:tab[i],base:0};
          continue;
        }
        if (ch.supprime) { if (i !== undefined) { tab[i] = null; modifie = true; } }
        else if (i !== undefined) { tab[i] = ch.data; modifie = true; }
        else { index.set(ch.id, tab.length); tab.push(ch.data); modifie = true; }
      }
      localStorage.setItem(SYNC_CLES[nom], JSON.stringify(tab.filter(Boolean)));
    }
  } finally { syncApplique = false; }
  setItemOrigine.call(localStorage, SYNC.clePhoto, JSON.stringify(photo));
  if (toucher) setItemOrigine.call(localStorage,SYNC.cleAttente,JSON.stringify(attente));
  // Compteurs fusionnés ou société complétée : différents du serveur → renvoyés
  syncComparer(SYNC_OBJETS);
  return modifie;
}

// Recharge les données en mémoire et réaffiche l'onglet ouvert
function syncRafraichirAppli() {
  clients = charger();
  vehicules = chargerVehicules();
  depenses = syncLire(CLE_DEPENSES, []);
  societe = syncLire(CLE_SOCIETE, {});
  try { majEntete(); } catch { /* en-tête */ }
  // Une fiche ouverte n'est pas réaffichée sous les doigts de l'utilisateur : on attend sa fermeture
  if (document.querySelector('dialog[open]')) syncAReafficher = true; else rafraichir();
}
let syncAReafficher = false;

function syncOublier() {
  for (const k of [SYNC.cleEtat, SYNC.cleAttente, SYNC.clePhoto]) localStorage.removeItem(k);
  clearTimeout(syncMinuteur);
}

/* ---------- Fenêtre « Synchroniser mes appareils » ---------- */
const MESSAGES_SYNC = {
  trop_gros:'Une fiche dépasse la taille acceptée. Réduisez les images associées avant de synchroniser.',
  serveur:'Le serveur ne répond pas correctement. Les modifications restent sur cet appareil. Nouvel essai automatique.',
  jeton:'La connexion a expiré. Demandez un nouveau code pour relier cet appareil.',
  abonnement: 'Aucun abonnement actif pour cette adresse. Utilisez l’e-mail de votre abonnement MyGarage Pro.',
  attendre: 'Un code vient d’être envoyé : patientez une minute avant d’en demander un autre.',
  tropdecodes: 'Trop de codes demandés aujourd’hui pour cette adresse. Réessayez demain.',
  envoi: 'L’e-mail n’a pas pu partir. Réessayez dans un instant.',
  email: 'Adresse e-mail invalide.',
  code: 'Code incorrect. Vérifiez les 6 chiffres reçus par e-mail.',
  expire: 'Code expiré ou trop d’essais : demandez un nouveau code.',
  horsligne: 'Pas de connexion Internet : la synchronisation reprendra toute seule.',
  reseau: 'Serveur injoignable pour l’instant : nouvel essai automatique dans une minute.',
};
function syncTexteEtat() {
  if (MODE_TEST) return 'Indisponible en mode test.';
  const e = syncEtat();
  if (COFFRE.distant()) {
    const n = Object.keys(syncLire(SYNC.cleAttente, {})).length, q = e?.derniere && !e.premier ? new Date(e.derniere).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
    return (syncErreur === 'abonnement' ? 'En pause : l’abonnement du garage est inactif.' : (syncErreur ? 'Hors connexion' : 'À jour') + (q ? ' · dernière mise à jour le ' + q : '')) + (n ? ` · ${n} modification${n > 1 ? 's' : ''} à envoyer` : '');
  }
  if (!e || !e.jeton) return 'Retrouvez vos données sur ordinateur, téléphone et tablette.';
  const n = syncConflits().length;
  if (n) return texteConflits(n);
  if (syncErreur === 'abonnement') return 'En pause : abonnement inactif.';
  if (syncErreur) return 'Connecté · ' + (syncErreur === 'horsligne' ? 'hors connexion' : 'nouvel essai bientôt');
  const quand = e.derniere ? new Date(e.derniere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  return 'Activée · ' + e.email + (quand ? ' · à jour à ' + quand : '');
}
const texteConflits = (n) => (n > 1 ? n + ' fiches ont été modifiées' : 'Une fiche a été modifiée') + ' sur deux appareils à la fois : choisissez la version à garder.';
function majBandeauSync() {
  const n = syncConflits().length, lourdes = syncRefusees().length;
  const coupee = !syncConnecte() && !MODE_TEST && COFFRE.proprio() && localStorage.getItem('mgp-sync-coupee');
  const texte = n ? texteConflits(n) : lourdes ? (lourdes > 1 ? lourdes + ' fiches sont trop lourdes' : 'Une fiche est trop lourde') + ' pour être synchronisée. Réduisez le logo ou les notes.'
    : coupee ? 'Cet appareil n’est plus synchronisé : il a été déconnecté. Ses modifications restent ici.' : '';
  $('#bandeauSync').hidden = !texte;
  $('#bandeauSyncTexte').textContent = texte;
  $('#bandeauSyncBtn').textContent = n ? 'Choisir' : coupee ? 'Reconnecter' : 'Voir';
}
function syncMajAffichage() {
  majBandeauSync();
  for (const t of $$('#mSyncTexte, #mSyncEmployeTexte')) t.textContent = syncTexteEtat();
  const p = $('#btnPrive small'); if (p) p.textContent = syncConnecte() ? 'synchronisées, hébergées en Europe' : 'enregistrées sur cet appareil';
  if ($('#dlgSync') && $('#dlgSync').open) syncAfficherDialogue(false);
}
function syncAfficherDialogue(reinit) {
  const co = syncConnecte();
  $('#syncForcer').lastChild.textContent = syncConflits().length ? ' Choisir la version à garder' : ' Synchroniser maintenant';
  $('#syncDeconnecte').hidden = co;
  $('#syncConnecte').hidden = !co;
  if (!co) $('#syncAppareils').hidden = true;
  if (co) {
    $('#syncEtatTexte').textContent = syncTexteEtat();
    $('#syncErreurCo').textContent = syncErreur && syncErreur !== 'horsligne' ? (MESSAGES_SYNC[syncErreur] || '') : '';
  } else if (reinit) {
    const l = lireLicence();
    $('#syncEmail').value = (l && l.email) || '';
    $('#syncCode').value = '';
    $('#syncEtape2').hidden = true;
    $('#syncMessage').textContent = ''; $('#syncMessage').className = 'note';
  }
}
function ouvrirSync() {
  if (MODE_TEST) { GarageUI.informer('La synchronisation n’est pas disponible en mode test (clients fictifs).'); return; }
  syncAfficherDialogue(true);
  $('#dlgSync').showModal();
  afficherAppareils();
}
/* Appareils du compte, avec déconnexion à distance */
async function afficherAppareils(retirer) {
  if (!syncConnecte() || !COFFRE.proprio()) return;
  let d;
  try { d = await syncAppel('/appareils', retirer ? { retirer } : {}, syncEtat().jeton); }
  catch { if (retirer) GarageUI.informer('Opération interrompue : serveur injoignable. L’appareil n’a pas été déconnecté.'); return; }
  $('#syncAppareils').hidden = false;
  $('#syncListeAppareils').replaceChildren(...(d.appareils || []).map((a) => {
    const nom = a.employe ? 'Téléphone de ' + a.employe + (a.nom ? ' · ' + a.nom : '') : a.nom || 'Appareil';
    const ligne = GarageUI.creer('div', undefined, 'sync-appareil'), txt = GarageUI.creer('span', nom);
    txt.append(GarageUI.creer('small', a.ici ? 'Cet appareil' : 'Vu le ' + dateHeureFr(a.vu) + ' · connecté le ' + dateFr(new Date(a.cree).toISOString())));
    ligne.append(txt);
    if (!a.ici) {
      const b = GarageUI.creer('button', 'Déconnecter', 'btn');
      b.type = 'button';
      b.onclick = async () => { if (await GarageUI.confirmer('Déconnecter « ' + nom + ' » ?\nIl ne recevra plus rien et n’enverra plus rien. ' + (a.employe ? 'Les fiches du garage y seront effacées dès qu’il aura Internet.' : 'Ce qu’il contient déjà reste protégé par le mot de passe.'))) afficherAppareils(a.id); };
      ligne.append(b);
    }
    return ligne;
  }));
}
function syncMessage(txt, ok) { $('#syncMessage').textContent = txt; $('#syncMessage').className = 'note ' + (ok ? 'lic-ok' : 'lic-ko'); }

$('#bvSync').addEventListener('click', () => { $('#dlgBienvenue').close('plustard'); setTimeout(ouvrirSync, 50); });
$('#mSync').addEventListener('click', () => { $('#dlgMenu').close(); ouvrirSync(); });
$('#mSyncEmploye').addEventListener('click', async () => { await syncMaintenant(); toast(syncErreur ? 'Pas de connexion : nouvel essai automatique.' : 'Fiches à jour'); });
$('#btnMenu').addEventListener('click', syncMajAffichage);
$('#syncEnvoyer').addEventListener('click', async () => {
  const email = $('#syncEmail').value.trim();
  const b = $('#syncEnvoyer'); b.disabled = true;
  try {
    await syncAppel('/code', { email });
    $('#syncEtape2').hidden = false;
    syncMessage('Code envoyé à ' + email + '. Regardez vos e-mails (et les spams).', true);
    $('#syncCode').focus();
  } catch (e) { syncMessage(MESSAGES_SYNC[e.code] || MESSAGES_SYNC.reseau, false); }
  finally { b.disabled = false; }
});
$('#syncValider').addEventListener('click', async () => {
  const email = $('#syncEmail').value.trim();
  const b = $('#syncValider'); b.disabled = true;
  try {
    const d = await syncAppel('/connexion', { email, code: $('#syncCode').value, nom: nomAppareil() });
    setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify({ email: d.email, jeton: d.jeton, seq: 0, premier: true }));
    setItemOrigine.call(localStorage, SYNC.clePhoto, '{}');
    localStorage.removeItem('mgp-sync-coupee');
    setItemOrigine.call(localStorage, SYNC.cleAttente, '{}');
    syncMessage('Appareil connecté : synchronisation en cours…', true);
    await syncMaintenant();
    $('#dlgSync').close();
    grandMessage('Synchronisation activée', 'Vos données sont maintenant les mêmes sur tous vos appareils connectés.');
  } catch (e) {
    let t = MESSAGES_SYNC[e.code] || MESSAGES_SYNC.reseau;
    if (e.code === 'code' && e.d && e.d.restants >= 0) t += ` (${e.d.restants} essai${e.d.restants > 1 ? 's' : ''} restant${e.d.restants > 1 ? 's' : ''})`;
    syncMessage(t, false);
  } finally { b.disabled = false; }
});
$('#syncCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#syncValider').click(); } });
$('#syncEmail').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#syncEnvoyer').click(); } });
// Factures et avoirs contenus dans une version : on ne garde jamais une version à qui il en manque
const syncPieces = (x) => [x.data?.factureNo, x.data?.avoir?.numero, ...(x.data?.facturesPassees || []).flatMap((f) => [f.factureNo, f.avoir?.numero])].filter(Boolean);
const NOMS_FICHES = { clients: 'client', vehicules: 'véhicule', depenses: 'dépense', societe: 'ma société' };
async function resoudreConflits() {
  if (!COFFRE.proprio() && !COFFRE.distant()) return;
  if (syncEnCours) await syncEnCours;
  if (document.querySelector('#dlgSync').open) $('#dlgSync').close();
  for (;;) {
    const liste = syncConflits();
    if (!liste.length) break;
    const k = liste[0].cle + '|' + liste[0].id;
    syncComparer([liste[0].cle]);
    const file = syncLire(SYNC.cleAttente, {}), l = file[k];
    if (!l?.conflit) continue; // remis pareil entre-temps
    const r = l.conflit;
    const champs = {nom:'Nom',prenom:'Prénom',adresse:'Adresse',ville:'Ville',cp:'Code postal',tel:'Téléphone',email:'E-mail',prix:'Budget',prixAchat:'Prix d’achat',prixVente:'Prix de vente',km:'Kilométrage',prixVendu:'Prix définitif',statut:'Statut',immat:'Immatriculation',factureNo:'Facture',dateVente:'Date de vente'};
    const differences = [...new Set([...Object.keys(l.data || {}),...Object.keys(r.data || {})])]
    .filter(c=>!['id','police','numPolice'].includes(c) && JSON.stringify(l.data?.[c])!==JSON.stringify(r.data?.[c]));
    const description = x => {
    if (x.supprime) return 'Fiche supprimée';
    const fiche = x.data || {};
    const titre = [fiche.nom,fiche.prenom,fiche.marque,fiche.modele,fiche.immat,fiche.libelle].filter(Boolean).join(' ');
    const lignes = differences.map(c=>{
      const valeur = fiche[c];
      const texte = valeur == null || valeur === '' ? 'Non renseigné' :
        c==='logo' ? 'Logo présent' : Array.isArray(valeur) ? valeur.length+' éléments' :
        typeof valeur==='object' ? 'Contenu modifié' : typeof valeur==='boolean' ? (valeur?'Oui':'Non') : String(valeur).slice(0,200);
      return (champs[c] || c.replace(/[A-Z]/g,m=>' '+m.toLowerCase()))+' · '+texte;
    });
    return [titre,...lignes].filter(Boolean).join('\n') || 'Fiche enregistrée';
    };
    const choix = await GarageUI.choisir('Version à garder · ' + (NOMS_FICHES[r.cle] || r.cle) + (liste.length > 1 ? ' (1 sur ' + liste.length + ')' : ''), [
      ['Cet appareil', description(l), '1'], ['Autre appareil', description(r), '2'],
    ]);
    if (!['1', '2'].includes(choix)) break;
    if (JSON.stringify(file[k]) !== JSON.stringify(syncLire(SYNC.cleAttente, {})[k])) {
      await GarageUI.informer('La fiche a changé pendant la comparaison. Voici les dernières versions.');
      continue;
    }
    const [garde, laisse] = choix === '1' ? [l, r] : [r, l];
    if (syncPieces(laisse).some((n) => !syncPieces(garde).includes(n))) {
      await GarageUI.informer('L’autre version contient une facture ou un avoir. Conservez-la, puis reprenez vos autres modifications.');
      continue;
    }
    if (choix === '1') {
      l.base = r.seq;
      delete l.conflit;
      if (r.data?.numPolice && l.data && r.cle === 'vehicules') { // le numéro donné par le serveur ne se perd pas
        l.data = { ...l.data, numPolice: r.data.numPolice, police: r.data.police };
        const tab = syncLire(SYNC_CLES.vehicules, []).map((v) => (v.id === l.id ? l.data : v));
        syncApplique = true;
        try { localStorage.setItem(SYNC_CLES.vehicules, JSON.stringify(tab)); } finally { syncApplique = false; }
      }
    } else delete file[k];
    setItemOrigine.call(localStorage, SYNC.cleAttente, JSON.stringify(file));
    if (choix === '2') syncAppliquer([r]);
    syncRafraichirAppli();
  }
  syncMajAffichage();
  syncMaintenant();
}
$('#syncForcer').addEventListener('click', async () => {
  if (syncConflits().length) return resoudreConflits();
  if (syncEnCours) await syncEnCours;
  syncMaintenant();
});
$('#bandeauSyncBtn').addEventListener('click', () => (syncConflits().length ? resoudreConflits() : ouvrirSync()));
$('#syncQuitter').addEventListener('click', async () => {
  if (!await GarageUI.confirmer('Déconnecter cet appareil ?\nSes données restent ici, mais ne seront plus mises à jour avec vos autres appareils.')) return;
  const e = syncEtat();
  try { await syncAppel('/deconnexion', {}, e && e.jeton); } catch { /* tant pis : le jeton est oublié ici */ }
  syncOublier(); syncErreur = '';
  syncAfficherDialogue(true); syncMajAffichage();
});

/* ---------- Au démarrage ---------- */
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncPlanifier(300); });
window.addEventListener('online', () => syncPlanifier(300));
// Une fiche se ferme : on réaffiche ce qui a pu arriver pendant qu'elle était ouverte
document.addEventListener('close', () => {
  if (syncAReafficher && !document.querySelector('dialog[open]')) { syncAReafficher = false; setTimeout(rafraichir, 0); }
}, true);
numeroterPolice();
syncMajAffichage();
syncPlanifier(800);
