'use strict';

/**
 * Le prix reellement porte par une ligne.
 *
 * Deux besoins de la salle se rejoignent ici :
 *
 *  - le **prix libre** : la patronne fait un geste a un habitue, ou le prix
 *    du jour n'est pas celui de la carte. La caissiere tape le montant, la
 *    caisse l'accepte, et garde le prix de la carte a cote pour que
 *    l'historique dise de combien on s'en est ecarte ;
 *  - la **demi-portion** : un enfant mange une demi-assiette. Le prix est la
 *    moitie de celui de la carte, arrondi au franc superieur - on ne rend pas
 *    la monnaie a 0,5 F, et arrondir vers le bas ferait perdre un franc a
 *    chaque demi-plat.
 *
 * Quand les deux se presentent, c'est le prix tape qui gagne : la caissiere a
 * sous les yeux ce que le client doit payer, le logiciel ne la corrige pas.
 */

function entierPositif(valeur) {
  if (valeur === null || valeur === undefined || valeur === '') return null;
  const n = Number(valeur);
  if (!Number.isFinite(n) || n < 0) {
    throw new RangeError('Le prix doit etre un montant positif ou nul.');
  }
  return Math.round(n);
}

/**
 * @param {number} catalogue Prix de la carte pour l'unite vendue.
 * @param {Object} [options] { prixUnitaire, demi }
 * @returns {number} Le prix a inscrire sur la ligne.
 */
function prixApplique(catalogue, { prixUnitaire = null, demi = false } = {}) {
  const tape = entierPositif(prixUnitaire);
  if (tape !== null) return tape;
  if (demi) return Math.ceil(Number(catalogue) / 2);
  return Math.round(Number(catalogue));
}

/** Le prix a-t-il ete change a la main, hors demi-portion ? */
function prixChange(catalogue, applique, demi = false) {
  const attendu = demi ? Math.ceil(Number(catalogue) / 2) : Math.round(Number(catalogue));
  return Math.round(Number(applique)) !== attendu;
}

/** Ce qu'une ligne prend a la reserve : une demi-assiette, un demi-poisson. */
function portions(quantite, demi = false) {
  const q = Number(quantite) || 0;
  return demi ? q / 2 : q;
}

module.exports = { prixApplique, prixChange, portions };
