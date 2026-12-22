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

/* ---------------------------------------------------------------------------
   Historique et annulation des appros
   Le patron peut se tromper : 200 portions au lieu de 20, ou le mauvais plat.
   Annuler refait le mouvement a l'envers, sans jamais effacer la trace du
   premier : les deux lignes restent dans l'historique du stock.
   --------------------------------------------------------------------------- */

/** Reference posee sur le mouvement qui annule un appro. */
function referenceAnnulation(mouvementId) {
  return 'ANNUL-APPRO-' + mouvementId;
}

const SQL_APPROS =
  'SELECT m.id, m.date_mouvement, m.quantite, m.motif, m.article_id, ' +
    'a.designation, a.categorie, a.prix_achat_piece, ' +
    'u.nom AS utilisateur, ' +
    '(SELECT x.id FROM mouvements_stock x WHERE x.reference = ' +
      "('ANNUL-APPRO-' || m.id) LIMIT 1) AS annulation_id, " +
    '(SELECT x.date_mouvement FROM mouvements_stock x WHERE x.reference = ' +
      "('ANNUL-APPRO-' || m.id) LIMIT 1) AS annule_le, " +
    '(SELECT x.motif FROM mouvements_stock x WHERE x.reference = ' +
      "('ANNUL-APPRO-' || m.id) LIMIT 1) AS motif_annulation " +
  'FROM mouvements_stock m ' +
  'JOIN articles a ON a.id = m.article_id ' +
  'LEFT JOIN utilisateurs u ON u.id = m.utilisateur_id ' +
  "WHERE m.type = 'entree' AND (m.reference IS NULL OR m.reference NOT LIKE 'ANNUL-%') ";

function enAppro(l) {
  const coutUnitaire = Number(l.prix_achat_piece) || 0;
  return {
    id: l.id,
    date: l.date_mouvement,
    articleId: l.article_id,
    designation: l.designation,
    categorie: l.categorie,
    quantite: l.quantite,
    motif: l.motif,
    utilisateur: l.utilisateur,
    coutUnitaire,
    cout: coutUnitaire * l.quantite,
    annule: Boolean(l.annulation_id),
    annuleLe: l.annule_le ?? null,
    motifAnnulation: l.motif_annulation ?? null,
  };
}

/** Les derniers appros de cuisine, annules compris pour garder la trace. */
function listerAppros(base, { articleId = null, limite = 100, inclureAnnules = true } = {}) {
  const borne = Math.max(1, Math.min(500, Number(limite) || 100));
  const familles = famillesBar(base);
  const sql = SQL_APPROS +
    (articleId ? 'AND m.article_id = ? ' : '') +
    'ORDER BY m.id DESC LIMIT ?';
  const lignes = base.prepare(sql).all(...(articleId ? [articleId, borne] : [borne]));
  return lignes
    // Les entrees de boissons passent par Achats : elles n'ont rien a faire ici.
    .filter((l) => metier.estPlat({ categorie: l.categorie }, familles))
    .map(enAppro)
    .filter((a) => inclureAnnules || !a.annule);
}

/**
 * Annule un appro : le stock redescend du nombre de portions entrees.
 *
 * Refus si les portions ont deja ete vendues -- on ne cree pas un stock
 * negatif pour faire plaisir a une annulation. Le message dit alors quoi
 * faire : passer par « Invendus » pour ce qui reste.
 */
function annulerAppro(base, { mouvementId, motif = '', utilisateurId = null } = {}) {
  const ligne = base.prepare(SQL_APPROS + 'AND m.id = ?').get(mouvementId);
  if (!ligne) throw new RangeError('Appro introuvable.');
  if (!metier.estPlat({ categorie: ligne.categorie }, famillesBar(base))) {
    throw new RangeError("Cette entree concerne une boisson : annulez-la depuis Achats.");
  }
  if (ligne.annulation_id) throw new RangeError('Cet appro a deja ete annule.');
  if (!String(motif).trim()) throw new RangeError('Dites pourquoi cet appro est annule.');

  const article = articles.lireParId(base, ligne.article_id);
  if (article.stock < ligne.quantite) {
    throw new RangeError(
      'Impossible d annuler : il ne reste que ' + article.stock + ' portion(s) sur les ' +
      ligne.quantite + ' entrees, le reste a deja ete vendu. ' +
      'Passez par « Invendus » pour sortir ce qui reste.'
    );
  }

  return base.transaction(() => {
    stocks.mouvement(base, {
      articleId: ligne.article_id,
      type: 'sortie',
      quantite: ligne.quantite,
      unite: 'piece',
      motif: 'Annulation appro : ' + String(motif).trim(),
      reference: referenceAnnulation(ligne.id),
      utilisateurId,
    });
    return {
      ...enAppro(base.prepare(SQL_APPROS + 'AND m.id = ?').get(mouvementId)),
      plat: decrire(articles.lireParId(base, ligne.article_id)),
    };
  })();
}

module.exports = {
  lister, approvisionner, declarerPerte, fixerPrix, suivreStock, decrire,
  listerAppros, annulerAppro, referenceAnnulation,
};
