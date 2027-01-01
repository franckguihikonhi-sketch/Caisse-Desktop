'use strict';

/*
 * Politique de mot de passe. Un logiciel qui tient la caisse ne peut pas se
 * contenter de trois caracteres : l'ancien minimum laissait passer « CIV ».
 * Fonctions pures, donc verifiables sans base ni fenetre.
 */

const LONGUEUR_MIN = 8;
const LONGUEUR_MAX = 72;

// Mots de passe que l'on retrouve partout, et ceux propres a ce logiciel.
const INTERDITS = Object.freeze([
  'civ', 'civciv', 'caisse', 'boutique', 'admin', 'administrateur', 'motdepasse',
  'password', 'passe', 'azerty', 'qwerty', 'abcdefgh', '12345678', '123456789',
  '00000000', '11111111', 'ivoire', 'ivoiregestion', 'gestion',
]);

function normaliser(valeur) {
  return typeof valeur === 'string' ? valeur : '';
}

function suiteTriviale(texte) {
  const bas = texte.toLowerCase();
  if (/^(.)\1+$/.test(bas)) return true;
  const croissant = '0123456789';
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  return (croissant + alphabet).includes(bas) && bas.length >= 4;
}

/**
 * Liste les raisons de refus. Une liste vide vaut acceptation : le reste du
 * code n'a pas besoin de connaitre le detail des regles.
 */
function problemes(motDePasse, { identifiant = '', nom = '' } = {}) {
  const valeur = normaliser(motDePasse);
  const bas = valeur.toLowerCase();
  const raisons = [];

  if (valeur.length < LONGUEUR_MIN) {
    raisons.push('Le mot de passe doit faire au moins ' + LONGUEUR_MIN + ' caracteres.');
  }
  if (valeur.length > LONGUEUR_MAX) {
    raisons.push('Le mot de passe ne doit pas depasser ' + LONGUEUR_MAX + ' caracteres.');
  }
  if (valeur !== valeur.trim()) {
    raisons.push('Le mot de passe ne doit pas commencer ni finir par un espace.');
  }
  if (!/[A-Za-z]/.test(valeur)) {
    raisons.push('Le mot de passe doit contenir au moins une lettre.');
  }
  if (!/[0-9]/.test(valeur)) {
    raisons.push('Le mot de passe doit contenir au moins un chiffre.');
  }
  if (INTERDITS.includes(bas)) {
    raisons.push('Ce mot de passe est trop courant : choisissez-en un autre.');
  }
  if (suiteTriviale(valeur)) {
    raisons.push('Evitez une suite de caracteres identiques ou consecutifs.');
  }
  const id = String(identifiant ?? '').trim().toLowerCase();
  if (id.length >= 3 && bas.includes(id)) {
    raisons.push("Le mot de passe ne doit pas contenir l'identifiant du compte.");
  }
  const prenom = String(nom ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';
  if (prenom.length >= 4 && bas.includes(prenom)) {
    raisons.push('Le mot de passe ne doit pas contenir le nom du compte.');
  }

  return raisons;
}

function estValide(motDePasse, contexte) {
  return problemes(motDePasse, contexte).length === 0;
}

/** Refuse en expliquant la premiere raison : un message, pas un paragraphe. */
function exiger(motDePasse, contexte) {
  const raisons = problemes(motDePasse, contexte);
  if (raisons.length > 0) throw new RangeError(raisons[0]);
  return normaliser(motDePasse);
}

/** Indicateur affiche pendant la saisie : faible, moyen, fort. */
function force(motDePasse, contexte) {
  const valeur = normaliser(motDePasse);
  if (!estValide(valeur, contexte)) return { niveau: 'faible', score: 0 };

  let score = 1;
  if (valeur.length >= 12) score += 1;
  if (/[A-Z]/.test(valeur) && /[a-z]/.test(valeur)) score += 1;
  if (/[^A-Za-z0-9]/.test(valeur)) score += 1;
  if (new Set(valeur).size >= 8) score += 1;

  if (score >= 4) return { niveau: 'fort', score };
  if (score >= 2) return { niveau: 'moyen', score };
  return { niveau: 'faible', score };
}

module.exports = { LONGUEUR_MIN, LONGUEUR_MAX, INTERDITS, problemes, estValide, exiger, force };
