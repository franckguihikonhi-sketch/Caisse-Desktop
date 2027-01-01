'use strict';

/**
 * Retrouver les bases de donnees presentes sur ce poste.
 *
 * Apres une mise a jour, un changement de session Windows ou un dossier
 * deplace, le logiciel peut ouvrir une base neuve alors que celle du
 * restaurant est toujours sur le disque : l'ecran annonce alors une base
 * introuvable, et le patron croit ses donnees perdues. Elles ne le sont
 * pas. Ce module va les chercher la ou elles se trouvent reellement, lit
 * le nom de l'enseigne A L'INTERIEUR de chaque fichier, et rend une liste
 * ou le patron reconnait sa maison - « Toit Rouge », « Resto Kelly » - au
 * lieu d'un nom de fichier.
 *
 * Rien n'est modifie : chaque base est ouverte en lecture, refermee
 * aussitot, et le catalogue n'est touche que si l'appelant le demande.
 */

const fs = require('node:fs');
const path = require('node:path');

const EXTENSIONS = Object.freeze(['.db', '.sqlite', '.sqlite3']);
/** Assez profond pour « Documents/Ivoire-Gestion/sauvegardes/2026-12 ». */
const PROFONDEUR_MAX = 4;
/** Un disque entier prendrait des minutes : on s'arrete avant d'ennuyer. */
const FICHIERS_MAX = 400;

const DOSSIERS_IGNORES = Object.freeze(new Set([
  'node_modules', '.git', 'AppData\\Local\\Temp', 'Windows', 'Program Files',
  'Program Files (x86)', '$Recycle.Bin', 'System Volume Information',
  'Cache', 'Code Cache', 'GPUCache', 'blob_storage',
]));

/** Les endroits ou une base a une chance d'etre, du plus probable au moins. */
function dossiersACouvrir(app, env = process.env) {
  const chemin = (nom) => {
    try {
      return app.getPath(nom);
    } catch (_erreur) {
      return null;
    }
  };

  const donnees = chemin('appData');
  const documents = chemin('documents');
  const candidats = [
    // Le dossier de travail actuel, et ceux des versions precedentes : le
    // nom visible du logiciel a change, les anciennes donnees sont restees.
    donnees && path.join(donnees, 'caisse-desktop'),
    donnees && path.join(donnees, 'Ivoire-Gestion'),
    donnees && path.join(donnees, 'ivoire-gestion'),
    donnees && path.join(donnees, 'Caisse-Desktop'),
    documents && path.join(documents, 'Ivoire-Gestion'),
    documents && path.join(documents, 'Caisse-Desktop'),
    documents,
    chemin('desktop'),
    chemin('downloads'),
    // OneDrive redirige souvent « Mes documents » sans prevenir personne.
    env.OneDrive && path.join(env.OneDrive, 'Documents'),
    env.OneDrive && path.join(env.OneDrive, 'Bureau'),
    env.PORTABLE_EXECUTABLE_DIR || null,
  ];

  const vus = new Set();
  const retenus = [];
  for (const dossier of candidats) {
    if (!dossier) continue;
    const resolu = path.resolve(dossier);
    const cle = resolu.toLowerCase();
    if (vus.has(cle)) continue;
    vus.add(cle);
    retenus.push(resolu);
  }
  return retenus;
}

function estBase(fichier) {
  return EXTENSIONS.includes(path.extname(fichier).toLowerCase());
}

function dossierIgnore(nom) {
  return nom.startsWith('.') || DOSSIERS_IGNORES.has(nom);
}

/** Parcourt un dossier sans jamais laisser une permission refusee tout casser. */
function parcourir(dossier, profondeur, trouves, vus) {
  if (profondeur > PROFONDEUR_MAX || trouves.length >= FICHIERS_MAX) return;
  let entrees;
  try {
    entrees = fs.readdirSync(dossier, { withFileTypes: true });
  } catch (_erreur) {
    return; // dossier protege, disque retire, lecteur reseau absent
  }
  for (const entree of entrees) {
    if (trouves.length >= FICHIERS_MAX) return;
    const complet = path.join(dossier, entree.name);
    if (entree.isDirectory()) {
      if (dossierIgnore(entree.name)) continue;
      parcourir(complet, profondeur + 1, trouves, vus);
      continue;
    }
    if (!entree.isFile() || !estBase(entree.name)) continue;
    const cle = complet.toLowerCase();
    if (vus.has(cle)) continue;
    vus.add(cle);
    trouves.push(complet);
  }
}

/**
 * Ce qu'un fichier a dans le ventre, sans rien y ecrire.
 *
 * On ne migre pas, on ne repare pas : une base d'une version anterieure
 * doit pouvoir etre reconnue telle quelle, c'est tout l'interet.
 */
function inspecter(chemin) {
  const fiche = {
    chemin,
    fichier: path.basename(chemin),
    dossier: path.dirname(chemin),
    taille: 0,
    modifieLe: null,
    lisible: false,
    enseigne: null,
    activite: null,
    articles: 0,
    ventes: 0,
    derniereVente: null,
    utilisateurs: 0,
  };

  try {
    const etat = fs.statSync(chemin);
    fiche.taille = etat.size;
    fiche.modifieLe = etat.mtime.toISOString();
  } catch (_erreur) {
    return fiche;
  }

  let base = null;
  try {
    const { BaseSqlite } = require('../donnees/sqlite');
    base = new BaseSqlite(chemin);
    const compter = (table) => {
      try {
        return base.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n;
      } catch (_erreur) {
        return 0;
      }
    };
    const parametre = (cle) => {
      try {
        return base.prepare('SELECT valeur FROM parametres WHERE cle = ?').get(cle)?.valeur ?? null;
      } catch (_erreur) {
        return null;
      }
    };

    fiche.articles = compter('articles');
    fiche.ventes = compter('ventes');
    fiche.utilisateurs = compter('utilisateurs');
    fiche.enseigne = parametre('boutique.nom');
    fiche.activite = parametre('activite.mode');
    try {
      fiche.derniereVente = base
        .prepare('SELECT MAX(date_vente) AS d FROM ventes')
        .get()?.d ?? null;
    } catch (_erreur) {
      fiche.derniereVente = null;
    }
    // Une base de caisse a forcement une table articles ou utilisateurs.
    fiche.lisible = fiche.articles > 0 || fiche.utilisateurs > 0 || fiche.enseigne !== null;
  } catch (_erreur) {
    fiche.lisible = false;
  } finally {
    try {
      if (base) base.close();
    } catch (_erreur) {
      // Rien a faire : le fichier reste intact.
    }
  }

  return fiche;
}

/**
 * Celle qui a le plus de chances d'etre « la vraie » passe devant : une base
 * qui porte un nom d'enseigne et des ventes recentes avant un fichier neuf
 * et vide.
 */
function poids(fiche) {
  return (fiche.lisible ? 1000 : 0)
    + (fiche.enseigne ? 500 : 0)
    + Math.min(fiche.ventes, 400)
    + Math.min(fiche.articles, 100);
}

function trier(fiches) {
  return [...fiches].sort((a, b) => {
    const ecart = poids(b) - poids(a);
    if (ecart !== 0) return ecart;
    return String(b.modifieLe ?? '').localeCompare(String(a.modifieLe ?? ''));
  });
}

/** Cherche sur le poste et rend les bases trouvees, la plus probable en tete. */
function chercher(app, { env = process.env, dossiers = null } = {}) {
  const racines = dossiers ?? dossiersACouvrir(app, env);
  const trouves = [];
  const vus = new Set();
  for (const racine of racines) parcourir(racine, 0, trouves, vus);
  return trier(trouves.map(inspecter));
}

/** Le nom a montrer au patron : son enseigne d'abord, le fichier ensuite. */
function libelle(fiche) {
  if (fiche.enseigne) return fiche.enseigne;
  return path.basename(fiche.fichier, path.extname(fiche.fichier))
    .replace(/[-_]+/g, ' ')
    .trim() || fiche.fichier;
}

module.exports = {
  EXTENSIONS, PROFONDEUR_MAX, FICHIERS_MAX,
  dossiersACouvrir, inspecter, chercher, trier, libelle,
};
