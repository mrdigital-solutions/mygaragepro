-- Un avoir intégral par facture, avec un numéro propre au compte et à l'année.
CREATE TABLE IF NOT EXISTS avoirs (
  compte TEXT NOT NULL, vehicule TEXT NOT NULL, annee TEXT NOT NULL,
  numero INTEGER NOT NULL, jour TEXT NOT NULL, motif TEXT NOT NULL,
  PRIMARY KEY(compte,vehicule), UNIQUE(compte,annee,numero),
  FOREIGN KEY(compte,vehicule) REFERENCES factures(compte,vehicule)
);
