'use strict';

/*
 * Faut-il demander ce qui entre dans le plat ?
 *
 * A chaque plat commande, la caisse ouvre la liste des matieres de la cuisine
 * pour que le caissier coche ce que le cuisinier va mettre dans l'assiette.
 * Mais une biere n'a rien a composer : il faut donc savoir reconnaitre un
 * plat d'une boisson, et le faire avec ce que la caisse sait deja, sans
 * demander au patron de reparametrer quoi que ce soit.
 *
 * Deux signaux, dans cet ordre :
 *
 *  1. La destination. Les familles declarees « bar » dans les reglages
 *     partent au comptoir ; tout le reste part en cuisine. C'est la meme
 *     regle que les bons de commande, donc elle ne surprend personne.
 *
 *  2. Le stock, pour les maquis qui rangent tout dans une seule famille -
 *     « Extra » par exemple - boissons et plats melanges. Une boisson
 *     s'achete et se reapprovisionne, elle a un stock ; un plat n'existe pas
 *     avant d'etre commande, il n'en a pas. Une fiche de matieres, ou un
 *     article qu'on ne stocke pas, ou un article a zero : c'est un plat.
 *     Une boisson en rupture n'arrive jamais jusqu'ici, la vente est refusee
 *     avant pour stock insuffisant.
 *
 * Ce fichier ne connait ni la base, ni l'ecran. Il repond oui ou non.
 */

/** Le plat a-t-il une fiche de matieres enregistree ? */
function aUneFiche(fiche) {
  return Array.isArray(fiche) && fiche.length > 0;
}

/**
 * Cet article se compose-t-il a la commande ?
 *
 * `estPlat` vient de la caisse (destination cuisine ou bar) ; `article` est
 * la ligne de la carte telle que l'ecran la connait ; `fiche` et `reserve`
 * sont ce que la cuisine propose.
 */
function fautDemanderLaComposition({
  estPlat = true, article = {}, fiche = [], reserve = [],
} = {}) {
  // Ce qui part au bar ne passe pas par la cuisine.
  if (estPlat === false) return false;
  // Une cuisine vide n'a rien a proposer : inutile d'ouvrir une fenetre.
  const matieres = (Array.isArray(fiche) ? fiche.length : 0)
    + (Array.isArray(reserve) ? reserve.length : 0);
  if (matieres === 0) return false;
  // Une fiche existe : on montre la composition prevue.
  if (aUneFiche(fiche)) return true;
  // Un plat ne se stocke pas ; une boisson si.
  if (article?.suiviStock === false) return true;
  return Number(article?.stock ?? 0) <= 0;
}

/**
 * Le plat servi est-il une demi-portion ?
 *
 * « Quand on choisit la moitie de ce qui entre dans la preparation, cela
 * doit modifier le prix de vente de moitie aussi. » Le caissier ne cherche
 * pas une case a cocher : il met la moitie de poisson et la moitie
 * d'attieke, et la caisse doit comprendre toute seule qu'il sert une demi
 * assiette.
 *
 * On compare donc ce qui est retenu a ce que la portion entiere demande :
 * si TOUT ce qui entre dans le plat est a la moitie, c'est une demi-portion.
 * Une seule matiere reduite - moins de piment, pas d'attieke - ne l'est pas :
 * c'est un gout, pas une demi-assiette, et le prix ne bouge pas.
 *
 * `lignes` porte `quantite` (ce qui est servi), `reference` (la portion
 * entiere) et `retenue`.
 */
function partServie(lignes) {
  const retenues = (Array.isArray(lignes) ? lignes : [])
    .filter((l) => l && l.retenue !== false && Number(l.quantite) > 0
      && Number(l.reference) > 0);
  if (retenues.length === 0) return 1;

  const parts = retenues.map((l) => Number(l.quantite) / Number(l.reference));
  // Toutes a la meme fraction, sinon c'est un plat arrange, pas une demi-part.
  const premiere = parts[0];
  if (!parts.every((part) => Math.abs(part - premiere) < 0.001)) return 1;
  return premiere;
}

/** Vrai quand la composition retenue correspond a une demi-portion. */
function estDemiPortion(lignes) {
  return Math.abs(partServie(lignes) - 0.5) < 0.001;
}

// Charge comme un simple script dans la fenetre, « module » n'existe pas :
// sans cette garde, le rendu s'arrete sur une erreur de console.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { fautDemanderLaComposition, aUneFiche, partServie, estDemiPortion };
}

/* L'ecran de vente charge ce fichier comme un simple script : il y trouve la
   meme regle que les tests, et personne ne la reecrit a cote. */
if (typeof globalThis !== 'undefined') {
  globalThis.CompositionCommande = {
    fautDemanderLaComposition, aUneFiche, partServie, estDemiPortion,
  };
}
