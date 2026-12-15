'use strict';
/* MyGarage Pro – mot de passe et chiffrement des données.

   Chargé en premier. Sur les vrais clients, il demande le mot de passe, déchiffre les données,
   puis seulement charge le reste de l'appli. Le mode test (clients fictifs) n'est pas concerné.

   - Les données sont chiffrées (AES-256-GCM) avec une clé tirée au hasard, propre à l'appareil.
   - Cette clé est elle-même enfermée deux fois : avec le mot de passe (PBKDF2), et avec une clé
     de secours gardée sur le serveur, remise contre un code envoyé à l'e-mail du garage.
   - Le coffre est rangé dans IndexedDB. Le mot de passe n'est enregistré nulle part.
   - L'appli continue d'utiliser localStorage : pour les clés protégées, lecture et écriture
     passent par la mémoire, et chaque modification est chiffrée puis rangée aussitôt. */
const COFFRE = (() => {
  const SCRIPTS = ['app.js', 'vehicules.js', 'pdf.js', 'documents.js', 'depenses.js', 'compta.js', 'aujourdhui.js', 'licence.js', 'sync.js'];
  // mgp-sync contient le jeton qui donne accès aux données en ligne : protégé lui aussi
  const CLES = ['eas-clients-v1', 'eas-vehicules-v1', 'eas-depenses', 'eas-societe', 'eas-compteurs', 'mgp-sync', 'mgp-sync-attente', 'mgp-sync-photo'];
  const MARQUE = 'mgp-coffre', DELAI = 'mgp-verrou-minutes', ESSAIS = 'mgp-essais';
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

  /* ---------- Données en mémoire, une fois ouvert ---------- */
  let coffre = null;     // { id, email, sel, tours, parMdp, parSecours, aDeposer, migre }
  let cle = null;        // clé des données (non exportable)
  const memoire = new Map();
  const aRanger = new Set();
  let rangement = null, enErreur = false;

  function rangerBientot(k) {
    aRanger.add(k);
    rangement ||= (async () => {
      try {
        while (aRanger.size) {
          const lot = [...aRanger]; aRanger.clear();
          try {
            const v = {};
            for (const n of lot) v['d:' + n] = memoire.has(n) ? await chiffrerTexte(cle, memoire.get(n), n) : undefined;
            await ranger(v);
            enErreur = false;
          } catch (e) {
            console.error(e);
            lot.forEach((n) => aRanger.add(n));
            if (!enErreur) { enErreur = true; alert('Enregistrement impossible sur cet appareil (disque plein ?).\nNe fermez pas l’appli : faites une sauvegarde depuis Paramètres.'); }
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
    Storage.prototype.setItem = function (k, v) { if (!protegee(this, k)) return ecrireLS.call(this, k, v); memoire.set(String(k), String(v)); rangerBientot(String(k)); };
    Storage.prototype.removeItem = function (k) { if (!protegee(this, k)) return oterLS.call(this, k); memoire.delete(String(k)); rangerBientot(String(k)); };
    window.addEventListener('beforeunload', (e) => { if (aRanger.size || rangement) e.preventDefault(); });
  }

  async function ouvrirDonnees(brute) {
    cle = await importerCle(brute);
    for (const k of CLES) {
      const x = await lire('d:' + k);
      if (x) memoire.set(k, await dechiffrerTexte(cle, x, k));
    }
    // Données en clair encore présentes (coupure pendant la mise en place, ancienne version restée ouverte)
    for (const k of CLES) {
      const clair = ls.lire(k);
      if (clair === null) continue;
      if (clair !== memoire.get(k)) { const n = `reste:${k}:${Date.now()}`; await ranger({ [n]: await chiffrerTexte(cle, clair, n) }); } // rien n'est jamais perdu
      ls.oter(k);
    }
    brancherStockage();
  }

  /* ---------- Création ---------- */
  async function creer(email, mdp) {
    const brute = hasard(32), secours = hasard(32);
    const k = await importerCle(brute);
    const c = { v: 1, id: hex(hasard(16)), email, ...(await enfermer(brute, mdp)), parSecours: await chiffrer(await importerCle(secours), brute, 'secours'),
      aDeposer: await chiffrer(k, secours, 'aDeposer'), migre: false, cree: new Date().toISOString() };
    const lot = { coffre: c }, clairs = {};
    for (const n of CLES) { const t = ls.lire(n); lot['d:' + n] = t === null ? undefined : await chiffrerTexte(k, t, n); if (t !== null) clairs[n] = t; }
    await ranger(lot);
    // Relecture complète avant d'effacer quoi que ce soit en clair
    const relu = await lire('coffre'), k2 = await importerCle(await ouvrirAvecMdp(relu, mdp));
    for (const [n, t] of Object.entries(clairs)) if (await dechiffrerTexte(k2, await lire('d:' + n), n) !== t) throw new Error('relecture ' + n);
    c.migre = true;
    await ranger({ coffre: c });
    ls.ecrire(MARQUE, '1');
    for (const n of Object.keys(clairs)) if (ls.lire(n) === clairs[n]) ls.oter(n);
    coffre = c;
    return { brute, avaitDonnees: ['eas-clients-v1', 'eas-vehicules-v1'].some((n) => clairs[n] && clairs[n] !== '[]') };
  }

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
    if (!coffre?.aDeposer || !cle || depotEnCours) return;
    depotEnCours = true;
    try {
      // Mot de passe créé avant l'activation : l'adresse à retenir est celle de l'abonnement
      let l = null;
      try { l = JSON.parse(ls.lire('mgp-licence')); } catch { /* pas d'abonnement */ }
      if (l?.ok && l.email && l.email !== coffre.email) { const n = { ...coffre, email: l.email }; await ranger({ coffre: n }); coffre = n; }
      await serveur('/depot', { email: coffre.email, id: coffre.id, cle: hex(await dechiffrer(cle, coffre.aDeposer, 'aDeposer')) });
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

  /* ---------- Essais ratés : de plus en plus d'attente ---------- */
  const lireEssais = () => { try { return JSON.parse(ls.lire(ESSAIS)) || { n: 0, jusque: 0 }; } catch { return { n: 0, jusque: 0 }; } };
  const attenteRestante = () => Math.max(0, Math.ceil((lireEssais().jusque - Date.now()) / 1000));
  function essaiRate() {
    const n = lireEssais().n + 1;
    ls.ecrire(ESSAIS, JSON.stringify({ n, jusque: n >= 5 ? Date.now() + Math.min(900, 30 * 2 ** (n - 5)) * 1000 : 0 }));
  }

  /* ---------- Écran ---------- */
  const VUES = ['cofCreer', 'cofOuvrir', 'cofOubli', 'cofChanger', 'cofFichier', 'cofInfo'];
  const dlg = el('dlgCoffre'), racine = document.documentElement;
  const estVerrouille = () => racine.classList.contains('verrouille');
  let fermable = false;
  let fichier = null;       // sauvegarde protégée en cours d'ouverture
  let suite = null;         // à appeler quand l'écran en cours a réussi

  function viderChamps() {
    dlg.querySelectorAll('[data-mdp], #cofOubliCode').forEach((i) => { i.value = ''; });
    dlg.querySelectorAll('[data-mdp]').forEach((i) => { i.type = 'password'; });
    dlg.querySelectorAll('.cof-voir input').forEach((i) => { i.checked = false; });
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

  surEnvoi('cofOuvrir', async () => {
    const att = attenteRestante();
    if (att) return dire('cofOuvrir', `Trop d’essais. Réessayez dans ${att > 60 ? Math.ceil(att / 60) + ' minutes' : att + ' secondes'}.`);
    let brute = null;
    try { brute = await ouvrirAvecMdp(coffre, el('cofMdp').value); } catch { /* mauvais mot de passe */ }
    if (!brute || el('cofEmail').value.trim().toLowerCase() !== coffre.email) {
      essaiRate(); el('cofMdp').value = ''; el('cofMdp').focus();
      return dire('cofOuvrir', 'E-mail ou mot de passe incorrect.');
    }
    ls.oter(ESSAIS);
    await suite({ brute });
  });
  el('cofOublie').addEventListener('click', () => ouvrirOubli({ c: coffre, retour: montrerOuverture, fini: (r) => suite(r) }));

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
    if (!pourFichier) { const n = { ...coffre, ...(await enfermer(brute, mdp)) }; await ranger({ coffre: n }); coffre = n; ls.oter(ESSAIS); }
    await fini({ brute, change: !pourFichier });
  });

  /* Changer le mot de passe et le délai, depuis les Paramètres */
  surEnvoi('cofChanger', async () => {
    const mdp = el('cofNouveau').value;
    if (!nouveauValide('cofChanger', mdp, el('cofNouveau2').value)) return;
    let brute;
    try { brute = await ouvrirAvecMdp(coffre, el('cofActuel').value); } catch { return dire('cofChanger', 'Le mot de passe actuel n’est pas le bon.'); }
    const n = { ...coffre, ...(await enfermer(brute, mdp)) };
    await ranger({ coffre: n }); coffre = n;
    cacher(); grandMessage('Mot de passe changé', 'Utilisez le nouveau à la prochaine ouverture.');
  });
  el('cofDelai').addEventListener('change', (e) => { ls.ecrire(DELAI, e.target.value); majMenu(); dire('cofChanger', 'Délai enregistré.', true); });
  dlg.querySelectorAll('[data-cof-fermer]').forEach((b) => b.addEventListener('click', () => { annulerFichier(); cacher(); }));
  // Verrouillé : ni Échap ni autre raccourci ne ferme l'écran
  dlg.addEventListener('cancel', (e) => { if (!fermable) e.preventDefault(); else { annulerFichier(); viderChamps(); } });
  dlg.addEventListener('close', () => { if (estVerrouille() && !dlg.open) dlg.showModal(); });
  dlg.querySelectorAll('.cof-voir input').forEach((c) => c.addEventListener('change', () => c.closest('form').querySelectorAll('[data-mdp]').forEach((i) => { i.type = c.checked ? 'text' : 'password'; })));

  function montrerOuverture() {
    montrer('cofOuvrir', { focus: '#cofMdp' });
    el('cofEmail').value = coffre.email;
  }

  /* ---------- Verrouillage ---------- */
  const minutes = () => { const n = Number(ls.lire(DELAI)); return [5, 10, 30, 60].includes(n) ? n : 10; };
  let derniereActivite = Date.now(), verrouEnCours = false;
  const tropLong = () => Date.now() - derniereActivite > minutes() * 60000;
  const saisieEnCours = () => [...document.querySelectorAll('dialog[open]')].some((d) => d !== dlg && d.querySelector('input, select, textarea'));

  async function verrouiller() {
    if (!cle || verrouEnCours) return;
    verrouEnCours = true;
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
    if (!cle) return texte; // mode test : clients fictifs
    const c = coffre;
    return JSON.stringify({ application: 'mygarage-pro', version: 4, protegee: true, date: new Date().toISOString(),
      coffre: { id: c.id, email: c.email, sel: b64(c.sel), tours: c.tours, parMdp: emballer(c.parMdp), parSecours: emballer(c.parSecours) },
      donnees: emballer(await chiffrerTexte(cle, texte, 'sauvegarde')) });
  }
  // Rend le contenu lisible d'un fichier de sauvegarde, ou null si la personne annule
  async function ouvrirSauvegarde(d) {
    if (!d.protegee) return d;
    if (modeTest) { alert('Cette sauvegarde contient de vrais clients : quittez le mode test pour la restaurer.'); return null; }
    const donnees = deballer(d.donnees);
    const avec = async (k) => JSON.parse(await dechiffrerTexte(k, donnees, 'sauvegarde'));
    if (cle && coffre.id === d.coffre.id) return avec(cle);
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
    el('btnVerrou').hidden = el('mCoffre').hidden = !cle;
    const m = minutes();
    el('mCoffreTexte').textContent = `Verrouillage après ${m === 60 ? '1 heure' : m + ' minutes'} sans activité.` + (coffre?.aDeposer ? ' Attention : récupération par e-mail pas encore activée (connexion Internet et abonnement actif nécessaires).' : '');
  }
  el('btnVerrou').addEventListener('click', verrouiller);
  el('mCoffre').addEventListener('click', () => {
    el('dlgMenu').close();
    el('cofDelai').value = String(minutes());
    deposerSecours();
    montrer('cofChanger', { fermable: true, focus: '#cofDelai' });
  });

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
    if (modeTest) return libre();

    let email = '';
    try { email = JSON.parse(ls.lire('mgp-licence'))?.email || ''; } catch { /* pas d'abonnement */ }
    const enClair = CLES.some((k) => { const v = ls.lire(k); return v !== null && !['[]', '{}', ''].includes(v); });
    try { coffre = await lire('coffre'); } catch (e) {
      console.error(e);
      return info('Données inaccessibles', 'Le navigateur refuse l’accès aux données de cet appareil. Fermez les autres fenêtres de MyGarage Pro et quittez la navigation privée, puis réessayez.', 'Réessayer', () => location.reload());
    }
    if (coffre && !coffre.migre) coffre = null; // mise en place interrompue : les données sont encore en clair, on recommence

    if (!coffre && ls.lire(MARQUE) && !enClair) {
      return info('Données introuvables', 'Les données protégées de cet appareil ont été effacées par le navigateur. Vous pouvez repartir, puis restaurer votre dernière sauvegarde ou resynchroniser vos appareils.', 'Continuer', () => { ls.oter(MARQUE); location.reload(); });
    }
    if (!coffre && !email && !enClair) return libre(); // appli pas encore activée : rien à protéger

    if (!(await seuleFenetre())) return info('Déjà ouvert', 'MyGarage Pro est déjà ouvert dans une autre fenêtre ou un autre onglet. Utilisez celle-là, ou fermez-la puis réessayez.', 'Réessayer', () => location.reload());

    const entrer = async ({ brute, nouveau, avaitDonnees, change }) => {
      try {
        await ouvrirDonnees(brute);
        await chargerAppli();
      } catch (e) { console.error(e); return echec(); }
      cacher(); derniereActivite = Date.now(); surveiller(); majMenu();
      deposerSecours();
      setInterval(deposerSecours, 10 * 60000);
      window.addEventListener('online', deposerSecours);
      if (nouveau && avaitDonnees) {
        await sauvegarderMaintenant();
        info('Vos données sont protégées', 'Une sauvegarde protégée vient d’être téléchargée. Vos anciens fichiers de sauvegarde, eux, se lisent toujours sans mot de passe : rangez-les en lieu sûr ou supprimez-les.', 'J’ai compris', cacher, true);
      } else if (nouveau) grandMessage('Mot de passe enregistré', 'Il sera demandé à chaque ouverture de MyGarage Pro.');
      else if (change) grandMessage('Nouveau mot de passe enregistré', 'Utilisez-le à la prochaine ouverture.');
    };
    if (coffre) { suite = entrer; return montrerOuverture(); }
    suite = (r) => entrer({ ...r, nouveau: true });
    montrer('cofCreer', { focus: email ? '#cofCreerMdp' : '#cofCreerEmail' });
    el('cofCreerEmail').value = email;
    el('cofCreerEmail').readOnly = !!email; // c'est l'adresse de l'abonnement, déjà vérifiée
  }
  const echec = () => info('MyGarage Pro n’a pas pu s’ouvrir', 'Vérifiez la connexion Internet, puis réessayez. Vos données sont toujours là.', 'Réessayer', () => location.reload());
  demarrer().catch((e) => { console.error(e); echec(); });

  return { protegerSauvegarde, ouvrirSauvegarde, verrouiller, actif: () => !!cle };
})();
