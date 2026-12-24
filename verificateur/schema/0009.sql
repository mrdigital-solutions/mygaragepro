-- Employés qui travaillent depuis leur propre téléphone.
-- Droits relus à chaque échange : un changement ou un retrait compte tout de suite.
CREATE TABLE IF NOT EXISTS employes (
  compte TEXT NOT NULL,          -- e-mail de l'abonnement du garage
  id TEXT NOT NULL,              -- identifiant au hasard donné par l'appli
  nom TEXT NOT NULL,             -- prénom
  droits TEXT NOT NULL,          -- JSON : clients, vehicules, documents, ventes, compta
  cree INTEGER NOT NULL,
  PRIMARY KEY (compte, id)
);
-- Invitations : 24 heures, une seule fois, une par employé. Seule l'empreinte du code est gardée.
CREATE TABLE IF NOT EXISTS invitations (
  empreinte TEXT PRIMARY KEY, compte TEXT NOT NULL, employe TEXT NOT NULL, expire INTEGER NOT NULL, cree INTEGER NOT NULL,
  UNIQUE (compte, employe)
);
-- Téléphone d'un employé : son identifiant ici. Vide = appareil du propriétaire, comme avant.
ALTER TABLE appareils ADD COLUMN employe TEXT;
