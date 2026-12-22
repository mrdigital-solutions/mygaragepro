/**
 * MyGarage Pro – envoi de l'e-mail de bienvenue depuis le Gmail de MR Digital Solutions.
 * À coller dans un projet Google Apps Script (script.google.com) créé avec le compte
 * mrdigitalsolutions.pro@gmail.com, puis Déployer > Nouveau déploiement > Application Web :
 *   Exécuter en tant que : Moi    Qui a accès : Tout le monde
 * Le mot de passe partagé se règle dans Paramètres du projet > Propriétés du script : SECRET.
 * Le vérificateur Cloudflare appelle ce script ; personne d'autre ne connaît le mot de passe.
 */
const APPLI = 'https://appli.mrdigitalsolutions.fr/';
const CONTACT = 'contact@mrdigitalsolutions.fr';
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

  // MICI Compagnon : code pour retrouver Premium sur un autre appareil
  if (d.type === 'mici-code') { envoyerCodeMici(d); return reponse({ ok: true }); }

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
    '2. Si elle vous le demande, saisissez cette adresse e-mail : ' + d.email + ', puis le code à 6 chiffres qu’elle reçoit.',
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
    '<li>Si l’application vous le demande, saisissez cette adresse e-mail : <b>' + echap(d.email) + '</b>, puis le code à 6 chiffres qu’elle reçoit.</li>' +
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
  const but = d.motif === 'motdepasse' ? 'choisir un nouveau mot de passe' : d.motif === 'activation' ? 'activer MyGarage Pro' : 'synchroniser cet appareil';
  const texte = 'Votre code MyGarage Pro : ' + code + '\n\nSaisissez-le dans l’application pour ' + but + '. Il est valable 10 minutes.\n\nVous n’avez rien demandé ? Ignorez simplement cet e-mail.\n\nMR Digital Solutions';
  const html =
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:auto;color:#1f2937;font-size:15px;line-height:1.55">' +
    '<div style="background:#0f1b2d;border-bottom:3px solid #2dd4bf;padding:16px 20px;border-radius:12px 12px 0 0;color:#fff;font-weight:800;font-size:20px;letter-spacing:.04em">MYGARAGE <span style="color:#2dd4bf">PRO</span></div>' +
    '<div style="border:1px solid #e5e7eb;border-top:0;border-radius:0 0 12px 12px;padding:22px;text-align:center">' +
    '<p style="margin:0 0 12px">Votre code pour ' + but + ' :</p>' +
    '<p style="font-size:34px;font-weight:800;letter-spacing:.3em;margin:8px 0 16px;color:#0f1b2d">' + code + '</p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0">Valable 10 minutes. Vous n’avez rien demandé ? Ignorez simplement cet e-mail.</p>' +
    '</div></div>';
  MailApp.sendEmail(d.email, 'Votre code MyGarage Pro : ' + code, texte, { htmlBody: html, name: 'MyGarage Pro', replyTo: CONTACT });
}

function envoyerCodeMici(d) {
  const code = String(d.code || '').replace(/\D/g, '').slice(0, 6);
  const en = d.langue === 'en';
  const nom = en ? 'IBD Companion' : 'MICI Compagnon';
  const sujet = (en ? 'Your Premium code: ' : 'Votre code MICI Premium : ') + code;
  const intro = en ? 'Your code to restore Premium on this device:' : 'Votre code pour retrouver Premium sur cet appareil :';
  const fin = en ? 'Valid for 10 minutes. Did not ask for it? Just ignore this email.' : 'Valable 10 minutes. Vous n’avez rien demandé ? Ignorez simplement cet e-mail.';
  const html =
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:auto;color:#12302f;font-size:15px;line-height:1.55">' +
    '<div style="background:#0f766e;padding:16px 20px;border-radius:14px 14px 0 0;color:#fff;font-weight:800;font-size:20px">' + nom + '</div>' +
    '<div style="border:1px solid #dde7e6;border-top:0;border-radius:0 0 14px 14px;padding:22px;text-align:center">' +
    '<p style="margin:0 0 12px">' + intro + '</p>' +
    '<p style="font-size:34px;font-weight:800;letter-spacing:.3em;margin:8px 0 16px;color:#0f766e">' + code + '</p>' +
    '<p style="color:#5b7372;font-size:13px;margin:0">' + fin + '</p>' +
    '<p style="color:#5b7372;font-size:12px;margin:18px 0 0">MR Digital Solutions · ' + CONTACT + '</p></div></div>';
  MailApp.sendEmail(d.email, sujet, intro + ' ' + code + '\n\n' + fin + '\n\nMR Digital Solutions', { htmlBody: html, name: nom, replyTo: CONTACT });
}

function envoyerContact(d) {
  const lignes = [
    ['Nom', d.nom], ['E-mail', d.email], ['Téléphone', d.tel || '—'], ['Projet', d.projet || '—'],
  ];
  const texte = 'Nouveau message depuis le site MR Digital Solutions.\n\n' +
    lignes.map((l) => l[0] + ' : ' + l[1]).join('\n') + '\n\nMessage :\n' + d.message +
    '\n\nRépondez simplement à cet e-mail pour lui écrire.';
  MailApp.sendEmail({ to: CONTACT, replyTo: d.email, name: 'Site MR Digital Solutions', subject: 'Contact site : ' + d.nom + ' (' + (d.projet || 'Autre') + ')', body: texte, htmlBody: htmlContact(d, new Date()) });
}

/* Mail de contact aux couleurs du site mrdigitalsolutions.fr (fond clair, bleu et nuit du logo) */
function htmlContact(d, quand) {
  const SITE = 'https://mrdigitalsolutions.fr';
  const POLICE = "'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const TITRE = "'Bricolage Grotesque','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const encre = '#11151c', bleu = '#1d6ff2', nuit = '#0b2a66', gris = '#556072', ligne = '#e1e7f1', papier = '#f7f9fc';
  const tel = String(d.tel || '').replace(/[^\d+]/g, '');
  const telWa = tel.replace(/^\+/, '').replace(/^0(\d{9})$/, '33$1');
  const date = Utilities.formatDate(quand, 'Europe/Paris', "dd/MM/yyyy 'à' HH:mm");
  const sujetRep = encodeURIComponent('Re : votre demande sur mrdigitalsolutions.fr');
  const bouton = (href, txt, fond, coul, bord) =>
    '<a href="' + href + '" style="display:inline-block;margin:0 8px 10px 0;padding:13px 22px;border-radius:999px;background:' + fond + ';color:' + coul + ';border:1.5px solid ' + bord + ';font:700 15px ' + POLICE + ';text-decoration:none">' + txt + '</a>';
  const info = (k, v, lien) =>
    '<tr><td style="padding:11px 0;border-top:1px solid ' + ligne + ';color:' + gris + ';font-size:14px;width:110px;vertical-align:top">' + k + '</td>' +
    '<td style="padding:11px 0;border-top:1px solid ' + ligne + ';font-weight:600;font-size:15px;color:' + encre + '">' +
    (lien ? '<a href="' + lien + '" style="color:' + bleu + ';text-decoration:none">' + echap(v) + '</a>' : echap(v)) + '</td></tr>';
  return '<!DOCTYPE html><html lang="fr"><body style="margin:0;padding:0;background:' + papier + '">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:' + papier + '"><tr><td align="center" style="padding:28px 14px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:' + POLICE + ';color:' + encre + '">' +
    // En-tête : logo
    '<tr><td style="padding:4px 6px 22px"><a href="' + SITE + '"><img src="' + SITE + '/img/logo-mrds.png" width="180" alt="MR Digital Solutions" style="display:block;width:180px;height:auto;border:0"></a></td></tr>' +
    // Carte
    '<tr><td style="background:#ffffff;border:1px solid ' + ligne + ';border-top:6px solid ' + bleu + ';border-radius:28px">' +
    '<div style="padding:30px 30px 26px">' +
    '<div style="display:inline-block;padding:6px 14px;border-radius:999px;background:#e8f0fe;color:' + nuit + ';font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase">Nouveau message · ' + echap(d.projet || 'Autre') + '</div>' +
    '<h1 style="margin:18px 0 4px;font:800 30px/1.1 ' + TITRE + ';letter-spacing:-.02em;color:' + encre + '">' + echap(d.nom) + '</h1>' +
    '<p style="margin:0 0 22px;color:' + gris + ';font-size:14px">vous a écrit depuis le formulaire du site, le ' + date + '.</p>' +
    '<div style="background:' + papier + ';border:1px solid ' + ligne + ';border-left:4px solid ' + bleu + ';border-radius:16px;padding:18px 20px;font-size:16px;line-height:1.6;white-space:pre-wrap;color:' + encre + '">' + echap(d.message) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 24px;border-collapse:collapse">' +
    info('E-mail', d.email, 'mailto:' + d.email) +
    info('Téléphone', d.tel || '—', tel ? 'tel:' + tel : '') +
    info('Projet', d.projet || '—') +
    '</table>' +
    bouton('mailto:' + echap(d.email) + '?subject=' + sujetRep, 'Répondre par e-mail', bleu, '#ffffff', bleu) +
    (telWa ? bouton('https://wa.me/' + telWa, 'WhatsApp', '#ffffff', encre, ligne) + bouton('tel:' + tel, 'Appeler', '#ffffff', encre, ligne) : '') +
    '<p style="margin:12px 0 0;color:' + gris + ';font-size:13px">Astuce : le bouton « Répondre » de votre messagerie écrit directement à ' + echap(d.email) + '.</p>' +
    '</div></td></tr>' +
    // Pied
    '<tr><td align="center" style="padding:22px 10px 6px;color:' + gris + ';font-size:12px;line-height:1.6">' +
    '<strong style="color:' + nuit + ';letter-spacing:.04em">MR DIGITAL SOLUTIONS</strong><br>' +
    'SIREN 834 059 453<br>' +
    '<a href="' + SITE + '" style="color:' + bleu + ';text-decoration:none">mrdigitalsolutions.fr</a> · ' + CONTACT +
    '</td></tr></table></td></tr></table></body></html>';
}
