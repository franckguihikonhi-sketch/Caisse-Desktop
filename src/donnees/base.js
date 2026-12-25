'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { BaseSqlite } = require('./sqlite');

const utilisateurs = require('./utilisateurs');
const { migrer, reparerSchema, DERNIERE_VERSION } = require('./migrations');
const preconfiguration = require('./preconfiguration');

const PARAMETRES_PAR_DEFAUT = {
  'boutique.nom': 'Ma boutique',
  'boutique.adresse': '',
  'boutique.telephone': '',
  'boutique.numeroContribuable': '',
  'tva.taux_par_defaut': '18',
  // Metier exerce : 'boutique' (revente) ou 'restaurant' (bar, maquis, cuisine).
  // Il ne change aucune donnee : il adapte l'interface et les valeurs par defaut.
  'activite.mode': 'boutique',
  // Familles servies au bar : tout le reste part en cuisine.
  'restaurant.familles_bar': 'Bieres, Sucreries, Boissons, Eaux, Vins, Alcools',
  // Tables de la salle, separees par des virgules. "Table 1-12" vaut douze
  // tables. Vide = pas de plan de salle, on ouvre les tables au nom libre.
  'restaurant.tables': 'Table 1-12',
  // Impression du ticket : largeur du rouleau, taille du texte, mode de rendu.
  'impression.largeur_mm': '58',
  'impression.taille_police': '12',
  'impression.mode': 'texte',
  'impression.silencieuse': 'oui',
  // Prise de commande en salle depuis un telephone. 0 = eteint, et c'est la
  // valeur livree : une caisse qui n'en a pas besoin n'ouvre pas de reseau.
  'salle.serveur_port': '0',
  // Deuxieme ecran tourne vers l'acheteur (caisses a double ecran).
  // 0 = eteint, et c'est la valeur livree : un poste a un seul ecran ne doit
  // rien afficher par-dessus la caisse.
  'affichage.ecran_client': '0',
  // Verrouillage automatique de la session apres inactivite, en minutes (0 = jamais).
  'securite.verrouillage_minutes': '10',
  // Numero d'ordre du prochain code-barres d'usage interne a attribuer.
  'codeBarres.prochain_interne': '1',
};

function horodatageFichier() {
  const maintenant = new Date();
  const deux = (n) => String(n).padStart(2, '0');
  const trois = (n) => String(n).padStart(3, '0');
  return String(maintenant.getFullYear()) + deux(maintenant.getMonth() + 1) + deux(maintenant.getDate()) +
    '-' + deux(maintenant.getHours()) + deux(maintenant.getMinutes()) + deux(maintenant.getSeconds()) +
    '-' + trois(maintenant.getMilliseconds());
}

function sqlTexte(valeur) {
  return "'" + String(valeur).replace(/'/g, "''") + "'";
}

function sauvegarderAvantMigration(base, chemin, versionActuelle) {
  const dossier = path.join(path.dirname(chemin), 'sauvegardes-auto');
  fs.mkdirSync(dossier, { recursive: true });
  const nom = path.basename(chemin, path.extname(chemin)) || 'caisse';
  const cible = path.join(
    dossier,
    nom + '-avant-migration-v' + versionActuelle + '-' + horodatageFichier() + '.db'
  );
  // VACUUM INTO produit une copie SQLite coherente, plus sure qu'une copie brute
  // si l'ancien fichier avait un journal WAL a consolider.
  base.exec('VACUUM INTO ' + sqlTexte(cible));
  return cible;
}

function verifierIntegrite(base) {
  const resultat = base.pragma('quick_check', { simple: true });
  if (resultat !== 'ok') {
    throw new Error('Controle integrite SQLite echoue : ' + resultat);
  }
}

/**
 * Ouvre la base et lui applique les migrations qui lui manquent. Passer
 * ':memory:' donne une base jetable, ce dont les tests se servent.
 */
function ouvrir(chemin, options = {}) {
  const persistant = chemin !== ':memory:';
  const fichierExistant = persistant && fs.existsSync(chemin);
  if (persistant) {
    fs.mkdirSync(path.dirname(chemin), { recursive: true });
  }
  const base = new BaseSqlite(chemin);
  base.pragma('busy_timeout = ' + (options.attenteVerrouMs ?? 15000));
  base.pragma(options.reseau ? 'journal_mode = DELETE' : 'journal_mode = WAL');
  base.pragma(options.reseau ? 'synchronous = FULL' : 'synchronous = NORMAL');
  base.pragma('locking_mode = NORMAL');
  base.pragma('foreign_keys = ON');

  const versionAvant = Number(base.pragma('user_version', { simple: true }) || 0);
  if (fichierExistant && versionAvant > 0 && versionAvant < DERNIERE_VERSION) {
    sauvegarderAvantMigration(base, chemin, versionAvant);
  }
  migrer(base);
  // Une base copiee depuis un autre poste, ou dont le palier a ete avance par
  // une variante du logiciel, peut manquer d'une colonne attendue ici.
  reparerSchema(base);
  verifierIntegrite(base);

  const poser = base.prepare(
    'INSERT INTO parametres (cle, valeur) VALUES (?, ?) ON CONFLICT (cle) DO NOTHING'
  );
  // Un installateur prepare pour une enseigne livre deja son nom, son metier
  // et ses tables. « DO NOTHING » protege les bases existantes : ces valeurs
  // ne servent qu'a la toute premiere ouverture.
  // `options.preconfiguration` sert aux essais : il evite de deposer un
  // fichier a la racine du depot, que les autres essais liraient au meme
  // moment puisqu'ils tournent en parallele.
  const fichierLivre = options.preconfiguration ?? preconfiguration.cheminFichier();
  const valeursDepart = { ...PARAMETRES_PAR_DEFAUT, ...preconfiguration.reglagesLivres(fichierLivre) };
  const semer = base.transaction(() => {
    for (const [cle, valeur] of Object.entries(valeursDepart)) poser.run(cle, valeur);
    utilisateurs.assurerAccesStandard(base);
  });
  semer();
  semerCarteLivree(base, fichierLivre);
  semerMatieresLivrees(base, fichierLivre);

  return base;
}

/**
 * Pose les matieres de cuisine livrees avec l'installateur.
 *
 * Les noms seulement - poisson, pondeuse, escargot, cabri - avec zero en
 * reserve : la quantite et le prix viennent du marche du matin, pas d'un
 * fichier. Une matiere deja presente n'est jamais retouchee, et une matiere
 * que l'exploitant a retiree ne revient pas, puisqu'on ne compare que les
 * noms existants.
 */
function semerMatieresLivrees(base, chemin = undefined) {
  const matieres = preconfiguration.matieresLivrees(chemin ?? preconfiguration.cheminFichier());
  if (matieres.length === 0) return 0;

  const existe = base.prepare('SELECT 1 FROM matieres_cuisine WHERE nom = ? COLLATE NOCASE');
  const poser = base.prepare(
    'INSERT INTO matieres_cuisine (nom, unite, stock, seuil_alerte, prix_unitaire, actif, creee_le) ' +
      'VALUES (?, ?, 0, ?, 0, 1, ?)'
  );
  const maintenant = new Date().toISOString();
  let posees = 0;
  base.transaction(() => {
    for (const matiere of matieres) {
      if (existe.get(matiere.nom)) continue;
      poser.run(matiere.nom, matiere.unite, matiere.seuilAlerte, maintenant);
      posees += 1;
    }
  })();
  return posees;
}

/** Empreinte de la carte livree : change des que la liste ou un prix change. */
function empreinteCarte(carte) {
  const resume = carte
    .map((a) => [a.reference, a.designation, a.prixUnitaire, a.categorie, a.suiviStock].join('|'))
    .join('\n');
  return crypto.createHash('sha1').update(resume).digest('hex');
}

/**
 * Pose la carte livree avec l'installateur : les plats et les boissons de
 * l'enseigne, avec leur prix de vente.
 *
 * Elle est posee UNE SEULE FOIS par version de carte. L'empreinte retenue en
 * parametre sert de memoire : tant que le fichier livre n'a pas change, plus
 * rien n'est ajoute. Un article efface par l'exploitant ne revient donc jamais
 * tout seul, et une mise a jour qui enrichit la carte arrive bien, meme dans
 * une base deja remplie - c'est ce qui manquait quand la carte n'etait posee
 * que dans un catalogue vide.
 *
 * Une reference deja presente n'est jamais touchee : les prix et les stocks
 * de l'exploitant priment toujours sur le fichier d'installation.
 *
 * Le stock reste a zero : ce qui est en rayon se compte au premier inventaire,
 * pas dans un fichier livre avec le logiciel.
 */
function semerCarteLivree(base, chemin = undefined) {
  const carte = preconfiguration.carteLivree(chemin ?? preconfiguration.cheminFichier());
  if (carte.length === 0) return 0;

  const empreinte = empreinteCarte(carte);
  const parametres = lireParametres(base);
  if (parametres['carte.livree_empreinte'] === empreinte) return 0;

  const existe = base.prepare('SELECT 1 FROM articles WHERE lower(reference) = lower(?)');
  const poser = base.prepare(
    'INSERT INTO articles (reference, designation, prix_unitaire, taux_tva, stock, seuil_alerte, ' +
      'pieces_par_carton, vente_piece, vente_carton, suivi_stock, categorie) ' +
      'VALUES (?, ?, ?, ?, 0, 0, 1, 1, 0, ?, ?)'
  );
  const taux = Number(parametres['tva.taux_par_defaut'] ?? 0) || 0;
  let poses = 0;
  base.transaction(() => {
    for (const article of carte) {
      if (existe.get(article.reference)) continue;
      poser.run(article.reference, article.designation, article.prixUnitaire, taux,
        article.suiviStock ? 1 : 0, article.categorie);
      poses += 1;
    }
    base.prepare(
      'INSERT INTO parametres (cle, valeur) VALUES (?, ?) ' +
        'ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur'
    ).run('carte.livree_empreinte', empreinte);
  })();
  return poses;
}

function lireParametres(base) {
  const lignes = base.prepare('SELECT cle, valeur FROM parametres').all();
  return Object.fromEntries(lignes.map((l) => [l.cle, l.valeur]));
}

function ecrireParametres(base, valeurs) {
  const poser = base.prepare(
    'INSERT INTO parametres (cle, valeur) VALUES (?, ?) ' +
      'ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur'
  );
  base.transaction(() => {
    for (const [cle, valeur] of Object.entries(valeurs)) poser.run(cle, String(valeur));
  })();
}

function boutique(base) {
  const p = lireParametres(base);
  return {
    nom: p['boutique.nom'],
    adresse: p['boutique.adresse'],
    telephone: p['boutique.telephone'],
    numeroContribuable: p['boutique.numeroContribuable'],
  };
}

module.exports = {
  ouvrir,
  semerCarteLivree,
  semerMatieresLivrees,
  lireParametres,
  ecrireParametres,
  boutique,
  PARAMETRES_PAR_DEFAUT,
  sauvegarderAvantMigration,
  verifierIntegrite,
};
