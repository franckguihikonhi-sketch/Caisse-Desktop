'use strict';

/*
 * Approvisionnement des plats : la cuisine, et rien que la cuisine.
 *
 * Le patron prepare le matin un nombre de portions, le logiciel les decompte
 * a mesure qu'on vend, et l'ecran dit ce qui est epuise. Les boissons ne
 * passent jamais par ici : elles ont leurs Achats et leur Stock.
 *
 * La protection est posee ICI, pas seulement dans l'ecran : meme appele par
 * un autre bout du programme, un appro refuse de toucher une boisson.
 */

const articles = require('./articles');
const stocks = require('./stocks');
const { lireParametres } = require('./base');
const metier = require('../metier/appro-plats');

/** Les familles servies au bar, telles que reglees par le patron. */
function famillesBar(base) {
  return lireParametres(base)['restaurant.familles_bar'] ?? '';
}

function entier(valeur) {
  const n = Number(valeur);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** Un plat, avec ce qu'il coute, ce qu'il rapporte et ce qu'il en reste. */
function decrire(article) {
  const prixAchat = entier(article.prixAchatPiece);
  return {
    id: article.id,
    reference: article.reference,
    designation: article.designation,
    categorie: article.categorie,
    stock: entier(article.stock),
    stockLibelle: article.stockLibelle,
    seuilAlerte: entier(article.seuilAlerte),
    suiviStock: article.suiviStock,
    prixVente: entier(article.prixUnitaire),
    prixAchat,
    marge: metier.marge(article.prixUnitaire, prixAchat),
    etat: metier.etatStock({ ...article, prixAchat }),
  };
}

/** Tous les plats de la carte. Les boissons restent dehors. */
function lister(base, { inclureInactifs = false } = {}) {
  const tous = articles.lister(base, { inclureInactifs });
  const plats = metier.filtrerPlats(tous, famillesBar(base)).map(decrire);
  return { plats, resume: metier.resume(plats) };
}

/** Lit un plat et refuse tout ce qui n'en est pas un. */
function exigerPlat(base, articleId) {
  const article = articles.lireParId(base, articleId);
  if (!article) throw new RangeError('Plat introuvable.');
  if (!metier.estPlat(article, famillesBar(base))) {
    throw new RangeError(
      article.designation + " est servi au bar : cet ecran ne gere que les plats. " +
      'Passez par Achats pour les boissons.'
    );
  }
  return article;
}

/**
 * Entree de portions preparees.
 *
 * Le prix d'achat est la matiere que coute UNE portion. On le garde sur
 * l'article : c'est lui qui fait la marge et le ratio matiere du soir.
 */
function approvisionner(base, {
  articleId,
  quantite,
  prixAchatUnitaire = null,
  motif = '',
  utilisateurId = null,
} = {}) {
  const plat = exigerPlat(base, articleId);
  const portions = entier(quantite);
  if (portions <= 0) throw new RangeError('Indiquez combien de portions ont ete preparees.');

  return base.transaction(() => {
    // Un plat sans suivi ne decompte rien : l'approvisionner n'aurait aucun
    // effet visible. On l'allume plutot que de laisser le patron devant un
    // stock qui ne bouge jamais sans comprendre pourquoi.
    if (!plat.suiviStock) {
      base.prepare('UPDATE articles SET suivi_stock = 1 WHERE id = ?').run(plat.id);
    }

    if (prixAchatUnitaire !== null && prixAchatUnitaire !== '') {
      const prix = entier(prixAchatUnitaire);
      if (prix < 0) throw new RangeError('Le prix d achat ne peut pas etre negatif.');
      base.prepare('UPDATE articles SET prix_achat_piece = ? WHERE id = ?').run(prix, plat.id);
    }

    stocks.mouvement(base, {
      articleId: plat.id,
      type: 'entree',
      quantite: portions,
      unite: 'piece',
      motif: motif || 'Appro cuisine',
      utilisateurId,
    });

    return decrire(articles.lireParId(base, plat.id));
  })();
}

/**
 * Ce qui reste le soir et qui est perdu : invendus jetes.
 * Un motif est exige -- c'est une perte, elle doit s'expliquer.
 */
function declarerPerte(base, { articleId, quantite, motif = '', utilisateurId = null } = {}) {
  const plat = exigerPlat(base, articleId);
  const portions = entier(quantite);
  if (portions <= 0) throw new RangeError('Indiquez combien de portions sont perdues.');
  if (!String(motif).trim()) throw new RangeError('Dites pourquoi ces portions sont perdues.');

  stocks.mouvement(base, {
    articleId: plat.id,
    type: 'sortie',
    quantite: portions,
    unite: 'piece',
    motif: String(motif).trim(),
    utilisateurId,
  });
  return decrire(articles.lireParId(base, plat.id));
}

/** Corrige les prix d'un plat sans passer par la fiche article complete. */
function fixerPrix(base, { articleId, prixVente = null, prixAchatUnitaire = null } = {}) {
  const plat = exigerPlat(base, articleId);
  const champs = [];
  const valeurs = [];

  if (prixVente !== null && prixVente !== '') {
    const vente = entier(prixVente);
    if (vente <= 0) throw new RangeError('Le prix de vente doit etre positif.');
    champs.push('prix_unitaire = ?');
    valeurs.push(vente);
  }
  if (prixAchatUnitaire !== null && prixAchatUnitaire !== '') {
    const achat = entier(prixAchatUnitaire);
    if (achat < 0) throw new RangeError('Le prix d achat ne peut pas etre negatif.');
    champs.push('prix_achat_piece = ?');
    valeurs.push(achat);
  }
  if (champs.length === 0) throw new RangeError('Aucun prix a changer.');

  base.prepare('UPDATE articles SET ' + champs.join(', ') + ' WHERE id = ?').run(...valeurs, plat.id);
  return decrire(articles.lireParId(base, plat.id));
}

/** Allume ou eteint le decompte des portions pour un plat. */
function suivreStock(base, { articleId, suivre = true } = {}) {
  const plat = exigerPlat(base, articleId);
  base.prepare('UPDATE articles SET suivi_stock = ? WHERE id = ?').run(suivre ? 1 : 0, plat.id);
  return decrire(articles.lireParId(base, plat.id));
}

module.exports = { lister, approvisionner, declarerPerte, fixerPrix, suivreStock, decrire };
