-- Accès offerts (sans abonnement Stripe). Les adresses ne sont jamais écrites dans le code (dépôt public) :
--   npx wrangler d1 execute mygaragepro-donnees --remote --command "INSERT INTO offerts (email, cree) VALUES ('…', 0)"
CREATE TABLE IF NOT EXISTS offerts (
  email TEXT PRIMARY KEY,   -- en minuscules
  cree INTEGER NOT NULL
);
