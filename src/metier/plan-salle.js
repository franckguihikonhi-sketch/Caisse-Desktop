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

/** Le nom de la table ou une note est assise. Avant, c'etait son propre nom. */
function tableDe(note) {
  const place = String(note?.table ?? '').trim();
  return place === '' ? String(note?.libelle ?? '') : place;
}

/** Resume d'une addition, tel qu'il apparait sur la table. */
function enGroupe(note) {
  return {
    noteId: note.id,
    numero: note.numero,
    libelle: note.libelle,
    // Payee, mais les clients n'ont pas quitte la table.
    payee: (note.statut ?? 'ouverte') === 'payee',
    total: note.totalTtc ?? 0,
    nombreArticles: note.nombreArticles ?? 0,
    aEnvoyer: note.aEnvoyer ?? 0,
  };
}

/** Une place du plan, avec tous les groupes assis dessus. */
function place(libelle, auPlan, groupes) {
  const aEncaisser = groupes.filter((g) => !g.payee);
  // La premiere addition a servir reste celle qui n'est pas payee : un clic
  // sur la table doit tomber sur celle a qui on apporte la tournee.
  const premier = aEncaisser[0] ?? groupes[0] ?? null;
  return {
    libelle,
    auPlan,
    occupee: groupes.length > 0,
    groupes,
    // Plusieurs clients peuvent partager la table : chacun a son addition.
    nombreGroupes: groupes.length,
    partagee: groupes.length > 1,
    // Tout est paye, mais la table n'est pas rendue : les clients discutent
    // encore. Elle n'est pas libre pour autant.
    toutPaye: groupes.length > 0 && aEncaisser.length === 0,
    nombrePayes: groupes.filter((g) => g.payee).length,
    resteAEncaisser: aEncaisser.reduce((s, g) => s + g.total, 0),
    // La note "principale" reste la premiere arrivee : un clic sur une table
    // a un seul groupe doit continuer a l'ouvrir directement.
    noteId: premier ? premier.noteId : null,
    numero: premier ? premier.numero : null,
    total: groupes.reduce((s, g) => s + g.total, 0),
    nombreArticles: groupes.reduce((s, g) => s + g.nombreArticles, 0),
    aEnvoyer: groupes.reduce((s, g) => s + g.aEnvoyer, 0),
  };
}

/**
 * Rapproche le plan des notes ouvertes.
 *
 * Une table peut porter plusieurs additions : un client seul a une table de
 * huit n'empeche plus personne de s'asseoir. Toutes les notes d'une meme table
 * sont donc rassemblees sur la meme place, dans l'ordre d'arrivee.
 *
 * Rend une place par table declaree, plus les notes ouvertes dont la table
 * n'est pas au plan ("A emporter", "Terrasse improvisee"...) : elles ne
 * doivent jamais disparaitre de l'ecran sous pretexte qu'on a oublie de les
 * declarer.
 */
function construirePlan({ tables, notes = [] } = {}) {
  const declarees = Array.isArray(tables) ? tables : listerTables(tables);
  // Une table est occupee tant que la place n'est pas rendue : note ouverte,
  // ou note payee dont les clients sont encore assis.
  const ouvertes = (notes ?? []).filter((n) => {
    const statut = n?.statut ?? 'ouverte';
    if (statut === 'ouverte') return true;
    return statut === 'payee' && !n?.libereeLe;
  });

  const parTable = new Map();
  for (const note of ouvertes) {
    const identite = cle(tableDe(note));
    if (!parTable.has(identite)) parTable.set(identite, []);
    parTable.get(identite).push(enGroupe(note));
  }

  const places = [];
  const utilisees = new Set();
  for (const libelle of declarees) {
    const identite = cle(libelle);
    utilisees.add(identite);
    places.push(place(libelle, true, parTable.get(identite) ?? []));
  }

  for (const note of ouvertes) {
    const nom = tableDe(note);
    const identite = cle(nom);
    if (utilisees.has(identite)) continue;
    utilisees.add(identite);
    places.push(place(nom, false, parTable.get(identite) ?? []));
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
    encaisse: occupees.reduce((s, p) => s + (p.resteAEncaisser ?? p.total ?? 0), 0),
    // Tables payees que personne n'a encore debarrassees.
    aLiberer: liste.filter((p) => p.toutPaye).length,
    // Combien d'additions a encaisser : il y en a plus que de tables occupees
    // des que deux groupes partagent une table.
    additions: liste.reduce((s, p) => s + (p.nombreGroupes ?? (p.occupee ? 1 : 0)), 0),
    partagees: liste.filter((p) => p.partagee).length,
    aEnvoyer: occupees.reduce((s, p) => s + (p.aEnvoyer ?? 0), 0),
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    listerTables, construirePlan, resumerPlan, developper, tableDe,
    TABLES_PAR_DEFAUT, MAXIMUM_TABLES,
  };
}

if (typeof globalThis !== 'undefined') {
  globalThis.PlanSalle = { listerTables, construirePlan, resumerPlan, tableDe, TABLES_PAR_DEFAUT };
}
