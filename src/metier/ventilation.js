'use strict';

/*
 * Ventilation des depenses de marche.
 *
 * Un restaurateur n'achete pas ce qu'il revend : il part au marche avec de
 * l'argent et revient avec des sachets. Personne ne saisira « 3 tomates » en
 * article avec un stock. On enregistre donc une depense, et on la repartit
 * entre quelques postes. Ce module ne touche ni a la base ni a l'ecran : il
 * ne fait que decider, a partir d'un texte et d'un montant, ou va l'argent.
 *
 * Les comptes sont ceux du plan SYSCOHADA revise, pour que l'export parte
 * directement chez le comptable sans retraitement.
 */

/** Postes livres avec le logiciel. L'ordre est celui de l'ecran. */
const POSTES = Object.freeze([
  { code: 'vivres', libelle: 'Vivres frais', compte: '6022', matiere: true, ordre: 1,
    aide: 'Legumes, tubercules, fruits, cereales, attieke.' },
  { code: 'viande', libelle: 'Viande et poisson', compte: '6021', matiere: true, ordre: 2,
    aide: 'Boeuf, poulet, poisson, fruits de mer, oeufs.' },
  { code: 'condiments', libelle: 'Condiments et epicerie', compte: '6023', matiere: true, ordre: 3,
    aide: 'Huile, sel, cube, epices, farine, sucre.' },
  { code: 'boissons', libelle: 'Boissons', compte: '6011', matiere: true, ordre: 4,
    aide: 'Boissons achetees au comptant hors facture fournisseur.' },
  { code: 'energie', libelle: 'Gaz, charbon et eau', compte: '6052', matiere: false, ordre: 5,
    aide: 'Bouteille de gaz, charbon, bois, bidons d eau.' },
  { code: 'emballages', libelle: 'Emballages et vaisselle jetable', compte: '6081', matiere: false, ordre: 6,
    aide: 'Sachets, barquettes, serviettes, gobelets.' },
  { code: 'transport', libelle: 'Transport et manutention', compte: '6141', matiere: false, ordre: 7,
    aide: 'Taxi du marche, pousse-pousse, portage.' },
  { code: 'entretien', libelle: 'Entretien et hygiene', compte: '6054', matiere: false, ordre: 8,
    aide: 'Savon, eau de javel, balais, produits de nettoyage.' },
  { code: 'divers', libelle: 'Divers', compte: '6058', matiere: false, ordre: 9,
    aide: 'Tout ce qui n entre dans aucun autre poste.' },
]);

const CODES = Object.freeze(POSTES.map((p) => p.code));
const POSTE_PAR_DEFAUT = 'divers';

/**
 * Vocabulaire du marche ivoirien. Un mot suffit a decider du poste : le
 * cuisinier ecrit « gombo », le logiciel sait que c'est du vivre frais.
 */
const MOTS = Object.freeze({
  vivres: [
    'vivre', 'vivres', 'legume', 'legumes', 'tomate', 'tomates', 'gombo', 'aubergine',
    'piment', 'oignon', 'oignons', 'ail', 'gingembre', 'carotte', 'chou', 'salade',
    'concombre', 'igname', 'manioc', 'attieke', 'placali', 'foutou', 'banane', 'plantain',
    'patate', 'pomme de terre', 'riz', 'mais', 'haricot', 'arachide', 'citron', 'papaye',
    'ananas', 'mangue', 'avocat', 'feuille', 'epinard', 'gnangnan', 'djoumgblé', 'kplala',
  ],
  viande: [
    'viande', 'boeuf', 'mouton', 'agouti', 'poulet', 'poulets', 'pintade', 'dinde',
    'poisson', 'poissons', 'capitaine', 'machoiron', 'thon', 'sardine', 'tilapia',
    'crabe', 'crevette', 'crevettes', 'escargot', 'escargots', 'oeuf', 'oeufs',
    'gigot', 'cote', 'tripes', 'abats', 'kedjenou', 'braise',
  ],
  condiments: [
    'condiment', 'condiments', 'huile', 'sel', 'cube', 'maggi', 'adja', 'epice', 'epices',
    'sucre', 'farine', 'tomate concentree', 'concentre', 'moutarde', 'mayonnaise',
    'vinaigre', 'soumbala', 'nere', 'poivre', 'laurier', 'bouillon', 'lait', 'cafe',
    'the', 'pate', 'spaghetti', 'macaroni', 'semoule',
  ],
  boissons: [
    'boisson', 'boissons', 'biere', 'bieres', 'sucrerie', 'sucreries', 'coca', 'fanta',
    'sprite', 'jus', 'eau minerale', 'vin', 'vins', 'whisky', 'liqueur', 'bissap',
    'gnamakoudji', 'tangawisi', 'glacon', 'glacons', 'glace',
  ],
  energie: [
    'gaz', 'bouteille de gaz', 'recharge gaz', 'charbon', 'bois', 'petrole', 'essence',
    'electricite', 'cie', 'sodeci', 'eau', 'bidon', 'bidons', 'allumette', 'briquet',
  ],
  emballages: [
    'emballage', 'emballages', 'sachet', 'sachets', 'barquette', 'barquettes',
    'serviette', 'serviettes', 'gobelet', 'gobelets', 'papier', 'aluminium',
    'cure dent', 'cure-dent', 'pic', 'carton', 'cartons', 'film',
  ],
  transport: [
    'transport', 'taxi', 'woro', 'woro-woro', 'gbaka', 'carburant', 'course',
    'livraison', 'portage', 'pousse', 'manutention', 'chargement', 'peage',
  ],
  entretien: [
    'entretien', 'hygiene', 'savon', 'omo', 'javel', 'eau de javel', 'detergent',
    'balai', 'serpillere', 'eponge', 'gant', 'gants', 'poubelle', 'insecticide',
    'desinfectant', 'nettoyage',
  ],
});

/** Enleve accents, ponctuation et pluriels simples pour comparer deux mots. */
function normaliser(texte) {
  return String(texte ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Dictionnaire livre, a plat : mot -> poste. */
function dictionnaireLivre() {
  const entrees = [];
  for (const [poste, mots] of Object.entries(MOTS)) {
    for (const mot of mots) entrees.push({ mot: normaliser(mot), poste });
  }
  return entrees;
}

/**
 * Cherche le poste d'un libelle. Le mot le plus long gagne : « eau minerale »
 * doit l'emporter sur « eau », sinon une caisse d'eau minerale partirait en
 * charge d'energie.
 */
function posteDuTexte(texte, dictionnaire = dictionnaireLivre()) {
  const phrase = ' ' + normaliser(texte) + ' ';
  if (phrase.trim() === '') return null;
  let gagnant = null;
  for (const entree of dictionnaire) {
    const mot = normaliser(entree.mot);
    if (!mot) continue;
    if (!phrase.includes(' ' + mot + ' ') && !phrase.includes(' ' + mot + 's ')) continue;
    if (!gagnant || mot.length > normaliser(gagnant.mot).length) gagnant = entree;
  }
  return gagnant ? gagnant.poste : null;
}

/** Les mots d'un libelle, utilisables pour apprendre une correction. */
function motsRetenus(texte) {
  return normaliser(texte)
    .split(' ')
    .filter((mot) => mot.length >= 3 && !/^\d+$/.test(mot));
}

/**
 * Repartit un montant selon une cle, au franc pres. Le reste de l'arrondi va
 * au poste le plus lourd : la somme des lignes egale toujours le montant
 * paye, sinon la caisse du soir ne tombe pas juste.
 */
function repartir(montant, cle) {
  const total = Math.round(Number(montant));
  if (!Number.isInteger(total) || total <= 0) {
    throw new RangeError('Le montant a ventiler doit etre un entier positif.');
  }
  const parts = (cle ?? []).filter((p) => Number(p.part) > 0);
  if (parts.length === 0) return [{ poste: POSTE_PAR_DEFAUT, montant: total }];

  const sommeParts = parts.reduce((s, p) => s + Number(p.part), 0);
  const lignes = parts.map((p) => ({
    poste: p.poste,
    montant: Math.floor((total * Number(p.part)) / sommeParts),
  }));
  const reste = total - lignes.reduce((s, l) => s + l.montant, 0);
  if (reste !== 0) {
    const plusLourde = lignes.reduce((a, b) => (b.montant > a.montant ? b : a), lignes[0]);
    plusLourde.montant += reste;
  }
  return lignes.filter((l) => l.montant > 0);
}

/** Cle de repartition deduite des depenses passees. */
function cleDepuisHistorique(lignesPassees) {
  const parPoste = new Map();
  for (const ligne of lignesPassees ?? []) {
    const montant = Number(ligne.montant) || 0;
    if (montant <= 0) continue;
    parPoste.set(ligne.poste, (parPoste.get(ligne.poste) ?? 0) + montant);
  }
  return [...parPoste.entries()]
    .map(([poste, part]) => ({ poste, part }))
    .sort((a, b) => b.part - a.part);
}

/**
 * Proposition de ventilation, des trois facons, de la plus sure a la plus
 * approximative :
 *   1. le libelle dit de quoi il s'agit  -> tout sur ce poste ;
 *   2. l'etablissement a un historique   -> on applique ses habitudes ;
 *   3. rien du tout                      -> tout en vivres frais, a corriger.
 */
function proposer({ montant, libelle = '', dictionnaire, historique = [] } = {}) {
  const poste = posteDuTexte(libelle, dictionnaire);
  if (poste) {
    return { origine: 'libelle', lignes: repartir(montant, [{ poste, part: 1 }]) };
  }
  const cle = cleDepuisHistorique(historique);
  if (cle.length > 0) {
    return { origine: 'habitudes', lignes: repartir(montant, cle) };
  }
  return { origine: 'defaut', lignes: repartir(montant, [{ poste: 'vivres', part: 1 }]) };
}

/** Un poste existe-t-il dans la liste livree ? */
function posteValide(code) {
  return CODES.includes(String(code));
}

function poste(code) {
  return POSTES.find((p) => p.code === String(code)) ?? null;
}

module.exports = {
  POSTES,
  CODES,
  POSTE_PAR_DEFAUT,
  MOTS,
  normaliser,
  dictionnaireLivre,
  posteDuTexte,
  motsRetenus,
  repartir,
  cleDepuisHistorique,
  proposer,
  posteValide,
  poste,
};
