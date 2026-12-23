'use strict';

const { horodater, jour } = require('../metier/horodatage');
const { formater } = require('../metier/monnaie');

function montant(nom, valeur) {
  const m = Number(valeur ?? 0);
  if (!Number.isInteger(m) || m < 0) throw new RangeError(nom + ' doit etre un entier positif ou nul.');
  return m;
}

function enSession(l) {
  return l && {
    id: l.id,
    statut: l.statut,
    ouverteLe: l.ouverte_le,
    ouvertParId: l.ouvert_par_id,
    ouvertPar: l.ouvert_par,
    fondOuverture: l.fond_ouverture,
    noteOuverture: l.note_ouverture,
    fermeeLe: l.fermee_le,
    fermeeParId: l.fermee_par_id,
    fermeePar: l.fermee_par,
    fondFermeture: l.fond_fermeture,
    totalTheorique: l.total_theorique,
    ecart: l.ecart,
    noteFermeture: l.note_fermeture,
  };
}

function ouverte(base) {
  return enSession(base.prepare(
    'SELECT sessions_caisse.*, ouvreur.nom AS ouvert_par, fermeur.nom AS fermee_par FROM sessions_caisse ' +
      'JOIN utilisateurs AS ouvreur ON ouvreur.id = sessions_caisse.ouvert_par_id ' +
      'LEFT JOIN utilisateurs AS fermeur ON fermeur.id = sessions_caisse.fermee_par_id ' +
      "WHERE sessions_caisse.statut = 'ouverte' LIMIT 1"
  ).get());
}

function exigerOuverte(base) {
  const session = ouverte(base);
  if (!session) throw new RangeError("La caisse n'est pas ouverte. Ouvrez la caisse avant d'encaisser.");
  return session;
}

/**
 * Refuse une sortie d'especes plus grosse que ce que le tiroir contient.
 *
 * Un tiroir ne descend pas sous zero : si le logiciel l'accepte, la caisse
 * theorique part en negatif et l'ecart du soir devient illisible. Quand
 * l'argent ne vient pas du tiroir (poche du patron, mobile money), c'est le
 * mode de reglement qu'il faut changer, pas le montant.
 */
function exigerFondsDisponibles(base, montantSortie, operation = 'Cette sortie') {
  const sortie = Number(montantSortie) || 0;
  if (sortie <= 0) return null;
  const session = exigerOuverte(base);
  const disponible = resumeSession(base, session.id).totalTheorique;
  if (sortie > disponible) {
    throw new RangeError(
      operation + ' de ' + formater(sortie) + ' depasse les especes en caisse (' +
      formater(Math.max(0, disponible)) + '). Choisissez un autre mode de reglement, ' +
      'ou encaissez d abord les ventes du jour.'
    );
  }
  return session;
}

function ouvrir(base, { fondOuverture = 0, note = '', utilisateurId }) {
  return base.transaction(() => {
    if (ouverte(base)) throw new RangeError('Une caisse est deja ouverte. Fermez-la avant une nouvelle ouverture.');
    const fond = montant("Le fond d'ouverture", fondOuverture);
    const r = base.prepare(
      'INSERT INTO sessions_caisse (statut, ouverte_le, ouvert_par_id, fond_ouverture, note_ouverture) ' +
        "VALUES ('ouverte', ?, ?, ?, ?)"
    ).run(horodater(), utilisateurId, fond, String(note ?? '').trim() || null);
    return etat(base, r.lastInsertRowid).session;
  })();
}

function fermer(base, { fondFermeture = 0, note = '', utilisateurId }) {
  return base.transaction(() => {
    const session = exigerOuverte(base);
    const resume = resumeSession(base, session.id);
    const fond = montant('Le fond compte a la fermeture', fondFermeture);
    const ecart = fond - resume.totalTheorique;
    base.prepare(
      "UPDATE sessions_caisse SET statut = 'fermee', fermee_le = ?, fermee_par_id = ?, " +
        'fond_fermeture = ?, total_theorique = ?, ecart = ?, note_fermeture = ? WHERE id = ?'
    ).run(horodater(), utilisateurId, fond, resume.totalTheorique, ecart, String(note ?? '').trim() || null, session.id);
    // Fin de service : plus personne n'est assis. Les tables payees qu'on a
    // oublie de debarrasser se liberent d'elles-memes, sinon elles seraient
    // encore marquees occupees demain matin. Les notes NON payees, elles, ne
    // sont pas touchees : une ardoise ne s'efface pas en fermant la caisse.
    base.prepare(
      "UPDATE notes_table SET liberee_le = ? WHERE statut = 'payee' AND liberee_le IS NULL"
    ).run(horodater());
    return etat(base, session.id).session;
  })();
}

function ventesParMode(base, sessionId) {
  return base.prepare(
    'SELECT CASE WHEN paiement_credit = 1 THEN \'credit\' ELSE mode_paiement END AS mode, ' +
      'COUNT(*) AS nombre, COALESCE(SUM(total_ttc), 0) AS total FROM ventes ' +
      'WHERE caisse_id = ? AND annulee = 0 GROUP BY mode'
  ).all(sessionId);
}

function reglementsClientsParMode(base, sessionId) {
  return base.prepare(
    'SELECT mode_paiement AS mode, COUNT(*) AS nombre, COALESCE(SUM(montant), 0) AS total FROM reglements_clients ' +
      'WHERE caisse_id = ? GROUP BY mode_paiement'
  ).all(sessionId);
}

function reglementsFournisseursParMode(base, sessionId) {
  return base.prepare(
    'SELECT mode_paiement AS mode, COUNT(*) AS nombre, COALESCE(SUM(montant), 0) AS total FROM reglements_fournisseurs ' +
      'WHERE caisse_id = ? GROUP BY mode_paiement'
  ).all(sessionId);
}

function retoursClientsParMode(base, sessionId) {
  return base.prepare(
    'SELECT mode_remboursement AS mode, COUNT(*) AS nombre, COALESCE(SUM(montant_rembourse), 0) AS total ' +
      'FROM retours_clients WHERE caisse_id = ? AND statut = \'valide\' AND montant_rembourse > 0 ' +
      'GROUP BY mode_remboursement'
  ).all(sessionId);
}

/* Les depenses de marche sortent du tiroir comme un reglement fournisseur.
   On interroge la table directement plutot que le module depenses, qui lui
   depend deja de la caisse : on evite une dependance circulaire. */
function depensesParMode(base, sessionId) {
  const table = base
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'depenses'")
    .get();
  if (!table) return [];
  return base.prepare(
    'SELECT mode_reglement AS mode, COUNT(*) AS nombre, COALESCE(SUM(montant), 0) AS total ' +
      "FROM depenses WHERE caisse_id = ? AND statut = 'validee' GROUP BY mode_reglement"
  ).all(sessionId);
}

function sommeMode(lignes, mode) {
  return lignes.find((l) => l.mode === mode)?.total ?? 0;
}

function resumeSession(base, sessionId) {
  const session = lire(base, sessionId);
  if (!session) throw new RangeError('Session de caisse introuvable.');
  const ventes = ventesParMode(base, sessionId);
  const reglementsClients = reglementsClientsParMode(base, sessionId);
  const reglementsFournisseurs = reglementsFournisseursParMode(base, sessionId);
  const retoursClients = retoursClientsParMode(base, sessionId);
  const depenses = depensesParMode(base, sessionId);

  const totalVentes = ventes.reduce((s, l) => s + l.total, 0);
  const ventesCredit = sommeMode(ventes, 'credit');
  const ventesEncaissees = totalVentes - ventesCredit;
  const entreesCreances = reglementsClients.reduce((s, l) => s + l.total, 0);
  const sortiesFournisseurs = reglementsFournisseurs.reduce((s, l) => s + l.total, 0);
  const sortiesRetoursClients = retoursClients.reduce((s, l) => s + l.total, 0);
  const especesVentes = sommeMode(ventes, 'especes');
  const especesClients = sommeMode(reglementsClients, 'especes');
  const especesFournisseurs = sommeMode(reglementsFournisseurs, 'especes');
  const especesRetoursClients = sommeMode(retoursClients, 'especes');
  const sortiesDepenses = depenses.reduce((s, l) => s + l.total, 0);
  const especesDepenses = sommeMode(depenses, 'especes');
  const totalTheorique = session.fondOuverture + especesVentes + especesClients -
    especesFournisseurs - especesRetoursClients - especesDepenses;

  return {
    session,
    ventes,
    reglementsClients,
    reglementsFournisseurs,
    retoursClients,
    depenses,
    totalVentes,
    ventesEncaissees,
    ventesCredit,
    entreesCreances,
    sortiesFournisseurs,
    sortiesRetoursClients,
    sortiesDepenses,
    totalTheorique,
  };
}

function lire(base, id) {
  return enSession(base.prepare(
    'SELECT sessions_caisse.*, ouvreur.nom AS ouvert_par, fermeur.nom AS fermee_par FROM sessions_caisse ' +
      'JOIN utilisateurs AS ouvreur ON ouvreur.id = sessions_caisse.ouvert_par_id ' +
      'LEFT JOIN utilisateurs AS fermeur ON fermeur.id = sessions_caisse.fermee_par_id ' +
      'WHERE sessions_caisse.id = ?'
  ).get(id));
}

function lister(base, { limite = 30 } = {}) {
  const borne = Math.max(1, Math.min(100, Number(limite) || 30));
  return base.prepare(
    'SELECT sessions_caisse.*, ouvreur.nom AS ouvert_par, fermeur.nom AS fermee_par FROM sessions_caisse ' +
      'JOIN utilisateurs AS ouvreur ON ouvreur.id = sessions_caisse.ouvert_par_id ' +
      'LEFT JOIN utilisateurs AS fermeur ON fermeur.id = sessions_caisse.fermee_par_id ' +
      'ORDER BY sessions_caisse.id DESC LIMIT ?'
  ).all(borne).map(enSession);
}

function etat(base, sessionId = null) {
  const session = sessionId ? lire(base, sessionId) : ouverte(base);
  return {
    ouverte: Boolean(session && session.statut === 'ouverte'),
    session,
    resume: session ? resumeSession(base, session.id) : null,
    jour: jour(),
  };
}

module.exports = {
  ouvrir, fermer, ouverte, exigerOuverte, exigerFondsDisponibles, lire, lister, resumeSession, etat,
};
