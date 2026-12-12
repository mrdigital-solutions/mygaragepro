/**
 * MyGarage Pro – envoi de l'e-mail de bienvenue depuis le Gmail de MR Digital Solutions.
 * À coller dans un projet Google Apps Script (script.google.com) créé avec le compte
 * mrdigitalsolutions.pro@gmail.com, puis Déployer > Nouveau déploiement > Application Web :
 *   Exécuter en tant que : Moi    Qui a accès : Tout le monde
 * Le mot de passe partagé se règle dans Paramètres du projet > Propriétés du script : SECRET.
 * Le vérificateur Cloudflare appelle ce script ; personne d'autre ne connaît le mot de passe.
 */
const APPLI = 'https://mrdigital-solutions.github.io/mygaragepro/';
const CONTACT = 'mrdigitalsolutions.pro@gmail.com';
const WHATSAPP = '06 68 13 97 51';

function doPost(e) {
  const reponse = (o) => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return reponse({ ok: false, erreur: 'json' }); }
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret || d.secret !== secret) return reponse({ ok: false, erreur: 'secret' });
  if (!d.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return reponse({ ok: false, erreur: 'email' });

  // Code de connexion pour synchroniser un nouvel appareil
  if (d.type === 'code') { envoyerCode(d); return reponse({ ok: true }); }

  // Message du formulaire de contact du site MR Digital Solutions
  if (d.type === 'contact') { envoyerContact(d); return reponse({ ok: true }); }

  // Une seule fois par adresse (Stripe peut renvoyer le même événement)
  const props = PropertiesService.getScriptProperties();
  const cle = 'envoye:' + d.email.toLowerCase() + ':' + (d.finEssai || '');
  if (props.getProperty(cle)) return reponse({ ok: true, deja: true });

  envoyerBienvenue(d);
  envoyerCopie(d);
  props.setProperty(cle, new Date().toISOString());
  return reponse({ ok: true });
}

function echap(t) {
  return String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function dateFr(iso) {
  if (!iso) return '';
  return Utilities.formatDate(new Date(iso), 'Europe/Paris', 'dd/MM/yyyy');
}

function envoyerBienvenue(d) {
  const prenom = (d.nom || '').trim();
  const fin = dateFr(d.finEssai);
  const sujet = (d.test ? '[TEST] ' : '') + 'Bienvenue dans MyGarage Pro : votre essai gratuit a commencé';
  const texte = [
    'Bonjour' + (prenom ? ' ' + prenom : '') + ',',
    '',
    'Merci pour votre inscription à MyGarage Pro' + (d.entreprise ? ' pour ' + d.entreprise : '') + ' !',
    fin ? 'Votre essai gratuit court jusqu’au ' + fin + ' : rien n’est prélevé avant.' : '',
    '',
    '1. Ouvrez l’application : ' + APPLI,
    '2. Si elle vous le demande, saisissez cette adresse e-mail : ' + d.email + ', puis « Activer ».',
    '3. Indiquez le nom de votre garage, votre logo, et importez votre fichier clients si vous en avez un.',
    '',
    'Astuce : installez-la comme une application (icône d’installation dans la barre d’adresse sur ordinateur, « Ajouter à l’écran d’accueil » sur téléphone).',
    '',
    'Formule : ' + (d.formule || '') + '. Vous recevrez un rappel 7 jours avant la fin de l’essai. Résiliation à tout moment par simple e-mail.',
    '',
    'Une question ? Répondez simplement à cet e-mail, ou écrivez-nous sur WhatsApp au ' + WHATSAPP + '.',
    '',
    'À bientôt,',
    'MR Digital Solutions – éditeur de MyGarage Pro',
  ].join('\n');

  const html =
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937;font-size:15px;line-height:1.55">' +
    '<div style="background:#0f1b2d;border-bottom:3px solid #2dd4bf;padding:18px 22px;border-radius:12px 12px 0 0">' +
    '<img src="' + APPLI + 'icon-192.png" width="44" height="44" alt="" style="vertical-align:middle;border-radius:9px">' +
    '<span style="display:inline-block;vertical-align:middle;margin-left:12px;line-height:1"><span style="display:block;color:#fff;font-weight:800;font-size:22px;letter-spacing:.04em">MYGARAGE <span style="color:#2dd4bf">PRO</span></span><span style="display:block;margin-top:6px;color:#5eead4;font-weight:600;font-size:10px;letter-spacing:.18em">GESTION DU GARAGE</span></span></div>' +
    '<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 12px 12px;padding:22px">' +
    '<p>Bonjour' + (prenom ? ' ' + echap(prenom) : '') + ',</p>' +
    '<p>Merci pour votre inscription à MyGarage Pro' + (d.entreprise ? ' pour <b>' + echap(d.entreprise) + '</b>' : '') + ' !' +
    (fin ? '<br>Votre essai gratuit court jusqu’au <b>' + fin + '</b> : rien n’est prélevé avant.' : '') + '</p>' +
    '<p style="text-align:center;margin:24px 0"><a href="' + APPLI + '" style="background:#0d9488;color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;display:inline-block">Ouvrir MyGarage Pro</a></p>' +
    '<ol style="padding-left:20px">' +
    '<li>Si l’application vous le demande, saisissez cette adresse e-mail : <b>' + echap(d.email) + '</b>, puis « Activer ».</li>' +
    '<li>Indiquez le nom de votre garage et votre logo, puis importez votre fichier clients si vous en avez un.</li>' +
    '<li>Astuce : installez-la comme une application (icône d’installation dans la barre d’adresse sur ordinateur, « Ajouter à l’écran d’accueil » sur téléphone).</li>' +
    '</ol>' +
    '<p style="background:#f0fdfa;border-left:4px solid #2dd4bf;padding:10px 14px;border-radius:8px">Formule <span style="white-space:nowrap">' + echap(d.formule) + '</span>. Vous recevrez un rappel 7 jours avant la fin de l’essai. Résiliation à tout moment par simple e-mail.</p>' +
    '<p>Une question ? Répondez simplement à cet e-mail, ou écrivez-nous sur WhatsApp au <a href="https://wa.me/33668139751" style="color:#0d9488;font-weight:700;white-space:nowrap;text-decoration:none">' + WHATSAPP + '</a>.</p>' +
    '<p>À bientôt,<br><b>MR Digital Solutions</b>, éditeur de MyGarage Pro</p>' +
    '<p style="color:#6b7280;font-size:12px;border-top:1px solid #e5e7eb;padding-top:12px;margin-top:22px">MR Digital Solutions – Entrepreneur individuel – <span style="white-space:nowrap">SIREN 834 059 453</span> – ' + CONTACT +
    ' – <a href="' + APPLI + 'cgv.html" style="color:#6b7280">Conditions générales de vente</a></p>' +
    '</div></div>';

  MailApp.sendEmail(d.email, sujet, texte, { htmlBody: html, name: 'MyGarage Pro', replyTo: CONTACT });
}

function envoyerCopie(d) {
  const sujet = (d.test ? '[TEST] ' : '') + 'Nouvel abonné MyGarage Pro : ' + (d.entreprise || d.nom || d.email);
  const texte = [
    'Nouvelle inscription à MyGarage Pro.',
    '',
    'Garage : ' + (d.entreprise || '—'),
    'Nom : ' + (d.nom || '—'),
    'E-mail : ' + d.email,
    'Téléphone : ' + (d.telephone || '—'),
    'Formule : ' + (d.formule || '—'),
    'Fin de l’essai : ' + (dateFr(d.finEssai) || '—'),
    '',
    'L’e-mail de bienvenue lui a été envoyé.',
  ].join('\n');
  MailApp.sendEmail(CONTACT, sujet, texte, { name: 'MyGarage Pro' });
}

// Pour essayer depuis l'éditeur (bouton Exécuter) : s'envoie un e-mail de bienvenue de test à soi-même.
function essai() {
  envoyerBienvenue({ email: CONTACT, nom: 'Test', entreprise: 'Garage du Centre', formule: 'mensuelle (29 € / mois)', finEssai: new Date(Date.now() + 30 * 864e5).toISOString(), test: true });
}

function envoyerCode(d) {
  const code = String(d.code || '').replace(/\D/g, '').slice(0, 6);
  const texte = 'Votre code MyGarage Pro : ' + code + '\n\nSaisissez-le dans l’application pour synchroniser cet appareil. Il est valable 10 minutes.\n\nVous n’avez rien demandé ? Ignorez simplement cet e-mail.\n\nMR Digital Solutions';
  const html =
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:auto;color:#1f2937;font-size:15px;line-height:1.55">' +
    '<div style="background:#0f1b2d;border-bottom:3px solid #2dd4bf;padding:16px 20px;border-radius:12px 12px 0 0;color:#fff;font-weight:800;font-size:20px;letter-spacing:.04em">MYGARAGE <span style="color:#2dd4bf">PRO</span></div>' +
    '<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 12px 12px;padding:22px;text-align:center">' +
    '<p style="margin:0 0 12px">Votre code pour synchroniser cet appareil :</p>' +
    '<p style="font-size:34px;font-weight:800;letter-spacing:.3em;margin:8px 0 16px;color:#0f1b2d">' + code + '</p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0">Valable 10 minutes. Vous n’avez rien demandé ? Ignorez simplement cet e-mail.</p>' +
    '</div></div>';
  MailApp.sendEmail(d.email, 'Votre code MyGarage Pro : ' + code, texte, { htmlBody: html, name: 'MyGarage Pro', replyTo: CONTACT });
}

function envoyerContact(d) {
  const lignes = [
    ['Nom', d.nom], ['E-mail', d.email], ['Téléphone', d.tel || '—'], ['Projet', d.projet || '—'],
  ];
  const texte = 'Nouveau message depuis le site MR Digital Solutions.\n\n' +
    lignes.map((l) => l[0] + ' : ' + l[1]).join('\n') + '\n\nMessage :\n' + d.message +
    '\n\nRépondez simplement à cet e-mail pour lui écrire.';
  const html =
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;color:#16142a;font-size:15px;line-height:1.55">' +
    '<div style="background:#111827;border-bottom:3px solid #1a73e8;padding:16px 20px;border-radius:12px 12px 0 0;color:#fff;font-weight:800;font-size:18px;letter-spacing:.04em">MR <span style="color:#3b8cff">DIGITAL SOLUTIONS</span></div>' +
    '<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 12px 12px;padding:22px">' +
    '<p style="margin:0 0 14px;font-weight:700">Nouveau message depuis le site</p>' +
    '<table style="border-collapse:collapse;margin-bottom:16px">' +
    lignes.map((l) => '<tr><td style="padding:4px 14px 4px 0;color:#6b7280">' + l[0] + '</td><td style="padding:4px 0;font-weight:600">' + echap(l[1]) + '</td></tr>').join('') +
    '</table>' +
    '<div style="background:#f6f6fc;border-radius:10px;padding:14px 16px;white-space:pre-wrap">' + echap(d.message) + '</div>' +
    '<p style="margin:16px 0 0;color:#6b7280;font-size:13px">Répondez simplement à cet e-mail : la réponse partira à ' + echap(d.email) + '.</p>' +
    '</div></div>';
  MailApp.sendEmail({ to: CONTACT, replyTo: d.email, name: 'Site MR Digital Solutions', subject: 'Contact site : ' + d.nom + ' (' + (d.projet || 'Autre') + ')', body: texte, htmlBody: html });
}
