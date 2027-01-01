'use strict';

/*
 * Les matieres de la cuisine.
 *
 * Un plat ne se stocke pas : le poisson braise n'existe pas avant qu'on le
 * commande. Ce que le maquis achete et compte, ce sont les MATIERES - les
 * poissons, les pondeuses, les escargots, le cabri, l'huile, l'attieke.
 *
 * Le logiciel tient donc le stock des matieres, et une fiche dit ce que
 * chaque plat consomme : « 1 poisson braise = 1 poisson + 0,2 kg d'attieke ».
 * Vendre le plat retire la matiere, automatiquement.
 *
 * Ce fichier ne connait pas la base de donnees. Il sait compter, convertir
 * et nommer, rien de plus.
 */

/**
 * Les unites d'achat du maquis.
 *
 * `entiere` dit si l'unite se compte au lieu de se peser. On compte les
 * poissons, on pese le cabri. Une unite qui se compte accepte quand meme la
 * demie - un demi-poisson, une demi-bouteille - parce que le maquis sert
 * vraiment des demi-portions ; elle n'accepte simplement pas 0,27 poisson.
 */
const UNITES = Object.freeze([
  Object.freeze({ code: 'piece', libelle: 'Piece', court: '', entiere: true, pluriel: 'pieces' }),
  Object.freeze({ code: 'kg', libelle: 'Kilogramme', court: 'kg', entiere: false, pluriel: 'kg' }),
  Object.freeze({ code: 'g', libelle: 'Gramme', court: 'g', entiere: true, pluriel: 'g' }),
  Object.freeze({ code: 'litre', libelle: 'Litre', court: 'L', entiere: false, pluriel: 'L' }),
  Object.freeze({ code: 'tas', libelle: 'Tas', court: 'tas', entiere: true, pluriel: 'tas' }),
  Object.freeze({ code: 'sac', libelle: 'Sac', court: 'sac', entiere: true, pluriel: 'sacs' }),
  Object.freeze({ code: 'carton', libelle: 'Carton', court: 'carton', entiere: true, pluriel: 'cartons' }),
  Object.freeze({ code: 'botte', libelle: 'Botte', court: 'botte', entiere: true, pluriel: 'bottes' }),
]);

const UNITE_PAR_DEFAUT = 'piece';

function unite(code) {
  const cherche = String(code ?? '').trim().toLowerCase();
  return UNITES.find((u) => u.code === cherche) ?? UNITES[0];
}

function uniteConnue(code) {
  return UNITES.some((u) => u.code === String(code ?? '').trim().toLowerCase());
}

function nombre(valeur) {
  const n = Number(valeur);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Arrondit une quantite selon son unite.
 *
 * Ce qui se compte va par demies : un poisson, un demi-poisson, mais jamais
 * 0,27 poisson. Ce qui se pese garde trois decimales, de quoi ecrire
 * 0,250 kg sans trainer d'erreur de virgule flottante.
 *
 * C'est ce qui fait que vendre une demi-portion sur 15 poissons en laisse
 * 14,5 en reserve, et non 14 : la caisse ne doit jamais prendre plus que ce
 * qui est sorti de la cuisine.
 */
function arrondirQuantite(valeur, codeUnite) {
  const n = nombre(valeur);
  if (unite(codeUnite).entiere) return Math.round(n * 2) / 2;
  return Math.round(n * 1000) / 1000;
}

/** Une quantite telle qu'on la lit sur l'ecran : « 12 poissons », « 2,5 kg ». */
function decrireQuantite(valeur, codeUnite) {
  const u = unite(codeUnite);
  const n = arrondirQuantite(valeur, u.code);
  const chiffre = Number.isInteger(n) ? String(n) : String(n).replace('.', ',');
  if (u.code === 'piece') return chiffre;
  return chiffre + ' ' + u.court;
}

/* ---------------------------------------------------------------------------
   Etat d'une matiere au magasin
   --------------------------------------------------------------------------- */

/**
 * Epuise, bientot fini, ou assez.
 *
 * « manquant » est a part : le stock est passe sous zero parce qu'on a vendu
 * plus que ce qui avait ete declare a l'entree. Ce n'est pas une faute du
 * logiciel, c'est un achat que personne n'a saisi - et il faut le voir.
 */
function etatMatiere(matiere) {
  const stock = nombre(matiere?.stock);
  const seuil = nombre(matiere?.seuilAlerte ?? matiere?.seuil_alerte);
  if (stock < 0) return 'manquant';
  if (stock <= 0) return 'epuise';
  if (seuil > 0 && stock <= seuil) return 'bientot';
  return 'assez';
}

const LIBELLES_ETAT = Object.freeze({
  manquant: 'Manquant',
  epuise: 'Fini',
  bientot: 'Bientot fini',
  assez: 'En reserve',
});

function libelleEtat(etat) {
  return LIBELLES_ETAT[etat] ?? 'Inconnu';
}

/** Resume du magasin de cuisine, pour les cartes en haut de l'ecran. */
function resume(matieres) {
  const liste = Array.isArray(matieres) ? matieres : [];
  let valeur = 0;
  let epuisees = 0;
  let bientot = 0;
  let manquantes = 0;
  for (const m of liste) {
    const etat = m.etat ?? etatMatiere(m);
    if (etat === 'epuise') epuisees += 1;
    if (etat === 'bientot') bientot += 1;
    if (etat === 'manquant') manquantes += 1;
    // Une matiere en negatif ne vaut rien : elle n'ajoute pas de valeur.
    valeur += Math.max(0, nombre(m.stock)) * nombre(m.prixUnitaire ?? m.prix_unitaire);
  }
  return {
    total: liste.length,
    epuisees,
    bientot,
    manquantes,
    // Ce qu'il y a encore a servir : le chiffre que le patron regarde avant
    // d'ouvrir. Une reserve ne descend plus sous zero.
    enReserve: liste.length - epuisees - manquantes,
    valeurStock: Math.round(valeur),
  };
}

/* ---------------------------------------------------------------------------
   Fiches de plat
   --------------------------------------------------------------------------- */

/**
 * Verifie une ligne de fiche avant de l'enregistrer.
 * Une quantite nulle n'a pas de sens : pour retirer une matiere d'un plat,
 * on retire la ligne, on ne met pas zero.
 *
 * `choix` distingue les deux sortes de lignes :
 *  - false : la matiere entre TOUJOURS dans le plat (l'attieke du poisson) ;
 *  - true  : la matiere est une possibilite parmi d'autres, et le serveur
 *            tranche a la commande (brochette de cabri, de poulet, de
 *            poisson). Une seule des lignes au choix est consommee.
 */
function verifierLigneFiche({ matiereId, quantite, unite: codeUnite, choix = false } = {}) {
  const id = Number(matiereId);
  if (!Number.isInteger(id) || id <= 0) throw new RangeError('Choisissez la matiere utilisee.');
  const q = arrondirQuantite(quantite, codeUnite);
  if (!(q > 0)) {
    throw new RangeError('Dites quelle quantite ce plat consomme, en plus de zero.');
  }
  return { matiereId: id, quantite: q, choix: Boolean(choix) };
}

/** Les lignes toujours consommees d'une fiche. */
function partieFixe(fiche) {
  return (Array.isArray(fiche) ? fiche : []).filter((l) => !l.choix);
}

/** Les matieres proposees au choix pour ce plat. */
function partieAuChoix(fiche) {
  return (Array.isArray(fiche) ? fiche : []).filter((l) => l.choix);
}

/** Ce plat oblige-t-il a trancher avant d'etre commande ? */
function demandeUnChoix(fiche) {
  return partieAuChoix(fiche).length > 0;
}

/**
 * Ce qu'une commande consomme reellement.
 *
 * `matiereChoisieId` est la matiere retenue par le serveur. Sans choix a
 * faire, elle est ignoree ; avec un choix a faire, elle est obligatoire -
 * on refuse plutot que de retirer la mauvaise viande de la reserve.
 */
function consommationDUneCommande(fiche, quantite, matiereChoisieId = null) {
  const portions = nombre(quantite);
  if (!(portions > 0)) return [];

  const besoins = partieFixe(fiche).map((l) => ({
    matiereId: l.matiereId,
    quantite: nombre(l.quantite) * portions,
  }));

  const options = partieAuChoix(fiche);
  if (options.length > 0) {
    const retenue = options.find((l) => l.matiereId === Number(matiereChoisieId));
    if (!retenue) throw new RangeError('Dites avec quelle matiere ce plat est prepare.');
    besoins.push({ matiereId: retenue.matiereId, quantite: nombre(retenue.quantite) * portions });
  }

  return besoins
    .filter((b) => b.quantite > 0)
    .map((b) => ({ matiereId: b.matiereId, quantite: Math.round(b.quantite * 1000) / 1000 }));
}

/**
 * Nettoie la composition retenue par le serveur a la commande.
 *
 * La fiche dit ce qu'un plat contient d'habitude ; la commande dit ce qu'il
 * contient AUJOURD'HUI. Le client ne veut pas d'attieke, la cuisine n'a plus
 * d'oignon, le patron rajoute une part de viande : la caisse doit retirer de
 * la reserve exactement ce que le cuisinier a mis dans l'assiette, pas ce que
 * la fiche prevoyait.
 *
 * On rend une liste propre `[{ matiereId, quantite }]` par portion, les
 * doublons additionnes et les quantites nulles ecartees.
 */
function nettoyerComposition(composition) {
  if (!Array.isArray(composition)) return [];
  const parMatiere = new Map();
  for (const ligne of composition) {
    const matiereId = Number(ligne?.matiereId);
    if (!Number.isInteger(matiereId) || matiereId <= 0) continue;
    // Une case decochee reste dans la liste mais ne consomme rien.
    if (ligne?.retenue === false) continue;
    const q = nombre(ligne?.quantite);
    if (!(q > 0)) continue;
    parMatiere.set(matiereId, nombre(parMatiere.get(matiereId)) + q);
  }
  return [...parMatiere].map(([matiereId, quantite]) => ({
    matiereId,
    quantite: Math.round(quantite * 1000) / 1000,
  }));
}

/**
 * Ce que consomme une commande dont le serveur a compose l'assiette lui-meme.
 * La fiche n'intervient plus : la liste retenue fait foi.
 */
function consommationChoisie(composition, quantite) {
  const portions = nombre(quantite);
  if (!(portions > 0)) return [];
  return nettoyerComposition(composition)
    .map((l) => ({ matiereId: l.matiereId, quantite: Math.round(l.quantite * portions * 1000) / 1000 }))
    .filter((l) => l.quantite > 0);
}

/**
 * La composition proposee d'emblee quand la commande s'affiche : tout ce que
 * la fiche prevoit, les lignes fixes cochees, les lignes au choix decochees
 * tant que le serveur n'a pas tranche.
 */
function compositionProposee(fiche, matiereChoisieId = null) {
  const choisie = Number(matiereChoisieId);
  return (Array.isArray(fiche) ? fiche : []).map((l) => ({
    matiereId: l.matiereId,
    matiere: l.matiere,
    unite: l.unite,
    quantite: nombre(l.quantite),
    quantiteLibelle: l.quantiteLibelle,
    stock: nombre(l.stock),
    stockLibelle: l.stockLibelle,
    choix: Boolean(l.choix),
    // Sans choix a faire, tout part ; avec un choix, seule la matiere
    // retenue est cochee.
    retenue: l.choix ? l.matiereId === choisie : true,
    epuisee: nombre(l.stock) < nombre(l.quantite),
  }));
}

/** Ce que coute une ligne de fiche. */
function coutLigne(l) {
  return nombre(l.quantite) * nombre(l.prixUnitaire ?? l.prix_unitaire);
}

/**
 * Ce que coute la matiere d'une portion, d'apres la fiche.
 *
 * Les matieres au choix ne s'additionnent pas : une brochette est au cabri
 * OU au poulet, jamais aux deux. On retient la plus chere, pour que la marge
 * annoncee soit la plus prudente - mieux vaut une marge sous-estimee qu'un
 * patron qui se croit gagnant.
 */
function coutMatiere(lignes) {
  const liste = Array.isArray(lignes) ? lignes : [];
  let total = 0;
  for (const l of liste.filter((x) => !x.choix)) total += coutLigne(l);
  const options = liste.filter((x) => x.choix);
  if (options.length > 0) total += Math.max(...options.map(coutLigne));
  return Math.round(total);
}

/** Marge d'un plat : ce qu'il reste quand la matiere est payee. */
function margePlat(prixVente, coutDeLaMatiere) {
  const vente = Math.round(nombre(prixVente));
  const achat = Math.round(nombre(coutDeLaMatiere));
  const gain = vente - achat;
  return {
    prixVente: vente,
    coutMatiere: achat,
    gain,
    taux: vente > 0 && achat > 0 ? Math.round((gain / vente) * 100) : null,
    perte: achat > 0 && gain < 0,
  };
}

/* ---------------------------------------------------------------------------
   Consommation a la vente
   --------------------------------------------------------------------------- */

/**
 * Ce qu'une vente doit retirer du magasin de cuisine.
 *
 * `lignes` : ce qui a ete vendu ({ articleId, quantite }).
 * `fiches` : les fiches connues, par article ({ articleId -> [{matiereId, quantite}] }).
 *
 * Les plats vendus plusieurs fois sont regroupes : une seule sortie par
 * matiere et par vente, plus lisible dans l'historique.
 *
 * Un plat sans fiche ne consomme rien - et c'est voulu : on ne devine pas
 * une recette. L'ecran Cuisine signale ces plats pour qu'on les renseigne.
 */
function consommationDUneVente(lignes, fiches) {
  const parMatiere = new Map();
  for (const ligne of Array.isArray(lignes) ? lignes : []) {
    const fiche = fiches?.[ligne?.articleId] ?? fiches?.get?.(ligne?.articleId);
    if (!Array.isArray(fiche) || fiche.length === 0) continue;
    const portions = nombre(ligne.quantite);
    if (!(portions > 0)) continue;
    for (const composant of fiche) {
      const besoin = nombre(composant.quantite) * portions;
      if (!(besoin > 0)) continue;
      parMatiere.set(composant.matiereId, (parMatiere.get(composant.matiereId) ?? 0) + besoin);
    }
  }
  return [...parMatiere.entries()]
    .map(([matiereId, quantite]) => ({ matiereId, quantite: Math.round(quantite * 1000) / 1000 }))
    .sort((a, b) => a.matiereId - b.matiereId);
}

/**
 * Combien de portions la matiere restante permet-elle encore ?
 *
 * Sert a prevenir le patron (« il ne reste de quoi faire que 3 poissons
 * braises »), jamais a empecher une vente : la cuisine s'approvisionne en
 * cours de soiree sans toujours passer par la caisse.
 */
function portionsPossibles(fiche, stocksParMatiere) {
  const lignes = (Array.isArray(fiche) ? fiche : []).filter((l) => nombre(l.quantite) > 0);
  if (lignes.length === 0) return null;
  const dispoDe = (l) => nombre(stocksParMatiere?.[l.matiereId] ?? stocksParMatiere?.get?.(l.matiereId));
  const combien = (l) => Math.floor(Math.max(0, dispoDe(l)) / nombre(l.quantite));

  // Les matieres toujours presentes limitent chacune le service.
  let possible = Infinity;
  for (const l of lignes.filter((x) => !x.choix)) possible = Math.min(possible, combien(l));

  // Les matieres au choix, elles, s'ajoutent : s'il n'y a plus de cabri mais
  // encore du poulet, la brochette se sert toujours.
  const options = lignes.filter((x) => x.choix);
  if (options.length > 0) {
    possible = Math.min(possible, options.reduce((somme, l) => somme + combien(l), 0));
  }
  return Number.isFinite(possible) ? possible : null;
}

/** Nom propre d'une matiere : sans espaces inutiles, jamais vide. */
function nomValide(nom) {
  const propre = String(nom ?? '').trim().replace(/\s+/g, ' ');
  if (propre.length < 2) throw new RangeError('Donnez un nom a la matiere (2 lettres au moins).');
  if (propre.length > 60) throw new RangeError('Ce nom est trop long (60 caracteres au plus).');
  return propre;
}

module.exports = {
  UNITES, UNITE_PAR_DEFAUT, unite, uniteConnue,
  arrondirQuantite, decrireQuantite,
  etatMatiere, libelleEtat, resume,
  verifierLigneFiche, coutMatiere, coutLigne, margePlat,
  partieFixe, partieAuChoix, demandeUnChoix, consommationDUneCommande,
  nettoyerComposition, consommationChoisie, compositionProposee,
  consommationDUneVente, portionsPossibles, nomValide,
};
