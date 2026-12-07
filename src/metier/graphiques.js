'use strict';

/*
 * Geometrie des graphiques du tableau de bord. Calcul pur : on rend des
 * coordonnees, pas du HTML. Le dessin SVG est fait par le rendu, ce qui permet
 * de verifier ici les echelles, les bornes et les cas limites (aucune vente,
 * une seule valeur, que des zeros) sans ouvrir de fenetre.
 */

const CADRE_DEFAUT = { largeur: 520, hauteur: 190, haut: 16, bas: 26, gauche: 10, droite: 10 };

function cadre(options = {}) {
  return { ...CADRE_DEFAUT, ...options };
}

function valeursSures(points) {
  return (points || []).map((p) => {
    const valeur = Number(p?.valeur);
    return { etiquette: String(p?.etiquette ?? ''), valeur: Number.isFinite(valeur) ? Math.max(0, valeur) : 0 };
  });
}

/** Echelle lisible : on arrondit le sommet vers le haut pour eviter une courbe collee au bord. */
function sommet(valeurs) {
  const maxi = Math.max(0, ...valeurs);
  if (maxi <= 0) return 1;
  const puissance = Math.pow(10, Math.floor(Math.log10(maxi)));
  return Math.ceil(maxi / puissance) * puissance;
}

/**
 * Courbe d'evolution : rend les points, le trace, et l'aire sous la courbe.
 * Une serie vide rend `vide: true`, ce que le rendu traduit par un message.
 */
function courbe(points, options = {}) {
  const c = cadre(options);
  const donnees = valeursSures(points);
  if (donnees.length === 0) return { vide: true, cadre: c, points: [], trace: '', aire: '', sommet: 0 };

  const haut = sommet(donnees.map((d) => d.valeur));
  const largeurUtile = c.largeur - c.gauche - c.droite;
  const hauteurUtile = c.hauteur - c.haut - c.bas;
  const pas = donnees.length > 1 ? largeurUtile / (donnees.length - 1) : 0;

  const coordonnees = donnees.map((donnee, index) => ({
    ...donnee,
    x: Math.round((c.gauche + (donnees.length > 1 ? index * pas : largeurUtile / 2)) * 100) / 100,
    y: Math.round((c.haut + hauteurUtile * (1 - donnee.valeur / haut)) * 100) / 100,
  }));

  const trace = coordonnees
    .map((p, i) => (i === 0 ? 'M' : 'L') + p.x + ' ' + p.y)
    .join(' ');
  const base = c.hauteur - c.bas;
  const aire = coordonnees.length > 1
    ? trace + ' L' + coordonnees[coordonnees.length - 1].x + ' ' + base + ' L' + coordonnees[0].x + ' ' + base + ' Z'
    : '';

  return { vide: false, cadre: c, points: coordonnees, trace, aire, sommet: haut, base };
}

/**
 * Barres horizontales : utilisees pour le palmares des articles, ou les noms
 * sont longs et les valeurs tres inegales.
 */
function barres(points, options = {}) {
  const c = cadre({ hauteur: Math.max(90, 34 * (points?.length || 1) + 10), ...options });
  const donnees = valeursSures(points);
  if (donnees.length === 0) return { vide: true, cadre: c, barres: [], sommet: 0 };

  const haut = sommet(donnees.map((d) => d.valeur));
  const largeurUtile = c.largeur - c.gauche - c.droite;
  const hauteurBarre = 14;
  const pas = 34;

  const dessin = donnees.map((donnee, index) => ({
    ...donnee,
    y: c.haut + index * pas,
    hauteur: hauteurBarre,
    largeur: Math.max(2, Math.round((largeurUtile * (donnee.valeur / haut)) * 100) / 100),
    pair: index % 2 === 1,
  }));

  return { vide: false, cadre: { ...c, hauteur: c.haut + donnees.length * pas + 6 }, barres: dessin, sommet: haut };
}

/** Etiquette courte pour l'axe du temps : « 2026-09-21 » devient « 21/09 ». */
function jourCourt(date) {
  const texte = String(date || '');
  return texte.length >= 10 ? texte.slice(8, 10) + '/' + texte.slice(5, 7) : texte;
}

module.exports = { courbe, barres, sommet, jourCourt };
