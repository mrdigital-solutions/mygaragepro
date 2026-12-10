// Version en ligne (Cloudflare Workers). La clé se règle avec :
//   npx wrangler secret put STRIPE_CLE
import { verifierAbonnement, ENTETES } from './verifier.js';

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: ENTETES });
    if (req.method !== 'POST') return new Response('{"ok":false}', { status: 405, headers: ENTETES });
    try {
      const { email } = await req.json();
      const res = await verifierAbonnement(email, env.STRIPE_CLE);
      return new Response(JSON.stringify(res), { headers: ENTETES });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, statut: 'erreur' }), { status: 502, headers: ENTETES });
    }
  },
};
