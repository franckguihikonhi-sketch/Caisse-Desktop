'use strict';

/*
 * Depenses de marche.
 *
 * Le restaurateur sort de l'argent de la caisse pour aller acheter la matiere
 * du jour. Ce n'est pas un achat de marchandise : rien n'entre en stock, tout
 * part en charge. Une depense = une fiche, un montant, et une repartition
 * entre quelques postes. La fiche sort de la caisse du jour, exactement comme
 * un reglement fournisseur, pour que le fond compte le soir tombe juste.
 */

const { horodater, jour } = require('../metier/horodatage');
const { exigerMotif } = require('../metier/motif-obligatoire');
const ventilation = require('../metier/ventilation');
const caisse = require('./caisse');

const MODES = Object.freeze(['especes', 'mobile', 'carte']);
const JOURS_HABITUDES = 30;

function entier(nom, valeur) {
  const m = Number(valeur);
  if (!Number.isInteger(m) || m <= 0) throw new RangeError(nom + ' doit etre un montant entier superieur a zero.');
  if (m > 1000000000) throw new RangeError(nom + ' depasse le plafond autorise.');
  return m;
}

function texte(valeur, max = 160) {
  return String(valeur ?? '').trim().slice(0, max) || null;
}

/** Postes de depense, dans l'ordre d'affichage. */
function postes(base, { tous = false } = {}) {
  return base
    .prepare(
      'SELECT code, libelle, compte, matiere, ordre, aide, actif FROM postes_depense ' +
        (tous ? '' : 'WHERE actif = 1 ') +
        'ORDER BY ordre, libelle'
    )
    .all()
    .map((l) => ({
      code: l.code,
      libelle: l.libelle,
      compte: l.compte,
      matiere: Boolean(l.matiere),
      ordre: l.ordre,
      aide: l.aide,
      actif: Boolean(l.actif),
    }));
}

function exigerPoste(base, code) {
  const connu = base.prepare('SELECT code FROM postes_depense WHERE code = ? AND actif = 1').get(String(code ?? ''));
  if (!connu) throw new RangeError('Poste de depense inconnu : ' + String(code ?? '') + '.');
  return connu.code;
}

/** Dictionnaire complet : mots livres et corrections apprises. */
function dictionnaire(base) {
  return base.prepare('SELECT mot, poste, origine FROM mots_ventilation').all();
}

/** Depenses des derniers jours, pour deduire les habitudes de la maison. */
function historique(base, jours = JOURS_HABITUDES) {
  const depuis = new Date(Date.now() - jours * 86400000).toISOString().slice(0, 10);
  return base
    .prepare(
      'SELECT lignes_depense.poste AS poste, SUM(lignes_depense.montant) AS montant ' +
        'FROM lignes_depense JOIN depenses ON depenses.id = lignes_depense.depense_id ' +
        "WHERE depenses.statut = 'validee' AND substr(depenses.date_depense, 1, 10) >= ? " +
        'GROUP BY lignes_depense.poste'
    )
    .all(depuis);
}

/**
 * Ce que le logiciel propose avant que l'exploitant ne valide. Il garde
 * toujours la main : la proposition est modifiable ligne par ligne.
 */
function proposer(base, { montant, libelle = '' } = {}) {
  const total = entier('Le montant de la depense', montant);
  const proposition = ventilation.proposer({
    montant: total,
    libelle,
    dictionnaire: dictionnaire(base),
    historique: historique(base),
  });
  const connus = new Set(postes(base).map((p) => p.code));
  const lignes = proposition.lignes
    .filter((l) => connus.has(l.poste))
    .map((l) => ({ ...l, libelle: texte(libelle), automatique: true }));
  const manquant = total - lignes.reduce((s, l) => s + l.montant, 0);
  if (manquant > 0) {
    lignes.push({ poste: ventilation.POSTE_PAR_DEFAUT, montant: manquant, libelle: texte(libelle), automatique: true });
  }
  return { origine: proposition.origine, montant: total, lignes };
}

/**
 * Retient une correction. Si l'exploitant deplace « maggi » vers Condiments,
 * le logiciel ne se trompera plus la fois suivante.
 */
function apprendre(base, libelle, poste) {
  const code = exigerPoste(base, poste);
  const pose = base.prepare(
    "INSERT INTO mots_ventilation (mot, poste, origine) VALUES (?, ?, 'appris') " +
      "ON CONFLICT(mot) DO UPDATE SET poste = excluded.poste, origine = 'appris'"
  );
  const mots = ventilation.motsRetenus(libelle);
  for (const mot of mots) pose.run(mot, code);
  return mots.length;
}

function numeroSuivant(base, date) {
  const prefixe = 'DEP-' + String(date).slice(0, 10).replace(/-/g, '') + '-';
  const dernier = base
    .prepare('SELECT numero FROM depenses WHERE numero LIKE ? ORDER BY numero DESC LIMIT 1')
    .get(prefixe + '%');
  const suite = dernier ? Number(dernier.numero.slice(prefixe.length)) + 1 : 1;
  return prefixe + String(suite).padStart(4, '0');
}

function lignesDe(base, depenseId) {
  return base
    .prepare(
      'SELECT lignes_depense.id, lignes_depense.poste, lignes_depense.libelle, lignes_depense.montant, ' +
        'lignes_depense.automatique, postes_depense.libelle AS posteLibelle, postes_depense.compte, ' +
        'postes_depense.matiere FROM lignes_depense ' +
        'LEFT JOIN postes_depense ON postes_depense.code = lignes_depense.poste ' +
        'WHERE depense_id = ? ORDER BY lignes_depense.montant DESC, lignes_depense.id'
    )
    .all(depenseId)
    .map((l) => ({
      id: l.id,
      poste: l.poste,
      posteLibelle: l.posteLibelle ?? l.poste,
      compte: l.compte,
      matiere: Boolean(l.matiere),
      libelle: l.libelle,
      montant: l.montant,
      automatique: Boolean(l.automatique),
    }));
}

function enDepense(base, ligne) {
  if (!ligne) return null;
  return {
    id: ligne.id,
    numero: ligne.numero,
    dateDepense: ligne.date_depense,
    libelle: ligne.libelle,
    beneficiaire: ligne.beneficiaire,
    modeReglement: ligne.mode_reglement,
    montant: ligne.montant,
    caisseId: ligne.caisse_id,
    utilisateurId: ligne.utilisateur_id,
    utilisateurNom: ligne.utilisateur_nom ?? null,
    statut: ligne.statut,
    annulee: ligne.statut === 'annulee',
    annuleeLe: ligne.annulee_le,
    motifAnnulation: ligne.motif_annulation,
    note: ligne.note,
    creeLe: ligne.cree_le,
    lignes: lignesDe(base, ligne.id),
  };
}

function lire(base, id) {
  return enDepense(base, base.prepare(
    'SELECT depenses.*, utilisateurs.nom AS utilisateur_nom FROM depenses ' +
      'LEFT JOIN utilisateurs ON utilisateurs.id = depenses.utilisateur_id WHERE depenses.id = ?'
  ).get(Number(id)));
}

/**
 * Enregistre la fiche de marche. Sans ventilation fournie, le logiciel la
 * propose lui-meme : c'est le cas courant, l'exploitant tape un montant et
 * valide. La somme des lignes doit toujours egaler le montant paye.
 */
/** Verrou de periode : chargement tardif, les deux modules se croisent. */
function verrou() {
  return require('./clotures');
}

function enregistrer(base, donnees = {}) {
  return base.transaction(() => {
    const montant = entier('Le montant de la depense', donnees.montant);
    const mode = String(donnees.modeReglement ?? 'especes').trim();
    if (!MODES.includes(mode)) throw new RangeError('Mode de reglement inconnu pour une depense.');

    const date = donnees.dateDepense || horodater();
    verrou().verifierEcriture(base, date, {
      forcer: donnees.forcerCloture, motif: donnees.motifCloture,
      utilisateur: donnees.utilisateur ?? (donnees.utilisateurId ? { id: donnees.utilisateurId } : null),
      operation: 'Cette depense',
    });
    const libelle = texte(donnees.libelle);
    const beneficiaire = texte(donnees.beneficiaire, 80);

    let lignes = Array.isArray(donnees.lignes) && donnees.lignes.length > 0
      ? donnees.lignes.map((l) => ({
        poste: exigerPoste(base, l.poste),
        libelle: texte(l.libelle) ?? libelle,
        montant: entier('Le montant de la ligne ' + (l.poste ?? ''), l.montant),
        automatique: false,
      }))
      : proposer(base, { montant, libelle: libelle ?? '' }).lignes
        .map((l) => ({ ...l, poste: exigerPoste(base, l.poste) }));

    const somme = lignes.reduce((s, l) => s + l.montant, 0);
    if (somme !== montant) {
      throw new RangeError(
        'La ventilation ne tombe pas juste : ' + somme + ' F repartis pour ' + montant + ' F payes.'
      );
    }
    if (lignes.length > 20) throw new RangeError('Une depense ne peut pas depasser 20 postes.');

    // Une sortie d'especes vide le tiroir : il faut une caisse ouverte, sinon
    // le fond du soir ne tombera jamais juste.
    const session = mode === 'especes'
      ? caisse.exigerFondsDisponibles(base, montant, 'Cette depense en especes')
      : null;
    const numero = texte(donnees.numero) || numeroSuivant(base, date);

    const r = base.prepare(
      'INSERT INTO depenses (numero, date_depense, libelle, beneficiaire, mode_reglement, montant, ' +
        "caisse_id, utilisateur_id, statut, note, cree_le) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'validee', ?, ?)"
    ).run(numero, date, libelle, beneficiaire, mode, montant, session?.id ?? null,
      donnees.utilisateurId ?? null, texte(donnees.note, 400), horodater());

    const poser = base.prepare(
      'INSERT INTO lignes_depense (depense_id, poste, libelle, montant, automatique) VALUES (?, ?, ?, ?, ?)'
    );
    for (const ligne of lignes) {
      poser.run(r.lastInsertRowid, ligne.poste, ligne.libelle, ligne.montant, ligne.automatique ? 1 : 0);
    }

    // Une ventilation corrigee a la main vaut lecon pour la prochaine fois.
    if (Array.isArray(donnees.lignes) && donnees.lignes.length > 0 && donnees.apprendre !== false) {
      for (const ligne of lignes) {
        if (ligne.libelle) apprendre(base, ligne.libelle, ligne.poste);
      }
    }
    return lire(base, r.lastInsertRowid);
  })();
}

/** Une depense ne s'efface pas : elle s'annule, avec un motif, et ca se voit. */
function annuler(base, id, motif, utilisateurId = null) {
  return base.transaction(() => {
    const depense = lire(base, id);
    if (!depense) throw new RangeError('Depense introuvable.');
    if (depense.annulee) throw new RangeError('Cette depense est deja annulee.');
    verrou().verifierEcriture(base, depense.dateDepense, {
      utilisateur: utilisateurId ? { id: utilisateurId } : null,
      operation: 'L annulation de cette depense',
    });
    const raison = exigerMotif(motif, "L'annulation de la depense " + depense.numero);
    base.prepare(
      "UPDATE depenses SET statut = 'annulee', annulee_le = ?, motif_annulation = ?, " +
        "note = TRIM(COALESCE(note, '') || ' Annulee par #' || ?) WHERE id = ?"
    ).run(horodater(), raison, String(utilisateurId ?? 0), depense.id);
    return lire(base, depense.id);
  })();
}

function lister(base, { du = null, au = null, jour: unJour = null, poste = null, limite = 100 } = {}) {
  const borne = Math.max(1, Math.min(500, Number(limite) || 100));
  const conditions = [];
  const valeurs = [];
  if (unJour) {
    conditions.push('substr(depenses.date_depense, 1, 10) = ?');
    valeurs.push(String(unJour).slice(0, 10));
  }
  if (du) {
    conditions.push('substr(depenses.date_depense, 1, 10) >= ?');
    valeurs.push(String(du).slice(0, 10));
  }
  if (au) {
    conditions.push('substr(depenses.date_depense, 1, 10) <= ?');
    valeurs.push(String(au).slice(0, 10));
  }
  if (poste) {
    conditions.push('EXISTS (SELECT 1 FROM lignes_depense WHERE depense_id = depenses.id AND poste = ?)');
    valeurs.push(String(poste));
  }
  const ou = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  return base
    .prepare(
      'SELECT depenses.*, utilisateurs.nom AS utilisateur_nom FROM depenses ' +
        'LEFT JOIN utilisateurs ON utilisateurs.id = depenses.utilisateur_id ' +
        ou + ' ORDER BY depenses.date_depense DESC, depenses.id DESC LIMIT ?'
    )
    .all(...valeurs, borne)
    .map((l) => enDepense(base, l));
}

/** Total ventile par poste sur une periode, pour l'ecran et pour l'export. */
function parPoste(base, { du = null, au = null } = {}) {
  const debut = String(du ?? jour()).slice(0, 10);
  const fin = String(au ?? jour()).slice(0, 10);
  const lignes = base
    .prepare(
      'SELECT lignes_depense.poste AS code, postes_depense.libelle AS libelle, postes_depense.compte AS compte, ' +
        'postes_depense.matiere AS matiere, COUNT(DISTINCT depenses.id) AS fiches, ' +
        'COALESCE(SUM(lignes_depense.montant), 0) AS total FROM lignes_depense ' +
        'JOIN depenses ON depenses.id = lignes_depense.depense_id ' +
        'LEFT JOIN postes_depense ON postes_depense.code = lignes_depense.poste ' +
        "WHERE depenses.statut = 'validee' AND substr(depenses.date_depense, 1, 10) BETWEEN ? AND ? " +
        'GROUP BY lignes_depense.poste ORDER BY total DESC'
    )
    .all(debut, fin)
    .map((l) => ({
      code: l.code,
      libelle: l.libelle ?? l.code,
      compte: l.compte,
      matiere: Boolean(l.matiere),
      fiches: l.fiches,
      total: l.total,
    }));

  const total = lignes.reduce((s, l) => s + l.total, 0);
  const matiere = lignes.filter((l) => l.matiere).reduce((s, l) => s + l.total, 0);
  return {
    du: debut,
    au: fin,
    lignes: lignes.map((l) => ({ ...l, part: total > 0 ? Math.round((l.total / total) * 1000) / 10 : 0 })),
    total,
    matiere,
    autres: total - matiere,
  };
}

/**
 * Ratio matiere : ce que la matiere a coute rapporte au chiffre d'affaires.
 * C'est la mesure qui dit si un maquis gagne de l'argent. En dessous de 38 %
 * la maison respire ; au-dessus de 45 % il y a un probleme d'achat, de
 * portion ou de fuite.
 */
function ratioMatiere(base, { du = null, au = null } = {}) {
  const resume = parPoste(base, { du, au });
  const ventes = base
    .prepare(
      'SELECT COALESCE(SUM(total_ttc), 0) AS total FROM ventes ' +
        'WHERE annulee = 0 AND substr(date_vente, 1, 10) BETWEEN ? AND ?'
    )
    .get(resume.du, resume.au).total;
  // Sans depense saisie, un ratio de 0 % afficherait « Bon » alors qu'on ne
  // sait simplement rien encore. On le dit, plutot que de rassurer a tort.
  const ratio = resume.total > 0 && ventes > 0
    ? Math.round((resume.matiere / ventes) * 1000) / 10
    : null;
  const appreciation = resume.total === 0 ? 'Aucune depense saisie sur la periode'
    : ventes === 0 ? 'Pas encore de vente sur la periode'
      : ratio <= 38 ? 'Bon : la matiere reste maitrisee'
        : ratio <= 45 ? 'A surveiller : la matiere pese lourd'
          : 'Alerte : achats trop chers, portions trop larges ou fuite';
  return {
    du: resume.du,
    au: resume.au,
    chiffreAffaires: ventes,
    matiere: resume.matiere,
    autresCharges: resume.autres,
    totalDepenses: resume.total,
    ratio,
    appreciation,
  };
}

/** Sorties d'especes d'une session de caisse, pour le fond du soir. */
function parModeSession(base, sessionId) {
  return base
    .prepare(
      'SELECT mode_reglement AS mode, COUNT(*) AS nombre, COALESCE(SUM(montant), 0) AS total ' +
        "FROM depenses WHERE caisse_id = ? AND statut = 'validee' GROUP BY mode_reglement"
    )
    .all(sessionId);
}

/**
 * Marchandise comptee deux fois.
 *
 * Un casier paye au fournisseur doit etre saisi UNE seule fois : soit dans
 * Achats (il entre en stock, et son cout sort a la vente), soit dans Depenses
 * sur un poste matiere. Saisi des deux cotes, il est retire deux fois du
 * resultat et le benefice s'effondre sans raison.
 *
 * On ne peut pas le deviner a coup sur, mais une depense de matiere tombee le
 * meme jour et pour le meme montant qu'un achat est un doublon dans la quasi
 * totalite des cas. On le signale, sans jamais corriger en silence : c'est au
 * patron de dire laquelle des deux saisies garder.
 */
function doublonsMatiere(base, { du, au } = {}) {
  const debut = String(du).slice(0, 10);
  const fin = String(au ?? du).slice(0, 10);

  const achats = base
    .prepare(
      'SELECT numero, date(date_achat) AS jourAchat, total_ttc AS montant FROM achats ' +
        "WHERE date(date_achat) BETWEEN ? AND ? AND statut != 'annule'"
    )
    .all(debut, fin);
  if (achats.length === 0) return { lignes: [], montant: 0 };

  const matieres = base
    .prepare(
      'SELECT depenses.numero AS numero, date(depenses.date_depense) AS jourDepense, ' +
        'lignes_depense.montant AS montant FROM lignes_depense ' +
        'JOIN depenses ON depenses.id = lignes_depense.depense_id ' +
        'JOIN postes_depense ON postes_depense.code = lignes_depense.poste ' +
        'WHERE date(depenses.date_depense) BETWEEN ? AND ? ' +
        "AND depenses.statut = 'validee' AND postes_depense.matiere = 1"
    )
    .all(debut, fin);

  const lignes = [];
  const achatsPris = new Set();
  for (const depense of matieres) {
    const jumeau = achats.find(
      (achat) =>
        !achatsPris.has(achat.numero) &&
        achat.jourAchat === depense.jourDepense &&
        Math.round(Number(achat.montant)) === Math.round(Number(depense.montant))
    );
    if (!jumeau) continue;
    achatsPris.add(jumeau.numero);
    lignes.push({
      depense: depense.numero,
      achat: jumeau.numero,
      date: depense.jourDepense,
      montant: Math.round(Number(depense.montant)),
    });
  }
  return { lignes, montant: lignes.reduce((somme, l) => somme + l.montant, 0) };
}

module.exports = {
  MODES,
  postes,
  dictionnaire,
  proposer,
  apprendre,
  enregistrer,
  annuler,
  lire,
  lister,
  parPoste,
  doublonsMatiere,
  ratioMatiere,
  parModeSession,
};
