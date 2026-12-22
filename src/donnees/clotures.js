'use strict';

/* Cloture d'une periode : arreter les comptes, et les arreter pour de bon.
 *
 * Tant qu'aucune periode n'est cloturee, le benefice par facture d'achat se
 * recalcule a chaque ouverture d'ecran : une facture ancienne saisie en retard
 * fait bouger le benefice d'une semaine deja annoncee au patron. Ce module
 * met fin a ce flottement.
 *
 * Cloturer, c'est :
 *   1. rejouer le FIFO (premier entre, premier sorti) sur les ventes de la
 *      periode et ECRIRE le rattachement vente -> lot d'achat en base ;
 *   2. figer les totaux de la periode (ventes, cout des marchandises,
 *      depenses de marche, resultat) ;
 *   3. poser un verrou sur les dates de la periode.
 *
 * Le verrou est souple : un administrateur peut forcer une ecriture, mais il
 * doit donner un motif, et le passage en force part dans le journal d'audit.
 * Rouvrir une periode exige aussi un motif.
 */

const { horodater, jour } = require('../metier/horodatage');
const { exigerMotif } = require('../metier/motif-obligatoire');
const audit = require('./audit');
const benefices = require('./benefices');
// Chargement tardif : depenses.js pose le verrou de cloture, et clotures.js a
// besoin de la ventilation des depenses. Se requerir mutuellement au sommet
// donnerait un module vide a l'un des deux.
const depenses = () => require('./depenses');
// Meme raison : la mesure de la matiere des plats vit dans le tableau de bord.
const tableauDeBord = () => require('./tableau-de-bord');

const METHODE = 'fifo';

function dateCourte(valeur, defaut = null) {
  const texte = String(valeur ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texte)) {
    if (defaut !== null) return defaut;
    throw new RangeError('Date de periode invalide : attendu AAAA-MM-JJ.');
  }
  return texte;
}

function entier(valeur) {
  const n = Math.round(Number(valeur ?? 0));
  return Number.isFinite(n) ? n : 0;
}

function numeroSuivant(base, du) {
  const prefixe = 'CLO-' + String(du).slice(0, 7).replace('-', '') + '-';
  const dernier = base
    .prepare('SELECT numero FROM clotures WHERE numero LIKE ? ORDER BY numero DESC LIMIT 1')
    .get(prefixe + '%');
  const suite = dernier ? Number(dernier.numero.slice(prefixe.length)) + 1 : 1;
  return prefixe + String(suite).padStart(3, '0');
}

/** Periodes deja arretees : ce sont elles qui verrouillent les dates. */
function fermees(base) {
  return base
    .prepare("SELECT * FROM clotures WHERE statut = 'fermee' ORDER BY du")
    .all();
}

/** La cloture qui couvre cette date, s'il y en a une. */
function periodeDe(base, date) {
  const d = dateCourte(date, jour());
  const ligne = base
    .prepare("SELECT * FROM clotures WHERE statut = 'fermee' AND ? BETWEEN du AND au LIMIT 1")
    .get(d);
  return ligne ? presenter(ligne) : null;
}

/**
 * Garde-fou pose a l'entree des ecritures datees (vente, achat, depense).
 * Sans « forcer », une date deja arretee est refusee. Avec « forcer », il faut
 * un motif, et le passage en force laisse une trace.
 */
function verifierEcriture(base, date, {
  forcer = false, motif = null, utilisateur = null, operation = 'Cette ecriture',
} = {}) {
  const periode = periodeDe(base, date);
  if (!periode) return null;
  if (!forcer) {
    throw new RangeError(
      operation + ' tombe dans la periode cloturee ' + periode.numero + ' (' + periode.du +
      ' au ' + periode.au + '). Corrigez par une operation datee du jour, ou rouvrez la periode.'
    );
  }
  const raison = exigerMotif(motif, 'Ecrire dans une periode cloturee');
  audit.enregistrer(base, {
    utilisateur,
    action: 'cloture:forcage',
    entite: 'cloture',
    entiteId: periode.id,
    resume: operation + ' forcee dans la periode ' + periode.numero,
    details: { du: periode.du, au: periode.au, date: dateCourte(date, jour()), motif: raison },
  });
  return periode;
}

/** Affectations deja figees : elles consomment leurs lots par avance. */
function dejaFigees(base) {
  const lignes = base
    .prepare(
      'SELECT affectations_vente_achat.ligne_vente_id AS ligneVenteId, ' +
        'affectations_vente_achat.ligne_achat_id AS ligneAchatId, ' +
        'affectations_vente_achat.quantite_stock AS quantite FROM affectations_vente_achat ' +
        'JOIN clotures ON clotures.id = affectations_vente_achat.cloture_id ' +
        "WHERE clotures.statut = 'fermee'"
    )
    .all();
  const lotsConsommes = new Map();
  const ventesFigees = new Set();
  for (const l of lignes) {
    ventesFigees.add(l.ligneVenteId);
    if (l.ligneAchatId) {
      lotsConsommes.set(l.ligneAchatId, (lotsConsommes.get(l.ligneAchatId) ?? 0) + entier(l.quantite));
    }
  }
  return { lotsConsommes, ventesFigees };
}

/**
 * Ce que donnerait la cloture, sans rien ecrire. C'est l'ecran de controle
 * avant de valider : on voit les chiffres, puis on decide.
 */
function apercu(base, { du = null, au = null } = {}) {
  const debut = dateCourte(du, jour());
  const fin = dateCourte(au, debut);
  if (fin < debut) throw new RangeError('La date de fin doit suivre la date de debut.');

  const conflit = base
    .prepare(
      "SELECT numero, du, au FROM clotures WHERE statut = 'fermee' AND du <= ? AND au >= ? LIMIT 1"
    )
    .get(fin, debut);

  const figees = dejaFigees(base);
  const toutes = benefices.affectations(base, figees);
  const retenues = toutes.filter((a) => {
    const d = String(a.dateVente).slice(0, 10);
    return d >= debut && d <= fin;
  });

  const ventilation = depenses().parPoste(base, { du: debut, au: fin });
  const chiffreAffaires = retenues.reduce((s, a) => s + a.chiffreAffaires, 0);
  const coutMarchandises = retenues.reduce((s, a) => s + a.cout, 0);
  const sansAchat = retenues.filter((a) => a.ligneAchatId === null);

  // Les ventes sans suivi de stock (les plats) ne passent pas par les lots :
  // elles sont dans les ventes de la periode mais pas dans les affectations.
  // Le cout FIFO, lui, est deja net des retours clients : le chiffre
  // d'affaires doit l'etre aussi, sans quoi la cloture compte une recette
  // rendue au client.
  const ventesBrutes = base
    .prepare(
      'SELECT COALESCE(SUM(lignes_vente.total_ttc), 0) AS total FROM lignes_vente ' +
        'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
        'WHERE date(ventes.date_vente) BETWEEN ? AND ? AND ventes.annulee = 0'
    )
    .get(debut, fin).total;
  const retoursPeriode = base
    .prepare(
      'SELECT COALESCE(SUM(lignes_retour_client.total_ttc), 0) AS total FROM lignes_retour_client ' +
        'JOIN retours_clients ON retours_clients.id = lignes_retour_client.retour_id ' +
        'JOIN lignes_vente ON lignes_vente.id = lignes_retour_client.ligne_vente_id ' +
        'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
        'WHERE date(ventes.date_vente) BETWEEN ? AND ? AND ventes.annulee = 0 ' +
        "AND retours_clients.statut = 'valide'"
    )
    .get(debut, fin).total;
  const ventesPeriode = Math.max(0, ventesBrutes - retoursPeriode);

  // Meme controle que le tableau de bord : une marchandise saisie a la fois
  // en achat et en depense matiere est retiree deux fois du resultat.
  const doublons = depenses().doublonsMatiere(base, { du: debut, au: fin });
  // Et la matiere des plats, qui peut etre payee une fois par le prix d achat
  // saisi dans Appro plats, une fois par le marche du matin.
  const coutPlats = tableauDeBord().coutMatierePlats(base, debut, fin);
  const matiereDeuxFois = coutPlats > 0 && ventilation.matiere > 0
    ? { coutPlats, depensesMatiere: ventilation.matiere }
    : null;

  const margeStock = chiffreAffaires - coutMarchandises;
  const resultat = ventesPeriode - coutMarchandises - ventilation.total;

  return {
    du: debut,
    au: fin,
    methode: METHODE,
    conflit: conflit ? { numero: conflit.numero, du: conflit.du, au: conflit.au } : null,
    affectations: retenues,
    nombreAffectations: retenues.length,
    ventesPeriode,
    ventesBrutes,
    retoursClients: retoursPeriode,
    chiffreAffairesStocke: chiffreAffaires,
    coutMarchandises,
    margeStock,
    ventesSansAchatConnu: sansAchat.reduce((s, a) => s + a.chiffreAffaires, 0),
    doublonsMatiere: doublons.lignes,
    montantDoublons: doublons.montant,
    matiereDeuxFois,
    lignesSansAchatConnu: sansAchat.length,
    depenses: {
      total: ventilation.total,
      matiere: ventilation.matiere,
      fonctionnement: ventilation.autres,
      lignes: ventilation.lignes,
    },
    resultat,
    taux: ventesPeriode > 0 ? Math.round((resultat / ventesPeriode) * 1000) / 10 : 0,
  };
}

function presenter(ligne) {
  let totaux = null;
  try {
    totaux = ligne.totaux_json ? JSON.parse(ligne.totaux_json) : null;
  } catch (_erreur) {
    totaux = null;
  }
  return {
    id: ligne.id,
    numero: ligne.numero,
    du: ligne.du,
    au: ligne.au,
    statut: ligne.statut,
    methode: ligne.methode,
    clotureLe: ligne.cloture_le,
    clotureParId: ligne.cloture_par_id,
    rouverteLe: ligne.rouverte_le,
    rouverteParId: ligne.rouverte_par_id,
    motifReouverture: ligne.motif_reouverture,
    note: ligne.note,
    totaux,
  };
}

function cloturer(base, { du = null, au = null, note = null, utilisateur = null, utilisateurId = null } = {}) {
  return base.transaction(() => {
    const vue = apercu(base, { du, au });
    if (vue.conflit) {
      throw new RangeError(
        'La periode chevauche la cloture ' + vue.conflit.numero +
        ' (' + vue.conflit.du + ' au ' + vue.conflit.au + ').'
      );
    }

    const numero = numeroSuivant(base, vue.du);
    const totaux = {
      ventesPeriode: vue.ventesPeriode,
      chiffreAffairesStocke: vue.chiffreAffairesStocke,
      coutMarchandises: vue.coutMarchandises,
      margeStock: vue.margeStock,
      ventesSansAchatConnu: vue.ventesSansAchatConnu,
      depenses: vue.depenses,
      resultat: vue.resultat,
      taux: vue.taux,
      affectations: vue.nombreAffectations,
    };

    const id = base.prepare(
      'INSERT INTO clotures (numero, du, au, statut, methode, cloture_le, cloture_par_id, note, totaux_json) ' +
        "VALUES (?, ?, ?, 'fermee', ?, ?, ?, ?, ?)"
    ).run(
      numero, vue.du, vue.au, METHODE, horodater(),
      utilisateurId ?? utilisateur?.id ?? null,
      note ? String(note).slice(0, 240) : null,
      JSON.stringify(totaux)
    ).lastInsertRowid;

    const poser = base.prepare(
      'INSERT INTO affectations_vente_achat (cloture_id, ligne_vente_id, vente_id, vente_numero, date_vente, ' +
        'ligne_achat_id, achat_id, achat_numero, date_achat, article_id, reference, designation, ' +
        'quantite_stock, cout_unitaire, cout_total, chiffre_affaires, benefice) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const a of vue.affectations) {
      poser.run(
        id, a.ligneVenteId, a.venteId, a.venteNumero, a.dateVente,
        a.ligneAchatId, a.achatId, a.achatNumero, a.dateAchat,
        a.articleId, a.reference, a.designation,
        entier(a.quantiteStock), entier(a.coutUnitaire), entier(a.cout),
        entier(a.chiffreAffaires), entier(a.benefice)
      );
    }

    audit.enregistrer(base, {
      utilisateur,
      action: 'cloture:fermer',
      entite: 'cloture',
      entiteId: id,
      resume: 'Periode ' + vue.du + ' au ' + vue.au + ' cloturee (' + numero + ')',
      details: totaux,
    });

    return lire(base, id);
  })();
}

function rouvrir(base, id, { motif = null, utilisateur = null } = {}) {
  return base.transaction(() => {
    const existante = base.prepare('SELECT * FROM clotures WHERE id = ?').get(Number(id));
    if (!existante) throw new RangeError('Cloture introuvable.');
    if (existante.statut !== 'fermee') throw new RangeError('Cette periode est deja rouverte.');
    const raison = exigerMotif(motif, 'Rouvrir une periode cloturee');

    base.prepare('DELETE FROM affectations_vente_achat WHERE cloture_id = ?').run(existante.id);
    base.prepare(
      "UPDATE clotures SET statut = 'rouverte', rouverte_le = ?, rouverte_par_id = ?, motif_reouverture = ? " +
        'WHERE id = ?'
    ).run(horodater(), utilisateur?.id ?? null, raison, existante.id);

    audit.enregistrer(base, {
      utilisateur,
      action: 'cloture:rouvrir',
      entite: 'cloture',
      entiteId: existante.id,
      resume: 'Periode ' + existante.du + ' au ' + existante.au + ' rouverte',
      details: { numero: existante.numero, motif: raison },
    });

    return lire(base, existante.id);
  })();
}

function lire(base, id) {
  const ligne = base.prepare('SELECT * FROM clotures WHERE id = ?').get(Number(id));
  if (!ligne) throw new RangeError('Cloture introuvable.');
  const detail = presenter(ligne);
  detail.affectations = base
    .prepare(
      'SELECT vente_numero AS venteNumero, date_vente AS dateVente, achat_numero AS achatNumero, ' +
        'date_achat AS dateAchat, reference, designation, quantite_stock AS quantiteStock, ' +
        'cout_unitaire AS coutUnitaire, cout_total AS cout, chiffre_affaires AS chiffreAffaires, ' +
        'benefice FROM affectations_vente_achat WHERE cloture_id = ? ' +
        'ORDER BY date_vente, vente_numero, id'
    )
    .all(ligne.id);
  detail.parAchat = [...detail.affectations.reduce((carte, a) => {
    const cle = a.achatNumero ?? 'sans-achat';
    const entree = carte.get(cle) ?? {
      achatNumero: a.achatNumero,
      dateAchat: a.dateAchat,
      quantiteStock: 0,
      cout: 0,
      chiffreAffaires: 0,
      benefice: 0,
      ventes: 0,
    };
    entree.quantiteStock += a.quantiteStock;
    entree.cout += a.cout;
    entree.chiffreAffaires += a.chiffreAffaires;
    entree.benefice += a.benefice;
    entree.ventes += 1;
    carte.set(cle, entree);
    return carte;
  }, new Map()).values()].sort((x, y) => y.benefice - x.benefice);
  return detail;
}

function lister(base, { limite = 50 } = {}) {
  const n = Math.min(200, Math.max(1, Number(limite) || 50));
  return base
    .prepare('SELECT * FROM clotures ORDER BY du DESC, id DESC LIMIT ?')
    .all(n)
    .map(presenter);
}

module.exports = {
  METHODE, apercu, cloturer, rouvrir, lire, lister, fermees, periodeDe, verifierEcriture,
};
