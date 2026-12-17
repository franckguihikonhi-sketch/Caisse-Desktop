'use strict';

/**
 * Plan de salle : la liste des tables du restaurant, et l'etat de chacune.
 *
 * Une table n'est pas une donnee de la base : c'est un simple nom, ecrit une
 * fois pour toutes dans les reglages. Ce qui vit en base, ce sont les notes
 * ouvertes. Le plan rapproche les deux : une table dont le nom porte une note
 * ouverte est occupee, les autres sont libres.
 *
 * Consequence voulue : encaisser une note libere la table, sans aucun geste
 * supplementaire et sans qu'on puisse liberer une table dont l'argent n'est
 * pas passe en caisse.
 *
 * Fonctions pures : ni base, ni fenetre, donc verifiables directement.
 */

const TABLES_PAR_DEFAUT = 'Table 1-12';

/** Nombre maximum de tables : au-dela, l'ecran devient illisible. */
const MAXIMUM_TABLES = 200;

/** Deux tables ne different pas par la casse ni par les espaces en trop. */
function cle(libelle) {
  return String(libelle ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Developpe un raccourci du genre "Table 1-12" en douze noms. Le prefixe est
 * conserve tel quel, les numeros sont rendus dans l'ordre. Un segment qui
 * n'est pas un intervalle est rendu seul.
 */
function developper(segment) {
  const texte = String(segment ?? '').trim().replace(/\s+/g, ' ');
  if (!texte) return [];

  const intervalle = texte.match(/^(.*?)(\d+)\s*(?:-|a|à)\s*(\d+)$/i);
  if (!intervalle) return [texte];

  const prefixe = intervalle[1];
  const debut = Number(intervalle[2]);
  const fin = Number(intervalle[3]);
  if (!Number.isInteger(debut) || !Number.isInteger(fin) || fin < debut) return [texte];
  if (fin - debut + 1 > MAXIMUM_TABLES) return [texte];

  const noms = [];
  for (let n = debut; n <= fin; n += 1) noms.push((prefixe + n).trim());
  return noms;
}

/**
 * Lit le reglage et rend la liste des tables, dans l'ordre ou elles ont ete
 * ecrites. Les doublons sont ecartes : deux tables du meme nom ne pourraient
 * pas porter deux notes.
 */
function listerTables(valeur) {
  const brut = String(valeur ?? '').trim();
  const source = brut === '' ? '' : brut;
  if (source === '') return [];

  const vues = new Set();
  const tables = [];
  for (const segment of source.split(',')) {
    for (const nom of developper(segment)) {
      const identite = cle(nom);
      if (!identite || vues.has(identite)) continue;
      if (nom.length > 40) continue;
      vues.add(identite);
      tables.push(nom);
      if (tables.length >= MAXIMUM_TABLES) return tables;
    }
  }
  return tables;
}

/**
 * Rapproche le plan des notes ouvertes.
 *
 * Rend une place par table declaree, plus les notes ouvertes dont le nom n'est
 * pas au plan ("A emporter", "Terrasse improvisee"...) : elles ne doivent
 * jamais disparaitre de l'ecran sous pretexte qu'on a oublie de les declarer.
 */
function construirePlan({ tables, notes = [] } = {}) {
  const declarees = Array.isArray(tables) ? tables : listerTables(tables);
  const ouvertes = (notes ?? []).filter((n) => (n?.statut ?? 'ouverte') === 'ouverte');

  const parNom = new Map();
  for (const note of ouvertes) {
    const identite = cle(note.libelle);
    // Si deux notes portaient le meme nom, la plus ancienne reste la table.
    if (!parNom.has(identite)) parNom.set(identite, note);
  }

  const places = [];
  const utilisees = new Set();
  for (const libelle of declarees) {
    const identite = cle(libelle);
    const note = parNom.get(identite) ?? null;
    if (note) utilisees.add(identite);
    places.push({
      libelle,
      auPlan: true,
      occupee: Boolean(note),
      noteId: note ? note.id : null,
      numero: note ? note.numero : null,
      total: note ? note.totalTtc : 0,
      nombreArticles: note ? note.nombreArticles : 0,
      aEnvoyer: note ? note.aEnvoyer : 0,
    });
  }

  for (const note of ouvertes) {
    const identite = cle(note.libelle);
    if (utilisees.has(identite)) continue;
    utilisees.add(identite);
    places.push({
      libelle: note.libelle,
      auPlan: false,
      occupee: true,
      noteId: note.id,
      numero: note.numero,
      total: note.totalTtc,
      nombreArticles: note.nombreArticles,
      aEnvoyer: note.aEnvoyer,
    });
  }

  return places;
}

/** Quelques chiffres pour la ligne de resume au-dessus du plan. */
function resumerPlan(places) {
  const liste = places ?? [];
  const occupees = liste.filter((p) => p.occupee);
  return {
    total: liste.length,
    occupees: occupees.length,
    libres: liste.filter((p) => !p.occupee).length,
    encaisse: occupees.reduce((s, p) => s + (p.total ?? 0), 0),
    aEnvoyer: occupees.reduce((s, p) => s + (p.aEnvoyer ?? 0), 0),
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    listerTables, construirePlan, resumerPlan, developper,
    TABLES_PAR_DEFAUT, MAXIMUM_TABLES,
  };
}

if (typeof globalThis !== 'undefined') {
  globalThis.PlanSalle = { listerTables, construirePlan, resumerPlan, TABLES_PAR_DEFAUT };
}
