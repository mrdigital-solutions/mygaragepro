-- Mot de passe oublié : clé de secours de chaque appareil, et dernier code envoyé (empreinte seulement)
CREATE TABLE IF NOT EXISTS secours (
  id TEXT PRIMARY KEY,           -- identifiant au hasard du coffre de l'appareil
  email TEXT NOT NULL,
  cle TEXT NOT NULL,             -- inutile sans les données chiffrées de l'appareil
  cree INTEGER NOT NULL,
  code TEXT, code_expire INTEGER, code_cree INTEGER, essais INTEGER NOT NULL DEFAULT 0,
  jour INTEGER, codes_jour INTEGER NOT NULL DEFAULT 0
);
