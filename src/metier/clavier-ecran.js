'use strict';

/**
 * Clavier a l'ecran : la caisse est un ecran tactile, souvent sans clavier
 * physique. Il faut pouvoir taper un montant, un nom de table ou un nom de
 * client avec le doigt, dans n'importe quel onglet.
 *
 * Ce fichier ne contient QUE la logique de frappe : quelles touches existent,
 * et ce que devient un texte quand on appuie dessus. Aucune fenetre, aucun
 * champ : c'est verifiable directement, et l'ecran n'a plus qu'a dessiner.
 */

/** Touche d'effacement : elle retire un caractere, jamais tout le champ. */
const EFFACER = '\u232b';

/** Pave numerique, dans l'ordre d'une calculatrice - le plus connu de tous. */
const TOUCHES_CHIFFRES = Object.freeze([
  Object.freeze(['7', '8', '9']),
  Object.freeze(['4', '5', '6']),
  Object.freeze(['1', '2', '3']),
  // « 00 » evite trois appuis sur chaque prix : 15000 se tape en quatre fois.
  Object.freeze(['0', '00', EFFACER]),
]);

/** Lettres en AZERTY : c'est la disposition que tout le monde a sous les yeux. */
const TOUCHES_LETTRES = Object.freeze([
  Object.freeze(['A', 'Z', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P']),
  Object.freeze(['Q', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'M']),
  Object.freeze(['W', 'X', 'C', 'V', 'B', 'N', 'Espace', EFFACER]),
]);

/** Ce qu'une touche ecrit reellement dans le champ. */
function texteDeLaTouche(touche) {
  if (touche === 'Espace') return ' ';
  return String(touche ?? '');
}

/**
 * Applique une touche a un texte.
 *
 * `debut` et `fin` decrivent le curseur ou la selection. Quand ils manquent,
 * on ecrit a la fin, comme on s'y attend en tapant sur un pave tactile.
 *
 * Rend le nouveau texte et la position du curseur apres la frappe, pour que
 * le champ reste utilisable au clavier physique juste apres.
 */
function appliquer(valeur, touche, { debut = null, fin = null } = {}) {
  const texte = String(valeur ?? '');
  const a = Number.isInteger(debut) ? Math.max(0, Math.min(debut, texte.length)) : texte.length;
  const b = Number.isInteger(fin) ? Math.max(a, Math.min(fin, texte.length)) : a;

  if (touche === EFFACER) {
    // Une selection s'efface en entier ; sinon on retire le caractere d'avant.
    if (b > a) return { valeur: texte.slice(0, a) + texte.slice(b), curseur: a };
    if (a === 0) return { valeur: texte, curseur: 0 };
    return { valeur: texte.slice(0, a - 1) + texte.slice(a), curseur: a - 1 };
  }

  const ajout = texteDeLaTouche(touche);
  if (ajout === '') return { valeur: texte, curseur: b };
  return {
    valeur: texte.slice(0, a) + ajout + texte.slice(b),
    curseur: a + ajout.length,
  };
}

/**
 * Le champ accepte-t-il la frappe a l'ecran ?
 *
 * On prend un simple descriptif - pas un element - pour rester verifiable
 * sans navigateur. Les cases a cocher, les listes deroulantes et les champs
 * verrouilles sont ecartes : y « taper » n'aurait aucun sens.
 */
const TYPES_REFUSES = Object.freeze(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color']);

function accepteLaFrappe({ balise, type = 'text', lectureSeule = false, desactive = false } = {}) {
  const nom = String(balise ?? '').toLowerCase();
  if (lectureSeule || desactive) return false;
  if (nom === 'textarea') return true;
  if (nom !== 'input') return false;
  return !TYPES_REFUSES.includes(String(type).toLowerCase());
}

/**
 * Un champ de nombre refuse les lettres, et un champ de texte accepte tout.
 * Inutile de laisser taper ce que le champ rejettera en silence.
 */
function toucheAutorisee(touche, { type = 'text' } = {}) {
  if (touche === EFFACER) return true;
  if (String(type).toLowerCase() !== 'number') return true;
  return /^[0-9]+$/.test(texteDeLaTouche(touche));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    EFFACER, TOUCHES_CHIFFRES, TOUCHES_LETTRES,
    appliquer, accepteLaFrappe, toucheAutorisee, texteDeLaTouche,
  };
}

if (typeof globalThis !== 'undefined') {
  globalThis.ClavierSaisie = {
    EFFACER, TOUCHES_CHIFFRES, TOUCHES_LETTRES,
    appliquer, accepteLaFrappe, toucheAutorisee, texteDeLaTouche,
  };
}
