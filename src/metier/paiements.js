'use strict';

/* Les moyens de paiement du comptoir.
 *
 * A Abidjan, « mobile money » ne veut plus rien dire tout seul : le client
 * paie par Wave, par MTN ou par Orange, et le soir la patronne doit pouvoir
 * dire combien est tombe sur CHAQUE compte pour les rapprocher un par un.
 * On garde donc le canal exact de chaque ticket.
 *
 * La base, elle, a toujours connu trois familles seulement
 * (`especes`, `mobile`, `carte`) et son controle de coherence le dit encore.
 * Plutot que de refondre la table des ventes - et risquer l'historique d'un
 * maquis en pleine saison -, on range la famille dans `mode_paiement` et le
 * canal exact a cote, dans `canal_paiement`. C'est deja ce que fait le
 * credit client depuis toujours.
 */

const MOYENS = Object.freeze([
  Object.freeze({
    code: 'especes', libelle: 'Especes', court: 'Especes',
    famille: 'especes', tiroir: true, encaissable: true,
  }),
  Object.freeze({
    code: 'wave', libelle: 'Wave', court: 'Wave',
    famille: 'mobile', tiroir: false, encaissable: true,
  }),
  Object.freeze({
    code: 'mtn', libelle: 'MTN Money', court: 'MTN',
    famille: 'mobile', tiroir: false, encaissable: true,
  }),
  Object.freeze({
    code: 'orange', libelle: 'Orange Money', court: 'Orange',
    famille: 'mobile', tiroir: false, encaissable: true,
  }),
  Object.freeze({
    code: 'carte', libelle: 'Carte bancaire', court: 'Carte',
    famille: 'carte', tiroir: false, encaissable: true,
  }),
  Object.freeze({
    code: 'credit', libelle: 'Credit client', court: 'Credit',
    famille: 'carte', tiroir: false, encaissable: false,
  }),
  // Les tickets d'avant la separation des reseaux : on ne sait pas lequel
  // c'etait, mais ils doivent rester lisibles dans l'historique.
  Object.freeze({
    code: 'mobile', libelle: 'Mobile money', court: 'Mobile',
    famille: 'mobile', tiroir: false, encaissable: true, ancien: true,
  }),
]);

/** Ce que le caissier peut choisir aujourd'hui, dans l'ordre des boutons. */
const CODES_VENTE = Object.freeze(
  MOYENS.filter((m) => !m.ancien).map((m) => m.code)
);

function normaliser(code) {
  const cherche = String(code ?? '').trim().toLowerCase();
  return MOYENS.find((m) => m.code === cherche) ?? null;
}

/** Un moyen que la caisse accepte aujourd'hui pour encaisser une vente. */
function estMoyenDeVente(code) {
  return CODES_VENTE.includes(String(code ?? '').trim().toLowerCase());
}

/** Le libelle tel qu'on le lit sur un ticket ou dans le journal. */
function libelle(code) {
  const brut = String(code ?? '').trim();
  if (!brut) return 'Paiement';
  const moyen = normaliser(brut);
  if (moyen) return moyen.libelle;
  return brut.charAt(0).toUpperCase() + brut.slice(1).toLowerCase();
}

/**
 * La famille rangee dans `mode_paiement`.
 *
 * Le credit suit le meme chemin que depuis toujours : il est pose en
 * « carte » et c'est le drapeau `paiement_credit` qui fait foi.
 */
function familleStockee(code) {
  return normaliser(code)?.famille ?? 'especes';
}

/** Vrai quand l'argent tombe vraiment dans le tiroir. */
function alimenteLeTiroir(code) {
  return Boolean(normaliser(code)?.tiroir);
}

/**
 * Les totaux par moyen de paiement, ranges comme la patronne les lit :
 * d'abord l'ordre des boutons, puis le reste. Les moyens sans un seul ticket
 * ne sont pas inventes - un tableau vide reste vide.
 */
function classer(lignes) {
  const rang = (code) => {
    const i = MOYENS.findIndex((m) => m.code === String(code ?? '').toLowerCase());
    return i === -1 ? MOYENS.length : i;
  };
  return (Array.isArray(lignes) ? lignes : [])
    .map((l) => ({
      ...l,
      mode: String(l?.mode ?? '').toLowerCase(),
      libelle: libelle(l?.mode),
    }))
    .sort((a, b) => rang(a.mode) - rang(b.mode) || a.libelle.localeCompare(b.libelle));
}

// Charge comme un simple script dans la fenetre, « module » n'existe pas :
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MOYENS, CODES_VENTE, normaliser, estMoyenDeVente, libelle,
    familleStockee, alimenteLeTiroir, classer,
  };
} else {
  globalThis.Paiements = {
    MOYENS, CODES_VENTE, normaliser, estMoyenDeVente, libelle,
    familleStockee, alimenteLeTiroir, classer,
  };
}
