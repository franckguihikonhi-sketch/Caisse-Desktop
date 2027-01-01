'use strict';

/**
 * Catalogue des bases de donnees connues.
 *
 * Une boutique peut vouloir plusieurs bases : un magasin et son depot, deux
 * points de vente, un exercice archive, une base d'essai pour former un
 * nouveau caissier. Le catalogue est la liste de ces bases ; il ne contient
 * aucune donnee commerciale, seulement des chemins et des noms.
 *
 * Le fichier est volontairement simple : si le catalogue est perdu ou
 * corrompu, aucune base ne disparait. On le relit, et les bases s'y
 * raccrochent de nouveau par « Fichier > Ouvrir une base ».
 */

const fs = require('node:fs');
const path = require('node:path');

const NOM_CATALOGUE = 'bases-connues.json';
const EXTENSION = '.db';
/** Au-dela, la liste des bases recentes devient illisible dans un menu. */
const MAXIMUM_RECENTES = 12;

function cheminCatalogue(app) {
  return path.join(app.getPath('userData'), NOM_CATALOGUE);
}

/** Un nom de base doit pouvoir devenir un nom de fichier sur Windows. */
function nettoyerNom(nom) {
  const propre = String(nom ?? '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!propre) throw new Error('Donnez un nom a cette base.');
  if (propre.length > 60) throw new Error('Le nom de la base est trop long (60 caracteres au plus).');
  return propre;
}

/** Nom de fichier deduit du nom affiche, sans ecraser une base existante. */
function nomFichierDisponible(dossier, nom) {
  const racine = nettoyerNom(nom).replace(/\s+/g, '-').toLowerCase();
  let candidat = path.join(dossier, racine + EXTENSION);
  let suffixe = 2;
  while (fs.existsSync(candidat)) {
    candidat = path.join(dossier, racine + '-' + suffixe + EXTENSION);
    suffixe += 1;
  }
  return candidat;
}

/** Deux chemins designent-ils le meme fichier ? Windows ignore la casse. */
function memeFichier(a, b) {
  if (!a || !b) return false;
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

function nomParDefaut(chemin) {
  const brut = path.basename(String(chemin ?? ''), EXTENSION);
  if (!brut) return 'Base sans nom';
  return brut.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Une entree de catalogue bien formee, ou null si elle est inutilisable. */
function normaliser(entree) {
  if (!entree || typeof entree !== 'object') return null;
  const chemin = typeof entree.chemin === 'string' ? entree.chemin.trim() : '';
  if (!chemin) return null;
  return {
    chemin: path.resolve(chemin),
    nom: String(entree.nom ?? '').trim() || nomParDefaut(chemin),
    derniereOuverture: typeof entree.derniereOuverture === 'string' ? entree.derniereOuverture : null,
  };
}

function lire(fichier) {
  if (!fs.existsSync(fichier)) return [];
  try {
    const contenu = JSON.parse(fs.readFileSync(fichier, 'utf8'));
    const brutes = Array.isArray(contenu) ? contenu : contenu?.bases;
    if (!Array.isArray(brutes)) return [];
    const vues = [];
    for (const entree of brutes) {
      const propre = normaliser(entree);
      if (!propre) continue;
      if (vues.some((v) => memeFichier(v.chemin, propre.chemin))) continue;
      vues.push(propre);
    }
    return vues;
  } catch (_erreur) {
    // Un catalogue illisible ne doit jamais empecher la caisse de demarrer.
    return [];
  }
}

function ecrire(fichier, bases) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.writeFileSync(fichier, JSON.stringify({ bases: bases.slice(0, MAXIMUM_RECENTES) }, null, 2));
}

/**
 * Inscrit une base au catalogue et la place en tete : la derniere ouverte est
 * celle qu'on rouvrira le plus probablement.
 */
function inscrire(fichier, { chemin, nom } = {}) {
  const entree = normaliser({ chemin, nom, derniereOuverture: new Date().toISOString() });
  if (!entree) throw new Error('Chemin de base invalide.');
  const autres = lire(fichier).filter((base) => !memeFichier(base.chemin, entree.chemin));
  const bases = [entree, ...autres];
  ecrire(fichier, bases);
  return bases;
}

/** Retire une base de la liste. Le fichier de donnees n'est pas touche. */
function oublier(fichier, chemin) {
  const bases = lire(fichier).filter((base) => !memeFichier(base.chemin, chemin));
  ecrire(fichier, bases);
  return bases;
}

/**
 * Liste destinee au menu : les bases dont le fichier a disparu sont marquees
 * plutot que cachees, pour qu'on comprenne ce qui s'est passe.
 */
function lister(fichier, { cheminActif = null } = {}) {
  return lire(fichier).map((base) => ({
    ...base,
    existe: fs.existsSync(base.chemin),
    active: memeFichier(base.chemin, cheminActif),
  }));
}

module.exports = {
  NOM_CATALOGUE,
  EXTENSION,
  MAXIMUM_RECENTES,
  cheminCatalogue,
  nettoyerNom,
  nomFichierDisponible,
  nomParDefaut,
  memeFichier,
  lire,
  ecrire,
  inscrire,
  oublier,
  lister,
};
