// MyGarage Pro – e-mail de bienvenue après une inscription Stripe.
// Stripe appelle le vérificateur (…/stripe) à chaque paiement terminé (checkout.session.completed).
// On vérifie la signature Stripe, on garde seulement les abonnements MyGarage Pro,
// puis on demande au script Google de l'éditeur d'envoyer l'e-mail depuis son Gmail.
//
// Secrets (jamais dans le code) :
//   STRIPE_WEBHOOK_SECRET  whsec_…  (Stripe > Développeurs > Webhooks > la destination > Clé secrète de signature)
//   MAIL_URL               adresse du script Google (…/exec)
//   MAIL_SECRET            mot de passe partagé avec le script Google

// Produits MyGarage Pro (réel puis test) : les autres applis du compte Stripe sont ignorées.
export const PRODUITS = ['prod_Vmj1aBbUloDIL1', 'prod_VmdoTxmBKZAsrN'];
const TOLERANCE_S = 300; // signature valable 5 minutes

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function signatureValide(corps, entete, secret, maintenant = Date.now()) {
  if (!entete || !secret) return false;
  const parts = Object.fromEntries(entete.split(',').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
  const t = Number(parts.t);
  const v1 = entete.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  if (!t || !v1.length || Math.abs(maintenant / 1000 - t) > TOLERANCE_S) return false;
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const attendu = hex(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(`${t}.${corps}`)));
  return v1.some((s) => s.length === attendu.length && s === attendu);
}

async function stripe(cle, chemin) {
  const r = await fetch('https://api.stripe.com/v1/' + chemin, { headers: { Authorization: 'Bearer ' + cle } });
  if (!r.ok) throw new Error('Stripe ' + r.status);
  return r.json();
}

// Renvoie ce qui a été fait, pour les journaux : 'envoye', 'ignore:…'
export async function traiterEvenement(evt, env) {
  if (!evt || evt.type !== 'checkout.session.completed') return 'ignore:type';
  const s = evt.data && evt.data.object;
  if (!s || s.mode !== 'subscription' || !s.subscription) return 'ignore:pas_abonnement';

  const abo = await stripe(env.STRIPE_CLE, 'subscriptions/' + s.subscription);
  const item = abo.items && abo.items.data && abo.items.data[0];
  const produit = item && item.price && (item.price.product && item.price.product.id || item.price.product);
  if (!PRODUITS.includes(produit)) return 'ignore:autre_produit';

  const c = s.customer_details || {};
  const rec = item.price.recurring || {};
  const donnees = {
    secret: (env.MAIL_SECRET || '').trim(),
    email: c.email || s.customer_email || '',
    nom: c.name || '',
    entreprise: c.business_name || '',
    telephone: c.phone || '',
    formule: rec.interval === 'year' ? 'annuelle (290 € / an)' : 'mensuelle (29 € / mois)',
    finEssai: abo.trial_end ? new Date(abo.trial_end * 1000).toISOString() : '',
    test: !evt.livemode,
  };
  if (!donnees.email) return 'ignore:sans_email';

  const r = await fetch((env.MAIL_URL || '').trim(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(donnees), redirect: 'follow' });
  const texte = await r.text();
  if (!r.ok || !/"ok"\s*:\s*true/.test(texte)) throw new Error('Script Google : ' + r.status + ' ' + texte.slice(0, 200));
  return 'envoye';
}
