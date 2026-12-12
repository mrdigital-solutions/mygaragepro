-- Formulaire de contact du site MR Digital Solutions : seulement l'empreinte de l'IP et l'heure, effacées après 24 h
CREATE TABLE IF NOT EXISTS contacts (ip TEXT NOT NULL, quand INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS contacts_ip ON contacts (ip, quand);
