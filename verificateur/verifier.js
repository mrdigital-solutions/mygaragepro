// MyGarage Pro – vérification d'un abonnement Stripe à partir d'une adresse e-mail.
// Partagé par worker.js (Cloudflare, en ligne) et local.mjs (tests sur le PC).
// La clé Stripe reste ici, côté serveur : elle n'est jamais envoyée à l'appli.

import { PRODUITS } from './bienvenue.js';

const STATUTS_OK = ['active', 'trialing'];
const STATUTS_GRACE = ['past_due']; // paiement en retard : Stripe relance, on laisse travailler

async function stripe(cle, chemin) {
  const r = await fetch('https://api.stripe.com/v1/' + chemin, {
    headers: { Authorization: 'Bearer ' + cle },
  });
  if (!r.ok) throw new Error('Stripe ' + r.status);
  return r.json();
}

export async function verifierAbonnement(email, cle) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, statut: 'email_invalide' };

  let meilleur = await meilleurAbonnement(cle, (await stripe(cle, 'customers?limit=10&email=' + encodeURIComponent(email))).data);
  if (!meilleur || !meilleur.rang) {
    const autre = await meilleurAbonnement(cle, await clientsAvecMajuscules(cle, email));
    if (autre && (!meilleur || autre.rang > meilleur.rang)) meilleur = autre;
  }
  if (!meilleur) return { ok: false, statut: 'aucun_abonnement' };
  return {
    ok: meilleur.rang > 0,
    statut: meilleur.statut,
    fin: meilleur.fin ? new Date(meilleur.fin * 1000).toISOString() : null,
    formule: meilleur.formule,
  };
}

// Le filtre « email » de Stripe tient compte des majuscules (Garage@… ≠ garage@…), pas sa recherche.
async function clientsAvecMajuscules(cle, email) {
  if (/["\\]/.test(email)) return [];
  try {
    const r = await stripe(cle, 'customers/search?limit=10&query=' + encodeURIComponent('email:"' + email + '"'));
    return r.data.filter((c) => String(c.email || '').toLowerCase() === email);
  } catch (e) { console.error('recherche client', e.message); return []; }
}

async function meilleurAbonnement(cle, clients) {
  let meilleur = null;
  for (const c of clients) {
    const abos = await stripe(cle, `subscriptions?limit=20&status=all&customer=${c.id}`);
    for (const a of abos.data) {
      const item = a.items && a.items.data && a.items.data[0];
      const produit = item && item.price && (item.price.product && item.price.product.id || item.price.product);
      if (!PRODUITS.includes(produit)) continue; // abonnements aux autres applis (Kapto…) ignorés
      const fin = (item && item.current_period_end) || a.current_period_end || a.trial_end || null;
      const rang = STATUTS_OK.includes(a.status) ? 2 : STATUTS_GRACE.includes(a.status) ? 1 : 0;
      if (!meilleur || rang > meilleur.rang || (rang === meilleur.rang && (fin || 0) > (meilleur.fin || 0))) {
        const p = item && item.price && item.price.recurring;
        meilleur = { rang, statut: a.status, fin, formule: p ? (p.interval === 'year' ? 'annuelle' : 'mensuelle') : '' };
      }
    }
  }
  return meilleur;
}

// Accès offert (table offerts), sinon abonnement Stripe
export async function verifierAcces(env, email) {
  const offert = await env.DB.prepare('SELECT 1 FROM offerts WHERE email = ?').bind(String(email || '').trim().toLowerCase()).first()
    .catch((e) => { console.error('offerts', e.message); return null; });
  return offert ? { ok: true, statut: 'offert', fin: null, formule: '' } : verifierAbonnement(email, env.STRIPE_CLE);
}

export const ENTETES = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};
