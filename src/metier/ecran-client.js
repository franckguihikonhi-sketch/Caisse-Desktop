'use strict';

/*
 * Ecran client des caisses a double ecran.
 *
 * Le deuxieme ecran est tourne vers l'acheteur. Il ne montre que ce qui le
 * concerne : les articles passes, le total, et la monnaie a rendre. Jamais de
 * marge, de stock, de bouton ni de donnee d'un autre client.
 *
 * Ce fichier ne contient aucun code Electron : il choisit l'ecran et met en
 * forme ce qu'il faut afficher. Le reste du programme s'occupe des fenetres.
 */

/** Combien d'articles sur la derniere ligne listee a l'acheteur. */
const LIGNES_VISIBLES = 8;

/**
 * Choisit l'ecran tourne vers le client parmi ceux que Windows annonce.
 *
 * Regle : l'ecran du caissier est l'ecran principal ; le client prend le
 * premier autre. Un seul ecran branche signifie pas d'ecran client -- on
 * refuse plutot que de recouvrir la caisse avec l'affichage de l'acheteur.
 *
 * @param {Array} ecrans liste facon Electron : { id, bounds, ... }
 * @param {number|null} principalId identifiant de l'ecran du caissier
 * @returns {object|null} l'ecran client, ou null s'il n'y en a pas
 */
function choisirEcranClient(ecrans, principalId = null) {
  if (!Array.isArray(ecrans) || ecrans.length < 2) return null;
  const autres = ecrans.filter((e) => e && e.id !== principalId);
  if (autres.length === 0) return null;
  // Ecran le plus a droite : sur un comptoir, c'est celui du client.
  return autres.slice().sort((a, b) => (b.bounds?.x ?? 0) - (a.bounds?.x ?? 0))[0];
}

/** Le patron a-t-il demande l'ecran client ? Livre eteint. */
function ecranClientDemande(parametres = {}) {
  return String(parametres['affichage.ecran_client'] ?? '0') === '1';
}

function nombre(valeur) {
  const n = Number(valeur);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Met en forme ce que l'acheteur doit voir.
 *
 * On ne recopie que des champs connus : meme si le panier de la caisse
 * grossit un jour de champs internes (marge, prix d'achat), rien ne peut
 * fuir vers l'ecran tourne vers la salle.
 */
function etatAffiche({ panier = [], totaux = null, mode = 'especes', recu = 0, boutique = '' } = {}) {
  const lignes = (Array.isArray(panier) ? panier : []).map((ligne) => ({
    // « designation » est le nom tel que la caisse le connait ; les autres
    // noms sont acceptes pour qu'un appel d'un autre ecran marche aussi.
    libelle: String(ligne?.libelle || ligne?.designation || ligne?.nom || 'Article'),
    quantite: nombre(ligne?.quantite),
    total: nombre(
      ligne?.totalTtc ?? ligne?.total ??
      nombre(ligne?.prixUnitaire ?? ligne?.prix) * nombre(ligne?.quantite)
    ),
  }));

  const total = nombre(totaux?.totalTtc);
  const montantRecu = nombre(recu);
  // La monnaie ne s'affiche qu'en especes, et seulement quand le client a
  // donne assez : annoncer un rendu negatif embrouille tout le monde.
  const rendu = mode === 'especes' && montantRecu >= total && montantRecu > 0
    ? montantRecu - total
    : null;

  return {
    boutique: String(boutique || ''),
    lignes: lignes.slice(-LIGNES_VISIBLES),
    nombreArticles: lignes.reduce((somme, l) => somme + l.quantite, 0),
    lignesMasquees: Math.max(0, lignes.length - LIGNES_VISIBLES),
    total,
    mode: String(mode || 'especes'),
    recu: mode === 'especes' ? montantRecu : 0,
    rendu,
    vide: lignes.length === 0,
  };
}

/** Message d'accueil quand le panier est vide, entre deux clients. */
function messageAccueil(boutique = '') {
  return boutique ? 'Bienvenue chez ' + boutique : 'Bienvenue';
}

module.exports = {
  LIGNES_VISIBLES,
  choisirEcranClient,
  ecranClientDemande,
  etatAffiche,
  messageAccueil,
};
