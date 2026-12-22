'use strict';
/* MyGarage Pro – mot de passe et chiffrement des données.

   Chargé en premier. Sur les vrais clients, il demande le mot de passe, déchiffre les données,
   puis seulement charge le reste de l'appli. Le mode test (clients fictifs) n'est pas concerné.

   - Les données sont chiffrées (AES-256-GCM) avec une clé tirée au hasard, propre à l'appareil.
   - Cette clé est elle-même enfermée deux fois : avec le mot de passe (PBKDF2), et avec une clé
     de secours gardée sur le serveur, remise contre un code envoyé à l'e-mail du garage.
   - Les données sont rangées en trois zones, chacune avec sa clé : « c » commune (clients, véhicules,
     société), « a » argent (prix d'achat, frais, dépenses), « p » propriétaire (synchronisation).
     Un employé ne reçoit que la clé « c », et la clé « a » seulement s'il a droit à la Compta.
   - Le coffre est rangé dans IndexedDB. Le mot de passe n'est enregistré nulle part.
   - L'appli continue d'utiliser localStorage : pour les clés protégées, lecture et écriture
     passent par la mémoire, et chaque modification est chiffrée puis rangée aussitôt. */
const COFFRE = (() => {
  const SCRIPTS = ['app.js', 'vehicules.js', 'pdf.js', 'documents.js', 'depenses.js', 'compta.js', 'aujourdhui.js', 'installer.js', 'licence.js', 'sync.js', 'parcours.js', 'dossiers.js'];

  // Le navigateur propose l'installation une seule fois, très tôt : on la garde pour installer.js
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.mgpInstaller = e; window.dispatchEvent(new Event('mgp-installable')); });
  // mgp-sync contient le jeton qui donne accès aux données en ligne : protégé lui aussi
  const CLES = ['mgp-corbeille', 'eas-clients-v1', 'eas-vehicules-v1', 'eas-depenses', 'eas-societe', 'eas-compteurs', 'mgp-sync', 'mgp-sync-attente', 'mgp-sync-photo'];
  const MARQUE = 'mgp-coffre', DELAI = 'mgp-verrou-minutes', ESSAIS = 'mgp-essais', DERNIER = 'mgp-dernier';
  const TOURS = 600000, LONGUEUR_MIN = 8;
  const URL_SERVEUR = (['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:8831' : 'https://mygaragepro-verif.mrdigitalsolutions.workers.dev') + '/coffre';

  const lireLS = Storage.prototype.getItem, ecrireLS = Storage.prototype.setItem, oterLS = Storage.prototype.removeItem;
  const ls = { lire: (k) => lireLS.call(localStorage, k), ecrire: (k, v) => ecrireLS.call(localStorage, k, v), oter: (k) => oterLS.call(localStorage, k) };
  const el = (id) => document.getElementById(id);
  // Même règle que dans app.js
  const q = new URLSearchParams(location.search);
  const modeTest = q.has('abonne') ? false : q.has('test') || ls.lire('eas-mode-test') === '1';

  /* ---------- Chiffrement ---------- */
  const hasard = (n) => crypto.getRandomValues(new Uint8Array(n));
  const hex = (o) => [...o].map((b) => b.toString(16).padStart(2, '0')).join('');
  const deHex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
  const b64 = (o) => { let s = ''; for (let i = 0; i < o.length; i += 32768) s += String.fromCharCode(...o.subarray(i, i + 32768)); return btoa(s); };
  const deB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const importerCle = (o) => crypto.subtle.importKey('raw', o, 'AES-GCM', false, ['encrypt', 'decrypt']);
  async function cleDuMotDePasse(mdp, sel, tours) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(mdp.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations: tours }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  // Le nom de la donnée est lié au contenu : deux morceaux ne peuvent pas être échangés
  async function chiffrer(k, octets, nom) {
    const iv = hasard(12);
    return { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(nom) }, k, octets)) };
  }
  const dechiffrer = async (k, x, nom) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: x.iv, additionalData: new TextEncoder().encode(nom) }, k, x.ct));
  const chiffrerTexte = (k, t, nom) => chiffrer(k, new TextEncoder().encode(t), nom);
  const dechiffrerTexte = async (k, x, nom) => new TextDecoder().decode(await dechiffrer(k, x, nom));

  async function enfermer(brute, mdp) {
    const sel = hasard(16);
    return { sel, tours: TOURS, parMdp: await chiffrer(await cleDuMotDePasse(mdp, sel, TOURS), brute, 'mdp') };
  }
  const ouvrirAvecMdp = async (c, mdp) => dechiffrer(await cleDuMotDePasse(mdp, c.sel, c.tours), c.parMdp, 'mdp');
  const ouvrirAvecSecours = async (c, secours) => dechiffrer(await importerCle(deHex(secours)), c.parSecours, 'secours');

  /* ---------- Rangement (IndexedDB) ---------- */
  let base = null;
  function ouvrirBase() {
    return base ||= new Promise((ok, ko) => {
      const r = indexedDB.open('mgp-coffre', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('d');
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); r.onblocked = () => ko(new Error('base occupée'));
    });
  }
  async function lire(nom) {
    const db = await ouvrirBase();
    return new Promise((ok, ko) => { const r = db.transaction('d').objectStore('d').get(nom); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  }
  // Tout est écrit d'un coup, ou rien (undefined = supprimer)
  async function ranger(valeurs) {
    const db = await ouvrirBase();
    return new Promise((ok, ko) => {
      const t = db.transaction('d', 'readwrite', { durability: 'strict' }), s = t.objectStore('d');
      for (const [k, v] of Object.entries(valeurs)) v === undefined ? s.delete(k) : s.put(v, k);
      t.oncomplete = () => ok(); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error || new Error('abandon'));
    });
  }

  /* ---------- Zones ---------- */
  const V = 'eas-vehicules-v1', V_ARGENT = 'eas-vehicules-argent', CHAMPS_ARGENT = ['prixAchat', 'frais', 'police'];
  const ZONE = { 'mgp-corbeille': 'p', 'eas-clients-v1': 'c', [V]: 'c', 'eas-societe': 'c', 'eas-compteurs': 'c', 'eas-depenses': 'a', 'mgp-sync': 'p', 'mgp-sync-attente': 'p', 'mgp-sync-photo': 'p' };
  // Fiches véhicules : les montants réservés sont rangés à part, par identifiant de véhicule
  const CLIENTS = 'eas-clients-v1';
  const VENTES = {
    [CLIENTS]: ['prix'],
    [V]: ['prixVente','prixVendu','acompte','dateAcompte','paiementAcompte','repriseMontant','repriseDesc','archiveFacture','avoir','facturesPassees','echeanceFacture','conditionsFacture']
  };
  function separer(texte, champs = CHAMPS_ARGENT) {
    try {
      const l = JSON.parse(texte), par = Object.create(null);
      if (!Array.isArray(l) || new Set(l.map((v) => v.id)).size !== l.length || !l.every((v) => typeof v.id === 'string')) throw new Error('format');
      const commun = l.map((v) => {
        const c = { ...v };
        for (const k of champs) if (k in c) { (par[v.id] ||= {})[k] = c[k]; delete c[k]; }
        return c;
      });
      return { commun: JSON.stringify(commun), argent: { par } };
    } catch { return { commun: '[]', argent: { brut: texte } }; } // jamais vu : gardé tel quel, côté réservé
  }
  function reunir(commun, argent) {
    if (argent.brut !== undefined) return argent.brut;
    return JSON.stringify(JSON.parse(commun).map((v) => (Object.hasOwn(argent.par, v.id) ? { ...v, ...argent.par[v.id] } : v)));
  }
  // Une donnée de l'appli → ce qu'il faut ranger, selon les clés dont on dispose
  async function chiffrerDonnee(n, texte, k) {
    if (!k[ZONE[n]]) return {};
    const lot = {};
    async function ecrire(nom, cle, contenu) {
      lot['d:' + nom] = contenu === null ? undefined : await chiffrerTexte(cle, contenu, nom);
    }
    // Ne jamais réécrire une zone dont la personne n'a pas la clé.
    if (VENTES[n]) {
      const zones = [[n + '-ventes', k.v, VENTES[n]]];
      if (n === V) zones.push([V_ARGENT, k.a, CHAMPS_ARGENT]);
      for (const [nom, cle, champs] of zones) {
        const part = texte === null ? null : separer(texte, champs);
        if (part?.argent.brut !== undefined) throw Error('Format de fiche invalide');
        if (cle) await ecrire(nom,cle,part ? JSON.stringify(part.argent) : null);
        texte = part?.commun ?? null;
      }
    }
    await ecrire(n,k[ZONE[n]],texte);
    return lot;
  }
  async function lireDonnee(n,k) {
    const x = k[ZONE[n]] && await lire('d:' + n);
    if (!x) return null;
    let texte = await dechiffrerTexte(k[ZONE[n]],x,n);
    async function ajouter(nom,cle) {
      const bloc = cle && await lire('d:' + nom);
      if (bloc) texte = reunir(texte,JSON.parse(await dechiffrerTexte(cle,bloc,nom)));
    }
    if (n === V) await ajouter(V_ARGENT,k.a);
    if (VENTES[n]) await ajouter(n + '-ventes',k.v);
    return texte;
  }

  // Ancien coffre : séparer les ventes et actualiser les accès dans la même transaction.
  async function migrerVentes() {
    const secret = hasard(32), p = cles.p;
    const suivant = {...coffre,zones:{...coffre.zones,v:await chiffrer(p,secret,'zone-v')},employes:[]};
    for (const ancien of coffre.employes) {
      const cle = await importerCle(await dechiffrer(p,ancien.parProprio,'emp-'+ancien.id));
      const bloc = JSON.parse(await dechiffrerTexte(cle,ancien.bloc,'bloc-'+ancien.id));
      if (bloc.droits.includes('compta')) {
        bloc.droits.push('ventes');
        bloc.v = hex(secret);
      }
      suivant.employes.push({...ancien,
        bloc:await chiffrerTexte(cle,JSON.stringify(bloc),'bloc-'+ancien.id),
        parDroits:await chiffrerTexte(p,JSON.stringify(bloc.droits),'droits-'+ancien.id)});
    }
    const nouvelles = {...cles,v:await importerCle(secret)};
    const lot = {coffre:suivant};
    for (const nom of [CLIENTS,V]) {
      const contenu = await lireDonnee(nom,cles);
      if (contenu !== null) Object.assign(lot,await chiffrerDonnee(nom,contenu,nouvelles));
    }
    await ranger(lot);
    cles = nouvelles;
    coffre = suivant;
  }

  /* ---------- Données en mémoire, une fois ouvert ---------- */
  let coffre = null;     // { id, email, sel, tours, parMdp, parSecours, aDeposer, migre, zones, employes }
  let cles = null;       // { c, a, p } : celles de la personne connectée (non exportables)
  let moi = null;        // { id: 'proprio' } ou { id, nom, droits }
  const proprio = () => !moi || moi.id === 'proprio'; // le mode test a tous les droits
  const droit = (x) => proprio() || moi.droits.includes(x);
  const memoire = new Map();
  const aRanger = new Set();
  let rangement = null, enErreur = false;

  let cleJournal, journal = [];
  const nomJournal = id => 'journal:' + id;
  const cleEmploye = async e => importerCle(await dechiffrer(cles.p,e.parProprio,'emp-'+e.id));
  const classer = lignes => lignes.sort((a,b)=>b.date.localeCompare(a.date)).slice(0,500);
  async function lireJournal(id,cle) {
    const nom = nomJournal(id), bloc = await lire(nom);
    return bloc ? JSON.parse(await dechiffrerTexte(cle,bloc,nom)) : [];
  }
  async function historique() {
    if (!proprio()) return [];
    if (modeTest) return JSON.parse(ls.lire('mgp-journal-test') || '[]');
    const lignes = [...journal];
    for (const e of coffre.employes) lignes.push(...await lireJournal(e.id,await cleEmploye(e)));
    return classer(lignes);
  }
  async function sauverProfil(n,ancien,action,nom) {
    const lot = {coffre:n};
    let lignes = [...journal];
    if (ancien) {
      lignes.push(...await lireJournal(ancien.id,await cleEmploye(ancien)));
      lot[nomJournal(ancien.id)] = undefined;
    }
    lignes.unshift({date:new Date().toISOString(),auteur:'Propriétaire',type:'Accès',nom,action});
    const cible = nomJournal('proprio');
    const nouvelEtat = classer(lignes);
    lot[cible] = await chiffrerTexte(cles.p,JSON.stringify(nouvelEtat),cible);
    await ranger(lot);
    coffre = n;
    journal = nouvelEtat;
  }
  function tracer(k,avant,apres) {
    if (!HistoriqueGarage.familles[k]) return;
    const auteur = typeof syncApplique !== 'undefined' && syncApplique ? 'Synchronisation' :
      typeof restaurationEnCours !== 'undefined' && restaurationEnCours ? 'Restauration · Propriétaire' :
      moi?.nom || 'Propriétaire';
    const ajout = HistoriqueGarage.comparer(k,avant,apres,auteur);
    if (!ajout.length) return;
    if (modeTest) {
      const l = JSON.parse(ls.lire('mgp-journal-test') || '[]');
      ls.ecrire('mgp-journal-test',JSON.stringify(ajout.concat(l).slice(0,500)));
    } else journal = ajout.concat(journal).slice(0,500);
  }
  function rangerBientot(k) {
    aRanger.add(k);
    rangement ||= (async () => {
      try {
        while (aRanger.size) {
          const lot = [...aRanger]; aRanger.clear();
          try {
            const v = {};
            for (const n of lot) Object.assign(v, await chiffrerDonnee(n, memoire.get(n) ?? null, cles));
            const cible = nomJournal(moi.id);
            if (lot.some(k=>HistoriqueGarage.familles[k]))
              v[cible] = await chiffrerTexte(cleJournal,JSON.stringify(journal),cible);
            await ranger(v);
            enErreur = false;
          } catch (e) {
            console.error(e);
            lot.forEach((n) => aRanger.add(n));
            if (!enErreur) { enErreur = true; GarageUI.informer('Enregistrement impossible sur cet appareil (disque plein ?).\nNe fermez pas l’appli : faites une sauvegarde depuis Paramètres.'); }
            await new Promise((r) => setTimeout(r, 3000));
          }
        }
      } finally { rangement = null; }
    })();
  }
  const toutRange = async () => { while (rangement && !enErreur) await rangement; return !aRanger.size; };

  function brancherStockage() {
    const protegee = (s, k) => s === localStorage && CLES.includes(String(k));
    Storage.prototype.getItem = function (k) { return protegee(this, k) ? (memoire.get(String(k)) ?? null) : lireLS.call(this, k); };
    Storage.prototype.setItem = function (k, v) { if (!protegee(this, k)) return ecrireLS.call(this, k, v); tracer(String(k),memoire.get(String(k)),String(v)); memoire.set(String(k), String(v)); rangerBientot(String(k)); };
    Storage.prototype.removeItem = function (k) { if (!protegee(this, k)) return oterLS.call(this, k); memoire.delete(String(k)); rangerBientot(String(k)); };
    window.addEventListener('beforeunload', (e) => { if (aRanger.size || rangement) e.preventDefault(); });
  }

  async function clesDuProprio(brute, c) {
    const p = await importerCle(brute), r = { p };
    for (const z of ['c', 'a', 'v']) if (c.zones[z]) r[z] = await importerCle(await dechiffrer(p, c.zones[z], 'zone-' + z));
    return r;
  }
  async function ouvrirDonnees(id, brute) {
    if (id === 'proprio') { cles = await clesDuProprio(brute, coffre); moi = { id }; if (!coffre.zones.v) await migrerVentes(); }
    else {
      const e = coffre.employes.find((x) => x.id === id);
      const b = JSON.parse(await dechiffrerTexte(await importerCle(brute), e.bloc, 'bloc-' + id));
      cles = { c: await importerCle(deHex(b.c)), ...(b.v ? {v:await importerCle(deHex(b.v))} : {}), ...(b.a ? { a: await importerCle(deHex(b.a)) } : {}) };
      moi = { id, nom: e.nom, droits: b.droits };
    }
    for (const k of CLES) { const t = await lireDonnee(k, cles); if (t !== null) memoire.set(k, t); }
    // Données en clair encore présentes (coupure pendant la mise en place, ancienne version restée ouverte)
    if (proprio()) for (const k of CLES) {
      const clair = ls.lire(k);
      if (clair === null) continue;
      if (clair !== memoire.get(k)) { const n = `reste:${k}:${Date.now()}`; await ranger({ [n]: await chiffrerTexte(cles.p, clair, n) }); } // rien n'est jamais perdu
      ls.oter(k);
    }
    cleJournal = await importerCle(brute);
    journal = await lireJournal(id,cleJournal);
    brancherStockage();
    // Montants notés par un employé (reprise d'un véhicule) : remis dans la zone réservée
    if (cles.a && memoire.has(V)) {
      const x = await lire('d:' + V);
      if (x && (await dechiffrerTexte(cles.c, x, V)).includes('"prixAchat"')) rangerBientot(V);
    }
    document.body.classList.toggle('employe', !proprio());
    document.body.classList.toggle('sans-ventes', !droit('ventes'));
    document.body.classList.toggle('sans-argent', !droit('compta'));
  }

  /* ---------- Création ---------- */
  const trie = (x) => (Array.isArray(x) ? x.map(trie) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, trie(x[k])])) : x);
  const pareil = (a, b) => a === b || JSON.stringify(trie(JSON.parse(a))) === JSON.stringify(trie(JSON.parse(b)));
  async function creer(email, mdp) {
    const brute = hasard(32), secours = hasard(32);
    const p = await importerCle(brute);
    const c = { v: 2, id: hex(hasard(16)), email, ...(await enfermer(brute, mdp)), parSecours: await chiffrer(await importerCle(secours), brute, 'secours'),
      zones: { v: await chiffrer(p, hasard(32), 'zone-v'), c: await chiffrer(p, hasard(32), 'zone-c'), a: await chiffrer(p, hasard(32), 'zone-a') }, employes: [],
      aDeposer: await chiffrer(p, secours, 'aDeposer'), migre: false, cree: new Date().toISOString() };
    const k = await clesDuProprio(brute, c), lot = { coffre: c }, clairs = {};
    for (const n of CLES) { const t = ls.lire(n); Object.assign(lot, await chiffrerDonnee(n, t, k)); if (t !== null) clairs[n] = t; }
    await ranger(lot);
    // Relecture complète avant d'effacer quoi que ce soit en clair
    const relu = await lire('coffre'), k2 = await clesDuProprio(await ouvrirAvecMdp(relu, mdp), relu);
    for (const [n, t] of Object.entries(clairs)) if (!pareil(await lireDonnee(n, k2), t)) throw new Error('relecture ' + n);
    c.migre = true;
    await ranger({ coffre: c });
    ls.ecrire(MARQUE, '1');
    for (const n of Object.keys(clairs)) if (ls.lire(n) === clairs[n]) ls.oter(n);
    coffre = c;
    return { id: 'proprio', brute, avaitDonnees: ['eas-clients-v1', V].some((n) => clairs[n] && clairs[n] !== '[]') };
  }

  /* ---------- Employés ----------
     Chaque employé a sa propre clé, enfermée avec son mot de passe ; elle ouvre un « bloc » qui contient
     ses droits et les clés des zones permises. Le propriétaire peut refaire ce bloc sans son mot de passe. */
  async function enregistrerEmploye(id, nom, droits, mdp) {
    const ancien = id && coffre.employes.find((e) => e.id === id);
    const e = ancien ? { ...ancien, nom } : { id: hex(hasard(8)), nom };
    let k;
    if (mdp) { k = hasard(32); Object.assign(e, await enfermer(k, mdp)); e.parProprio = await chiffrer(cles.p, k, 'emp-' + e.id); ls.oter(ESSAIS + '-' + e.id); }
    else k = await dechiffrer(cles.p, e.parProprio, 'emp-' + e.id);
    const b = { droits, c: hex(await dechiffrer(cles.p, coffre.zones.c, 'zone-c')) };
    if (droits.includes('ventes')) b.v = hex(await dechiffrer(cles.p, coffre.zones.v, 'zone-v'));
    if (droits.includes('compta')) b.a = hex(await dechiffrer(cles.p, coffre.zones.a, 'zone-a'));
    e.bloc = await chiffrerTexte(await importerCle(k), JSON.stringify(b), 'bloc-' + e.id);
    e.parDroits = await chiffrerTexte(cles.p, JSON.stringify(droits), 'droits-' + e.id); // pour réafficher les cases au propriétaire
    const n = { ...coffre, employes: ancien ? coffre.employes.map((x) => (x.id === id ? e : x)) : [...coffre.employes, e] };
    await sauverProfil(n,mdp && ancien,ancien ? 'Modification' : 'Création',nom);
  }
  async function retirerEmploye(id) {
    const n = { ...coffre, employes: coffre.employes.filter((e) => e.id !== id) };
    const ancien = coffre.employes.find(x=>x.id===id);
    await sauverProfil(n,ancien,'Suppression',ancien.nom);
  }
  const droitsDe = async (e) => (modeTest ? e.droits : JSON.parse(await dechiffrerTexte(cles.p, e.parDroits, 'droits-' + e.id)));

  /* ---------- Serveur : clé de secours ---------- */
  async function serveur(chemin, corps) {
    const r = await fetch(URL_SERVEUR + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) throw Object.assign(new Error(d.erreur || 'http' + r.status), { code: d.erreur || '', d });
    return d;
  }
  // Déposée dès que possible ; en attendant, elle reste ici chiffrée avec les données
  let depotEnCours = false;
  async function deposerSecours() {
    if (!coffre?.aDeposer || !cles?.p || depotEnCours) return;
    depotEnCours = true;
    try {
      // Mot de passe créé avant l'activation : l'adresse à retenir est celle de l'abonnement
      let l = null;
      try { l = JSON.parse(ls.lire('mgp-licence')); } catch { /* pas d'abonnement */ }
      if (l?.ok && l.email && l.email !== coffre.email) { const n = { ...coffre, email: l.email }; await ranger({ coffre: n }); coffre = n; }
      await serveur('/depot', { email: coffre.email, id: coffre.id, cle: hex(await dechiffrer(cles.p, coffre.aDeposer, 'aDeposer')) });
      const c = { ...coffre }; delete c.aDeposer;
      await ranger({ coffre: c }); coffre = c;
    } catch { /* hors connexion ou adresse sans abonnement : nouvel essai plus tard */ }
    finally { depotEnCours = false; majMenu(); }
  }
  const MESSAGES = {
    inconnu: 'La récupération par e-mail n’a pas pu être activée sur cet appareil. Écrivez à contact@mrdigitalsolutions.fr.',
    attendre: 'Un code vient d’être envoyé : patientez une minute avant d’en demander un autre.',
    tropdecodes: 'Trop de codes demandés aujourd’hui. Réessayez demain.',
    envoi: 'L’e-mail n’a pas pu partir. Réessayez dans un instant.',
    code: 'Code incorrect. Vérifiez les 6 chiffres reçus par e-mail.',
    expire: 'Code expiré ou trop d’essais : demandez un nouveau code.',
    reseau: 'Serveur injoignable : vérifiez la connexion Internet et réessayez.',
  };
  const texteErreur = (e) => MESSAGES[e.code] || MESSAGES.reseau;

  /* ---------- Essais ratés : de plus en plus d'attente, comptés par personne ---------- */
  const lireEssais = (id) => { try { return JSON.parse(ls.lire(ESSAIS + '-' + id)) || { n: 0, jusque: 0 }; } catch { return { n: 0, jusque: 0 }; } };
  const attenteRestante = (id) => Math.max(0, Math.ceil((lireEssais(id).jusque - Date.now()) / 1000));
  function essaiRate(id) {
    const n = lireEssais(id).n + 1;
    ls.ecrire(ESSAIS + '-' + id, JSON.stringify({ n, jusque: n >= 5 ? Date.now() + Math.min(900, 30 * 2 ** (n - 5)) * 1000 : 0 }));
  }

  /* ---------- Écran ---------- */
  const VUES = ['cofCreer', 'cofOuvrir', 'cofOubli', 'cofChanger', 'cofFichier', 'cofInfo', 'cofEmployes', 'cofEmploye'];
  const dlg = el('dlgCoffre'), racine = document.documentElement;
  const estVerrouille = () => racine.classList.contains('verrouille');
  let fermable = false;
  let fichier = null;       // sauvegarde protégée en cours d'ouverture
  let suite = null;         // à appeler quand l'écran en cours a réussi

  function viderChamps() {
    dlg.querySelectorAll('[data-mdp], #cofOubliCode').forEach((i) => { i.value = ''; });
    dlg.querySelectorAll('[data-mdp]').forEach((i) => { i.type = 'password'; });
    dlg.querySelectorAll('.cof-voir:not(.cof-droit) input').forEach((i) => { i.checked = false; });
  }
  function montrer(vue, opts = {}) {
    fermable = !!opts.fermable;
    viderChamps();
    for (const v of VUES) el(v).hidden = v !== vue;
    el(vue).querySelectorAll('.cof-msg').forEach((m) => { m.textContent = ''; });
    dlg.classList.toggle('plein', !fermable);
    racine.classList.toggle('verrouille', !fermable);
    if (dlg.open) dlg.close();
    dlg.showModal();
    el(vue).querySelector(opts.focus || 'input')?.focus();
  }
  function cacher() { racine.classList.remove('verrouille'); if (dlg.open) dlg.close(); viderChamps(); }
  function annulerFichier() { if (fichier) { const f = fichier; fichier = null; f.rendre(null); } }
  const dire = (vue, texte, ok) => { const m = el(vue).querySelector('.cof-msg'); m.textContent = texte; m.className = 'note cof-msg ' + (ok ? 'lic-ok' : 'lic-ko'); };
  function nouveauValide(vue, a, b) {
    if (a.length < LONGUEUR_MIN) { dire(vue, `Choisissez au moins ${LONGUEUR_MIN} caractères.`); return false; }
    if (a !== b) { dire(vue, 'Les deux mots de passe ne sont pas identiques.'); return false; }
    return true;
  }
  // Bouton bloqué pendant le travail
  function surEnvoi(vue, action) {
    el(vue).addEventListener('submit', async (e) => {
      e.preventDefault(); e.stopPropagation();
      const b = el(vue).querySelector('button.primaire');
      if (b.disabled) return;
      b.disabled = true;
      try { await action(); } catch (err) { console.error(err); dire(vue, 'Un problème est survenu. Réessayez.'); } finally { b.disabled = false; }
    });
  }

  surEnvoi('cofCreer', async () => {
    const email = el('cofCreerEmail').value.trim().toLowerCase(), mdp = el('cofCreerMdp').value;
    if (!nouveauValide('cofCreer', mdp, el('cofCreerMdp2').value)) return;
    dire('cofCreer', 'Protection de vos données en cours…', true);
    await suite(await creer(email, mdp));
  });

  const quiEntre = () => (coffre.employes.length ? el('cofQui').value : 'proprio');
  surEnvoi('cofOuvrir', async () => {
    const id = quiEntre(), att = attenteRestante(id);
    if (att) return dire('cofOuvrir', `Trop d’essais. Réessayez dans ${att > 60 ? Math.ceil(att / 60) + ' minutes' : att + ' secondes'}.`);
    if (id !== 'proprio' && !coffre.zones.v) return dire('cofOuvrir', 'Le propriétaire doit ouvrir le coffre une fois pour mettre à jour les droits.');
    const seul = !coffre.employes.length;
    let brute = null;
    try { brute = await ouvrirAvecMdp(id === 'proprio' ? coffre : coffre.employes.find((e) => e.id === id), el('cofMdp').value); } catch { /* mauvais mot de passe */ }
    if (!brute || (seul && el('cofEmail').value.trim().toLowerCase() !== coffre.email)) {
      essaiRate(id); el('cofMdp').value = ''; el('cofMdp').focus();
      return dire('cofOuvrir', seul ? 'E-mail ou mot de passe incorrect.' : 'Mot de passe incorrect.');
    }
    ls.oter(ESSAIS + '-' + id);
    ls.ecrire(DERNIER, id);
    await suite({ id, brute });
  });
  el('cofOublie').addEventListener('click', () => {
    if (quiEntre() !== 'proprio') return dire('cofOuvrir', 'Demandez au propriétaire du garage : il peut vous donner un nouveau mot de passe.');
    ouvrirOubli({ c: coffre, retour: montrerOuverture, fini: (r) => suite({ id: 'proprio', ...r }) });
  });
  el('cofAutre').addEventListener('click', async () => { if (await GarageUI.confirmer('Changer de personne ? Ce qui était en cours de saisie sera perdu.')) location.reload(); });

  /* Mot de passe oublié : code par e-mail, clé de secours, nouveau mot de passe */
  let oubli = null; // { c, retour, fini, fichier }
  function ouvrirOubli(o) {
    oubli = o;
    el('cofOubliAdresse').textContent = o.c.email;
    el('cofOubliEtape2').hidden = true; el('cofOubliNouveau').hidden = !!o.fichier;
    montrer('cofOubli', { fermable, focus: '#cofOubliEnvoyer' });
  }
  el('cofOubliRetour').addEventListener('click', () => oubli.retour());
  el('cofOubliEnvoyer').addEventListener('click', async () => {
    const b = el('cofOubliEnvoyer');
    b.disabled = true;
    try {
      await serveur('/code', { email: oubli.c.email, id: oubli.c.id });
      el('cofOubliEtape2').hidden = false;
      dire('cofOubli', `Code envoyé à ${oubli.c.email}. Regardez vos e-mails (et les spams).`, true);
      el('cofOubliCode').focus();
    } catch (err) { if (err.code === 'attendre') el('cofOubliEtape2').hidden = false; dire('cofOubli', texteErreur(err)); }
    finally { b.disabled = false; }
  });
  surEnvoi('cofOubli', async () => {
    if (el('cofOubliEtape2').hidden) return;
    const { c, fini, fichier: pourFichier } = oubli, mdp = el('cofOubliMdp').value;
    if (!pourFichier && !nouveauValide('cofOubli', mdp, el('cofOubliMdp2').value)) return;
    let d;
    try { d = await serveur('/ouvrir', { email: c.email, id: c.id, code: el('cofOubliCode').value.replace(/\D/g, '') }); }
    catch (err) { return dire('cofOubli', texteErreur(err)); }
    const brute = await ouvrirAvecSecours(c, d.cle);
    if (!pourFichier) { const n = { ...coffre, ...(await enfermer(brute, mdp)) }; await ranger({ coffre: n }); coffre = n; ls.oter(ESSAIS + '-proprio'); }
    await fini({ brute, change: !pourFichier });
  });

  /* Changer le mot de passe et le délai, depuis les Paramètres */
  surEnvoi('cofChanger', async () => {
    const mdp = el('cofNouveau').value;
    if (!nouveauValide('cofChanger', mdp, el('cofNouveau2').value)) return;
    let brute;
    const compte = proprio() ? coffre : coffre.employes.find((e) => e.id === moi.id);
    try { brute = await ouvrirAvecMdp(compte, el('cofActuel').value); } catch { return dire('cofChanger', 'Le mot de passe actuel n’est pas le bon.'); }
    const neuf = { ...compte, ...(await enfermer(brute, mdp)) };
    const n = proprio() ? neuf : { ...coffre, employes: coffre.employes.map((e) => (e.id === moi.id ? neuf : e)) };
    await ranger({ coffre: n }); coffre = n;
    cacher(); grandMessage('Mot de passe changé', 'Utilisez le nouveau à la prochaine ouverture.');
  });
  el('cofDelai').addEventListener('change', (e) => { ls.ecrire(DELAI, e.target.value); majMenu(); dire('cofChanger', 'Délai enregistré.', true); });
  dlg.querySelectorAll('[data-cof-fermer]').forEach((b) => b.addEventListener('click', () => { annulerFichier(); cacher(); }));
  // Verrouillé : ni Échap ni autre raccourci ne ferme l'écran
  dlg.addEventListener('cancel', (e) => { if (!fermable) e.preventDefault(); else { annulerFichier(); viderChamps(); } });
  dlg.addEventListener('close', () => { if (estVerrouille() && !dlg.open) dlg.showModal(); });
  dlg.querySelectorAll('.cof-voir:not(.cof-droit) input').forEach((c) => c.addEventListener('change', () => c.closest('form').querySelectorAll('[data-mdp]').forEach((i) => { i.type = c.checked ? 'text' : 'password'; })));

  function montrerOuverture() {
    const plusieurs = coffre.employes.length > 0;
    montrer('cofOuvrir', { focus: '#cofMdp' });
    el('cofEmail').value = coffre.email;
    el('cofEmail').closest('label').hidden = plusieurs;
    el('cofQui').closest('label').hidden = !plusieurs;
    el('cofQui').replaceChildren(new Option('Propriétaire', 'proprio'), ...coffre.employes.map((e) => new Option(e.nom, e.id)));
    // Verrouillé en pleine saisie : seule la même personne peut reprendre
    const id = moi ? moi.id : ls.lire(DERNIER);
    el('cofQui').value = coffre.employes.some((e) => e.id === id) ? id : 'proprio';
    el('cofQui').disabled = !!moi;
    el('cofAutre').hidden = !moi || !plusieurs;
  }

  /* ---------- Verrouillage ---------- */
  const minutes = () => { const n = Number(ls.lire(DELAI)); return [5, 10, 30, 60].includes(n) ? n : 10; };
  let derniereActivite = Date.now(), verrouEnCours = false;
  const tropLong = () => Date.now() - derniereActivite > minutes() * 60000;
  const saisieEnCours = () => [...document.querySelectorAll('dialog[open]')].some((d) => d !== dlg && d.querySelector('input, select, textarea'));

  async function verrouiller() {
    if (!cles || verrouEnCours) return;
    verrouEnCours = true;
    document.querySelectorAll('.mgp-dialogue[open]').forEach(d=>d.close());
    if (dlg.open) { annulerFichier(); cacher(); }
    // Une fiche est en cours de saisie : on cache l'écran sans la perdre
    if (saisieEnCours()) {
      suite = async () => { derniereActivite = Date.now(); verrouEnCours = false; cacher(); };
      return montrerOuverture();
    }
    // Sinon l'appli est rechargée : plus aucune donnée en mémoire
    racine.classList.add('verrouille');
    if (await toutRange()) return location.reload();
    racine.classList.remove('verrouille'); verrouEnCours = false;
  }
  function surveiller() {
    for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input']) document.addEventListener(t, () => { if (!tropLong()) derniereActivite = Date.now(); }, { capture: true, passive: true });
    const controler = () => { if (tropLong()) verrouiller(); };
    setInterval(controler, 5000);
    document.addEventListener('visibilitychange', controler); // retour de veille
    window.addEventListener('focus', controler);
  }

  /* ---------- Sauvegardes protégées ---------- */
  const emballer = (x) => ({ iv: b64(x.iv), ct: b64(x.ct) });
  const deballer = (x) => ({ iv: deB64(x.iv), ct: deB64(x.ct) });
  async function protegerSauvegarde(texte) {
    if (!cles) return texte; // mode test : clients fictifs
    const c = coffre;
    return JSON.stringify({ application: 'mygarage-pro', version: 4, protegee: true, date: new Date().toISOString(),
      coffre: { id: c.id, email: c.email, sel: b64(c.sel), tours: c.tours, parMdp: emballer(c.parMdp), parSecours: emballer(c.parSecours) },
      donnees: emballer(await chiffrerTexte(cles.p, texte, 'sauvegarde')) });
  }
  // Rend le contenu lisible d'un fichier de sauvegarde, ou null si la personne annule
  async function ouvrirSauvegarde(d) {
    if (!d.protegee) return d;
    if (modeTest) { GarageUI.informer('Cette sauvegarde contient de vrais clients : quittez le mode test pour la restaurer.'); return null; }
    const donnees = deballer(d.donnees);
    const avec = async (k) => JSON.parse(await dechiffrerTexte(k, donnees, 'sauvegarde'));
    if (cles?.p && coffre.id === d.coffre.id) return avec(cles.p);
    const c = { id: d.coffre.id, email: d.coffre.email, sel: deB64(d.coffre.sel), tours: d.coffre.tours, parMdp: deballer(d.coffre.parMdp), parSecours: deballer(d.coffre.parSecours) };
    return new Promise((ok) => {
      fichier = { c, rendre: ok, reussi: async (brute) => { const r = await avec(await importerCle(brute)); fichier = null; cacher(); ok(r); } };
      montrer('cofFichier', { fermable: true });
    });
  }
  surEnvoi('cofFichier', async () => {
    let brute;
    try { brute = await ouvrirAvecMdp(fichier.c, el('cofFichierMdp').value); } catch { return dire('cofFichier', 'Ce n’est pas le mot de passe de cette sauvegarde.'); }
    await fichier.reussi(brute);
  });
  el('cofFichierOublie').addEventListener('click', () => {
    const f = fichier;
    ouvrirOubli({ c: f.c, fichier: true, retour: () => montrer('cofFichier', { fermable: true }), fini: ({ brute }) => f.reussi(brute) });
  });

  /* ---------- Menu ---------- */
  function majMenu() {
    el('btnVerrou').hidden = el('mCoffre').hidden = !cles;
    const l = listeEmployes();
    el('mEmployes').hidden = !cles?.p && !modeTest;
    el('mEmployesTexte').textContent = modeTest ? 'Exemple : voyez l’appli comme la voit un employé.' : l.length ? l.map((e) => e.nom).join(', ') : 'Donnez un accès à un employé, sans lui montrer la compta.';
    const m = minutes();
    el('mCoffreTexte').textContent = `Verrouillage après ${m === 60 ? '1 heure' : m + ' minutes'} sans activité.` + (coffre?.aDeposer ? ' Attention : récupération par e-mail pas encore activée (connexion Internet et abonnement actif nécessaires).' : '');
  }
  el('btnVerrou').addEventListener('click', verrouiller);
  el('mCoffre').addEventListener('click', () => {
    el('dlgMenu').close();
    el('cofDelai').value = String(minutes());
    deposerSecours();
    montrer('cofChanger', { fermable: true, focus: proprio() ? '#cofDelai' : '#cofActuel' });
  });

  /* Mode test : employés d'exemple, sans mot de passe. « Voir comme Karim » recharge l'appli avec ses droits ;
     le choix ne dure que le temps de la fenêtre (sessionStorage). */
  const TEST_EMPLOYES = 'mgp-test-employes', TEST_VUE = 'mgp-test-vue';
  function employesTest() {
    try { const l = JSON.parse(ls.lire(TEST_EMPLOYES)); if (Array.isArray(l)) return l.map(e => e.droits.includes('compta') && !e.droits.includes('ventes') ? {...e,droits:[...e.droits,'ventes']} : e); } catch { /* exemples de départ */ }
    return [{id:'sam',nom:'Sam',droits:['vehicules']}, { id: 'karim', nom: 'Karim', droits: ['clients', 'vehicules', 'documents','ventes'] }, { id: 'nadia', nom: 'Nadia', droits: ['vehicules', 'documents', 'compta','ventes'] }];
  }
  const ecrireEmployesTest = (l) => ls.ecrire(TEST_EMPLOYES, JSON.stringify(l));
  function voirComme(id) {
    if (id) sessionStorage.setItem(TEST_VUE, id); else sessionStorage.removeItem(TEST_VUE);
    location.reload();
  }
  function preparerTest() {
    const e = employesTest().find((x) => x.id === sessionStorage.getItem(TEST_VUE));
    if (!e) return;
    moi = { id: e.id, nom: e.nom, droits: e.droits };
    document.body.classList.add('employe', 'vue-employe');
    el('bandeauTestTexte').textContent = `MODE TEST : vous voyez l’appli comme ${e.nom}.`;
    el('retourProprio').hidden = false; el('quitterTest').hidden = true;
    el('retourProprio').addEventListener('click', () => voirComme(null));
    document.body.classList.toggle('sans-ventes', !droit('ventes'));
    if (droit('compta')) return;
    document.body.classList.add('sans-argent');
    const VT = 'eas-vehicules-test', CT = 'eas-clients-test', DT = 'eas-depenses-test';
    const masques = {
      [VT]: [...CHAMPS_ARGENT,...(droit('ventes') ? [] : VENTES[V])],
      [CT]: droit('ventes') ? [] : VENTES[CLIENTS]
    };
    Storage.prototype.getItem = function (k) {
      const t = lireLS.call(this,k);
      if (this !== localStorage || t === null) return t;
      if (k === DT) return '[]';
      return Object.hasOwn(masques,k) ? separer(t,masques[k]).commun : t;
    };
    Storage.prototype.setItem = function (k,v) {
      if (this === localStorage && k === DT) return;
      if (this === localStorage && Object.hasOwn(masques,k)) {
        const reserve = separer(lireLS.call(this,k) ?? '[]',masques[k]).argent;
        v = reunir(separer(v,masques[k]).commun,reserve);
      }
      ecrireLS.call(this,k,v);
    };
  }

  const listeEmployes = () => (modeTest ? employesTest() : coffre?.employes || []);
  const DROITS = { clients: 'Clients', vehicules: 'Véhicules', documents: 'Documents', ventes: 'Prix de vente', compta: 'Compta' };
  let employeOuvert = null;
  async function montrerEmployes(message) {
    if (!modeTest && !cles?.p) return;
    const cartes = await Promise.all(listeEmployes().map(async (e) => {
      const b = document.createElement('button'), n = document.createElement('b'), d = document.createElement('small');
      b.type = 'button'; b.className = 'cof-employe';
      n.textContent = e.nom; d.textContent = (await droitsDe(e)).map((x) => DROITS[x]).join(', ');
      b.append(n, d); b.addEventListener('click', () => ouvrirEmploye(e));
      if (!modeTest) return b;
      const groupe = document.createElement('div'), voir = document.createElement('button');
      voir.type = 'button'; voir.className = 'btn cof-voir-comme'; voir.textContent = `Voir comme ${e.nom}`;
      voir.addEventListener('click', () => voirComme(e.id));
      groupe.append(b, voir);
      return groupe;
    }));
    montrer('cofEmployes', { fermable: true, focus: '#cofAjouterEmploye' });
    el('cofListeEmployes').replaceChildren(...cartes);
    el('cofEmployesAide').textContent = modeTest ? 'Exemples du mode test. Cliquez sur « Voir comme Karim » pour voir ce que voit un employé. Avec vos vrais clients, chacun a son propre mot de passe.'
      : 'Chacun entre avec son prénom et son propre mot de passe, et ne voit que ce que vous avez choisi.';
    if (message) dire('cofEmployes', message, true);
  }
  async function ouvrirEmploye(e) {
    employeOuvert = e ? e.id : null;
    const d = e ? await droitsDe(e) : ['clients', 'vehicules', 'documents'];
    montrer('cofEmploye', { fermable: true, focus: '#cofEmpNom' });
    el('cofEmpTitre').textContent = e ? e.nom : 'Nouvel employé';
    el('cofEmpNom').value = e ? e.nom : '';
    el('cofEmploye').querySelectorAll('[name=droit]').forEach((c) => { c.checked = d.includes(c.value); });
    el('cofEmpMdpTexte').textContent = e ? 'Nouveau mot de passe (laissez vide pour garder le sien)' : 'Son mot de passe (8 caractères minimum)';
    el('cofEmpRetirer').hidden = !e;
    el('cofEmpBlocMdp').hidden = modeTest; // pas de mot de passe en mode test
  }
  const casePrix = el('cofEmploye').querySelector('[value="ventes"]');
  const caseCompta = el('cofEmploye').querySelector('[value="compta"]');
  caseCompta.addEventListener('change', () => { if (caseCompta.checked) casePrix.checked = true; });
  casePrix.addEventListener('change', () => { if (!casePrix.checked) caseCompta.checked = false; });
  surEnvoi('cofEmploye', async () => {
    const nom = el('cofEmpNom').value.trim(), mdp = el('cofEmpMdp').value;
    const droits = [...el('cofEmploye').querySelectorAll('[name=droit]:checked')].map((c) => c.value);
    if (!nom) return dire('cofEmploye', 'Indiquez son prénom.');
    if (listeEmployes().some((e) => e.id !== employeOuvert && e.nom.toLowerCase() === nom.toLowerCase())) return dire('cofEmploye', 'Ce prénom existe déjà : ajoutez une initiale.');
    if (droits.includes('compta') && !droits.includes('ventes')) return dire('cofEmploye','La comptabilité inclut les ventes.');
    if (!droits.some(d => d !== 'ventes')) return dire('cofEmploye', 'Cochez au moins une case.');
    if (modeTest) {
      const l = employesTest(), e = { id: employeOuvert || 'e' + Date.now().toString(36), nom, droits };
      ecrireEmployesTest(employeOuvert ? l.map((x) => (x.id === e.id ? e : x)) : [...l, e]);
    } else {
      if ((mdp || !employeOuvert) && !nouveauValide('cofEmploye', mdp, el('cofEmpMdp2').value)) return;
      await enregistrerEmploye(employeOuvert, nom, droits, mdp);
    }
    majMenu();
    await montrerEmployes(`C’est enregistré pour ${nom}.`);
  });
  el('cofEmpRetirer').addEventListener('click', async () => {
    const e = listeEmployes().find((x) => x.id === employeOuvert);
    if (!e || !await GarageUI.confirmer(`Supprimer l’accès de ${e.nom} ?\nLes clients et véhicules qu’il a saisis restent.`)) return;
    if (modeTest) ecrireEmployesTest(employesTest().filter((x) => x.id !== e.id)); else await retirerEmploye(e.id);
    majMenu();
    await montrerEmployes(`L’accès de ${e.nom} est supprimé.`);
  });
  el('cofEmpRetour').addEventListener('click', () => montrerEmployes());
  el('cofAjouterEmploye').addEventListener('click', () => ouvrirEmploye(null));
  el('mEmployes').addEventListener('click', () => { el('dlgMenu').close(); montrerEmployes(); });

  /* ---------- Démarrage ---------- */
  async function chargerAppli() {
    await Promise.all(SCRIPTS.map((src) => new Promise((ok, ko) => {
      const s = document.createElement('script');
      s.src = src; s.async = false; // l'ordre est respecté
      s.onload = ok; s.onerror = () => ko(new Error(src));
      document.body.append(s);
    })));
    window.dispatchEvent(new Event('mgp-pret'));
  }
  // Deux fenêtres ouvertes s'écraseraient l'une l'autre : une seule à la fois
  async function seuleFenetre() {
    if (!navigator.locks) return true;
    for (let i = 0; i < 6; i++) {
      const pris = await new Promise((ok) => {
        navigator.locks.request('mgp-ouvert', { ifAvailable: true }, (v) => { ok(!!v); return v ? new Promise(() => {}) : undefined; }).catch(() => ok(true));
      });
      if (pris) return true;
      await new Promise((r) => setTimeout(r, 300)); // la page rechargée libère sa place
    }
    return false;
  }
  function info(titre, texte, bouton, action, fermable = false) {
    el('cofInfoTitre').textContent = titre; el('cofInfoTexte').textContent = texte;
    el('cofInfoBouton').textContent = bouton; el('cofInfoBouton').onclick = action;
    montrer('cofInfo', { fermable, focus: '#cofInfoBouton' });
  }

  async function demarrer() {
    const libre = async () => { await chargerAppli(); cacher(); majMenu(); };
    if (modeTest) {
      preparerTest();
      await libre();
      const ecrireTest = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (this === localStorage && HistoriqueGarage.familles[k]) {
          const avant = this.getItem(k);
          ecrireTest.call(this,k,v);
          tracer(k,avant,this.getItem(k));
        } else ecrireTest.call(this,k,v);
      };
      return;
    }
    sessionStorage.removeItem(TEST_VUE);

    let email = '';
    try { email = JSON.parse(ls.lire('mgp-licence'))?.email || ''; } catch { /* pas d'abonnement */ }
    // Adresse refusée à l'activation (faute de frappe, ancienne version) : ce n'est pas celle du garage
    const refusee = () => { try { return ['aucun_abonnement', 'email_invalide'].includes(JSON.parse(ls.lire('mgp-licence')).statut); } catch { return false; } };
    const enClair = CLES.some((k) => { const v = ls.lire(k); return v !== null && !['[]', '{}', ''].includes(v); });
    try { coffre = await lire('coffre'); } catch (e) {
      console.error(e);
      return info('Données inaccessibles', 'Le navigateur refuse l’accès aux données de cet appareil. Fermez les autres fenêtres de MyGarage Pro et quittez la navigation privée, puis réessayez.', 'Réessayer', () => location.reload());
    }
    if (!coffre && email && refusee()) { ls.oter('mgp-licence'); email = ''; }
    if (coffre && !coffre.migre) coffre = null; // mise en place interrompue : les données sont encore en clair, on recommence

    if (!coffre && ls.lire(MARQUE) && !enClair) {
      return info('Données introuvables', 'Les données protégées de cet appareil ont été effacées par le navigateur. Vous pouvez repartir, puis restaurer votre dernière sauvegarde ou resynchroniser vos appareils.', 'Continuer', () => { ls.oter(MARQUE); location.reload(); });
    }
    if (!coffre && !email && !enClair) return libre(); // appli pas encore activée : rien à protéger

    if (!(await seuleFenetre())) return info('Déjà ouvert', 'MyGarage Pro est déjà ouvert dans une autre fenêtre ou un autre onglet. Utilisez celle-là, ou fermez-la puis réessayez.', 'Réessayer', () => location.reload());

    const entrer = async ({ id, brute, nouveau, avaitDonnees, change }) => {
      try {
        await ouvrirDonnees(id, brute);
        await chargerAppli();
      } catch (e) { console.error(e); return echec(); }
      cacher(); derniereActivite = Date.now(); surveiller(); majMenu();
      deposerSecours();
      setInterval(deposerSecours, 10 * 60000);
      window.addEventListener('online', deposerSecours);
      if (nouveau && avaitDonnees) {
        await sauvegarderMaintenant();
        info('C’est fait !', 'Maintenant, personne ne peut ouvrir votre appli sans votre mot de passe. Il vous sera demandé à chaque ouverture.', 'OK', cacher, true);
      } else if (nouveau) grandMessage('Mot de passe enregistré', 'Il sera demandé à chaque ouverture de MyGarage Pro.');
      else if (change) grandMessage('Nouveau mot de passe enregistré', 'Utilisez-le à la prochaine ouverture.');
    };
    if (coffre) { suite = entrer; return montrerOuverture(); }
    suite = (r) => entrer({ ...r, nouveau: true });
    montrer('cofCreer', { focus: email ? '#cofCreerMdp' : '#cofCreerEmail' });
    el('cofCreerEmail').value = email;
    el('cofCreerEmail').readOnly = !!email; // c'est l'adresse de l'abonnement, déjà vérifiée
  }
  const echec = () => info('MyGarage Pro n’a pas pu s’ouvrir', 'Le démarrage a été interrompu. Réessayez sans effacer les données du navigateur.', 'Réessayer', () => location.reload());
  demarrer().catch((e) => { console.error(e); echec(); });

  // Réservé au propriétaire. Chaque dossier est chiffré séparément de la fiche synchronisée.
  const nomDossier = id => {
    if (!proprio() || (!modeTest && !cles?.p) || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw Error('accès');
    return (modeTest ? 'demo-pieces:' : 'pieces:'+coffre.id+':') + id;
  };
  async function lireDossier(id) {
    const nom = nomDossier(id);
    const bloc = await lire(nom);
    if (!bloc) return [];
    return modeTest ? bloc : JSON.parse(await dechiffrerTexte(cles.p,bloc,nom));
  }
  let fileDossier = Promise.resolve();
  function modifierDossier(id,modifier) {
    const operation = fileDossier.then(async ()=>{
      const nom = nomDossier(id);
      const liste = await lireDossier(id);
      const suite = modifier(liste);
      if (suite === liste) return;
      const texte = JSON.stringify(suite);
      if (texte.length > 64*1024*1024) throw Error('taille');
      await ranger({[nom]:modeTest ? suite : await chiffrerTexte(cles.p,texte,nom)});
    });
    fileDossier = operation.catch(()=>{});
    return operation;
  }
  async function viderDossiersTest() {
    if (!modeTest || !proprio()) return;
    await fileDossier;
    const db = await ouvrirBase();
    await new Promise((ok,ko)=>{
      const t=db.transaction('d','readwrite');
      const requete=t.objectStore('d').openKeyCursor();
      requete.onsuccess=()=>{
        const curseur=requete.result;
        if(!curseur) return;
        if(String(curseur.key).startsWith('demo-pieces:')) t.objectStore('d').delete(curseur.key);
        curseur.continue();
      };
      t.oncomplete=ok;
      t.onabort=()=>ko(t.error);
    });
  }
  return { viderDossiersTest, lireDossier, modifierDossier, historique, toutRange, protegerSauvegarde, ouvrirSauvegarde, verrouiller, actif: () => !!cles, droit, proprio, prenom: () => moi?.nom || '' };
})();
