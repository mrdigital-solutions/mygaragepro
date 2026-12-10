-- Fiches synchronisées : une ligne par fiche (client, véhicule, dépense) ou par objet (société, compteurs)
CREATE TABLE IF NOT EXISTS fiches (
  compte TEXT NOT NULL,          -- e-mail de l'abonnement
  cle TEXT NOT NULL,             -- clients | vehicules | depenses | societe | compteurs
  id TEXT NOT NULL,
  data TEXT,                     -- JSON de la fiche (NULL si supprimée)
  supprime INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,          -- numéro d'ordre des modifications, par compte
  PRIMARY KEY (compte, cle, id)
);
CREATE INDEX IF NOT EXISTS fiches_seq ON fiches (compte, seq);

-- Codes de connexion envoyés par e-mail (10 minutes, 5 essais)
CREATE TABLE IF NOT EXISTS codes (
  email TEXT PRIMARY KEY, empreinte TEXT NOT NULL, expire INTEGER NOT NULL, essais INTEGER NOT NULL DEFAULT 0, cree INTEGER NOT NULL
);

-- Appareils connectés : seule l'empreinte du jeton est gardée
CREATE TABLE IF NOT EXISTS appareils (
  empreinte TEXT PRIMARY KEY, email TEXT NOT NULL, cree INTEGER NOT NULL, vu INTEGER NOT NULL
);

-- Dernière vérification de l'abonnement (évite d'interroger Stripe à chaque synchro)
CREATE TABLE IF NOT EXISTS abonnes (
  email TEXT PRIMARY KEY, ok INTEGER NOT NULL, verifie INTEGER NOT NULL
);
