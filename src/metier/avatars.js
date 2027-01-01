'use strict';

/**
 * Portraits des comptes.
 *
 * Les avatars sont dessines ici, en SVG, a partir de quelques traits : teint,
 * coiffure, couleur de cheveux, couleur de vetement, lunettes, barbe. Aucune
 * image n'est telechargee et aucun fichier n'est stocke : la caisse reste
 * entierement hors ligne, et une base reste legere.
 *
 * On ne garde en base que l'identifiant du modele (« av-07 ») : changer un
 * dessin plus tard n'oblige a migrer aucune donnee.
 */

const TEINTS = ['#f0c7a8', '#e0a979', '#c08552', '#8d5524', '#5c3317', '#f6d9c0'];
const CHEVEUX = ['#2b1b12', '#4a2c1a', '#7b4a21', '#c08a3e', '#e3c47d', '#9a9a9a', '#f2f2f2', '#1a1a1a'];
const VETEMENTS = ['#0b7f4d', '#f58220', '#1f5fa9', '#c0392b', '#7d3c98', '#117a8b', '#d4a017', '#2c3e50'];

/** Coiffures disponibles. Chacune est une simple forme posee sur le crane. */
const COIFFURES = ['courte', 'degage', 'afro', 'long', 'chignon', 'tresses', 'chauve', 'voile'];

/**
 * Les seize modeles proposes au choix. L'ordre est stable : il sert aussi de
 * roue de secours pour attribuer un portrait a un compte qui n'en a pas.
 */
const MODELES = Object.freeze([
  { id: 'av-01', teint: 0, cheveux: 0, coiffure: 'courte', vetement: 7, lunettes: true, barbe: true },
  { id: 'av-02', teint: 1, cheveux: 1, coiffure: 'long', vetement: 0, lunettes: false, barbe: false },
  { id: 'av-03', teint: 5, cheveux: 4, coiffure: 'degage', vetement: 6, lunettes: false, barbe: false },
  { id: 'av-04', teint: 3, cheveux: 0, coiffure: 'afro', vetement: 1, lunettes: false, barbe: false },
  { id: 'av-05', teint: 0, cheveux: 7, coiffure: 'long', vetement: 4, lunettes: false, barbe: false },
  { id: 'av-06', teint: 1, cheveux: 2, coiffure: 'courte', vetement: 3, lunettes: false, barbe: false },
  { id: 'av-07', teint: 2, cheveux: 1, coiffure: 'chignon', vetement: 7, lunettes: false, barbe: false },
  { id: 'av-08', teint: 5, cheveux: 6, coiffure: 'chauve', vetement: 1, lunettes: false, barbe: true },
  { id: 'av-09', teint: 4, cheveux: 0, coiffure: 'afro', vetement: 6, lunettes: false, barbe: true },
  { id: 'av-10', teint: 0, cheveux: 4, coiffure: 'long', vetement: 2, lunettes: false, barbe: false },
  { id: 'av-11', teint: 1, cheveux: 1, coiffure: 'degage', vetement: 0, lunettes: false, barbe: true },
  { id: 'av-12', teint: 2, cheveux: 0, coiffure: 'tresses', vetement: 3, lunettes: false, barbe: false },
  { id: 'av-13', teint: 3, cheveux: 0, coiffure: 'courte', vetement: 0, lunettes: false, barbe: false },
  { id: 'av-14', teint: 0, cheveux: 2, coiffure: 'degage', vetement: 1, lunettes: false, barbe: false },
  { id: 'av-15', teint: 5, cheveux: 6, coiffure: 'voile', vetement: 2, lunettes: false, barbe: false },
  { id: 'av-16', teint: 4, cheveux: 0, coiffure: 'tresses', vetement: 5, lunettes: true, barbe: false },
]);

const IDENTIFIANTS = Object.freeze(MODELES.map((modele) => modele.id));

function estIdentifiantValide(valeur) {
  return typeof valeur === 'string' && IDENTIFIANTS.includes(valeur);
}

/*
 * Photo personnelle.
 *
 * Plutot qu'un dessin, un compte peut porter la vraie photo de la personne.
 * Elle est rangee dans la base elle-meme, en « data URL » : la caisse reste
 * hors ligne, et une base copiee sur un autre poste emporte les photos avec
 * elle, sans dossier d'images a ne pas oublier.
 *
 * La photo est reduite avant d'etre enregistree (voir l'ecran des comptes) :
 * une base de caisse ne doit pas grossir de plusieurs megaoctets parce qu'un
 * telephone moderne photographie en haute definition.
 */

/** Taille maximale d'une photo enregistree, une fois reduite. */
const TAILLE_PHOTO_MAX = 400 * 1024;

/** Seuls ces formats sont acceptes : ni SVG, ni rien qui puisse porter du code. */
const FORMATS_PHOTO = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);

const MOTIF_PHOTO = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * Une photo valable ? On verifie le format annonce, l'encodage et la taille.
 * Tout le reste est refuse : c'est ce qui empeche d'injecter autre chose
 * qu'une image dans la base.
 */
function estPhotoValide(valeur) {
  if (typeof valeur !== 'string' || valeur.length > TAILLE_PHOTO_MAX) return false;
  const trouve = MOTIF_PHOTO.exec(valeur);
  if (!trouve) return false;
  if (!FORMATS_PHOTO.includes(trouve[1])) return false;
  // Un base64 tronque donnerait une image illisible sur l'ecran de connexion.
  return trouve[2].length % 4 === 0 && trouve[2].length > 0;
}

/** Un portrait valable est soit un modele dessine, soit une photo importee. */
function estPortraitValide(valeur) {
  return estIdentifiantValide(valeur) || estPhotoValide(valeur);
}

/** Vrai quand le compte porte une photo plutot qu'un dessin. */
function estPhoto(valeur) {
  return estPhotoValide(valeur);
}

/** Somme stable d'un texte : le meme nom retombe toujours sur le meme portrait. */
function empreinteTexte(texte) {
  const chaine = String(texte ?? '');
  let somme = 0;
  for (let i = 0; i < chaine.length; i += 1) {
    somme = (somme * 31 + chaine.charCodeAt(i)) % 100000;
  }
  return somme;
}

/** Portrait attribue d'office a un compte qui n'en a pas encore choisi un. */
function avatarParDefaut(reference) {
  return IDENTIFIANTS[empreinteTexte(reference) % IDENTIFIANTS.length];
}

function modele(identifiant) {
  return MODELES.find((candidat) => candidat.id === identifiant) ?? MODELES[0];
}

function cheveuxDessin(coiffure, couleur) {
  switch (coiffure) {
    case 'chauve':
      return '';
    case 'afro':
      return '<circle cx="50" cy="36" r="25" fill="' + couleur + '"/>'
        + '<circle cx="31" cy="42" r="12" fill="' + couleur + '"/>'
        + '<circle cx="69" cy="42" r="12" fill="' + couleur + '"/>';
    case 'long':
      return '<path d="M22 50c0-18 12-28 28-28s28 10 28 28v26c0 4-5 5-7 2V46H29v32c-2 3-7 2-7-2z" fill="' + couleur + '"/>';
    case 'chignon':
      return '<circle cx="50" cy="16" r="9" fill="' + couleur + '"/>'
        + '<path d="M24 48c0-17 11-27 26-27s26 10 26 27c0 4-4 5-6 2-3-10-10-15-20-15s-17 5-20 15c-2 3-6 2-6-2z" fill="' + couleur + '"/>';
    case 'tresses':
      return '<path d="M24 48c0-17 11-27 26-27s26 10 26 27v4H24z" fill="' + couleur + '"/>'
        + '<rect x="20" y="46" width="7" height="30" rx="3.5" fill="' + couleur + '"/>'
        + '<rect x="73" y="46" width="7" height="30" rx="3.5" fill="' + couleur + '"/>';
    case 'voile':
      return '<path d="M20 52c0-19 13-31 30-31s30 12 30 31v28H70V52c0-11-8-18-20-18s-20 7-20 18v28H20z" fill="' + couleur + '"/>';
    case 'degage':
      return '<path d="M25 46c2-15 12-24 25-24 12 0 21 7 24 18-9-5-17-6-24-3-8 3-15 6-25 9z" fill="' + couleur + '"/>';
    case 'courte':
    default:
      return '<path d="M25 48c0-17 11-27 25-27s25 10 25 27c-4-11-13-16-25-16s-21 5-25 16z" fill="' + couleur + '"/>';
  }
}

/**
 * Dessine un portrait complet. La taille est donnee par le conteneur : le SVG
 * n'impose aucune dimension, il s'adapte.
 */
function svg(identifiant, { fond = '#f5ece4' } = {}) {
  const m = modele(identifiant);
  const teint = TEINTS[m.teint];
  const cheveux = CHEVEUX[m.cheveux];
  const vetement = VETEMENTS[m.vetement];
  const yeux = '#38404a';

  const lunettes = m.lunettes
    ? '<g fill="none" stroke="#39414b" stroke-width="2">'
      + '<circle cx="41" cy="50" r="7"/><circle cx="59" cy="50" r="7"/>'
      + '<path d="M48 50h4M34 48l-5-2M66 48l5-2"/></g>'
    : '';
  const barbe = m.barbe
    ? '<path d="M33 54c0 14 8 22 17 22s17-8 17-22c-3 9-9 13-17 13s-14-4-17-13z" fill="' + cheveux + '" opacity="0.92"/>'
    : '';

  return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">'
    + '<circle cx="50" cy="50" r="50" fill="' + fond + '"/>'
    // Buste : la couleur du vetement distingue les comptes de loin.
    + '<path d="M50 70c16 0 29 11 31 26v4H19v-4c2-15 15-26 31-26z" fill="' + vetement + '"/>'
    + '<path d="M43 62h14v12a7 7 0 0 1-14 0z" fill="' + teint + '"/>'
    + '<ellipse cx="50" cy="48" rx="21" ry="24" fill="' + teint + '"/>'
    + '<ellipse cx="29" cy="50" rx="3.4" ry="5" fill="' + teint + '"/>'
    + '<ellipse cx="71" cy="50" rx="3.4" ry="5" fill="' + teint + '"/>'
    + cheveuxDessin(m.coiffure, cheveux)
    + '<ellipse cx="42" cy="50" rx="2.6" ry="3.2" fill="' + yeux + '"/>'
    + '<ellipse cx="58" cy="50" rx="2.6" ry="3.2" fill="' + yeux + '"/>'
    + '<path d="M38 43c3-2 6-2 8 0M54 43c2-2 5-2 8 0" fill="none" stroke="' + cheveux + '" stroke-width="2" stroke-linecap="round"/>'
    + '<path d="M44 60c2 2 4 3 6 3s4-1 6-3" fill="none" stroke="#9c5b4a" stroke-width="2.4" stroke-linecap="round"/>'
    + barbe
    + lunettes
    + '</svg>';
}

/** Catalogue destine a l'ecran de choix. */
function catalogue() {
  return MODELES.map((m) => ({ id: m.id, svg: svg(m.id) }));
}

/** Prenom affiche sous le portrait : le premier mot du nom complet suffit. */
function prenom(nomComplet) {
  const mots = String(nomComplet ?? '').trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return '';
  return mots[0];
}

/** Initiales de secours, si jamais aucun dessin ne peut etre affiche. */
function initiales(nomComplet) {
  const mots = String(nomComplet ?? '').trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return '?';
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[mots.length - 1][0]).toUpperCase();
}

module.exports = {
  IDENTIFIANTS,
  MODELES,
  COIFFURES,
  estIdentifiantValide,
  estPhotoValide,
  estPortraitValide,
  estPhoto,
  TAILLE_PHOTO_MAX,
  FORMATS_PHOTO,
  avatarParDefaut,
  svg,
  catalogue,
  prenom,
  initiales,
};
