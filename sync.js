/* MyGarage Pro – synchronisation entre les appareils d'un même abonné (ordinateur, téléphone, tablette).
   Chaque appareil garde ses données (localStorage) et échange les fiches modifiées avec le serveur
   (Cloudflare D1, UE). Connexion par code à 6 chiffres envoyé à l'e-mail de l'abonnement.
   Règle en cas de modification simultanée : la synchronisation attend un choix (fiche par fiche). */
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
const SYNC_PAR_CLE_LS = Object.fromEntries(Object.entries(SYNC_CLES).map(([k, v]) => [v, k]));

const syncLire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) || defaut; } catch { return defaut; } };
const syncEtat = () => syncLire(SYNC.cleEtat, null);
const syncConnecte = () => { const e = syncEtat(); return !MODE_TEST && !!(e && e.jeton); };
const syncEmpreinte = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36) + s.length.toString(36); };

/* ---------- Repérer les modifications locales ---------- */
const setItemOrigine = Storage.prototype.setItem;
let syncApplique = false;            // vrai pendant qu'on écrit les données reçues
const syncASurveiller = new Set();
let syncMinuteurDiff = null;
Storage.prototype.setItem = function (cle, valeur) {
  setItemOrigine.call(this, cle, valeur);
  if (this === localStorage && !syncApplique && SYNC_PAR_CLE_LS[cle] && syncConnecte()) {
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
  const base = (nom,id) => attente[nom+'|'+id]?.base ?? sequence;
  for (const nom of noms || [...syncASurveiller]) {
    const fiches = syncFiches(nom);
    const connues = photo[nom] || {};
    for (const [id, f] of Object.entries(fiches)) {
      const e = syncEmpreinte(JSON.stringify(f));
      if (connues[id] !== e) attente[nom + '|' + id] = { cle: nom, id, base:base(nom,id), data: f };
    }
    for (const id of Object.keys(connues)) if (!fiches[id]) attente[nom + '|' + id] = { cle: nom, id, base:base(nom,id), supprime: true };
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

let conflitSync = null;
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
    let recu = false;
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
      syncComparer(Object.keys(SYNC_CLES));
      for (;;) {
        const etat = syncEtat();
        const attente = syncLire(SYNC.cleAttente, {});
        const envoi = Object.values(attente).slice(0, 200);
        const d = await syncAppel('', { depuis: etat.seq || 0, changements: envoi }, etat.jeton);
        // Une saisie peut précéder de quelques millisecondes la réponse réseau.
        if (syncASurveiller.size) syncComparer();
        // Ce qui vient d'être envoyé est désormais connu du serveur
        const photo = syncLire(SYNC.clePhoto, {});
        const reste = syncLire(SYNC.cleAttente, {});
        for (const ch of envoi) {
          const k = ch.cle + '|' + ch.id;
          if (JSON.stringify(reste[k]) === JSON.stringify(ch)) delete reste[k];
          else if (reste[k]) {
            const echo = d.changements.find(x => x.cle === ch.cle && x.id === ch.id);
            if (echo && !!echo.supprime === !!ch.supprime && (ch.supprime || JSON.stringify(echo.data) === JSON.stringify(ch.data)))
              reste[k].base = echo.seq;
          }
          photo[ch.cle] = photo[ch.cle] || {};
          if (ch.supprime) delete photo[ch.cle][ch.id]; else photo[ch.cle][ch.id] = syncEmpreinte(JSON.stringify(ch.data));
        }
        setItemOrigine.call(localStorage, SYNC.cleAttente, JSON.stringify(reste));
        setItemOrigine.call(localStorage, SYNC.clePhoto, JSON.stringify(photo));
        if (d.changements.length) recu = syncAppliquer(d.changements) || recu;
        setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify({ ...syncEtat(), seq: d.seq, derniere: new Date().toISOString() }));
        const encoreAEnvoyer = Object.keys(syncLire(SYNC.cleAttente, {})).length > 0 && envoi.length === 200;
        if ((!d.encore && !encoreAEnvoyer) || ++tour > 50) break;
      }
      conflitSync = null;
      syncErreur = '';
    } catch (e) {
      conflitSync = e.d?.distant || null;
      syncErreur = e.code || 'reseau';
      if (e.code === 'jeton') syncOublier(); // appareil déconnecté ailleurs
    } finally {
      syncEnCours = null;
      if (recu) syncRafraichirAppli();
      syncMajAffichage();
      if (syncConnecte() && syncErreur !== 'abonnement') syncPlanifier(syncErreur ? 60000 : SYNC.intervalle);
    }
  })();
  return syncEnCours;
}

// Écrit les fiches reçues des autres appareils (sauf celles modifiées ici et pas encore envoyées)
function syncAppliquer(changements, premier) {
  const attente = syncLire(SYNC.cleAttente, {});
  const photo = syncLire(SYNC.clePhoto, {});
  const parCle = {};
  for (const ch of changements) (parCle[ch.cle] = parCle[ch.cle] || []).push(ch);
  let modifie = false;
  syncApplique = true;
  try {
    for (const [nom, liste] of Object.entries(parCle)) {
      if (!SYNC_CLES[nom]) continue;
      photo[nom] = photo[nom] || {};
      if (SYNC_OBJETS.includes(nom)) {
        const ch = liste[liste.length - 1];
        photo[nom]._ = ch.supprime ? undefined : syncEmpreinte(JSON.stringify(ch.data));
        if (attente[nom + '|_'] || ch.supprime) continue;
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
        if (ch.supprime) delete photo[nom][ch.id]; else photo[nom][ch.id] = syncEmpreinte(JSON.stringify(ch.data));
        if (attente[nom + '|' + ch.id]) continue; // la version de cet appareil partira au prochain envoi
        const i = index.get(ch.id);
        // Une reconnexion après restauration ne doit pas écraser la copie locale.
        if (premier && i !== undefined && (ch.supprime || JSON.stringify(tab[i]) !== JSON.stringify(ch.data))) {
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
  if (premier) setItemOrigine.call(localStorage,SYNC.cleAttente,JSON.stringify(attente));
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
  conflitSync = null;
  for (const k of [SYNC.cleEtat, SYNC.cleAttente, SYNC.clePhoto]) localStorage.removeItem(k);
  clearTimeout(syncMinuteur);
}

/* ---------- Fenêtre « Synchroniser mes appareils » ---------- */
const MESSAGES_SYNC = {
  trop_gros:'Une fiche dépasse la taille acceptée. Réduisez les images associées avant de synchroniser.',
  conflit:'Deux versions existent. Sélectionnez « Résoudre le conflit » pour les comparer.',
  serveur:'Le serveur ne répond pas correctement. Les modifications restent sur cet appareil. Nouvel essai automatique.',
  jeton:'La connexion a expiré. Demandez un nouveau code pour relier cet appareil.',
  abonnement: 'Aucun abonnement actif pour cette adresse. Utilisez l’e-mail de votre abonnement MyGarage Pro.',
  attendre: 'Un code vient d’être envoyé : patientez une minute avant d’en demander un autre.',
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
  if (!e || !e.jeton) return 'Retrouvez vos données sur ordinateur, téléphone et tablette.';
  if (syncErreur === 'conflit') return 'Conflit entre appareils. Ouvrez la synchronisation pour choisir la version à garder.';
  if (syncErreur === 'abonnement') return 'En pause : abonnement inactif.';
  if (syncErreur) return 'Connecté · ' + (syncErreur === 'horsligne' ? 'hors connexion' : 'nouvel essai bientôt');
  const quand = e.derniere ? new Date(e.derniere).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';
  return 'Activée · ' + e.email + (quand ? ' · à jour à ' + quand : '');
}
function syncMajAffichage() {
  const t = $('#mSyncTexte'); if (t) t.textContent = syncTexteEtat();
  const p = $('#btnPrive small'); if (p) p.textContent = syncConnecte() ? 'synchronisées, hébergées en Europe' : 'enregistrées sur cet appareil';
  if ($('#dlgSync') && $('#dlgSync').open) syncAfficherDialogue(false);
}
function syncAfficherDialogue(reinit) {
  const co = syncConnecte();
  $('#syncForcer').lastChild.textContent = conflitSync ? ' Résoudre le conflit' : ' Synchroniser maintenant';
  $('#syncDeconnecte').hidden = co;
  $('#syncConnecte').hidden = !co;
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
}
function syncMessage(txt, ok) { $('#syncMessage').textContent = txt; $('#syncMessage').className = 'note ' + (ok ? 'lic-ok' : 'lic-ko'); }

$('#bvSync').addEventListener('click', () => { $('#dlgBienvenue').close('plustard'); setTimeout(ouvrirSync, 50); });
$('#mSync').addEventListener('click', () => { $('#dlgMenu').close(); ouvrirSync(); });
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
    const d = await syncAppel('/connexion', { email, code: $('#syncCode').value });
    setItemOrigine.call(localStorage, SYNC.cleEtat, JSON.stringify({ email: d.email, jeton: d.jeton, seq: 0, premier: true }));
    setItemOrigine.call(localStorage, SYNC.clePhoto, '{}');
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
$('#syncForcer').addEventListener('click', async () => {
  if (syncEnCours) await syncEnCours;
  if (conflitSync && syncConnecte()) {
    if (!COFFRE.proprio()) return;
    const r = conflitSync, k = r.cle+'|'+r.id;
    syncComparer([r.cle]);
    const file = syncLire(SYNC.cleAttente, {});
    const l = file[k];
    if (l) {
      const champs = {nom:'Nom',prenom:'Prénom',adresse:'Adresse',ville:'Ville',cp:'Code postal',tel:'Téléphone',email:'E-mail',prix:'Budget',prixAchat:'Prix d’achat',prixVente:'Prix de vente',prixVendu:'Prix définitif',statut:'Statut',immat:'Immatriculation',factureNo:'Facture',dateVente:'Date de vente'};
      const differences = [...new Set([...Object.keys(l.data || {}),...Object.keys(r.data || {})])]
        .filter(c=>c!=='id' && JSON.stringify(l.data?.[c])!==JSON.stringify(r.data?.[c]));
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
      const factureDistante = r.data?.factureNo, factureLocale = l.data?.factureNo;
      const choix = await GarageUI.choisir('Version à garder · '+r.cle,[
        ['Cet appareil',description(l),'1'],['Serveur',description(r),'2']
      ]);
      if (!['1','2'].includes(choix)) return;
      if (JSON.stringify(file)!==JSON.stringify(syncLire(SYNC.cleAttente,{})))
        return GarageUI.informer('La fiche a changé pendant la comparaison. Rouvrez le conflit pour voir les dernières modifications.');
      if (factureDistante && !factureLocale && choix === '1') return GarageUI.informer('La version serveur contient une facture. Conservez cette version.');
      if (factureLocale && !factureDistante && choix === '2') return GarageUI.informer('La version locale contient une facture. Conservez cette version.');
      if ((choix==='1' && r.data?.avoir && !l.data?.avoir) || (choix==='2' && l.data?.avoir && !r.data?.avoir))
        return GarageUI.informer('Conservez la version qui contient l’avoir.');
      if (choix === '1') l.base = r.seq;
      else delete file[k];
      setItemOrigine.call(localStorage,SYNC.cleAttente,JSON.stringify(file));
      if (choix === '2') { syncAppliquer([r]); syncRafraichirAppli(); }
    }
    conflitSync = null;
  }
  syncMaintenant();
});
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
syncMajAffichage();
syncPlanifier(800);
