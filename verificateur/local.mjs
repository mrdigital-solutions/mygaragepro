// Vérificateur sur le PC, pour les tests : node verificateur/local.mjs
// Lit la clé dans verificateur/.env (STRIPE_CLE=rk_test_...), fichier jamais enregistré dans git.
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { verifierAbonnement, ENTETES } from './verifier.js';

const env = fs.readFileSync(fileURLToPath(new URL('./.env', import.meta.url)), 'utf8');
const CLE = (env.match(/^STRIPE_CLE=(.+)$/m) || [])[1]?.trim();
if (!CLE) { console.error('STRIPE_CLE manquante dans verificateur/.env'); process.exit(1); }
if (!/^(rk|sk)_test_/.test(CLE)) { console.error('Ici on ne met qu’une clé de TEST (rk_test_ ou sk_test_).'); process.exit(1); }

const PORT = 8831;
http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, ENTETES); return res.end(); }
  if (req.method !== 'POST') { res.writeHead(405, ENTETES); return res.end('{"ok":false}'); }
  let corps = '';
  for await (const morceau of req) corps += morceau;
  try {
    const r = await verifierAbonnement(JSON.parse(corps || '{}').email, CLE);
    console.log(new Date().toLocaleTimeString(), r.statut);
    res.writeHead(200, ENTETES); res.end(JSON.stringify(r));
  } catch (e) {
    console.error(e.message);
    res.writeHead(502, ENTETES); res.end('{"ok":false,"statut":"erreur"}');
  }
}).listen(PORT, '127.0.0.1', () => console.log('Vérificateur de test sur http://localhost:' + PORT));
