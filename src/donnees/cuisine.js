'use strict';

/*
 * Le magasin de la cuisine.
 *
 * On ne compte pas les plats : on compte ce qui sert a les faire. Les
 * poissons, les pondeuses, les escargots, le cabri entrent ici quand le
 * marche est fait, et sortent tout seuls quand un plat est vendu, d'apres
 * la fiche du plat.
 *
 * Trois choses vivent dans ce fichier :
 *  - les matieres et leur stock ;
 *  - les mouvements (appro, perte, consommation, annulation) ;
 *  - les fiches de plat, qui relient un plat de la carte a ses matieres.
 */

const { horodater } = require('../metier/horodatage');
const metier = require('../metier/cuisine');
const serviceSalle = require('../metier/service-salle');
const { lireParametres } = require('./base');

function famillesBar(base) {
  return serviceSalle.listeFamilles(lireParametres(base)['restaurant.familles_bar'] ?? '');
}

/** Un plat = tout ce qui part en cuisine. Meme regle que les bons de commande. */
function estPlat(article, familles) {
  return serviceSalle.destinationLigne({ categorie: article?.categorie }, familles) === 'cuisine';
}

function nombre(valeur) {
  const n = Number(valeur);
  return Number.isFinite(n) ? n : 0;
}

/* ---------------------------------------------------------------------------
   Matieres
   --------------------------------------------------------------------------- */

function decrireMatiere(ligne) {
  const matiere = {
    id: ligne.id,
    nom: ligne.nom,
    unite: ligne.unite,
    uniteLibelle: metier.unite(ligne.unite).libelle,
    stock: nombre(ligne.stock),
    seuilAlerte: nombre(ligne.seuil_alerte),
    prixUnitaire: Math.round(nombre(ligne.prix_unitaire)),
    actif: ligne.actif === 1,
  };
  matiere.stockLibelle = metier.decrireQuantite(matiere.stock, matiere.unite);
  matiere.seuilLibelle = metier.decrireQuantite(matiere.seuilAlerte, matiere.unite);
  matiere.etat = metier.etatMatiere(matiere);
  matiere.etatLibelle = metier.libelleEtat(matiere.etat);
  matiere.valeurStock = Math.round(Math.max(0, matiere.stock) * matiere.prixUnitaire);
  return matiere;
}

function lireMatiere(base, id) {
  const ligne = base.prepare('SELECT * FROM matieres_cuisine WHERE id = ?').get(id);
  if (!ligne) throw new RangeError('Matiere introuvable.');
  return decrireMatiere(ligne);
}

function listerMatieres(base, { inclureInactives = false } = {}) {
  const sql = 'SELECT * FROM matieres_cuisine ' +
    (inclureInactives ? '' : 'WHERE actif = 1 ') +
    'ORDER BY nom COLLATE NOCASE';
  return base.prepare(sql).all().map(decrireMatiere);
}

/**
 * Cree une matiere.
 *
 * Le nom est unique sans tenir compte de la casse : « Poisson » et
 * « poisson » sont la meme chose, et deux lignes pour la meme marchandise
 * faussent tout le magasin.
 */
function creerMatiere(base, { nom, unite = metier.UNITE_PAR_DEFAUT, seuilAlerte = 0, prixUnitaire = 0 } = {}) {
  const propre = metier.nomValide(nom);
  if (!metier.uniteConnue(unite)) throw new RangeError('Choisissez une unite connue.');
  const existe = base
    .prepare('SELECT id FROM matieres_cuisine WHERE nom = ? COLLATE NOCASE')
    .get(propre);
  if (existe) throw new RangeError(propre + ' existe deja dans la cuisine.');

  const prix = Math.round(nombre(prixUnitaire));
  if (prix < 0) throw new RangeError('Le prix ne peut pas etre negatif.');
  const seuil = metier.arrondirQuantite(seuilAlerte, unite);
  if (seuil < 0) throw new RangeError('Le seuil d alerte ne peut pas etre negatif.');

  const r = base
    .prepare(
      'INSERT INTO matieres_cuisine (nom, unite, stock, seuil_alerte, prix_unitaire, actif, creee_le) ' +
        'VALUES (?, ?, 0, ?, ?, 1, ?)'
    )
    .run(propre, unite, seuil, prix, horodater());
  return lireMatiere(base, r.lastInsertRowid);
}

/** Corrige le nom, l'unite, le seuil ou le prix d'une matiere. */
function modifierMatiere(base, { id, nom = null, unite = null, seuilAlerte = null, prixUnitaire = null } = {}) {
  const matiere = lireMatiere(base, id);
  const champs = [];
  const valeurs = [];

  if (nom !== null && nom !== '') {
    const propre = metier.nomValide(nom);
    const autre = base
      .prepare('SELECT id FROM matieres_cuisine WHERE nom = ? COLLATE NOCASE AND id <> ?')
      .get(propre, matiere.id);
    if (autre) throw new RangeError(propre + ' existe deja dans la cuisine.');
    champs.push('nom = ?');
    valeurs.push(propre);
  }
  if (unite !== null && unite !== '') {
    if (!metier.uniteConnue(unite)) throw new RangeError('Choisissez une unite connue.');
    champs.push('unite = ?');
    valeurs.push(unite);
  }
  if (seuilAlerte !== null && seuilAlerte !== '') {
    const seuil = metier.arrondirQuantite(seuilAlerte, unite ?? matiere.unite);
    if (seuil < 0) throw new RangeError('Le seuil d alerte ne peut pas etre negatif.');
    champs.push('seuil_alerte = ?');
    valeurs.push(seuil);
  }
  if (prixUnitaire !== null && prixUnitaire !== '') {
    const prix = Math.round(nombre(prixUnitaire));
    if (prix < 0) throw new RangeError('Le prix ne peut pas etre negatif.');
    champs.push('prix_unitaire = ?');
    valeurs.push(prix);
  }
  if (champs.length === 0) throw new RangeError('Rien a changer.');

  base.prepare('UPDATE matieres_cuisine SET ' + champs.join(', ') + ' WHERE id = ?')
    .run(...valeurs, matiere.id);
  rafraichirCoutsPlats(base, matiere.id);
  return lireMatiere(base, matiere.id);
}

/**
 * Retire une matiere de la liste sans effacer son histoire.
 *
 * On n'efface jamais : les mouvements passes et les fiches de plat y
 * renvoient, et un magasin dont l'historique se trouerait ne vaudrait rien.
 */
function archiverMatiere(base, { id, actif = false } = {}) {
  const matiere = lireMatiere(base, id);
  base.prepare('UPDATE matieres_cuisine SET actif = ? WHERE id = ?').run(actif ? 1 : 0, matiere.id);
  return lireMatiere(base, matiere.id);
}

/* ---------------------------------------------------------------------------
   Mouvements
   --------------------------------------------------------------------------- */

/**
 * Ecrit un mouvement et deplace le stock.
 *
 * Le stock peut descendre sous zero, volontairement : le patron a choisi que
 * les plats restent toujours vendables. Si la cuisine sert plus que ce qui a
 * ete declare, l'ecran affiche « Manquant » au lieu de refuser la vente.
 */
function mouvement(base, {
  matiereId, type, quantite, prixUnitaire = null,
  motif = '', reference = null, venteId = null, utilisateurId = null, date = null,
} = {}) {
  const matiere = lireMatiere(base, matiereId);
  if (type !== 'entree' && type !== 'sortie' && type !== 'ajustement') {
    throw new RangeError('Type de mouvement inconnu.');
  }
  const brut = metier.arrondirQuantite(quantite, matiere.unite);
  if (!(brut > 0)) throw new RangeError('Indiquez une quantite superieure a zero.');

  const signee = type === 'entree' ? brut : -brut;
  const avant = matiere.stock;
  const apres = metier.arrondirQuantite(avant + signee, matiere.unite);

  /* Une reserve ne descend pas sous zero. Quand il n'y a plus de poisson, il
     n'y a plus de poisson : on ne sert pas le plat, on fait le marche. Un
     compteur negatif ne voulait rien dire de toute facon - personne ne doit
     un demi-poisson a personne - et il masquait le vrai probleme, qui est
     qu'il faut racheter. */
  if (type === 'sortie' && apres < 0) {
    throw new RangeError(
      matiere.nom + ' : il n en reste que ' + metier.decrireQuantite(Math.max(0, avant), matiere.unite)
        + ' en reserve, il en faut ' + metier.decrireQuantite(brut, matiere.unite)
        + '. Faites le marche avant de servir.'
    );
  }

  base.prepare('UPDATE matieres_cuisine SET stock = ? WHERE id = ?').run(apres, matiere.id);
  const r = base
    .prepare(
      'INSERT INTO mouvements_matiere (matiere_id, date_mouvement, type, quantite, stock_avant, ' +
        'stock_apres, prix_unitaire, motif, reference, vente_id, utilisateur_id) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      matiere.id, date || horodater(), type, signee, avant, apres,
      prixUnitaire === null || prixUnitaire === '' ? null : Math.round(nombre(prixUnitaire)),
      String(motif ?? '').trim() || null,
      reference ? String(reference).trim() : null,
      venteId, utilisateurId
    );
  return { id: r.lastInsertRowid, matiere: lireMatiere(base, matiere.id) };
}

/**
 * Le marche du matin : tant de poissons a tant le poisson.
 * Le prix saisi devient le prix de reference de la matiere : c'est le
 * dernier paye, celui qui donne la vraie valeur du magasin ce jour-la.
 */
function approvisionner(base, { matiereId, quantite, prixUnitaire = null, motif = '', utilisateurId = null } = {}) {
  return base.transaction(() => {
    if (prixUnitaire !== null && prixUnitaire !== '') {
      const prix = Math.round(nombre(prixUnitaire));
      if (prix < 0) throw new RangeError('Le prix ne peut pas etre negatif.');
      base.prepare('UPDATE matieres_cuisine SET prix_unitaire = ? WHERE id = ?').run(prix, matiereId);
      // Le poisson a augmente : les plats qui en contiennent coutent plus
      // cher a preparer, et leur marge doit suivre immediatement.
      rafraichirCoutsPlats(base, matiereId);
    }
    return mouvement(base, {
      matiereId, type: 'entree', quantite, prixUnitaire,
      motif: motif || 'Marche du jour', utilisateurId,
    });
  })();
}

/** Ce qui est perdu : poisson avarie, sac renverse. Le motif est obligatoire. */
function declarerPerte(base, { matiereId, quantite, motif = '', utilisateurId = null } = {}) {
  if (!String(motif).trim()) throw new RangeError('Dites pourquoi cette matiere est perdue.');
  return mouvement(base, {
    matiereId, type: 'sortie', quantite,
    motif: 'Perte : ' + String(motif).trim(), utilisateurId,
  });
}

/**
 * Remet le compteur sur ce qui est reellement la.
 *
 * Le comptage du soir prime toujours sur le calcul : c'est le seul moyen de
 * rattraper une matiere servie sans fiche ou un achat oublie.
 */
function corrigerStock(base, { matiereId, stockReel, motif = '', utilisateurId = null } = {}) {
  const matiere = lireMatiere(base, matiereId);
  const reel = metier.arrondirQuantite(stockReel, matiere.unite);
  // On compte ce qui est la, et il n'y a jamais moins que rien.
  if (reel < 0) throw new RangeError('Une reserve ne peut pas etre negative : comptez a partir de zero.');
  const ecart = metier.arrondirQuantite(reel - matiere.stock, matiere.unite);
  if (ecart === 0) throw new RangeError('Le compteur affiche deja cette quantite.');
  if (!String(motif).trim()) throw new RangeError('Dites pourquoi le compteur est corrige.');

  return mouvement(base, {
    matiereId,
    type: ecart > 0 ? 'entree' : 'sortie',
    quantite: Math.abs(ecart),
    motif: 'Comptage : ' + String(motif).trim(),
    reference: 'COMPTAGE',
    utilisateurId,
  });
}

const SQL_MOUVEMENTS =
  'SELECT m.*, c.nom, c.unite, u.nom AS utilisateur, ' +
    "(SELECT x.id FROM mouvements_matiere x WHERE x.reference = ('ANNUL-' || m.id) LIMIT 1) AS annulation_id, " +
    "(SELECT x.date_mouvement FROM mouvements_matiere x WHERE x.reference = ('ANNUL-' || m.id) LIMIT 1) AS annule_le, " +
    "(SELECT x.motif FROM mouvements_matiere x WHERE x.reference = ('ANNUL-' || m.id) LIMIT 1) AS motif_annulation " +
  'FROM mouvements_matiere m ' +
  'JOIN matieres_cuisine c ON c.id = m.matiere_id ' +
  'LEFT JOIN utilisateurs u ON u.id = m.utilisateur_id ';

function decrireMouvement(l) {
  const quantite = nombre(l.quantite);
  return {
    id: l.id,
    date: l.date_mouvement,
    matiereId: l.matiere_id,
    matiere: l.nom,
    unite: l.unite,
    type: l.type,
    quantite,
    quantiteLibelle: (quantite > 0 ? '+' : '-') + metier.decrireQuantite(Math.abs(quantite), l.unite),
    stockApres: nombre(l.stock_apres),
    stockApresLibelle: metier.decrireQuantite(nombre(l.stock_apres), l.unite),
    prixUnitaire: l.prix_unitaire === null ? null : Math.round(nombre(l.prix_unitaire)),
    cout: l.prix_unitaire === null ? null : Math.round(nombre(l.prix_unitaire) * Math.abs(quantite)),
    motif: l.motif,
    reference: l.reference,
    venteId: l.vente_id,
    utilisateur: l.utilisateur,
    // Une consommation suit une vente : on ne l'annule pas a la main, on
    // annule la vente. Seules les saisies humaines sont annulables.
    annulable: !l.vente_id && !String(l.reference ?? '').startsWith('ANNUL-'),
    annule: Boolean(l.annulation_id),
    annuleLe: l.annule_le ?? null,
    motifAnnulation: l.motif_annulation ?? null,
  };
}

function listerMouvements(base, { matiereId = null, limite = 100 } = {}) {
  const borne = Math.max(1, Math.min(500, Number(limite) || 100));
  const sql = SQL_MOUVEMENTS + (matiereId ? 'WHERE m.matiere_id = ? ' : '') + 'ORDER BY m.id DESC LIMIT ?';
  return base
    .prepare(sql)
    .all(...(matiereId ? [matiereId, borne] : [borne]))
    .map(decrireMouvement);
}

/**
 * Annule une saisie : le stock repart dans l'autre sens.
 * La premiere ligne reste dans l'historique, la seconde la contredit : on
 * voit l'erreur ET sa correction, ce qu'un effacement ne montrerait pas.
 */
function annulerMouvement(base, { mouvementId, motif = '', utilisateurId = null } = {}) {
  const ligne = base.prepare(SQL_MOUVEMENTS + 'WHERE m.id = ?').get(mouvementId);
  if (!ligne) throw new RangeError('Mouvement introuvable.');
  const vu = decrireMouvement(ligne);
  if (vu.annule) throw new RangeError('Ce mouvement a deja ete annule.');
  if (!vu.annulable) {
    throw new RangeError('Cette sortie vient d une vente : annulez la vente, pas la matiere.');
  }
  if (!String(motif).trim()) throw new RangeError('Dites pourquoi ce mouvement est annule.');

  return base.transaction(() => {
    try {
      mouvement(base, {
        matiereId: vu.matiereId,
        type: vu.quantite > 0 ? 'sortie' : 'entree',
        quantite: Math.abs(vu.quantite),
        motif: 'Annulation : ' + String(motif).trim(),
        reference: 'ANNUL-' + vu.id,
        utilisateurId,
      });
    } catch (_erreur) {
      // Annuler une entree reprend la marchandise : impossible si elle est
      // deja partie en cuisine. On le dit dans les mots du patron.
      throw new RangeError(
        'Cette entree ne peut plus etre annulee : la marchandise a deja ete '
          + 'consommee. Corrigez le compteur avec « Compter ».'
      );
    }
    return decrireMouvement(base.prepare(SQL_MOUVEMENTS + 'WHERE m.id = ?').get(mouvementId));
  })();
}

/* ---------------------------------------------------------------------------
   Fiches de plat
   --------------------------------------------------------------------------- */

/** La fiche d'un plat : ce qu'une portion consomme. */
function lireFiche(base, articleId) {
  return base
    .prepare(
      'SELECT f.matiere_id, f.quantite, f.choix, c.nom, c.unite, c.prix_unitaire, c.stock ' +
        'FROM fiches_plat f JOIN matieres_cuisine c ON c.id = f.matiere_id ' +
        'WHERE f.article_id = ? ORDER BY f.choix, c.nom COLLATE NOCASE'
    )
    .all(articleId)
    .map((l) => ({
      matiereId: l.matiere_id,
      matiere: l.nom,
      unite: l.unite,
      // Une ligne « au choix » est une possibilite parmi d'autres : le
      // serveur tranche a la commande.
      choix: l.choix === 1,
      quantite: nombre(l.quantite),
      quantiteLibelle: metier.decrireQuantite(l.quantite, l.unite),
      prixUnitaire: Math.round(nombre(l.prix_unitaire)),
      cout: Math.round(nombre(l.quantite) * nombre(l.prix_unitaire)),
      stock: nombre(l.stock),
      stockLibelle: metier.decrireQuantite(l.stock, l.unite),
    }));
}

/**
 * Remplace la fiche d'un plat d'un seul coup.
 *
 * On reecrit au lieu de modifier ligne a ligne : l'ecran envoie la fiche
 * entiere telle que le patron la voit, et la base finit exactement dessus.
 */
function enregistrerFiche(base, { articleId, lignes = [] } = {}) {
  const article = base.prepare('SELECT id, designation, categorie FROM articles WHERE id = ?').get(articleId);
  if (!article) throw new RangeError('Plat introuvable.');
  if (!estPlat(article, famillesBar(base))) {
    throw new RangeError(
      article.designation + ' est servi au bar : son stock se tient dans Achats, pas en cuisine.'
    );
  }

  const verifiees = (Array.isArray(lignes) ? lignes : []).map((l) => {
    const matiere = lireMatiere(base, l.matiereId);
    return metier.verifierLigneFiche({ ...l, unite: matiere.unite });
  });
  const vues = new Set();
  for (const l of verifiees) {
    if (vues.has(l.matiereId)) throw new RangeError('Une matiere ne peut figurer qu une fois sur la fiche.');
    vues.add(l.matiereId);
  }

  return base.transaction(() => {
    base.prepare('DELETE FROM fiches_plat WHERE article_id = ?').run(article.id);
    const poser = base.prepare(
      'INSERT INTO fiches_plat (article_id, matiere_id, quantite, choix) VALUES (?, ?, ?, ?)'
    );
    for (const l of verifiees) poser.run(article.id, l.matiereId, l.quantite, l.choix ? 1 : 0);
    const fiche = lireFiche(base, article.id);
    // Le cout de la fiche devient le prix d'achat du plat : c'est lui qui
    // fera la marge sur le ticket et au tableau de bord.
    base.prepare('UPDATE articles SET prix_achat_piece = ? WHERE id = ?')
      .run(metier.coutMatiere(fiche), article.id);

    // Des qu'un plat a ses matieres, il cesse d'etre stockable : ce sont
    // elles qui se comptent, et lui reste vendable tant qu'il en reste. Un
    // ancien compteur de portions ne doit plus afficher « epuise ».
    if (fiche.length > 0) {
      // Le compteur de portions qui trainait est remis a zero : laisse en
      // place, il reapparaitrait dans les ecrans de stock et ferait croire a
      // une reserve de plats qui n'existe pas.
      base.prepare('UPDATE articles SET suivi_stock = 0, seuil_alerte = 0, stock = 0 WHERE id = ?')
        .run(article.id);
    }
    return fiche;
  })();
}

/**
 * Reporte le cout de la fiche sur le prix d'achat du plat.
 *
 * Tout le reste du logiciel - la marge d'une ligne de vente, le cout des
 * marchandises du tableau de bord, les benefices - lit `prix_achat_piece`.
 * En recopiant ici le cout calcule par la fiche, ces ecrans continuent de
 * dire juste sans qu'on ait a les refaire un par un.
 *
 * Avec `matiereId`, on ne recalcule que les plats qui utilisent cette
 * matiere : le marche du matin ne doit pas relire toute la carte.
 */
function rafraichirCoutsPlats(base, matiereId = null) {
  const sql = matiereId
    ? 'SELECT DISTINCT article_id FROM fiches_plat WHERE matiere_id = ?'
    : 'SELECT DISTINCT article_id FROM fiches_plat';
  const concernes = base.prepare(sql).all(...(matiereId ? [matiereId] : []));
  const poser = base.prepare('UPDATE articles SET prix_achat_piece = ? WHERE id = ?');
  for (const { article_id: id } of concernes) {
    poser.run(metier.coutMatiere(lireFiche(base, id)), id);
  }
  return concernes.length;
}

/** Toutes les fiches, rangees par plat : { articleId -> [lignes] }. */
function toutesLesFiches(base) {
  const fiches = {};
  for (const l of base.prepare('SELECT article_id, matiere_id, quantite, choix FROM fiches_plat').all()) {
    (fiches[l.article_id] ??= []).push({
      matiereId: l.matiere_id, quantite: nombre(l.quantite), choix: l.choix === 1,
    });
  }
  return fiches;
}

/**
 * Les plats de la carte avec leur fiche, leur cout matiere et leur marge.
 * Les plats sans fiche sont signales : ce sont eux qui ne decomptent rien.
 */
function listerPlats(base) {
  const familles = famillesBar(base);
  const stocks = {};
  for (const m of base.prepare('SELECT id, stock FROM matieres_cuisine').all()) {
    stocks[m.id] = nombre(m.stock);
  }
  const plats = base
    .prepare('SELECT id, reference, designation, categorie, prix_unitaire FROM articles WHERE actif = 1 ORDER BY designation')
    .all()
    .filter((a) => estPlat(a, familles))
    .map((a) => {
      const fiche = lireFiche(base, a.id);
      const cout = metier.coutMatiere(fiche);
      return {
        id: a.id,
        reference: a.reference,
        designation: a.designation,
        categorie: a.categorie,
        prixVente: Math.round(nombre(a.prix_unitaire)),
        fiche,
        coutMatiere: cout,
        marge: metier.margePlat(a.prix_unitaire, cout),
        sansFiche: fiche.length === 0,
        // `choix` doit suivre : sans lui, les trois viandes d'une brochette
        // seraient traitees comme trois matieres obligatoires, et le plat
        // paraitrait limite par la plus rare au lieu de la somme des trois.
        portionsPossibles: metier.portionsPossibles(
          fiche.map((l) => ({ matiereId: l.matiereId, quantite: l.quantite, choix: l.choix })),
          stocks
        ),
      };
    });
  return {
    plats,
    sansFiche: plats.filter((p) => p.sansFiche).length,
  };
}

/* ---------------------------------------------------------------------------
   La commande : proposer la matiere, puis la retirer de la reserve
   --------------------------------------------------------------------------- */

/**
 * Ce que la caisse doit proposer au moment ou l'on commande ce plat.
 *
 * Une brochette peut etre au cabri, au poulet ou au poisson : on rend la
 * liste, avec ce qui reste de chaque viande, pour que le serveur choisisse
 * en connaissance de cause. Sans ligne au choix sur la fiche, il n'y a rien
 * a demander et la commande passe directement.
 */
function choixPourPlat(base, articleId) {
  const article = base
    .prepare('SELECT id, designation, categorie FROM articles WHERE id = ?')
    .get(articleId);
  if (!article) throw new RangeError('Plat introuvable.');
  const fiche = lireFiche(base, article.id);
  const options = metier.partieAuChoix(fiche);

  return {
    articleId: article.id,
    designation: article.designation,
    // Vrai quand la caisse doit s'arreter pour demander.
    obligatoire: options.length > 0,
    options: options.map((l) => ({
      matiereId: l.matiereId,
      matiere: l.matiere,
      quantite: l.quantite,
      quantiteLibelle: l.quantiteLibelle,
      stock: l.stock,
      stockLibelle: l.stockLibelle,
      // On n'interdit pas de servir une viande epuisee - la cuisine se
      // depanne - mais le serveur doit le voir avant de promettre le plat.
      epuisee: l.stock < l.quantite,
      portionsPossibles: l.quantite > 0 ? Math.floor(Math.max(0, l.stock) / l.quantite) : 0,
    })),
    // Ce qui part de toute facon, quel que soit le choix.
    fixes: metier.partieFixe(fiche).map((l) => ({
      matiere: l.matiere, quantiteLibelle: l.quantiteLibelle,
    })),
    // La fiche entiere, cochee comme elle sera consommee : le serveur la voit
    // a chaque commande et decoche ce qui n'entre pas dans cette assiette-la.
    composition: metier.compositionProposee(fiche),
    // Ce plat part-il en cuisine ? Une biere n'a rien a composer.
    estPlat: estPlat(article, famillesBar(base)),
    // Toutes les autres matieres de la cuisine. Le caissier doit pouvoir
    // composer une assiette meme quand le plat n'a aucune fiche : au maquis
    // on cuisine ce qu'on a trouve au marche ce matin-la.
    reserve: listerMatieres(base)
      .filter((m) => !fiche.some((l) => l.matiereId === m.id))
      .map((m) => ({
        matiereId: m.id, matiere: m.nom, unite: m.unite,
        stock: m.stock, stockLibelle: metier.decrireQuantite(m.stock, m.unite),
      })),
  };
}

/** Le nom de la matiere retenue, pour l'ecrire sur la commande et le bon. */
function nomDeLaMatiere(base, matiereId) {
  if (!matiereId) return null;
  return base.prepare('SELECT nom FROM matieres_cuisine WHERE id = ?').get(matiereId)?.nom ?? null;
}

/**
 * Ce qu'une commande prend vraiment a la reserve.
 *
 * Le serveur a compose l'assiette sous les yeux du client : sa liste fait
 * foi. Sans liste - commande passee par une douchette, ancienne ligne
 * enregistree avant cette possibilite - on retombe sur la fiche du plat.
 */
function besoinsDeLaCommande(base, {
  articleId, quantite, matiereId = null, composition = null, demi = false,
}) {
  const retenue = metier.nettoyerComposition(composition);
  /* La liste composee dit deja, matiere par matiere, ce qui part pour UNE
     assiette telle qu'elle a ete servie : une demi-assiette y figure avec
     ses demi-quantites. On ne divise donc pas une seconde fois, sinon le
     client paierait la moitie et la cuisine ne sortirait qu'un quart. */
  if (retenue.length > 0) return metier.consommationChoisie(retenue, quantite);
  if (Array.isArray(composition)) return []; // liste vide assumee : rien ne sort
  const fiche = lireFiche(base, articleId);
  if (fiche.length === 0) return [];
  const portions = demi ? Number(quantite) / 2 : quantite;
  return metier.consommationDUneCommande(fiche, portions, matiereId);
}

/**
 * Retire de la reserve ce qu'une commande consomme.
 *
 * Appelee des que le serveur pose le plat sur l'addition : c'est a ce
 * moment-la que le cuisinier prend la viande, pas a l'encaissement. Le
 * stock peut passer sous zero, comme partout ailleurs en cuisine : on ne
 * bloque jamais une commande.
 */
function consommerCommande(base, {
  articleId, quantite, matiereId = null, composition = null, demi = false,
  motif = '', utilisateurId = null,
} = {}) {
  const besoins = besoinsDeLaCommande(base, { articleId, quantite, matiereId, composition, demi });
  return besoins.map((b) => mouvement(base, {
    matiereId: b.matiereId,
    type: 'sortie',
    quantite: b.quantite,
    motif: motif || 'Commande',
    utilisateurId,
  }));
}

/**
 * Remet en reserve ce qu'une commande annulee avait pris.
 * Le client s'est ravise avant que le plat ne soit prepare : la viande est
 * toujours la, elle doit revenir au compteur.
 */
function rendreCommande(base, {
  articleId, quantite, matiereId = null, composition = null, demi = false,
  motif = '', utilisateurId = null,
} = {}) {
  const besoins = besoinsDeLaCommande(base, { articleId, quantite, matiereId, composition, demi });
  return besoins.map((b) => mouvement(base, {
    matiereId: b.matiereId,
    type: 'entree',
    quantite: b.quantite,
    motif: motif || 'Commande annulee',
    utilisateurId,
  }));
}

/* ---------------------------------------------------------------------------
   Consommation automatique a la vente
   --------------------------------------------------------------------------- */

/**
 * Retire du magasin ce que la vente vient de consommer.
 *
 * Sert a la vente directe au comptoir. Au restaurant, la matiere est deja
 * sortie a la commande : l'encaissement d'une addition ne repasse donc pas
 * par ici, sinon le poisson serait compte deux fois.
 *
 * Appelee DANS la transaction de la vente : si la vente echoue, la matiere
 * ne bouge pas. Ne leve jamais pour une matiere insuffisante.
 */
function consommerPourVente(base, { lignes = [], venteId = null, numero = '', utilisateurId = null } = {}) {
  const parMatiere = new Map();
  for (const ligne of lignes) {
    // La composition retenue a la commande prime sur la fiche du plat.
    for (const b of besoinsDeLaCommande(base, {
      articleId: ligne.articleId,
      quantite: ligne.quantite,
      matiereId: ligne.matiereId ?? null,
      composition: ligne.composition ?? null,
      demi: Boolean(ligne.demi),
    })) {
      parMatiere.set(b.matiereId, (parMatiere.get(b.matiereId) ?? 0) + b.quantite);
    }
  }
  // Un plat commande deux fois sur le meme ticket ne fait qu'une sortie :
  // l'historique reste lisible.
  return [...parMatiere.entries()].map(([matiereId, quantite]) => mouvement(base, {
    matiereId,
    type: 'sortie',
    quantite: Math.round(quantite * 1000) / 1000,
    motif: 'Vente ' + numero,
    venteId,
    utilisateurId,
  }));
}

/** Remet la matiere quand une vente directe est annulee ou remboursee. */
function rendrePourVente(base, { lignes = [], venteId = null, numero = '', utilisateurId = null } = {}) {
  const parMatiere = new Map();
  for (const ligne of lignes) {
    // La composition retenue a la commande prime sur la fiche du plat.
    for (const b of besoinsDeLaCommande(base, {
      articleId: ligne.articleId,
      quantite: ligne.quantite,
      matiereId: ligne.matiereId ?? null,
      composition: ligne.composition ?? null,
      demi: Boolean(ligne.demi),
    })) {
      parMatiere.set(b.matiereId, (parMatiere.get(b.matiereId) ?? 0) + b.quantite);
    }
  }
  return [...parMatiere.entries()].map(([matiereId, quantite]) => mouvement(base, {
    matiereId,
    type: 'entree',
    quantite: Math.round(quantite * 1000) / 1000,
    motif: 'Annulation vente ' + numero,
    venteId,
    utilisateurId,
  }));
}

/* ---------------------------------------------------------------------------
   Vue d'ensemble de l'ecran
   --------------------------------------------------------------------------- */

function tableau(base) {
  const matieres = listerMatieres(base);
  const { plats, sansFiche } = listerPlats(base);
  return {
    matieres,
    plats,
    unites: metier.UNITES,
    resume: { ...metier.resume(matieres), platsSansFiche: sansFiche, plats: plats.length },
  };
}

module.exports = {
  listerMatieres, lireMatiere, creerMatiere, modifierMatiere, archiverMatiere,
  mouvement, approvisionner, declarerPerte, corrigerStock,
  listerMouvements, annulerMouvement,
  lireFiche, enregistrerFiche, toutesLesFiches, listerPlats, rafraichirCoutsPlats,
  consommerPourVente, rendrePourVente, tableau,
  choixPourPlat, nomDeLaMatiere, besoinsDeLaCommande, consommerCommande, rendreCommande,
};
