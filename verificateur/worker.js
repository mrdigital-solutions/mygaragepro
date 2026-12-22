// Version en ligne (Cloudflare Workers). Les secrets se règlent avec :
//   npx wrangler secret put STRIPE_CLE              (clé restreinte : Customers + Subscriptions en lecture)
//   npx wrangler secret put STRIPE_WEBHOOK_SECRET   (whsec_… de la destination webhook Stripe)
//   npx wrangler secret put SMTP_MDP                (mot de passe de la boîte contact@ : e-mails aux clients)
//   npx wrangler secret put MAIL_URL                (adresse …/exec du script Google)
//   npx wrangler secret put MAIL_SECRET             (mot de passe partagé avec le script Google)
import { signatureValide, traiterEvenement } from './bienvenue.js';
import { routeSync } from './sync.js';
import { routeLicence } from './licence.js';
import { routeCoffre } from './coffre.js';
import { routeContact } from './contact.js';

export default {
  async fetch(req, env) {
    const chemin = new URL(req.url).pathname;
    // Synchronisation entre appareils
    if (chemin === '/sync' || chemin.startsWith('/sync/')) return routeSync(req, env, chemin);

    // Mot de passe oublié : clé de secours de l'appareil
    if (chemin.startsWith('/coffre/')) return routeCoffre(req, env, chemin);

    // Formulaire de contact du site MR Digital Solutions
    if (chemin === '/contact') return routeContact(req, env);

    // Stripe : nouvelle inscription → e-mail de bienvenue
    if (chemin === '/stripe') {
      if (req.method !== 'POST') return new Response('', { status: 405 });
      const corps = await req.text();
      if (!(await signatureValide(corps, req.headers.get('Stripe-Signature'), (env.STRIPE_WEBHOOK_SECRET || '').trim()))) {
        return new Response('signature invalide', { status: 400 });
      }
      let evt;
      try { evt = JSON.parse(corps); } catch { return new Response('json invalide', { status: 400 }); }
      try {
        const r = await traiterEvenement(evt, env);
        console.log(evt.id, r);
        return new Response(r);
      } catch (e) {
        console.error(evt.id, e.message);
        return new Response('erreur', { status: 500 }); // Stripe réessaiera plus tard
      }
    }

    // Appli : activation et vérification de l'abonnement
    return routeLicence(req, env, chemin);
  },
};
