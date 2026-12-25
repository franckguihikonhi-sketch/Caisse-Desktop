'use strict';

/*
 * Reglages livres avec l'installateur.
 *
 * Un installateur peut etre prepare pour une enseigne precise : le commercant
 * ouvre le logiciel et trouve deja son nom, son metier et ses tables, sans
 * rien regler. C'est ce que fait ce fichier.
 *
 * Le principe : si un fichier « preconfiguration.json » accompagne
 * l'application, ses valeurs remplacent les valeurs d'usine AU MOMENT DE LA
 * CREATION d'une base neuve. Une base deja remplie n'est jamais retouchee :
 * les parametres y sont poses en « ne rien faire si la cle existe deja ».
 *
 * Le fichier peut aussi livrer la CARTE de l'enseigne : la liste de ses plats
 * et de ses boissons avec leur prix de vente. Elle n'est semee que dans un
 * catalogue vide, donc jamais par-dessus le travail d'un exploitant.
 *
 * Sans ce fichier, le logiciel reste generique. L'installateur ordinaire
 * n'embarque donc aucune enseigne.
 */

const fs = require('node:fs');
const path = require('node:path');

/**
 * Seules ces cles peuvent etre pre-reglees. Une liste fermee evite qu'un
 * fichier mal forme n'injecte n'importe quoi dans les parametres.
 */
const CLES_AUTORISEES = Object.freeze([
  'boutique.nom',
  'boutique.adresse',
  'boutique.telephone',
  'boutique.numeroContribuable',
  'tva.taux_par_defaut',
  'activite.mode',
  'restaurant.familles_bar',
  'restaurant.tables',
  'impression.largeur_mm',
  'impression.taille_police',
  'impression.mode',
  'impression.silencieuse',
  'affichage.ecran_client',
  'securite.verrouillage_minutes',
]);

/** Le fichier se trouve a la racine de l'application, a cote de package.json. */
function cheminFichier() {
  return path.join(__dirname, '..', '..', 'preconfiguration.json');
}

/**
 * Les reglages livres, ou un objet vide. Toute anomalie est ignoree en
 * silence : un fichier abime ne doit jamais empecher la caisse d'ouvrir un
 * matin de marche.
 */
function reglagesLivres(chemin = cheminFichier()) {
  let brut;
  try {
    if (!fs.existsSync(chemin)) return {};
    brut = JSON.parse(fs.readFileSync(chemin, 'utf8'));
  } catch (_erreur) {
    return {};
  }
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return {};

  const retenus = {};
  for (const [cle, valeur] of Object.entries(brut.parametres ?? brut)) {
    if (!CLES_AUTORISEES.includes(cle)) continue;
    if (typeof valeur !== 'string' && typeof valeur !== 'number') continue;
    const texte = String(valeur).trim();
    if (texte === '') continue;
    retenus[cle] = texte;
  }
  // Le metier n'accepte que deux valeurs : on ne laisse pas passer autre chose.
  if (retenus['activite.mode'] && !['boutique', 'restaurant'].includes(retenus['activite.mode'])) {
    delete retenus['activite.mode'];
  }
  return retenus;
}

/** Au-dela, ce n'est plus une carte de maquis mais une erreur de fichier. */
const MAXIMUM_ARTICLES = 500;

/** Un prix de vente se lit en francs entiers, et reste plausible. */
function prixValide(valeur) {
  const prix = Number(valeur);
  return Number.isInteger(prix) && prix > 0 && prix <= 10000000;
}

/**
 * La carte livree avec l'installateur : designation, prix de vente, famille.
 *
 * Chaque ligne est verifiee une par une. Une ligne douteuse est ecartee seule,
 * sans emporter le reste de la carte : mieux vaut 30 articles sur 31 qu'un
 * catalogue vide le soir de l'installation.
 */
function carteLivree(chemin = cheminFichier()) {
  let brut;
  try {
    if (!fs.existsSync(chemin)) return [];
    brut = JSON.parse(fs.readFileSync(chemin, 'utf8'));
  } catch (_erreur) {
    return [];
  }
  const lignes = Array.isArray(brut?.carte) ? brut.carte : [];

  const vues = new Set();
  const retenus = [];
  for (const ligne of lignes) {
    if (!ligne || typeof ligne !== 'object') continue;
    const reference = String(ligne.reference ?? '').trim().toUpperCase();
    const designation = String(ligne.designation ?? '').trim();
    if (!reference || !designation) continue;
    if (reference.length > 32 || designation.length > 120) continue;
    if (vues.has(reference)) continue;
    if (!prixValide(ligne.prixUnitaire)) continue;

    vues.add(reference);
    retenus.push({
      reference,
      designation,
      prixUnitaire: Number(ligne.prixUnitaire),
      categorie: String(ligne.categorie ?? '').trim() || null,
      // Un plat prepare a la demande n'a pas de stock a compter ; une
      // bouteille, si. Par defaut on suit le stock, comme partout ailleurs.
      suiviStock: ligne.suiviStock === false ? false : true,
    });
    if (retenus.length >= MAXIMUM_ARTICLES) break;
  }
  return retenus;
}

/**
 * Les matieres de cuisine livrees avec l'installateur.
 *
 * Elles arrivent vides : on livre les noms - poisson, pondeuse, escargot,
 * cabri - pour que l'exploitant n'ait qu'a faire son marche du matin, mais
 * jamais de quantite ni de prix, que nous ne pouvons pas connaitre.
 */
function matieresLivrees(chemin = cheminFichier()) {
  let brut;
  try {
    if (!fs.existsSync(chemin)) return [];
    brut = JSON.parse(fs.readFileSync(chemin, 'utf8'));
  } catch (_erreur) {
    return [];
  }
  const lignes = Array.isArray(brut?.matieres) ? brut.matieres : [];
  const unites = new Set(require('../metier/cuisine').UNITES.map((u) => u.code));

  const vues = new Set();
  const retenues = [];
  for (const ligne of lignes) {
    if (!ligne || typeof ligne !== 'object') continue;
    const nom = String(ligne.nom ?? '').trim().replace(/\s+/g, ' ');
    if (nom.length < 2 || nom.length > 60) continue;
    const cle = nom.toLowerCase();
    if (vues.has(cle)) continue;
    const unite = String(ligne.unite ?? 'piece').trim().toLowerCase();
    if (!unites.has(unite)) continue;
    const seuil = Number(ligne.seuilAlerte);

    vues.add(cle);
    retenues.push({
      nom,
      unite,
      seuilAlerte: Number.isFinite(seuil) && seuil >= 0 ? seuil : 0,
    });
    if (retenues.length >= MAXIMUM_ARTICLES) break;
  }
  return retenues;
}

/** Le nom de l'enseigne livree, s'il y en a une. Sert a l'ecran « A propos ». */
function enseigneLivree() {
  return reglagesLivres()['boutique.nom'] ?? null;
}

module.exports = {
  reglagesLivres, carteLivree, matieresLivrees, enseigneLivree,
  CLES_AUTORISEES, MAXIMUM_ARTICLES, cheminFichier,
};
