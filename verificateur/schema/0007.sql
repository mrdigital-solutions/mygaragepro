-- Codes : 10 par jour au plus et par adresse
ALTER TABLE codes ADD COLUMN jour INTEGER;
ALTER TABLE codes ADD COLUMN codes_jour INTEGER NOT NULL DEFAULT 0;
-- Appareils : un nom lisible (« Chrome · Windows ») pour les reconnaître et les déconnecter à distance
ALTER TABLE appareils ADD COLUMN nom TEXT;
-- Livre de police : un numéro unique par véhicule, une suite par compte et par année d'achat
CREATE TABLE IF NOT EXISTS police (
  compte TEXT NOT NULL, vehicule TEXT NOT NULL, annee TEXT NOT NULL, numero INTEGER NOT NULL,
  PRIMARY KEY(compte, vehicule), UNIQUE(compte, annee, numero)
);
-- Activation de l'appli, prouvée par un code reçu à l'adresse de l'abonnement (empreinte du jeton seulement)
CREATE TABLE IF NOT EXISTS activations (
  empreinte TEXT PRIMARY KEY, email TEXT NOT NULL, cree INTEGER NOT NULL
);
