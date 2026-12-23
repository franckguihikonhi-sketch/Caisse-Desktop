'use strict';

/**
 * Notes de table. Dans un restaurant ou un maquis, on ne paie pas article par
 * article : on ouvre une note au nom d'une table, on y ajoute au fil de la
 * soiree, puis on encaisse une fois.
 *
 * Une note n'est pas une vente. Elle ne touche ni la caisse, ni le stock, ni le
 * chiffre d'affaires : c'est une ardoise. Tout cela n'arrive qu'a
 * l'encaissement, qui passe par le meme chemin que la vente ordinaire, donc
 * avec les memes controles de prix, de stock et de caisse ouverte.
 *
 * Payer ne fait pas se lever : une note peut etre payee alors que les clients
 * sont encore assis. La place n'est rendue qu'au moment ou on le dit
 * (`libererTable`), ou tout de suite si le serveur n'a rien precise.
 *
 * Une table n'est pas une note. Une grande table peut porter plusieurs notes
 * en meme temps : deux amis a un bout, une famille a l'autre. Chaque groupe a
 * son addition, mais tous occupent la meme table. D'ou deux noms sur une note :
 * `table` (ou l'on est assis) et `libelle` (qui paiera).
 *
 * Les lignes sont ecrites en base des l'ajout : si le poste s'eteint, la table
 * n'est pas perdue, et un autre poste du reseau voit la meme note.
 */

const { horodater, jourDe } = require('../metier/horodatage');
const { exigerMotif } = require('../metier/motif-obligatoire');
const conditionnement = require('../metier/conditionnement');
const panier = require('../metier/panier');
const articles = require('./articles');
const ventes = require('./ventes');

const STATUTS = ['ouverte', 'payee', 'annulee'];

function numeroSuivant(base, horodatage) {
  const jour = jourDe(horodatage).replace(/-/g, '');
  const derniere = base
    .prepare('SELECT numero FROM notes_table WHERE numero LIKE ? ORDER BY numero DESC LIMIT 1')
    .get('N-' + jour + '-%');
  const rang = derniere ? Number(derniere.numero.split('-')[2]) + 1 : 1;
  return 'N-' + jour + '-' + String(rang).padStart(4, '0');
}

function libelleValide(valeur) {
  const libelle = String(valeur ?? '').trim();
  if (!libelle) throw new RangeError('Donnez un nom a la note : Table 4, Terrasse 2, A emporter...');
  if (libelle.length > 40) throw new RangeError('Le nom de la note est trop long.');
  return libelle;
}

/** Le nom de la table, ramene a sa forme comparable (casse et espaces). */
function cleTable(valeur) {
  return String(valeur ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Les notes ouvertes assises a cette table, de la plus ancienne a la plus recente. */
function notesDeTable(base, table, saufId = null) {
  return base
    .prepare(
      "SELECT id, numero, libelle FROM notes_table WHERE statut = 'ouverte' " +
        'AND lower(trim(COALESCE(table_libelle, libelle))) = ? AND id IS NOT ? ' +
        'ORDER BY ouverte_le, id'
    )
    .all(cleTable(table), saufId);
}

/**
 * Trouve un nom d'addition libre pour un nouveau groupe qui s'installe.
 *
 * Le premier groupe porte simplement le nom de la table : rien ne change pour
 * une table normale. Les suivants sont nommes "Table 4 - Client 2", pour que
 * le serveur sache a qui il apporte l'addition sans avoir rien a saisir.
 */
function nomGroupeLibre(base, table) {
  const nom = libelleValide(table);
  const occupants = notesDeTable(base, nom);
  if (occupants.length === 0) return nom;

  for (let rang = occupants.length + 1; rang <= occupants.length + 50; rang += 1) {
    const propose = nom + ' - Client ' + rang;
    const pris = base
      .prepare("SELECT 1 FROM notes_table WHERE statut = 'ouverte' AND lower(libelle) = lower(?)")
      .get(propose);
    if (!pris && propose.length <= 40) return propose;
  }
  throw new RangeError('Trop de clients differents sur ' + nom + '.');
}

/** Une table occupee ne peut pas etre ouverte deux fois : on retrouverait deux additions. */
function exigerLibelleLibre(base, libelle, saufId = null) {
  const existante = base
    .prepare(
      "SELECT id, numero FROM notes_table WHERE statut = 'ouverte' " +
        'AND lower(libelle) = lower(?) AND id IS NOT ?'
    )
    .get(libelle, saufId);
  if (existante) {
    throw new RangeError(libelle + ' a deja une note ouverte (' + existante.numero + ').');
  }
}

function ligneEnLigne(l) {
  return {
    id: l.id,
    articleId: l.article_id,
    reference: l.reference,
    designation: l.designation,
    prixUnitaire: l.prix_unitaire,
    quantite: l.quantite,
    uniteVente: l.unite_vente,
    facteurStock: l.facteur_stock,
    tauxTva: l.taux_tva,
    remisePourcent: l.remise_pourcent,
    ajouteeLe: l.ajoutee_le,
    ajouteeParId: l.ajoutee_par_id,
    envoyeeLe: l.envoyee_le ?? null,
    quantiteEnvoyee: l.quantite_envoyee ?? 0,
    categorie: l.categorie ?? null,
  };
}

function lignesDe(base, noteId) {
  return base
    .prepare(
      'SELECT lignes_note.*, articles.categorie AS categorie FROM lignes_note ' +
        'LEFT JOIN articles ON articles.id = lignes_note.article_id ' +
        'WHERE note_id = ? ORDER BY lignes_note.id'
    )
    .all(noteId)
    .map(ligneEnLigne);
}

/** Note complete, avec le detail chiffre calcule par le meme code que le ticket. */
function lire(base, id) {
  const l = base
    .prepare(
      'SELECT notes_table.*, ouvreur.nom AS ouverte_par_nom, ventes.numero AS vente_numero ' +
        'FROM notes_table ' +
        'LEFT JOIN utilisateurs AS ouvreur ON ouvreur.id = notes_table.ouverte_par_id ' +
        'LEFT JOIN ventes ON ventes.id = notes_table.vente_id WHERE notes_table.id = ?'
    )
    .get(id);
  if (!l) return null;

  const lignes = lignesDe(base, id);
  const detail = lignes.length > 0 ? panier.calculer(lignes) : null;
  return {
    id: l.id,
    numero: l.numero,
    libelle: l.libelle,
    // Une note ouverte avant la mise a jour n'avait pas de table : elle est
    // seule sur celle qui porte son nom.
    table: l.table_libelle ?? l.libelle,
    statut: l.statut,
    ouverteLe: l.ouverte_le,
    ouverteParId: l.ouverte_par_id,
    ouverteParNom: l.ouverte_par_nom,
    fermeeLe: l.fermee_le,
    // Payee mais pas encore libre : les clients sont toujours a table.
    libereeLe: l.liberee_le ?? null,
    encoreAssis: l.statut === 'payee' && !l.liberee_le,
    venteId: l.vente_id,
    venteNumero: l.vente_numero,
    motifAnnulation: l.motif_annulation,
    note: l.note,
    lignes,
    nombreArticles: lignes.reduce((s, ligne) => s + ligne.quantite, 0),
    // Ce qui n'est pas encore parti en cuisine ou au bar.
    aEnvoyer: lignes.reduce((s, ligne) => s + Math.max(0, ligne.quantite - ligne.quantiteEnvoyee), 0),
    totalTtc: detail ? detail.totalTtc : 0,
    totalTva: detail ? detail.totalTva : 0,
  };
}

function exigerNoteOuverte(base, id) {
  const note = lire(base, id);
  if (!note) throw new RangeError('Note introuvable.');
  if (note.statut !== 'ouverte') {
    throw new RangeError('La note ' + note.libelle + ' est deja ' + note.statut + '.');
  }
  return note;
}

/**
 * Ouvre une addition. Rien n'est encore vendu.
 *
 * `table` dit ou le groupe est assis ; sans elle, l'addition porte son propre
 * nom comme autrefois ("A emporter", "Terrasse").
 */
function ouvrir(base, { libelle, table = null, note = '', utilisateurId = null } = {}) {
  const nom = libelleValide(libelle);
  const place = table == null || String(table).trim() === '' ? nom : libelleValide(table);
  return base.transaction(() => {
    exigerLibelleLibre(base, nom);
    const date = horodater();
    const r = base
      .prepare(
        'INSERT INTO notes_table (numero, libelle, table_libelle, statut, ouverte_le, ouverte_par_id, note) ' +
          "VALUES (?, ?, ?, 'ouverte', ?, ?, ?)"
      )
      .run(numeroSuivant(base, date), nom, place, date, utilisateurId,
        String(note ?? '').trim() || null);
    return lire(base, r.lastInsertRowid);
  })();
}

/**
 * Installe un NOUVEAU groupe sur une table, meme si elle est deja occupee.
 *
 * C'est la reponse au client seul assis a une table de huit : on ne lui
 * demande pas de partir, on ouvre une addition a cote de la sienne. Les deux
 * notes vivent separement et s'encaissent separement.
 */
function ouvrirSurTable(base, { table, libelle = null, note = '', utilisateurId = null } = {}) {
  const place = libelleValide(table);
  return base.transaction(() => {
    const nom = libelle && String(libelle).trim() !== ''
      ? libelleValide(libelle)
      : nomGroupeLibre(base, place);
    exigerLibelleLibre(base, nom);
    const date = horodater();
    const r = base
      .prepare(
        'INSERT INTO notes_table (numero, libelle, table_libelle, statut, ouverte_le, ouverte_par_id, note) ' +
          "VALUES (?, ?, ?, 'ouverte', ?, ?, ?)"
      )
      .run(numeroSuivant(base, date), nom, place, date, utilisateurId,
        String(note ?? '').trim() || null);
    return lire(base, r.lastInsertRowid);
  })();
}

function lister(base, { statut = 'ouverte' } = {}) {
  if (statut && !STATUTS.includes(statut)) throw new RangeError('Statut de note inconnu.');
  const lignes = base
    .prepare(
      'SELECT id FROM notes_table ' +
        (statut ? 'WHERE statut = ? ' : '') +
        'ORDER BY CASE statut WHEN \'ouverte\' THEN 0 ELSE 1 END, ' +
        'COALESCE(table_libelle, libelle) COLLATE NOCASE, ouverte_le, id'
    )
    .all(...(statut ? [statut] : []));
  return lignes.map((l) => lire(base, l.id));
}

/**
 * Ajoute un article a la note. Le prix vient de la base, jamais de l'ecran.
 * Le stock n'est pas decompte ici : il le sera a l'encaissement, comme pour
 * une vente directe.
 */
function ajouterLigne(base, id, { reference, quantite = 1, uniteVente = 'piece', remisePourcent = 0, utilisateurId = null } = {}) {
  return base.transaction(() => {
    exigerNoteOuverte(base, id);
    const article = articles.lireParReference(base, reference);
    if (!article) throw new RangeError('Article inconnu : ' + reference + '.');
    if (!Number.isInteger(quantite) || quantite <= 0) {
      throw new RangeError('Quantite invalide pour ' + article.designation + '.');
    }
    const unite = conditionnement.normaliserUnite(uniteVente);
    conditionnement.verifierVendable(article, unite);
    const facteur = conditionnement.facteurStock(article, unite);
    const prix = conditionnement.prixPourUnite(article, unite);
    const remise = Number(remisePourcent) || 0;
    if (remise < 0 || remise > 100) throw new RangeError('Remise hors de 0 a 100 %.');

    // Deux tournees du meme article se regroupent sur une seule ligne.
    const existante = base
      .prepare(
        'SELECT * FROM lignes_note WHERE note_id = ? AND article_id IS ? AND unite_vente = ? ' +
          'AND prix_unitaire = ? AND remise_pourcent = ? LIMIT 1'
      )
      .get(id, article.id, unite, prix, remise);

    if (existante) {
      base.prepare('UPDATE lignes_note SET quantite = ? WHERE id = ?')
        .run(existante.quantite + quantite, existante.id);
    } else {
      base
        .prepare(
          'INSERT INTO lignes_note (note_id, article_id, reference, designation, prix_unitaire, ' +
            'quantite, unite_vente, facteur_stock, taux_tva, remise_pourcent, ajoutee_le, ajoutee_par_id) ' +
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, article.id, article.reference, article.designation, prix, quantite, unite,
          facteur, article.tauxTva, remise, horodater(), utilisateurId);
    }
    return lire(base, id);
  })();
}

/** Corrige une quantite. Zero retire la ligne. */
function changerQuantite(base, id, ligneId, quantite) {
  return base.transaction(() => {
    exigerNoteOuverte(base, id);
    const ligne = base.prepare('SELECT * FROM lignes_note WHERE id = ? AND note_id = ?').get(ligneId, id);
    if (!ligne) throw new RangeError('Ligne introuvable sur cette note.');
    if (!Number.isInteger(quantite) || quantite < 0) throw new RangeError('Quantite invalide.');
    if (quantite === 0) base.prepare('DELETE FROM lignes_note WHERE id = ?').run(ligneId);
    else base.prepare('UPDATE lignes_note SET quantite = ? WHERE id = ?').run(quantite, ligneId);
    return lire(base, id);
  })();
}

function retirerLigne(base, id, ligneId) {
  return changerQuantite(base, id, ligneId, 0);
}

/**
 * Changement de table, ou correction du nom.
 *
 * Deplacer un groupe vers une table deja occupee est permis : c'est justement
 * ce qu'on fait quand on regroupe deux tablees. Le nom de l'addition est alors
 * ajuste pour ne pas se confondre avec celle des voisins.
 */
function renommer(base, id, libelle, { table = null } = {}) {
  return base.transaction(() => {
    exigerNoteOuverte(base, id);
    const place = libelleValide(table ?? libelle);
    let nom = libelleValide(libelle);
    const occupee = notesDeTable(base, place, id).length > 0;
    if (occupee && cleTable(nom) === cleTable(place)) nom = nomGroupeLibre(base, place);
    exigerLibelleLibre(base, nom, id);
    base.prepare('UPDATE notes_table SET libelle = ?, table_libelle = ? WHERE id = ?')
      .run(nom, place, id);
    return lire(base, id);
  })();
}

/**
 * Separer l'addition : les quantites choisies partent sur une nouvelle note,
 * qui sera encaissee a part. La note d'origine garde le reste.
 */
function scinder(base, id, { libelle, table = null, parts = [], utilisateurId = null } = {}) {
  return base.transaction(() => {
    const source = exigerNoteOuverte(base, id);
    const nom = libelleValide(libelle);
    // Separer une addition ne fait pas changer de place : sauf indication
    // contraire, les deux groupes restent assis a la meme table.
    const place = table == null || String(table).trim() === ''
      ? (source.table ?? source.libelle)
      : libelleValide(table);
    exigerLibelleLibre(base, nom);
    const demandes = parts
      .map((p) => ({ ligneId: Number(p.ligneId), quantite: Number(p.quantite) }))
      .filter((p) => p.quantite > 0);
    if (demandes.length === 0) throw new RangeError('Choisissez au moins un article a separer.');

    const parLigne = new Map(source.lignes.map((l) => [l.id, l]));
    for (const demande of demandes) {
      const ligne = parLigne.get(demande.ligneId);
      if (!ligne) throw new RangeError('Ligne introuvable sur cette note.');
      if (!Number.isInteger(demande.quantite) || demande.quantite > ligne.quantite) {
        throw new RangeError('Quantite a separer superieure a la quantite commandee pour ' + ligne.designation + '.');
      }
    }
    const resteTotal = source.lignes.reduce((s, l) => s + l.quantite, 0) -
      demandes.reduce((s, d) => s + d.quantite, 0);
    if (resteTotal <= 0) {
      throw new RangeError('Tout separer reviendrait a renommer la note : utilisez plutot le changement de table.');
    }

    const date = horodater();
    const creee = base
      .prepare(
        'INSERT INTO notes_table (numero, libelle, table_libelle, statut, ouverte_le, ouverte_par_id, note) ' +
          "VALUES (?, ?, ?, 'ouverte', ?, ?, ?)"
      )
      .run(numeroSuivant(base, date), nom, place, date, utilisateurId,
        'Separee de ' + source.libelle);

    const poser = base.prepare(
      'INSERT INTO lignes_note (note_id, article_id, reference, designation, prix_unitaire, ' +
        'quantite, unite_vente, facteur_stock, taux_tva, remise_pourcent, ajoutee_le, ajoutee_par_id, ' +
        'quantite_envoyee, envoyee_le) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const demande of demandes) {
      const ligne = parLigne.get(demande.ligneId);
      // Ce qui est deja parti en cuisine suit l'assiette, pour ne jamais etre
      // commande deux fois apres une separation d'addition.
      const envoyeeTransferee = Math.min(demande.quantite, ligne.quantiteEnvoyee ?? 0);
      poser.run(creee.lastInsertRowid, ligne.articleId, ligne.reference, ligne.designation,
        ligne.prixUnitaire, demande.quantite, ligne.uniteVente, ligne.facteurStock,
        ligne.tauxTva, ligne.remisePourcent, date, utilisateurId,
        envoyeeTransferee, envoyeeTransferee > 0 ? ligne.envoyeeLe : null);
      const reste = ligne.quantite - demande.quantite;
      if (reste === 0) base.prepare('DELETE FROM lignes_note WHERE id = ?').run(ligne.id);
      else {
        base.prepare('UPDATE lignes_note SET quantite = ?, quantite_envoyee = ? WHERE id = ?')
          .run(reste, Math.min(reste, (ligne.quantiteEnvoyee ?? 0) - envoyeeTransferee), ligne.id);
      }
    }

    return { source: lire(base, id), nouvelle: lire(base, creee.lastInsertRowid) };
  })();
}

/**
 * Encaisse la note : c'est ici, et seulement ici, que la vente existe, que le
 * stock sort et que la caisse encaisse.
 */
function encaisser(base, id, {
  paiement, remiseGlobalePourcent = 0, clientId = null, resteAssis = false, utilisateurId = null,
} = {}) {
  return base.transaction(() => {
    const note = exigerNoteOuverte(base, id);
    if (note.lignes.length === 0) throw new RangeError('La note ' + note.libelle + ' est vide.');

    const vente = ventes.enregistrer(base, {
      lignes: note.lignes.map((l) => ({
        reference: l.reference,
        quantite: l.quantite,
        uniteVente: l.uniteVente,
        remisePourcent: l.remisePourcent,
      })),
      remiseGlobalePourcent,
      paiement,
      clientId,
      utilisateurId,
    });

    // `resteAssis` garde la place prise : la vente est faite, la table non
    // rendue. Sans cette mention, la table se libere comme avant.
    const date = horodater();
    base
      .prepare(
        "UPDATE notes_table SET statut = 'payee', fermee_le = ?, fermee_par_id = ?, " +
          'vente_id = ?, liberee_le = ? WHERE id = ?'
      )
      .run(date, utilisateurId, vente.id, resteAssis ? null : date, id);

    return { note: lire(base, id), vente: ventes.lire(base, vente.id) };
  })();
}

/** Abandon d'une note : il faut dire pourquoi, l'ardoise reste a l'historique. */
function annuler(base, id, motif, utilisateurId = null) {
  return base.transaction(() => {
    const note = exigerNoteOuverte(base, id);
    const raison = exigerMotif(motif, 'L abandon de la note ' + note.libelle);
    base
      .prepare(
        "UPDATE notes_table SET statut = 'annulee', fermee_le = ?, fermee_par_id = ?, " +
          'motif_annulation = ?, liberee_le = ? WHERE id = ?'
      )
      .run(horodater(), utilisateurId, raison, horodater(), id);
    return lire(base, id);
  })();
}

/**
 * Ce qui reste a envoyer en preparation : une commande deja servie ne doit
 * jamais repartir deux fois en cuisine.
 */
function lignesAEnvoyer(base, id) {
  return lire(base, id).lignes
    .map((l) => ({ ...l, quantite: l.quantite - l.quantiteEnvoyee }))
    .filter((l) => l.quantite > 0);
}

/** Marque comme envoye ce qui vient de partir en cuisine ou au bar. */
function marquerEnvoyees(base, id) {
  return base.transaction(() => {
    exigerNoteOuverte(base, id);
    const date = horodater();
    base
      .prepare(
        'UPDATE lignes_note SET quantite_envoyee = quantite, envoyee_le = ? ' +
          'WHERE note_id = ? AND quantite_envoyee < quantite'
      )
      .run(date, id);
    return lire(base, id);
  })();
}

/**
 * Rend la place : les clients se sont enfin leves.
 *
 * On ne libere que ce qui est paye. Une note encore ouverte se libere en
 * l'encaissant ou en l'abandonnant avec un motif - jamais en douce, sinon une
 * table pourrait disparaitre de l'ecran sans que l'argent soit passe.
 */
function libererTable(base, id, { utilisateurId = null } = {}) {
  return base.transaction(() => {
    const note = lire(base, id);
    if (!note) throw new RangeError('Note introuvable.');
    if (note.statut === 'ouverte') {
      throw new RangeError(
        note.libelle + ' n est pas encore payee : encaissez-la, ou abandonnez-la avec un motif.'
      );
    }
    if (note.libereeLe) throw new RangeError(note.libelle + ' est deja liberee.');
    base.prepare('UPDATE notes_table SET liberee_le = ? WHERE id = ?').run(horodater(), id);
    return lire(base, id);
  })();
}

/**
 * Tout ce qui occupe la salle en ce moment : les notes ouvertes, et celles qui
 * sont payees mais dont les clients sont encore assis.
 *
 * C'est la liste que regarde le plan de salle. Une table n'y figure plus
 * quand elle est payee ET rendue.
 */
function occupants(base) {
  const lignes = base
    .prepare(
      "SELECT id FROM notes_table WHERE statut = 'ouverte' " +
        "OR (statut = 'payee' AND liberee_le IS NULL) " +
        "ORDER BY CASE statut WHEN 'ouverte' THEN 0 ELSE 1 END, " +
        'COALESCE(table_libelle, libelle) COLLATE NOCASE, ouverte_le, id'
    )
    .all();
  return lignes.map((l) => lire(base, l.id));
}

/** Ce que la salle doit encore encaisser, pour le tableau de bord. */
function enCours(base) {
  const ouvertes = lister(base, { statut: 'ouverte' });
  return {
    nombre: ouvertes.length,
    total: ouvertes.reduce((s, n) => s + n.totalTtc, 0),
    notes: ouvertes,
  };
}

module.exports = {
  ouvrir, ouvrirSurTable, notesDeTable, nomGroupeLibre, lister, lire, ajouterLigne, changerQuantite, retirerLigne,
  renommer, scinder, encaisser, annuler, enCours, libererTable, occupants,
  lignesAEnvoyer, marquerEnvoyees, STATUTS,
};
