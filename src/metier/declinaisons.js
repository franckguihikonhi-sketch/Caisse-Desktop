'use strict';

/**
 * Declinaisons : un meme produit vendu en plusieurs formats, donc a plusieurs
 * prix.
 *
 * Le cas vient du bar : l'APF se sert en petit, en moyen et en grand, a 2 000,
 * 2 500 et 3 000 francs. Trois prix pour un seul produit.
 *
 * Deux mauvaises reponses existent. Mettre trois prix dans une meme fiche
 * casse tout le reste : le stock ne saurait plus quoi decompter, le ticket ne
 * saurait plus quoi imprimer, et le benefice ne saurait plus quoi soustraire.
 * Laisser trois fiches sans lien encombre la carte de doublons apparents.
 *
 * La reponse retenue est celle des caisses professionnelles : trois fiches
 * bien distinctes en base - chacune avec son prix, son stock et son code -
 * mais UNE SEULE carte a l'ecran, qui demande le format au moment de servir.
 *
 * La regle de rapprochement est volontairement visible et sans magie : un nom
 * ecrit « Produit - Format » signale une declinaison. Deux fiches ou plus qui
 * partagent le meme produit ET la meme famille forment un groupe. Une fiche
 * seule reste une fiche ordinaire : rien ne change pour le reste de la carte.
 *
 * Fonctions pures : ni base, ni fenetre, donc verifiables directement.
 */

/** Le separateur ecrit dans la designation : « APF - Grand ». */
const SEPARATEUR = /\s+-\s+/;

/** Deux noms ne different pas par la casse ni par les espaces en trop. */
function cle(valeur) {
  return String(valeur ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Coupe « APF - Grand » en produit et format. Rend `null` comme format quand
 * le nom ne porte pas de declinaison.
 */
function separer(designation) {
  const texte = String(designation ?? '').trim().replace(/\s+/g, ' ');
  const coupe = texte.split(SEPARATEUR);
  if (coupe.length < 2) return { produit: texte, format: null };
  const format = coupe.slice(1).join(' - ').trim();
  const produit = coupe[0].trim();
  if (!produit || !format) return { produit: texte, format: null };
  return { produit, format };
}

/** L'identite d'un groupe : le produit et sa famille, jamais l'un sans l'autre. */
function identite(article) {
  return cle(separer(article?.designation).produit) + '\u0000' + cle(article?.categorie);
}

/**
 * Rassemble les declinaisons d'une liste d'articles, en gardant l'ordre
 * d'origine : le groupe prend la place de sa premiere declinaison.
 *
 * Rend une liste d'entrees :
 *  - `{ groupe: false, article }` pour un article ordinaire ;
 *  - `{ groupe: true, produit, categorie, formats, prixMini, prixMaxi }`
 *    pour un produit decline, `formats` donnant chaque fiche et son libelle.
 */
function grouper(articles = []) {
  const liste = Array.isArray(articles) ? articles.filter(Boolean) : [];

  const comptes = new Map();
  for (const article of liste) {
    const { format } = separer(article.designation);
    if (!format) continue;
    const id = identite(article);
    comptes.set(id, (comptes.get(id) ?? 0) + 1);
  }

  const entrees = [];
  const groupes = new Map();
  for (const article of liste) {
    const { produit, format } = separer(article.designation);
    const id = identite(article);
    // Une declinaison toute seule n'est pas un groupe : ce serait une carte
    // qui demande un choix sans alternative.
    if (!format || (comptes.get(id) ?? 0) < 2) {
      entrees.push({ groupe: false, article });
      continue;
    }

    if (!groupes.has(id)) {
      const entree = {
        groupe: true,
        produit,
        categorie: article.categorie ?? null,
        formats: [],
        prixMini: null,
        prixMaxi: null,
      };
      groupes.set(id, entree);
      entrees.push(entree);
    }
    const entree = groupes.get(id);
    entree.formats.push({ libelle: format, article });
    const prix = Number(article.prixUnitaire) || 0;
    entree.prixMini = entree.prixMini === null ? prix : Math.min(entree.prixMini, prix);
    entree.prixMaxi = entree.prixMaxi === null ? prix : Math.max(entree.prixMaxi, prix);
  }

  return entrees;
}

/**
 * Le prix a afficher sur la carte d'un groupe : un seul chiffre si tous les
 * formats valent pareil, une fourchette sinon.
 */
function fourchette(entree, formater = (n) => String(n)) {
  if (!entree?.groupe) return formater(entree?.article?.prixUnitaire ?? 0);
  if (entree.prixMini === entree.prixMaxi) return formater(entree.prixMini);
  return formater(entree.prixMini) + ' a ' + formater(entree.prixMaxi);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { separer, grouper, fourchette, identite, SEPARATEUR };
}

if (typeof globalThis !== 'undefined') {
  globalThis.Declinaisons = { separer, grouper, fourchette };
}
