'use strict';

/*
 * Approvisionnement des plats.
 *
 * Dans un maquis, deux marchandises n'ont rien a voir :
 *  - les boissons se revendent telles quelles et vivent dans Achats / Stock ;
 *  - les plats se preparent le matin en un nombre de portions, se vendent
 *    dans la journee, et ce qui reste le soir ne vaut souvent plus rien.
 *
 * Cet ecran ne s'occupe QUE des plats. Il ne touche jamais une boisson, pour
 * qu'une erreur de saisie cote cuisine ne derange pas le stock du bar.
 *
 * Fichier sans base de donnees : il sait reconnaitre un plat et calculer une
 * marge, rien d'autre.
 */

const { listeFamilles, destinationLigne } = require('./service-salle');

/**
 * Est-ce un plat ? Tout ce qui ne part pas au bar part en cuisine : c'est
 * deja la regle des bons de commande, on garde exactement la meme pour ne pas
 * avoir deux definitions qui se contredisent un jour.
 */
function estPlat(article, famillesBar) {
  if (!article) return false;
  const familles = Array.isArray(famillesBar) ? famillesBar : listeFamilles(famillesBar);
  return destinationLigne({ categorie: article.categorie }, familles) === 'cuisine';
}

/** Les plats d'un catalogue, boissons mises de cote. */
function filtrerPlats(articles, famillesBar) {
  const familles = listeFamilles(famillesBar);
  return (Array.isArray(articles) ? articles : []).filter((a) => estPlat(a, familles));
}

function entier(valeur) {
  const n = Number(valeur);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/**
 * Ce que rapporte un plat.
 *
 * La marge en francs est ce qui reste quand on a paye la matiere. Le taux est
 * calcule sur le prix de vente : c'est ainsi qu'on raisonne en restauration,
 * et cela evite les taux a 300 % qui ne veulent rien dire au patron.
 */
function marge(prixVente, prixAchat) {
  const vente = entier(prixVente);
  const achat = entier(prixAchat);
  const gain = vente - achat;
  return {
    prixVente: vente,
    prixAchat: achat,
    gain,
    // Sans prix d'achat renseigne, on n'invente pas un taux : on dit qu'on ne sait pas.
    taux: vente > 0 && achat > 0 ? Math.round((gain / vente) * 100) : null,
    perte: achat > 0 && gain < 0,
  };
}

/** Ce que coute l'approvisionnement du jour, avant d'enregistrer. */
function coutAppro(quantite, prixAchatUnitaire) {
  const q = entier(quantite);
  const p = entier(prixAchatUnitaire);
  if (q <= 0 || p < 0) return 0;
  return q * p;
}

/**
 * Etat d'un plat au comptoir : assez, bientot fini, ou fini.
 * Le seuil d'alerte de l'article sert de reserve ; sans seuil, on previent
 * seulement quand il ne reste plus rien.
 */
function etatStock(article) {
  const suivi = article?.suiviStock ?? article?.suivi_stock;
  if (suivi === 0 || suivi === false) return 'non-suivi';
  const stock = entier(article?.stock);
  const seuil = entier(article?.seuilAlerte ?? article?.seuil_alerte);
  if (stock <= 0) return 'epuise';
  if (seuil > 0 && stock <= seuil) return 'bientot';
  return 'ok';
}

const LIBELLES_ETAT = Object.freeze({
  'non-suivi': 'Sans suivi',
  epuise: 'Epuise',
  bientot: 'Bientot fini',
  ok: 'En stock',
});

/** Resume de la journee cuisine, pour le haut de l'ecran. */
function resume(plats) {
  const liste = Array.isArray(plats) ? plats : [];
  const suivis = liste.filter((p) => etatStock(p) !== 'non-suivi');
  return {
    total: liste.length,
    suivis: suivis.length,
    epuises: suivis.filter((p) => etatStock(p) === 'epuise').length,
    bientot: suivis.filter((p) => etatStock(p) === 'bientot').length,
    sansPrixAchat: liste.filter((p) => entier(p.prixAchat) <= 0).length,
    valeurStock: suivis.reduce((somme, p) => somme + entier(p.stock) * entier(p.prixAchat), 0),
  };
}

module.exports = {
  estPlat,
  filtrerPlats,
  marge,
  coutAppro,
  etatStock,
  LIBELLES_ETAT,
  resume,
};
