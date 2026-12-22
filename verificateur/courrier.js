// MyGarage Pro – envoi des e-mails aux clients depuis contact@mrdigitalsolutions.fr (boîte OVH, connexion chiffrée).
// Secret : SMTP_MDP = mot de passe de la boîte (npx wrangler secret put SMTP_MDP), saisi par l'éditeur, jamais dans le code.
// Sans ce secret, ou si OVH ne répond pas, le script Google envoie le même message depuis la Gmail.
const SERVEUR = 'ssl0.ovh.net', PORT = 465, DELAI_MS = 15_000;
const APPLI = 'https://appli.mrdigitalsolutions.fr/';
const CONTACT = 'contact@mrdigitalsolutions.fr';
const WHATSAPP = '06 68 13 97 51';

const echap = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dateFr = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');

/* ---------- Les messages (mêmes textes que dans email-bienvenue.gs) ---------- */
function bienvenue(d) {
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

  return { a: d.email, sujet, texte, html };
}

function copie(d) {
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
  return { a: CONTACT, sujet, texte };
}

function messageCode(d) {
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
  return { a: d.email, sujet: 'Votre code MyGarage Pro : ' + code, texte, html };
}

/* ---------- Mise en forme et envoi ---------- */
const base64 = (t) => { let s = ''; for (const o of new TextEncoder().encode(t)) s += String.fromCharCode(o); return btoa(s); };
const lignes = (b) => b.replace(/.{76}/g, '$&\r\n');
// Accents dans un en-tête ; les retours à la ligne sont retirés (un nom saisi ne peut pas ajouter d'en-tête)
function entete(t) {
  const mots = [];
  let mot = '';
  for (const c of String(t).replace(/[\r\n\0]+/g, ' ')) { if (new TextEncoder().encode(mot + c).length > 42) { mots.push(mot); mot = ''; } mot += c; }
  return [...mots, mot].map((m) => '=?UTF-8?B?' + base64(m) + '?=').join('\r\n ');
}
export function composer({ a, sujet, texte, html }) {
  const partie = (type, t) => `Content-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lignes(base64(t))}\r\n`;
  const lim = 'mgp-' + crypto.randomUUID();
  return [
    `From: ${entete('MyGarage Pro')} <${CONTACT}>`, `To: <${a}>`, `Subject: ${entete(sujet)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@mrdigitalsolutions.fr>`, 'MIME-Version: 1.0', '',
  ].join('\r\n') + (html
    ? `Content-Type: multipart/alternative; boundary="${lim}"\r\n\r\n--${lim}\r\n${partie('text/plain', texte)}--${lim}\r\n${partie('text/html', html)}--${lim}--\r\n`
    : partie('text/plain', texte));
}

// Envoie un message par la boîte OVH. « connecter » est remplacé pendant les essais.
export async function envoyerSmtp(mdp, message, connecter) {
  if (!/^[\x21-\x7e]+$/.test(message.a) || /[<>",;]/.test(message.a)) throw new Error('adresse');
  const connect = connecter || (await import('cloudflare:sockets')).connect;
  const prise = connect({ hostname: SERVEUR, port: PORT }, { secureTransport: 'on', allowHalfOpen: false });
  const lecteur = prise.readable.getReader(), plume = prise.writable.getWriter(), texte = new TextDecoder();
  let tampon = '', minuteur;
  // Une réponse tient sur une ou plusieurs lignes ; la dernière a une espace après le code
  const attendre = async (code, etape) => {
    for (;;) {
      const m = tampon.match(/^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\n/);
      if (m) {
        tampon = tampon.slice(m[0].length);
        if (m[1] !== String(code)) throw new Error('OVH, ' + etape + ' : ' + m[1]);
        return;
      }
      const { value, done } = await lecteur.read();
      if (done) throw new Error('OVH, ' + etape + ' : connexion coupée');
      tampon += texte.decode(value, { stream: true });
    }
  };
  const dire = (t) => plume.write(new TextEncoder().encode(t + '\r\n'));
  const echange = async () => {
    await attendre(220, 'accueil');
    await dire('EHLO mrdigitalsolutions.fr'); await attendre(250, 'EHLO');
    await dire('AUTH PLAIN ' + base64('\0' + CONTACT + '\0' + mdp)); await attendre(235, 'mot de passe');
    await dire(`MAIL FROM:<${CONTACT}>`); await attendre(250, 'expéditeur');
    await dire(`RCPT TO:<${message.a}>`); await attendre(250, 'destinataire');
    await dire('DATA'); await attendre(354, 'message');
    await dire(composer(message) + '.'); await attendre(250, 'envoi');
    await dire('QUIT').catch(() => {}); // déjà accepté : la suite n'a plus d'importance
  };
  try {
    await Promise.race([echange(), new Promise((_, non) => { minuteur = setTimeout(() => non(new Error('OVH : pas de réponse')), DELAI_MS); })]);
  } finally {
    clearTimeout(minuteur);
    Promise.resolve(prise.close()).catch(() => {});
  }
}

async function parGoogle(env, d) {
  const r = await fetch((env.MAIL_URL || '').trim(), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'follow', body: JSON.stringify({ secret: (env.MAIL_SECRET || '').trim(), ...d }),
  });
  const t = await r.text();
  if (!r.ok || !/"ok"\s*:\s*true/.test(t)) throw new Error('Script Google : ' + r.status + ' ' + t.slice(0, 200));
}
const motDePasse = (env) => (env.SMTP_MDP || '').replace(/[\r\n]+$/, '');

export async function envoyerCode(env, d) {
  const mdp = motDePasse(env);
  if (mdp) {
    try { return await envoyerSmtp(mdp, messageCode(d), env.CONNECTER); } catch (e) { console.error('contact@ indisponible, envoi par Google :', e.message); }
  }
  await parGoogle(env, { type: 'code', ...d });
}

// Bienvenue + copie à l'éditeur, une seule fois par inscription (Stripe peut renvoyer le même événement)
export async function envoyerBienvenue(env, d) {
  const mdp = motDePasse(env);
  if (mdp) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bienvenue:' + d.email.toLowerCase() + ':' + d.finEssai));
    const cle = [...new Uint8Array(h)].map((o) => o.toString(16).padStart(2, '0')).join('');
    if (!(await env.DB.prepare('INSERT INTO envois (cle, cree) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING cle').bind(cle, Date.now()).first())) return;
    try {
      await envoyerSmtp(mdp, bienvenue(d), env.CONNECTER);
      await envoyerSmtp(mdp, copie(d), env.CONNECTER).catch((e) => console.error('copie', e.message));
      return;
    } catch (e) {
      console.error('contact@ indisponible, envoi par Google :', e.message);
      await env.DB.prepare('DELETE FROM envois WHERE cle = ?').bind(cle).run();
    }
  }
  await parGoogle(env, d);
}
