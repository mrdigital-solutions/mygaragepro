// MyGarage Pro – activation de l'appli.
// L'adresse de l'abonnement ne suffit pas : il faut le code envoyé à cette adresse. L'appareil reçoit alors
// une preuve, qu'il présente pour les vérifications suivantes. Sans preuve, l'état d'un abonnement n'est pas donné.
import { verifierAcces, ENTETES } from './verifier.js';
import { demanderCode, empreinte, json, normEmail, nouveauJeton, refusCode } from './sync.js';

export async function routeLicence(req, env, chemin) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: ENTETES });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  try {
    const corps = (await req.json()) || {};
    const email = normEmail(corps.email);
    if (chemin === '/licence/code') return await demanderCode(env, corps, 'activation');
    if (chemin === '/licence/activer') {
      const refus = await refusCode(env, email, corps.code);
      if (refus) return refus;
      const etat = await verifierAcces(env, email), preuve = nouveauJeton();
      await env.DB.prepare('INSERT INTO activations (empreinte, email, cree) VALUES (?, ?, ?)').bind(await empreinte(preuve), email, Date.now()).run();
      return json({ ...etat, preuve });
    }
    if (chemin !== '/') return json({ ok: false }, 404);
    const preuve = String(corps.preuve || '');
    const a = /^[0-9a-f]{64}$/.test(preuve) && await env.DB.prepare('SELECT email FROM activations WHERE empreinte = ?').bind(await empreinte(preuve)).first();
    // « erreur » : les appareils activés avant cette version gardent leur dernier état connu, sans se bloquer
    if (!a || a.email !== email) return json({ ok: false, statut: 'erreur', erreur: 'preuve' }, 401);
    return json(await verifierAcces(env, email));
  } catch (e) {
    console.error(chemin, e.message);
    return json({ ok: false, statut: 'erreur' }, 502);
  }
}
