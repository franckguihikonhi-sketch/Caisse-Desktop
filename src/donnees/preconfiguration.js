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

/** Le nom de l'enseigne livree, s'il y en a une. Sert a l'ecran « A propos ». */
function enseigneLivree() {
  return reglagesLivres()['boutique.nom'] ?? null;
}

module.exports = { reglagesLivres, enseigneLivree, CLES_AUTORISEES, cheminFichier };
