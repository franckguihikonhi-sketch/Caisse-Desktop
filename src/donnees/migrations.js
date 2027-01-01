'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

/**
 * Evolutions du schema, dans l'ordre. La base retient celle qu'elle a atteinte
 * dans PRAGMA user_version : une caisse deja installee chez un commerçant
 * rattrape les etapes qui lui manquent, sans perdre ses ventes.
 *
 * Une migration publiee ne se modifie plus jamais : les bases qui l'ont deja
 * appliquee ne la rejoueraient pas. Un changement de schema est une migration
 * de plus.
 *
 * schema.sql est l'etape 1 et reste la forme d'origine des tables ; pour lire
 * le schema courant, il faut le lire avec les etapes suivantes.
 */
const MIGRATIONS = [
  {
    version: 1,
    intitule: 'Tables d origine',
    appliquer(base) {
      base.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    },
  },
  {
    version: 2,
    intitule: 'Code-barres des articles',
    appliquer(base) {
      base.exec(`
        ALTER TABLE articles ADD COLUMN code_barres TEXT;

        -- Unicite seulement sur les articles qui en portent un : un catalogue
        -- ou plusieurs articles n'ont pas encore de code-barres reste valide.
        CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_code_barres
          ON articles (code_barres) WHERE code_barres IS NOT NULL;
      `);
    },
  },
  {
    version: 3,
    intitule: 'Tiers, credits, caisse et mouvements de stock',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS clients (
          id              INTEGER PRIMARY KEY,
          code            TEXT    NOT NULL UNIQUE,
          nom             TEXT    NOT NULL,
          telephone       TEXT,
          adresse         TEXT,
          email           TEXT,
          plafond_credit  INTEGER NOT NULL DEFAULT 0 CHECK (plafond_credit >= 0),
          actif           INTEGER NOT NULL DEFAULT 1,
          cree_le         TEXT    NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_clients_nom ON clients (nom);

        CREATE TABLE IF NOT EXISTS fournisseurs (
          id              INTEGER PRIMARY KEY,
          code            TEXT    NOT NULL UNIQUE,
          nom             TEXT    NOT NULL,
          telephone       TEXT,
          adresse         TEXT,
          email           TEXT,
          actif           INTEGER NOT NULL DEFAULT 1,
          cree_le         TEXT    NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_fournisseurs_nom ON fournisseurs (nom);

        CREATE TABLE IF NOT EXISTS sessions_caisse (
          id                    INTEGER PRIMARY KEY,
          statut                TEXT    NOT NULL CHECK (statut IN ('ouverte', 'fermee')),
          ouverte_le            TEXT    NOT NULL,
          ouvert_par_id         INTEGER NOT NULL REFERENCES utilisateurs (id),
          fond_ouverture        INTEGER NOT NULL CHECK (fond_ouverture >= 0),
          note_ouverture        TEXT,
          fermee_le             TEXT,
          fermee_par_id         INTEGER REFERENCES utilisateurs (id),
          fond_fermeture        INTEGER CHECK (fond_fermeture >= 0),
          total_theorique       INTEGER,
          ecart                 INTEGER,
          note_fermeture        TEXT
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_caisse_ouverte
          ON sessions_caisse (statut) WHERE statut = 'ouverte';

        ALTER TABLE ventes ADD COLUMN caisse_id INTEGER REFERENCES sessions_caisse (id);
        ALTER TABLE ventes ADD COLUMN client_id INTEGER REFERENCES clients (id);
        ALTER TABLE ventes ADD COLUMN paiement_credit INTEGER NOT NULL DEFAULT 0
          CHECK (paiement_credit IN (0, 1));

        CREATE INDEX IF NOT EXISTS idx_ventes_caisse ON ventes (caisse_id);
        CREATE INDEX IF NOT EXISTS idx_ventes_client ON ventes (client_id);
        CREATE INDEX IF NOT EXISTS idx_ventes_credit ON ventes (paiement_credit);

        CREATE TABLE IF NOT EXISTS creances_clients (
          id              INTEGER PRIMARY KEY,
          client_id       INTEGER NOT NULL REFERENCES clients (id),
          vente_id        INTEGER REFERENCES ventes (id),
          numero          TEXT    NOT NULL UNIQUE,
          date_creation   TEXT    NOT NULL,
          date_echeance   TEXT,
          libelle         TEXT    NOT NULL,
          montant_initial INTEGER NOT NULL CHECK (montant_initial >= 0),
          solde           INTEGER NOT NULL CHECK (solde >= 0),
          statut          TEXT    NOT NULL CHECK (statut IN ('ouverte', 'partielle', 'reglee', 'annulee')),
          anterieure      INTEGER NOT NULL DEFAULT 0,
          note            TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_creances_clients_client ON creances_clients (client_id);
        CREATE INDEX IF NOT EXISTS idx_creances_clients_statut ON creances_clients (statut);

        CREATE TABLE IF NOT EXISTS reglements_clients (
          id              INTEGER PRIMARY KEY,
          creance_id      INTEGER NOT NULL REFERENCES creances_clients (id),
          date_reglement  TEXT    NOT NULL,
          montant         INTEGER NOT NULL CHECK (montant > 0),
          mode_paiement   TEXT    NOT NULL CHECK (mode_paiement IN ('especes', 'mobile', 'carte')),
          reference       TEXT,
          utilisateur_id  INTEGER REFERENCES utilisateurs (id),
          caisse_id       INTEGER REFERENCES sessions_caisse (id),
          note            TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_reglements_clients_creance ON reglements_clients (creance_id);
        CREATE INDEX IF NOT EXISTS idx_reglements_clients_caisse ON reglements_clients (caisse_id);

        CREATE TABLE IF NOT EXISTS dettes_fournisseurs (
          id              INTEGER PRIMARY KEY,
          fournisseur_id  INTEGER NOT NULL REFERENCES fournisseurs (id),
          numero          TEXT    NOT NULL UNIQUE,
          date_creation   TEXT    NOT NULL,
          date_echeance   TEXT,
          libelle         TEXT    NOT NULL,
          montant_initial INTEGER NOT NULL CHECK (montant_initial >= 0),
          solde           INTEGER NOT NULL CHECK (solde >= 0),
          statut          TEXT    NOT NULL CHECK (statut IN ('ouverte', 'partielle', 'reglee', 'annulee')),
          anterieure      INTEGER NOT NULL DEFAULT 0,
          note            TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_dettes_fournisseurs_fournisseur ON dettes_fournisseurs (fournisseur_id);
        CREATE INDEX IF NOT EXISTS idx_dettes_fournisseurs_statut ON dettes_fournisseurs (statut);

        CREATE TABLE IF NOT EXISTS reglements_fournisseurs (
          id              INTEGER PRIMARY KEY,
          dette_id        INTEGER NOT NULL REFERENCES dettes_fournisseurs (id),
          date_reglement  TEXT    NOT NULL,
          montant         INTEGER NOT NULL CHECK (montant > 0),
          mode_paiement   TEXT    NOT NULL CHECK (mode_paiement IN ('especes', 'mobile', 'carte')),
          reference       TEXT,
          utilisateur_id  INTEGER REFERENCES utilisateurs (id),
          caisse_id       INTEGER REFERENCES sessions_caisse (id),
          note            TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_reglements_fournisseurs_dette ON reglements_fournisseurs (dette_id);
        CREATE INDEX IF NOT EXISTS idx_reglements_fournisseurs_caisse ON reglements_fournisseurs (caisse_id);

        CREATE TABLE IF NOT EXISTS mouvements_stock (
          id              INTEGER PRIMARY KEY,
          article_id      INTEGER NOT NULL REFERENCES articles (id),
          date_mouvement  TEXT    NOT NULL,
          type            TEXT    NOT NULL CHECK (type IN ('entree', 'sortie', 'retour', 'ajustement')),
          quantite        INTEGER NOT NULL CHECK (quantite != 0),
          stock_avant     INTEGER NOT NULL,
          stock_apres     INTEGER NOT NULL CHECK (stock_apres >= 0),
          motif           TEXT    NOT NULL,
          reference       TEXT,
          utilisateur_id  INTEGER REFERENCES utilisateurs (id),
          fournisseur_id  INTEGER REFERENCES fournisseurs (id),
          vente_id        INTEGER REFERENCES ventes (id)
        );

        CREATE INDEX IF NOT EXISTS idx_mouvements_stock_article ON mouvements_stock (article_id, date_mouvement DESC);
        CREATE INDEX IF NOT EXISTS idx_mouvements_stock_date ON mouvements_stock (date_mouvement);

        INSERT INTO mouvements_stock (article_id, date_mouvement, type, quantite, stock_avant, stock_apres, motif)
          SELECT id, strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime'), 'entree', stock, 0, stock,
                 'Stock repris a la migration'
          FROM articles WHERE stock > 0;
      `);
    },
  },
  {
    version: 4,
    intitule: 'Conditionnement piece carton strict',
    appliquer(base) {
      base.exec(`
        ALTER TABLE articles ADD COLUMN pieces_par_carton INTEGER NOT NULL DEFAULT 1
          CHECK (pieces_par_carton >= 1);
        ALTER TABLE articles ADD COLUMN prix_carton INTEGER
          CHECK (prix_carton IS NULL OR prix_carton >= 0);
        ALTER TABLE articles ADD COLUMN code_barres_carton TEXT;
        ALTER TABLE articles ADD COLUMN vente_piece INTEGER NOT NULL DEFAULT 1
          CHECK (vente_piece IN (0, 1));
        ALTER TABLE articles ADD COLUMN vente_carton INTEGER NOT NULL DEFAULT 0
          CHECK (vente_carton IN (0, 1));

        CREATE UNIQUE INDEX IF NOT EXISTS idx_articles_code_barres_carton
          ON articles (code_barres_carton) WHERE code_barres_carton IS NOT NULL;

        ALTER TABLE lignes_vente ADD COLUMN unite_vente TEXT NOT NULL DEFAULT 'piece'
          CHECK (unite_vente IN ('piece', 'carton'));
        ALTER TABLE lignes_vente ADD COLUMN facteur_stock INTEGER NOT NULL DEFAULT 1
          CHECK (facteur_stock >= 1);

        ALTER TABLE mouvements_stock ADD COLUMN unite_mouvement TEXT NOT NULL DEFAULT 'piece'
          CHECK (unite_mouvement IN ('piece', 'carton'));
        ALTER TABLE mouvements_stock ADD COLUMN facteur_stock INTEGER NOT NULL DEFAULT 1
          CHECK (facteur_stock >= 1);
        ALTER TABLE mouvements_stock ADD COLUMN quantite_unites INTEGER;

        UPDATE mouvements_stock SET quantite_unites = quantite WHERE quantite_unites IS NULL;
      `);
    },
  },
  {
    version: 5,
    intitule: 'Achats marchandises et liaison stock',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS achats (
          id                 INTEGER PRIMARY KEY,
          numero             TEXT    NOT NULL UNIQUE,
          date_achat         TEXT    NOT NULL,
          fournisseur_id     INTEGER NOT NULL REFERENCES fournisseurs (id),
          utilisateur_id     INTEGER REFERENCES utilisateurs (id),
          caisse_id          INTEGER REFERENCES sessions_caisse (id),
          dette_id           INTEGER REFERENCES dettes_fournisseurs (id),
          reference_document TEXT,
          mode_reglement     TEXT    NOT NULL CHECK (mode_reglement IN ('especes', 'mobile', 'carte', 'credit')),
          total_brut         INTEGER NOT NULL CHECK (total_brut >= 0),
          total_ht           INTEGER NOT NULL CHECK (total_ht >= 0),
          total_tva          INTEGER NOT NULL CHECK (total_tva >= 0),
          total_ttc          INTEGER NOT NULL CHECK (total_ttc >= 0),
          statut             TEXT    NOT NULL DEFAULT 'valide' CHECK (statut IN ('valide', 'annule')),
          note               TEXT,
          annule_le          TEXT,
          motif_annulation   TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_achats_date ON achats (date_achat);
        CREATE INDEX IF NOT EXISTS idx_achats_fournisseur ON achats (fournisseur_id, date_achat DESC);
        CREATE INDEX IF NOT EXISTS idx_achats_dette ON achats (dette_id);

        CREATE TABLE IF NOT EXISTS lignes_achat (
          id                  INTEGER PRIMARY KEY,
          achat_id            INTEGER NOT NULL REFERENCES achats (id) ON DELETE CASCADE,
          article_id          INTEGER NOT NULL REFERENCES articles (id),
          reference           TEXT    NOT NULL,
          designation         TEXT    NOT NULL,
          unite_achat         TEXT    NOT NULL CHECK (unite_achat IN ('piece', 'carton')),
          facteur_stock       INTEGER NOT NULL CHECK (facteur_stock >= 1),
          quantite            INTEGER NOT NULL CHECK (quantite > 0),
          quantite_stock      INTEGER NOT NULL CHECK (quantite_stock > 0),
          prix_achat_unitaire INTEGER NOT NULL CHECK (prix_achat_unitaire >= 0),
          taux_tva            REAL    NOT NULL CHECK (taux_tva >= 0),
          total_ttc           INTEGER NOT NULL CHECK (total_ttc >= 0)
        );

        CREATE INDEX IF NOT EXISTS idx_lignes_achat_achat ON lignes_achat (achat_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_achat_article ON lignes_achat (article_id);

        ALTER TABLE mouvements_stock ADD COLUMN achat_id INTEGER REFERENCES achats (id);
        CREATE INDEX IF NOT EXISTS idx_mouvements_stock_achat ON mouvements_stock (achat_id);
      `);
    },
  },
  {
    version: 6,
    intitule: 'Prix achat sur fiche article',
    appliquer(base) {
      base.exec(`
        ALTER TABLE articles ADD COLUMN prix_achat_piece INTEGER
          CHECK (prix_achat_piece IS NULL OR prix_achat_piece >= 0);
        ALTER TABLE articles ADD COLUMN prix_achat_carton INTEGER
          CHECK (prix_achat_carton IS NULL OR prix_achat_carton >= 0);

        UPDATE articles
          SET prix_achat_piece = (
            SELECT lignes_achat.prix_achat_unitaire
              FROM lignes_achat
              JOIN achats ON achats.id = lignes_achat.achat_id
             WHERE lignes_achat.article_id = articles.id
               AND lignes_achat.unite_achat = 'piece'
               AND achats.statut = 'valide'
             ORDER BY achats.date_achat DESC, achats.id DESC, lignes_achat.id DESC
             LIMIT 1
          );

        UPDATE articles
          SET prix_achat_carton = (
            SELECT lignes_achat.prix_achat_unitaire
              FROM lignes_achat
              JOIN achats ON achats.id = lignes_achat.achat_id
             WHERE lignes_achat.article_id = articles.id
               AND lignes_achat.unite_achat = 'carton'
               AND achats.statut = 'valide'
             ORDER BY achats.date_achat DESC, achats.id DESC, lignes_achat.id DESC
             LIMIT 1
          );
      `);
    },
  },
  {
    version: 7,
    intitule: 'Retours articles chez fournisseur',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS retours_fournisseurs (
          id                    INTEGER PRIMARY KEY,
          numero                TEXT    NOT NULL UNIQUE,
          date_retour           TEXT    NOT NULL,
          fournisseur_id        INTEGER NOT NULL REFERENCES fournisseurs (id),
          achat_id              INTEGER NOT NULL REFERENCES achats (id),
          dette_id              INTEGER REFERENCES dettes_fournisseurs (id),
          utilisateur_id        INTEGER REFERENCES utilisateurs (id),
          reference_document    TEXT,
          total_ttc             INTEGER NOT NULL CHECK (total_ttc >= 0),
          montant_deduit_dette  INTEGER NOT NULL DEFAULT 0 CHECK (montant_deduit_dette >= 0),
          montant_avoir         INTEGER NOT NULL DEFAULT 0 CHECK (montant_avoir >= 0),
          statut                TEXT    NOT NULL DEFAULT 'valide' CHECK (statut IN ('valide', 'annule')),
          note                  TEXT,
          annule_le             TEXT,
          motif_annulation      TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_retours_fournisseurs_date ON retours_fournisseurs (date_retour);
        CREATE INDEX IF NOT EXISTS idx_retours_fournisseurs_achat ON retours_fournisseurs (achat_id);
        CREATE INDEX IF NOT EXISTS idx_retours_fournisseurs_fournisseur ON retours_fournisseurs (fournisseur_id, date_retour DESC);
        CREATE INDEX IF NOT EXISTS idx_retours_fournisseurs_dette ON retours_fournisseurs (dette_id);

        CREATE TABLE IF NOT EXISTS lignes_retour_fournisseur (
          id                  INTEGER PRIMARY KEY,
          retour_id           INTEGER NOT NULL REFERENCES retours_fournisseurs (id) ON DELETE CASCADE,
          ligne_achat_id      INTEGER NOT NULL REFERENCES lignes_achat (id),
          article_id          INTEGER NOT NULL REFERENCES articles (id),
          reference           TEXT    NOT NULL,
          designation         TEXT    NOT NULL,
          unite_retour        TEXT    NOT NULL CHECK (unite_retour IN ('piece', 'carton')),
          facteur_stock       INTEGER NOT NULL CHECK (facteur_stock >= 1),
          quantite            INTEGER NOT NULL CHECK (quantite > 0),
          quantite_stock      INTEGER NOT NULL CHECK (quantite_stock > 0),
          prix_achat_unitaire INTEGER NOT NULL CHECK (prix_achat_unitaire >= 0),
          total_ttc           INTEGER NOT NULL CHECK (total_ttc >= 0)
        );

        CREATE INDEX IF NOT EXISTS idx_lignes_retour_retour ON lignes_retour_fournisseur (retour_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_retour_ligne_achat ON lignes_retour_fournisseur (ligne_achat_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_retour_article ON lignes_retour_fournisseur (article_id);

        ALTER TABLE mouvements_stock ADD COLUMN retour_fournisseur_id INTEGER REFERENCES retours_fournisseurs (id);
        CREATE INDEX IF NOT EXISTS idx_mouvements_stock_retour_fournisseur
          ON mouvements_stock (retour_fournisseur_id);
      `);
    },
  },
  {
    version: 8,
    intitule: 'Retours articles clients',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS retours_clients (
          id                      INTEGER PRIMARY KEY,
          numero                  TEXT    NOT NULL UNIQUE,
          date_retour             TEXT    NOT NULL,
          vente_id                INTEGER NOT NULL REFERENCES ventes (id),
          client_id               INTEGER REFERENCES clients (id),
          creance_id              INTEGER REFERENCES creances_clients (id),
          utilisateur_id          INTEGER REFERENCES utilisateurs (id),
          caisse_id               INTEGER REFERENCES sessions_caisse (id),
          reference_document      TEXT,
          mode_remboursement      TEXT    NOT NULL DEFAULT 'avoir'
            CHECK (mode_remboursement IN ('avoir', 'especes', 'mobile', 'carte')),
          total_ttc               INTEGER NOT NULL CHECK (total_ttc >= 0),
          montant_deduit_creance  INTEGER NOT NULL DEFAULT 0 CHECK (montant_deduit_creance >= 0),
          montant_rembourse       INTEGER NOT NULL DEFAULT 0 CHECK (montant_rembourse >= 0),
          montant_avoir           INTEGER NOT NULL DEFAULT 0 CHECK (montant_avoir >= 0),
          statut                  TEXT    NOT NULL DEFAULT 'valide' CHECK (statut IN ('valide', 'annule')),
          note                    TEXT,
          annule_le               TEXT,
          motif_annulation        TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_retours_clients_date ON retours_clients (date_retour);
        CREATE INDEX IF NOT EXISTS idx_retours_clients_vente ON retours_clients (vente_id);
        CREATE INDEX IF NOT EXISTS idx_retours_clients_client ON retours_clients (client_id, date_retour DESC);
        CREATE INDEX IF NOT EXISTS idx_retours_clients_creance ON retours_clients (creance_id);
        CREATE INDEX IF NOT EXISTS idx_retours_clients_caisse ON retours_clients (caisse_id);

        CREATE TABLE IF NOT EXISTS lignes_retour_client (
          id                  INTEGER PRIMARY KEY,
          retour_id           INTEGER NOT NULL REFERENCES retours_clients (id) ON DELETE CASCADE,
          ligne_vente_id      INTEGER NOT NULL REFERENCES lignes_vente (id),
          article_id          INTEGER NOT NULL REFERENCES articles (id),
          reference           TEXT    NOT NULL,
          designation         TEXT    NOT NULL,
          unite_retour        TEXT    NOT NULL CHECK (unite_retour IN ('piece', 'carton')),
          facteur_stock       INTEGER NOT NULL CHECK (facteur_stock >= 1),
          quantite            INTEGER NOT NULL CHECK (quantite > 0),
          quantite_stock      INTEGER NOT NULL CHECK (quantite_stock > 0),
          prix_unitaire       INTEGER NOT NULL CHECK (prix_unitaire >= 0),
          total_ttc           INTEGER NOT NULL CHECK (total_ttc >= 0)
        );

        CREATE INDEX IF NOT EXISTS idx_lignes_retour_client_retour ON lignes_retour_client (retour_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_retour_client_ligne_vente ON lignes_retour_client (ligne_vente_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_retour_client_article ON lignes_retour_client (article_id);

        ALTER TABLE mouvements_stock ADD COLUMN retour_client_id INTEGER REFERENCES retours_clients (id);
        CREATE INDEX IF NOT EXISTS idx_mouvements_stock_retour_client
          ON mouvements_stock (retour_client_id);
      `);
    },
  },
  {
    version: 9,
    intitule: 'Marge commerciale par ligne de vente',
    appliquer(base) {
      base.exec(`
        ALTER TABLE lignes_vente ADD COLUMN prix_achat_unitaire INTEGER NOT NULL DEFAULT 0
          CHECK (prix_achat_unitaire >= 0);
        ALTER TABLE lignes_vente ADD COLUMN marge_totale INTEGER NOT NULL DEFAULT 0;

        -- Les ventes deja presentes recoivent une marge estimee depuis les prix
        -- d'achat actuels de l'article. Les nouvelles ventes enregistrent le cout
        -- au moment exact du passage en caisse.
        UPDATE lignes_vente
           SET prix_achat_unitaire = COALESCE((
             SELECT CASE
               WHEN COALESCE(lignes_vente.unite_vente, 'piece') = 'carton' THEN
                 COALESCE(
                   articles.prix_achat_carton,
                   articles.prix_achat_piece * COALESCE(lignes_vente.facteur_stock, articles.pieces_par_carton, 1)
                 )
               ELSE
                 COALESCE(
                   articles.prix_achat_piece,
                   CASE
                     WHEN articles.prix_achat_carton IS NOT NULL
                      AND COALESCE(articles.pieces_par_carton, 1) > 0
                     THEN CAST(ROUND(1.0 * articles.prix_achat_carton / articles.pieces_par_carton) AS INTEGER)
                   END
                 )
             END
             FROM articles WHERE articles.id = lignes_vente.article_id
           ), 0);

        UPDATE lignes_vente
           SET marge_totale = total_ttc - (prix_achat_unitaire * quantite);
      `);
    },
  },
  {
    version: 10,
    intitule: 'Verrou base contre stock negatif',
    appliquer(base) {
      base.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_articles_stock_non_negatif_insert
        BEFORE INSERT ON articles
        WHEN NEW.stock < 0
        BEGIN
          SELECT RAISE(ABORT, 'Stock negatif interdit.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_articles_stock_non_negatif_update
        BEFORE UPDATE OF stock ON articles
        WHEN NEW.stock < 0
        BEGIN
          SELECT RAISE(ABORT, 'Stock negatif interdit.');
        END;
      `);
    },
  },
  {
    version: 11,
    intitule: 'Profils de permissions utilisateurs',
    appliquer(base) {
      base.exec(`
        ALTER TABLE utilisateurs ADD COLUMN profil TEXT;
        UPDATE utilisateurs SET profil = role WHERE profil IS NULL;
        CREATE INDEX IF NOT EXISTS idx_utilisateurs_profil ON utilisateurs (profil);
      `);
    },
  },
  {
    version: 12,
    intitule: 'Journal audit general',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS journal_audit (
          id               INTEGER PRIMARY KEY,
          date_action      TEXT    NOT NULL,
          utilisateur_id   INTEGER REFERENCES utilisateurs (id),
          utilisateur_nom  TEXT,
          utilisateur_role TEXT,
          action           TEXT    NOT NULL,
          entite           TEXT    NOT NULL,
          entite_id        INTEGER,
          resume           TEXT,
          details_json     TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_journal_audit_date ON journal_audit (date_action DESC);
        CREATE INDEX IF NOT EXISTS idx_journal_audit_action ON journal_audit (action, date_action DESC);
        CREATE INDEX IF NOT EXISTS idx_journal_audit_entite ON journal_audit (entite, entite_id);
        CREATE INDEX IF NOT EXISTS idx_journal_audit_utilisateur ON journal_audit (utilisateur_id, date_action DESC);
      `);
    },
  },
  {
    version: 13,
    intitule: 'Inventaire physique du stock',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS inventaires (
          id                INTEGER PRIMARY KEY,
          numero            TEXT    NOT NULL UNIQUE,
          date_inventaire   TEXT    NOT NULL,
          utilisateur_id    INTEGER REFERENCES utilisateurs (id),
          statut            TEXT    NOT NULL CHECK (statut IN ('applique')),
          note              TEXT,
          total_lignes      INTEGER NOT NULL DEFAULT 0,
          total_ecarts      INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS lignes_inventaire (
          id              INTEGER PRIMARY KEY,
          inventaire_id   INTEGER NOT NULL REFERENCES inventaires (id) ON DELETE CASCADE,
          article_id      INTEGER NOT NULL REFERENCES articles (id),
          reference       TEXT    NOT NULL,
          designation     TEXT    NOT NULL,
          stock_theorique INTEGER NOT NULL CHECK (stock_theorique >= 0),
          stock_compte    INTEGER NOT NULL CHECK (stock_compte >= 0),
          ecart           INTEGER NOT NULL,
          mouvement_id    INTEGER REFERENCES mouvements_stock (id),
          UNIQUE (inventaire_id, article_id)
        );

        CREATE INDEX IF NOT EXISTS idx_inventaires_date ON inventaires (date_inventaire DESC);
        CREATE INDEX IF NOT EXISTS idx_lignes_inventaire_inventaire ON lignes_inventaire (inventaire_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_inventaire_article ON lignes_inventaire (article_id);
      `);
    },
  },
  {
    version: 14,
    intitule: 'Changement obligatoire du mot de passe standard',
    appliquer(base) {
      ajouterColonneSiAbsente(
        base, 'utilisateurs', 'doit_changer_mot_de_passe', 'INTEGER NOT NULL DEFAULT 0'
      );
      marquerAccesStandardAChanger(base);
    },
  },
  {
    version: 15,
    intitule: 'Photo de l article pour le poste de caisse',
    appliquer(base) {
      ajouterColonneSiAbsente(base, 'articles', 'image', 'TEXT');
    },
  },
  {
    version: 16,
    intitule: 'Articles non stockables et familles de carte',
    appliquer(base) {
      // Un plat prepare se vend sans stock a decompter ; une biere, non.
      ajouterColonneSiAbsente(base, 'articles', 'suivi_stock', 'INTEGER NOT NULL DEFAULT 1');
      ajouterColonneSiAbsente(base, 'articles', 'categorie', 'TEXT');
    },
  },
  {
    version: 17,
    intitule: 'Notes de table : commandes ouvertes avant encaissement',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS notes_table (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          numero TEXT NOT NULL UNIQUE,
          libelle TEXT NOT NULL,
          statut TEXT NOT NULL DEFAULT 'ouverte',
          ouverte_le TEXT NOT NULL,
          ouverte_par_id INTEGER REFERENCES utilisateurs (id),
          fermee_le TEXT,
          fermee_par_id INTEGER REFERENCES utilisateurs (id),
          vente_id INTEGER REFERENCES ventes (id),
          motif_annulation TEXT,
          note TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_notes_table_statut ON notes_table (statut, ouverte_le);

        CREATE TABLE IF NOT EXISTS lignes_note (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          note_id INTEGER NOT NULL REFERENCES notes_table (id) ON DELETE CASCADE,
          article_id INTEGER REFERENCES articles (id),
          reference TEXT NOT NULL,
          designation TEXT NOT NULL,
          prix_unitaire INTEGER NOT NULL,
          quantite INTEGER NOT NULL,
          unite_vente TEXT NOT NULL DEFAULT 'piece',
          facteur_stock INTEGER NOT NULL DEFAULT 1,
          taux_tva REAL NOT NULL DEFAULT 0,
          remise_pourcent REAL NOT NULL DEFAULT 0,
          ajoutee_le TEXT NOT NULL,
          ajoutee_par_id INTEGER REFERENCES utilisateurs (id)
        );
        CREATE INDEX IF NOT EXISTS idx_lignes_note_note ON lignes_note (note_id);
      `);
    },
  },
  {
    version: 18,
    intitule: 'Suivi des envois en cuisine et au bar',
    appliquer(base) {
      ajouterColonneSiAbsente(base, 'lignes_note', 'envoyee_le', 'TEXT');
      ajouterColonneSiAbsente(base, 'lignes_note', 'quantite_envoyee', 'INTEGER NOT NULL DEFAULT 0');
    },
  },
  {
    version: 19,
    intitule: 'Portrait des comptes sur l ecran de connexion',
    appliquer(base) {
      ajouterColonneSiAbsente(base, 'utilisateurs', 'avatar', 'TEXT');
    },
  },
  {
    version: 20,
    intitule: 'Depenses de marche et ventilation par poste',
    appliquer(base) {
      base.exec(`
        CREATE TABLE IF NOT EXISTS postes_depense (
          code TEXT PRIMARY KEY,
          libelle TEXT NOT NULL,
          compte TEXT,
          matiere INTEGER NOT NULL DEFAULT 0,
          ordre INTEGER NOT NULL DEFAULT 0,
          aide TEXT,
          actif INTEGER NOT NULL DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS depenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          numero TEXT NOT NULL UNIQUE,
          date_depense TEXT NOT NULL,
          libelle TEXT,
          beneficiaire TEXT,
          mode_reglement TEXT NOT NULL DEFAULT 'especes',
          montant INTEGER NOT NULL,
          caisse_id INTEGER REFERENCES sessions_caisse (id),
          utilisateur_id INTEGER REFERENCES utilisateurs (id),
          statut TEXT NOT NULL DEFAULT 'validee',
          annulee_le TEXT,
          motif_annulation TEXT,
          note TEXT,
          cree_le TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_depenses_date ON depenses (date_depense);
        CREATE INDEX IF NOT EXISTS idx_depenses_caisse ON depenses (caisse_id);

        CREATE TABLE IF NOT EXISTS lignes_depense (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          depense_id INTEGER NOT NULL REFERENCES depenses (id) ON DELETE CASCADE,
          poste TEXT NOT NULL,
          libelle TEXT,
          montant INTEGER NOT NULL,
          automatique INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_lignes_depense_depense ON lignes_depense (depense_id);
        CREATE INDEX IF NOT EXISTS idx_lignes_depense_poste ON lignes_depense (poste);

        CREATE TABLE IF NOT EXISTS mots_ventilation (
          mot TEXT PRIMARY KEY,
          poste TEXT NOT NULL,
          origine TEXT NOT NULL DEFAULT 'livre'
        );
      `);

      // Postes et vocabulaire livres avec le logiciel. Ils sont poses ici une
      // fois pour toutes : l'exploitant qui les modifie ne les verra pas
      // revenir a la mise a jour suivante.
      const ventilation = require('../metier/ventilation');
      const poserPoste = base.prepare(
        'INSERT OR IGNORE INTO postes_depense (code, libelle, compte, matiere, ordre, aide, actif) ' +
          'VALUES (?, ?, ?, ?, ?, ?, 1)'
      );
      for (const poste of ventilation.POSTES) {
        poserPoste.run(poste.code, poste.libelle, poste.compte, poste.matiere ? 1 : 0, poste.ordre, poste.aide);
      }
      const poserMot = base.prepare(
        "INSERT OR IGNORE INTO mots_ventilation (mot, poste, origine) VALUES (?, ?, 'livre')"
      );
      for (const entree of ventilation.dictionnaireLivre()) poserMot.run(entree.mot, entree.poste);
    },
  },
  {
    version: 21,
    intitule: 'Cloture de periode et rattachement des ventes a leur achat',
    appliquer(base) {
      base.exec(`
        -- Une periode arretee : ses chiffres ne bougent plus.
        CREATE TABLE IF NOT EXISTS clotures (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          numero TEXT NOT NULL UNIQUE,
          du TEXT NOT NULL,
          au TEXT NOT NULL,
          statut TEXT NOT NULL DEFAULT 'fermee',
          methode TEXT NOT NULL DEFAULT 'fifo',
          cloture_le TEXT NOT NULL,
          cloture_par_id INTEGER REFERENCES utilisateurs (id),
          rouverte_le TEXT,
          rouverte_par_id INTEGER REFERENCES utilisateurs (id),
          motif_reouverture TEXT,
          note TEXT,
          totaux_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_clotures_periode ON clotures (du, au);
        CREATE INDEX IF NOT EXISTS idx_clotures_statut ON clotures (statut);

        -- Chaque quantite vendue rattachee au lot d'achat qui l'a fournie.
        -- Une fois ecrite, la ligne ne se recalcule plus : c'est elle qui fait
        -- foi, meme si une facture ancienne est saisie plus tard.
        CREATE TABLE IF NOT EXISTS affectations_vente_achat (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          cloture_id INTEGER NOT NULL REFERENCES clotures (id) ON DELETE CASCADE,
          ligne_vente_id INTEGER NOT NULL REFERENCES lignes_vente (id),
          vente_id INTEGER NOT NULL REFERENCES ventes (id),
          vente_numero TEXT,
          date_vente TEXT NOT NULL,
          ligne_achat_id INTEGER REFERENCES lignes_achat (id),
          achat_id INTEGER REFERENCES achats (id),
          achat_numero TEXT,
          date_achat TEXT,
          article_id INTEGER REFERENCES articles (id),
          reference TEXT,
          designation TEXT,
          quantite_stock INTEGER NOT NULL,
          cout_unitaire INTEGER NOT NULL DEFAULT 0,
          cout_total INTEGER NOT NULL DEFAULT 0,
          chiffre_affaires INTEGER NOT NULL DEFAULT 0,
          benefice INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_affectations_cloture ON affectations_vente_achat (cloture_id);
        CREATE INDEX IF NOT EXISTS idx_affectations_ligne_vente ON affectations_vente_achat (ligne_vente_id);
        CREATE INDEX IF NOT EXISTS idx_affectations_ligne_achat ON affectations_vente_achat (ligne_achat_id);
      `);
    },
  },
  {
    version: 22,
    intitule: 'Impression directe sur l imprimante par defaut',
    appliquer(base) {
      // Les bases deja en service portent encore l'ancien reglage, qui ouvrait
      // une boite de dialogue a chaque ticket. Une caisse n'a pas le temps de
      // confirmer une impression devant le client : on bascule en direct. Le
      // reglage reste modifiable dans Reglages > Impression.
      base.prepare("UPDATE parametres SET valeur = 'oui' WHERE cle = 'impression.silencieuse'").run();
      base.prepare(
        "INSERT INTO parametres (cle, valeur) SELECT 'impression.silencieuse', 'oui' " +
        "WHERE NOT EXISTS (SELECT 1 FROM parametres WHERE cle = 'impression.silencieuse')"
      ).run();
    },
  },
  {
    version: 23,
    intitule: 'Plusieurs clients sur la meme table',
    appliquer(base) {
      // Jusqu'ici une note ETAIT une table : son nom servait des deux cotes.
      // Une grande table occupee par deux groupes etait donc impossible. On
      // separe les deux idees : la table ou l on est assis, et le nom du
      // groupe qui paiera son addition.
      base.exec('ALTER TABLE notes_table ADD COLUMN table_libelle TEXT');
      // Les notes deja ouvertes restent seules sur leur table.
      base.prepare('UPDATE notes_table SET table_libelle = libelle WHERE table_libelle IS NULL').run();
      base.exec(
        'CREATE INDEX IF NOT EXISTS idx_notes_table_place ON notes_table (statut, table_libelle)'
      );
    },
  },
  {
    version: 24,
    intitule: 'Payé mais encore assis : la table se libere a part',
    appliquer(base) {
      // Jusqu'ici, encaisser liberait la table dans le meme geste. Or les
      // clients ne se levent pas au moment de payer : la table paraissait
      // libre alors que quatre personnes y etaient encore. On separe le
      // paiement de la liberation de la place.
      base.exec('ALTER TABLE notes_table ADD COLUMN liberee_le TEXT');
      // Tout ce qui est deja ferme est evidemment libere : sans cela, les
      // tables de toutes les soirees passees paraitraient encore occupees.
      base.prepare(
        "UPDATE notes_table SET liberee_le = COALESCE(fermee_le, ouverte_le) " +
          "WHERE statut <> 'ouverte' AND liberee_le IS NULL"
      ).run();
    },
  },
  {
    version: 25,
    intitule: 'Encaisser libere la table, sans exception',
    appliquer(base) {
      // L'essai « paye mais encore assis » laissait des tables orange que
      // personne ne libererait jamais : a l'ecran, une salle pleine de
      // fantomes. On revient a la regle simple et previsible - l'addition
      // payee rend la table - et on debloque d'un coup celles qui etaient
      // restees prises.
      base.prepare(
        'UPDATE notes_table SET liberee_le = COALESCE(fermee_le, ouverte_le) ' +
          "WHERE statut <> 'ouverte' AND liberee_le IS NULL"
      ).run();
    },
  },
  {
    version: 26,
    intitule: 'La cuisine compte ses matieres, plus ses plats',
    appliquer(base) {
      // Un plat ne se stocke pas : le poisson braise n'existe pas avant la
      // commande. Ce que le maquis achete et compte, ce sont les matieres -
      // poissons, pondeuses, escargots, cabri. Une fiche par plat dit ce que
      // chaque portion consomme, et la vente retire la matiere toute seule.
      base.exec(`
        CREATE TABLE IF NOT EXISTS matieres_cuisine (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          nom TEXT NOT NULL,
          unite TEXT NOT NULL DEFAULT 'piece',
          stock REAL NOT NULL DEFAULT 0,
          seuil_alerte REAL NOT NULL DEFAULT 0,
          prix_unitaire REAL NOT NULL DEFAULT 0,
          actif INTEGER NOT NULL DEFAULT 1,
          creee_le TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_matieres_nom
          ON matieres_cuisine (nom COLLATE NOCASE);

        CREATE TABLE IF NOT EXISTS mouvements_matiere (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          matiere_id INTEGER NOT NULL REFERENCES matieres_cuisine (id) ON DELETE CASCADE,
          date_mouvement TEXT NOT NULL,
          type TEXT NOT NULL,
          quantite REAL NOT NULL,
          stock_avant REAL NOT NULL,
          stock_apres REAL NOT NULL,
          prix_unitaire REAL,
          motif TEXT,
          reference TEXT,
          vente_id INTEGER,
          utilisateur_id INTEGER REFERENCES utilisateurs (id)
        );
        CREATE INDEX IF NOT EXISTS idx_mouv_matiere_matiere
          ON mouvements_matiere (matiere_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_mouv_matiere_reference
          ON mouvements_matiere (reference);

        CREATE TABLE IF NOT EXISTS fiches_plat (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          article_id INTEGER NOT NULL REFERENCES articles (id) ON DELETE CASCADE,
          matiere_id INTEGER NOT NULL REFERENCES matieres_cuisine (id) ON DELETE CASCADE,
          quantite REAL NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_fiche_plat_couple
          ON fiches_plat (article_id, matiere_id);
      `);

      // Les plats cessent d'etre stockables. Leur ancien compteur de portions
      // etait une fausse piste : il affichait « epuise » sur des plats que la
      // cuisine pouvait tres bien preparer.
      //
      // Trois precautions, parce qu'une migration ne se rejoue pas :
      //  - rien hors du mode restaurant, sinon une boutique verrait tout son
      //    stock cesser d'etre suivi ;
      //  - rien sur un article sans famille, qu'on ne peut pas classer ;
      //  - on eteint le suivi mais on n'efface aucune quantite, pour que
      //    l'exploitant retrouve ses chiffres s'il rallume le suivi.
      const mode = base
        .prepare("SELECT valeur FROM parametres WHERE cle = 'activite.mode'")
        .get();
      if (mode?.valeur !== 'restaurant') return;

      const service = require('../metier/service-salle');
      const reglage = base
        .prepare("SELECT valeur FROM parametres WHERE cle = 'restaurant.familles_bar'")
        .get();
      const famillesBar = service.listeFamilles(reglage?.valeur ?? '');
      const eteindre = base.prepare('UPDATE articles SET suivi_stock = 0 WHERE id = ?');
      for (const article of base.prepare('SELECT id, categorie FROM articles').all()) {
        const famille = String(article.categorie ?? '').trim();
        if (!famille) continue;
        if (service.destinationLigne({ categorie: famille }, famillesBar) === 'cuisine') {
          eteindre.run(article.id);
        }
      }
    },
  },
  {
    version: 27,
    intitule: 'Choix de la matiere a la commande, et decompte des la saisie',
    appliquer(base) {
      // Une brochette peut etre au cabri, au poulet ou au poisson. La fiche
      // porte donc deux sortes de lignes : celles qui entrent toujours dans
      // le plat, et celles qui sont proposees au choix a la commande.
      base.exec('ALTER TABLE fiches_plat ADD COLUMN choix INTEGER NOT NULL DEFAULT 0');

      // La matiere retenue est inscrite sur la commande : le bon de cuisine
      // doit dire « Brochette (Cabri) », et l'annulation doit savoir quoi
      // rendre a la reserve.
      base.exec('ALTER TABLE lignes_note ADD COLUMN matiere_id INTEGER');
      base.exec('ALTER TABLE lignes_vente ADD COLUMN matiere_id INTEGER');

      // Les commandes deja ouvertes n'ont rien consomme sous l'ancienne
      // regle - la matiere sortait a l'encaissement. On les marque pour que
      // leur encaissement continue de decompter, sans quoi la reserve
      // resterait haute sur les tables en cours ce soir-la.
      base.exec('ALTER TABLE notes_table ADD COLUMN cuisine_decomptee INTEGER NOT NULL DEFAULT 1');
      base.prepare(
        "UPDATE notes_table SET cuisine_decomptee = 0 WHERE statut = 'ouverte'"
      ).run();
    },
  },
  {
    version: 28,
    intitule: 'Fin de la cloture de periode',
    appliquer(base) {
      // L'exploitant ne veut plus arreter ses periodes : une vieille vente
      // doit rester corrigeable sans demander la permission a personne. Les
      // tables de cloture partent avec le mecanisme.
      base.exec('DROP TABLE IF EXISTS affectations_vente_achat');
      base.exec('DROP TABLE IF EXISTS clotures');
    },
  },
  {
    version: 29,
    intitule: 'Un plat avec fiche de matieres ne se stocke plus',
    appliquer(base) {
      // La version 26 avait eteint le suivi des plats d'apres leur famille.
      // Ce critere ne vaut pas partout : certains exploitants rangent toute
      // leur carte dans une seule famille, et des bieres se seraient
      // retrouvees sans stock. Le critere sur : des qu'un article porte une
      // fiche de matieres, c'est une recette, donc rien a compter.
      //
      // Le compteur de portions est remis a zero en meme temps : laisse en
      // place, il ferait croire a une reserve de plats qui n'existe pas.
      base.exec(
        'UPDATE articles SET suivi_stock = 0, seuil_alerte = 0, stock = 0 ' +
          'WHERE id IN (SELECT DISTINCT article_id FROM fiches_plat)'
      );
    },
  },
  {
    version: 30,
    intitule: 'Prix modifiable pendant la vente, et demi-portion',
    appliquer(base) {
      // Deux demandes de la salle, un seul mecanisme : une ligne peut porter
      // un prix different de celui de la carte.
      //  - le prix libre : la patronne fait un geste commercial au client ;
      //  - la demi-portion : un enfant mange une demi assiette.
      // On garde le prix de la carte a cote (prix_catalogue) pour que
      // l'historique dise toujours de combien on s'est ecarte.
      base.exec('ALTER TABLE lignes_note ADD COLUMN prix_catalogue INTEGER');
      base.exec('ALTER TABLE lignes_note ADD COLUMN demi INTEGER NOT NULL DEFAULT 0');
      base.exec('ALTER TABLE lignes_vente ADD COLUMN prix_catalogue INTEGER');
      base.exec('ALTER TABLE lignes_vente ADD COLUMN demi INTEGER NOT NULL DEFAULT 0');
      base.exec('UPDATE lignes_note SET prix_catalogue = prix_unitaire WHERE prix_catalogue IS NULL');
      base.exec('UPDATE lignes_vente SET prix_catalogue = prix_unitaire WHERE prix_catalogue IS NULL');
    },
  },
  {
    version: 31,
    intitule: 'La composition retenue a la commande',
    appliquer(base) {
      // La fiche dit ce qu'un plat contient d'habitude. La commande dit ce
      // qu'il contient aujourd'hui : sans attieke pour ce client-la, avec une
      // part de viande en plus pour celui-ci. Le serveur voit la liste des
      // matieres au moment ou il pose le plat et coche ce qui entre vraiment
      // dans l'assiette ; on range son choix a cote de la ligne, en JSON,
      // pour que la reserve baisse de ce qui a vraiment ete pris et que le
      // bon de cuisine le dise.
      base.exec('ALTER TABLE lignes_note ADD COLUMN composition TEXT');
      base.exec('ALTER TABLE lignes_vente ADD COLUMN composition TEXT');
    },
  },
  {
    version: 32,
    intitule: 'Une reserve de cuisine ne descend plus sous zero',
    appliquer(base) {
      // « Quand c'est fini en reserve, c'est fini, et il faut approvisionner. »
      // Les compteurs negatifs herites de l'ancien fonctionnement ne veulent
      // rien dire : personne ne doit un demi-poisson a personne. On les
      // ramene a zero, l'etat « Fini » dit alors la verite et le marche du
      // jour repart d'une base saine. L'historique des mouvements, lui, n'est
      // pas touche : il garde la trace de ce qui s'est passe.
      base.exec('UPDATE matieres_cuisine SET stock = 0 WHERE stock < 0');
    },
  },
  {
    version: 33,
    intitule: 'Wave, MTN et Orange comptes separement',
    appliquer(base) {
      // « Mobile money » en bloc ne sert a rien au moment de rapprocher les
      // comptes : il faut savoir ce qui est tombe sur Wave, sur MTN et sur
      // Orange. La famille reste dans mode_paiement, telle que la base l'a
      // toujours controlee ; le reseau exact se range a cote. Les tickets
      // deja encaisses prennent leur famille comme canal : on n'invente pas
      // un reseau qu'ils n'ont jamais porte.
      // Une base neuve nait deja avec la colonne : on ne la rajoute que
      // lorsqu'elle manque vraiment.
      if (!colonneExiste(base, 'ventes', 'canal_paiement')) {
        base.exec('ALTER TABLE ventes ADD COLUMN canal_paiement TEXT');
      }
      base.exec('UPDATE ventes SET canal_paiement = mode_paiement WHERE canal_paiement IS NULL');
    },
  },
  {
    version: 34,
    intitule: 'Addition remise au client, ticket mis en attente',
    appliquer(base) {
      /* Le serveur pose l'addition sur la table, puis va servir ailleurs :
         la caisse doit se liberer sans rien encaisser, et garder la trace
         que le papier est parti. Une table dont l'addition est remise
         attend son argent - le patron veut la reconnaitre d'un coup d'oeil
         sur le plan de salle. */
      if (!colonneExiste(base, 'notes_table', 'addition_le')) {
        base.exec('ALTER TABLE notes_table ADD COLUMN addition_le TEXT');
      }
    },
  },
];

/** Colonnes attendues par le code actuel, quelle que soit l'histoire de la base. */
const COLONNES_ATTENDUES = Object.freeze([
  { table: 'utilisateurs', colonne: 'doit_changer_mot_de_passe', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'articles', colonne: 'image', definition: 'TEXT' },
  { table: 'articles', colonne: 'suivi_stock', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { table: 'articles', colonne: 'categorie', definition: 'TEXT' },
  { table: 'lignes_note', colonne: 'envoyee_le', definition: 'TEXT' },
  { table: 'lignes_note', colonne: 'composition', definition: 'TEXT' },
  { table: 'lignes_vente', colonne: 'composition', definition: 'TEXT' },
  { table: 'ventes', colonne: 'canal_paiement', definition: 'TEXT' },
  { table: 'lignes_note', colonne: 'quantite_envoyee', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'utilisateurs', colonne: 'avatar', definition: 'TEXT' },
  { table: 'notes_table', colonne: 'table_libelle', definition: 'TEXT' },
  { table: 'notes_table', colonne: 'liberee_le', definition: 'TEXT' },
  { table: 'notes_table', colonne: 'addition_le', definition: 'TEXT' },
  { table: 'fiches_plat', colonne: 'choix', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'lignes_note', colonne: 'matiere_id', definition: 'INTEGER' },
  { table: 'lignes_vente', colonne: 'matiere_id', definition: 'INTEGER' },
  { table: 'notes_table', colonne: 'cuisine_decomptee', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { table: 'lignes_note', colonne: 'prix_catalogue', definition: 'INTEGER' },
  { table: 'lignes_note', colonne: 'demi', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'lignes_vente', colonne: 'prix_catalogue', definition: 'INTEGER' },
  { table: 'lignes_vente', colonne: 'demi', definition: 'INTEGER NOT NULL DEFAULT 0' },
]);

function tableExiste(base, table) {
  return Boolean(
    base.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  );
}

function colonneExiste(base, table, colonne) {
  if (!tableExiste(base, table)) return false;
  return base.prepare('PRAGMA table_info(' + table + ')').all()
    .some((ligne) => ligne.name === colonne);
}

function ajouterColonneSiAbsente(base, table, colonne, definition) {
  if (!tableExiste(base, table) || colonneExiste(base, table, colonne)) return false;
  base.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + colonne + ' ' + definition + ';');
  return true;
}

/**
 * N'impose le changement que si le compte livre a encore le mot de passe CIV.
 * Une entreprise qui l'a deja remplace ne doit pas etre derangee.
 */
function marquerAccesStandardAChanger(base) {
  const compte = base
    .prepare("SELECT id, empreinte, sel FROM utilisateurs WHERE identifiant = 'civ'")
    .get();
  if (!compte) return false;

  const empreinteLivree = crypto.scryptSync('CIV', compte.sel, 64).toString('hex');
  if (empreinteLivree !== compte.empreinte) return false;

  base.prepare('UPDATE utilisateurs SET doit_changer_mot_de_passe = 1 WHERE id = ?').run(compte.id);
  return true;
}

/**
 * Filet de securite : une base venue d'une autre installation, ou d'une version
 * dont le numero de palier est plus avance, peut ne pas avoir recu une colonne
 * que le code attend. Plutot que de refuser la connexion avec un message
 * technique, on remet la colonne manquante en place au demarrage.
 */
/**
 * Le schema complet, tel qu'il doit etre : on construit une base neuve en
 * memoire et on lit ce qu'elle contient. Aucune liste a tenir a jour a la
 * main, donc aucune chance qu'elle prenne du retard sur les migrations.
 */
let schemaDeReference = null;

function schemaAttendu() {
  if (schemaDeReference) return schemaDeReference;
  const { BaseSqlite } = require('./sqlite');
  const temoin = new BaseSqlite(':memory:');
  const precedent = constructionReference;
  constructionReference = true;
  try {
    migrer(temoin);
    schemaDeReference = temoin
      .prepare(
        "SELECT type, name, sql FROM sqlite_master " +
          "WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' " +
          "AND type IN ('table', 'index', 'trigger', 'view')"
      )
      .all()
      .map((objet) => ({ type: objet.type, nom: objet.name, sql: objet.sql }));
  } finally {
    constructionReference = precedent;
    temoin.close();
  }
  return schemaDeReference;
}

/**
 * Recree les tables et index absents.
 *
 * Une migration qui echoue a mi-chemin est annulee en bloc par SQLite, mais
 * le numero de palier, lui, avance quand meme : la base se croit a jour alors
 * qu'il lui manque une table. L'ecran concerne s'ouvre alors sur un
 * « no such table ». Le logiciel remet donc d'office les objets manquants a
 * chaque ouverture, au lieu d'attendre qu'un ecran se casse.
 *
 * Aucune donnee n'est touchee : on ne cree que ce qui n'existe pas.
 */
function reparerObjetsManquants(base) {
  const presents = new Set(
    base
      .prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
      .all()
      .map((objet) => objet.name)
  );
  const recrees = [];
  // Les tables d'abord : un index ne peut pas preceder sa table.
  const ordre = { table: 0, view: 1, index: 2, trigger: 3 };
  for (const objet of [...schemaAttendu()].sort((a, b) => ordre[a.type] - ordre[b.type])) {
    if (presents.has(objet.nom)) continue;
    try {
      base.exec(objet.sql);
      recrees.push(objet.nom);
    } catch (_erreur) {
      // Un objet qu'on n'arrive pas a recreer ne doit pas empecher la caisse
      // d'ouvrir : les autres ecrans continuent de fonctionner.
    }
  }
  return recrees;
}

/** Remet les colonnes que le code d'aujourd'hui attend, sans toucher aux donnees. */
function reparerColonnesAttendues(base) {
  const reparees = [];
  for (const attendue of COLONNES_ATTENDUES) {
    if (ajouterColonneSiAbsente(base, attendue.table, attendue.colonne, attendue.definition)) {
      reparees.push(attendue.table + '.' + attendue.colonne);
      if (attendue.colonne === 'doit_changer_mot_de_passe') marquerAccesStandardAChanger(base);
    }
  }
  return reparees;
}

function reparerSchema(base) {
  const reparees = reparerColonnesAttendues(base);
  for (const nom of reparerObjetsManquants(base)) reparees.push(nom);
  return reparees;
}

/**
 * Un palier peut etre deja en place alors que le numero de version ne le dit
 * pas : sauvegarde restauree depuis un autre poste, fichier copie a la main,
 * base recuperee apres incident. Rejouer la migration echoue alors sur une
 * colonne ou un index deja present. Ce n'est pas une raison pour refuser
 * d'ouvrir la caisse un matin de marche : on enregistre le palier et on
 * continue.
 */
const DEJA_EN_PLACE = /duplicate column name|already exists|existe deja/i;

/**
 * L'inverse : il MANQUE quelque chose.
 *
 * Une base peut arriver avec un palier avance et une table absente -
 * migration interrompue par une coupure de courant, fichier restaure a
 * moitie, copie prise pendant une ecriture. Le palier suivant tombe alors
 * sur « no such table: fiches_plat » et la caisse refuse de s'ouvrir, un
 * matin de service, avec toutes les donnees pourtant intactes a cote.
 *
 * Ce n'est pas acceptable : on remet l'objet manquant et on recommence.
 */
const OBJET_ABSENT = /no such table|no such column|no such index/i;

/* On ne repare pas pendant la construction du schema de reference : celle-ci
   migre deja une base neuve en memoire, et s'appeler soi-meme tournerait en
   rond jusqu'a epuiser la pile. */
let constructionReference = false;

/** Amene la base au dernier palier et rend le nombre d'etapes appliquees. */
function migrer(base) {
  const depart = base.pragma('user_version', { simple: true });
  let appliquees = 0;
  const rejoues = [];

  const reparees = [];

  const poser = (migration) => base.transaction(() => {
    migration.appliquer(base);
    // pragma n'accepte pas de parametre lie : la valeur vient de ce fichier,
    // jamais d'une saisie.
    base.pragma('user_version = ' + migration.version);
  })();

  for (const migration of MIGRATIONS) {
    if (migration.version <= depart) continue;
    try {
      poser(migration);
      appliquees += 1;
      continue;
    } catch (erreur) {
      const message = String(erreur.message);

      /* Il manque une table ou une colonne que ce palier attendait. On la
         remet en place, puis on rejoue le palier : la caisse doit ouvrir. */
      if (OBJET_ABSENT.test(message) && !constructionReference) {
        reparerObjetsManquants(base);
        reparerColonnesAttendues(base);
        reparees.push(migration.version);
        try {
          poser(migration);
          appliquees += 1;
          continue;
        } catch (secondEssai) {
          if (!DEJA_EN_PLACE.test(String(secondEssai.message))
            && !OBJET_ABSENT.test(String(secondEssai.message))) {
            throw secondEssai;
          }
          /* Le schema est maintenant complet ; seul le travail de reprise de
             donnees de ce palier n'a pas pu se faire. Mieux vaut une caisse
             qui ouvre qu'un ecran d'erreur : on avance le palier et on le
             note, la reparation finale passera derriere. */
          base.pragma('user_version = ' + migration.version);
          rejoues.push(migration.version);
          continue;
        }
      }

      if (!DEJA_EN_PLACE.test(message)) throw erreur;
      // SQLite a annule le palier en entier, y compris la partie qui manquait
      // vraiment. Avancer le numero sans rien d'autre laisserait une base
      // incomplete qui se croit a jour : on remet donc les objets absents.
      base.pragma('user_version = ' + migration.version);
      reparerObjetsManquants(base);
      rejoues.push(migration.version);
    }
  }
  return {
    depart,
    arrivee: base.pragma('user_version', { simple: true }),
    appliquees,
    rejoues,
    reparees,
  };
}

module.exports = { MIGRATIONS, migrer, reparerSchema, reparerObjetsManquants, reparerColonnesAttendues, schemaAttendu, colonneExiste, DERNIERE_VERSION: MIGRATIONS[MIGRATIONS.length - 1].version };
