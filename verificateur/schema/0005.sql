-- Une vente par fiche véhicule. Le numéro est réservé dans la même instruction.
CREATE TABLE IF NOT EXISTS factures (
  compte TEXT NOT NULL, vehicule TEXT NOT NULL, annee TEXT NOT NULL,
  numero INTEGER NOT NULL, jour TEXT NOT NULL, contenu TEXT NOT NULL,
  PRIMARY KEY(compte, vehicule), UNIQUE(compte, annee, numero)
);
CREATE TABLE IF NOT EXISTS historique (
  compte TEXT NOT NULL, cle TEXT NOT NULL, id TEXT NOT NULL,
  seq INTEGER NOT NULL, data TEXT, supprime INTEGER NOT NULL,
  date_archive TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(compte,seq)
);
CREATE INDEX IF NOT EXISTS historique_fiche ON historique(compte,cle,id,seq);
CREATE TRIGGER IF NOT EXISTS archiver_fiche BEFORE UPDATE ON fiches
BEGIN
  INSERT INTO historique(compte,cle,id,seq,data,supprime)
  VALUES(OLD.compte,OLD.cle,OLD.id,OLD.seq,OLD.data,OLD.supprime);
  DELETE FROM historique WHERE compte=OLD.compte AND cle=OLD.cle AND id=OLD.id
    AND seq <= (SELECT seq FROM historique WHERE compte=OLD.compte AND cle=OLD.cle AND id=OLD.id
                ORDER BY seq DESC LIMIT 1 OFFSET 20);
END;
