'use strict';

/* Plan de salle : la liste des tables, leur etat, et surtout la liberation
   d'une table par l'encaissement. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const plan = require('../src/metier/plan-salle');
const { ouvrir: ouvrirBase, PARAMETRES_PAR_DEFAUT } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const notes = require('../src/donnees/notes');
const utilisateurs = require('../src/donnees/utilisateurs');

function maquis() {
  const base = ouvrirBase(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, prixAchatPiece: 700,
    stock: 50, seuilAlerte: 2, tauxTva: 18, categorie: 'Bieres',
  });
  return { base, patron };
}

test('un intervalle Table 1-12 donne douze tables, dans l ordre', () => {
  const tables = plan.listerTables('Table 1-12');
  assert.equal(tables.length, 12);
  assert.equal(tables[0], 'Table 1');
  assert.equal(tables[11], 'Table 12');
});

test('on melange intervalles et noms, sans doublon ni casse trompeuse', () => {
  const tables = plan.listerTables('Table 1-3, Terrasse 1-2, Bar, table 2, BAR');
  assert.deepEqual(tables, ['Table 1', 'Table 2', 'Table 3', 'Terrasse 1', 'Terrasse 2', 'Bar']);
});

test('sans reglage, il n y a pas de plan : on ouvre les tables au nom libre', () => {
  assert.deepEqual(plan.listerTables(''), []);
  assert.deepEqual(plan.listerTables(null), []);
});

test('une salle neuve est entierement libre', () => {
  const places = plan.construirePlan({ tables: 'Table 1-4', notes: [] });
  assert.equal(places.length, 4);
  assert.ok(places.every((p) => !p.occupee));
  assert.equal(plan.resumerPlan(places).libres, 4);
  assert.equal(plan.resumerPlan(places).encaisse, 0);
});

test('la table qui porte une note ouverte est occupee, avec son montant', () => {
  const ouverte = { id: 7, numero: 'N-1', libelle: 'Table 2', statut: 'ouverte', totalTtc: 4500, nombreArticles: 3, aEnvoyer: 1 };
  const places = plan.construirePlan({ tables: 'Table 1-3', notes: [ouverte] });

  const table2 = places.find((p) => p.libelle === 'Table 2');
  assert.equal(table2.occupee, true);
  assert.equal(table2.noteId, 7);
  assert.equal(table2.total, 4500);
  assert.equal(table2.aEnvoyer, 1);

  assert.equal(places.find((p) => p.libelle === 'Table 1').occupee, false);
  const resume = plan.resumerPlan(places);
  assert.equal(resume.occupees, 1);
  assert.equal(resume.libres, 2);
  assert.equal(resume.encaisse, 4500);
});

test('une note au nom non declare reste visible, signalee hors plan', () => {
  const emporter = { id: 9, libelle: 'A emporter', statut: 'ouverte', totalTtc: 2000, nombreArticles: 1, aEnvoyer: 0 };
  const places = plan.construirePlan({ tables: 'Table 1-2', notes: [emporter] });
  assert.equal(places.length, 3);
  const hors = places.find((p) => p.libelle === 'A emporter');
  assert.equal(hors.auPlan, false);
  assert.equal(hors.occupee, true);
});

test('une note payee ET liberee ne retient plus sa table', () => {
  const payee = {
    id: 4, libelle: 'Table 1', statut: 'payee', libereeLe: '2026-01-01T20:00:00',
    totalTtc: 9000, nombreArticles: 2, aEnvoyer: 0,
  };
  const places = plan.construirePlan({ tables: 'Table 1-2', notes: [payee] });
  assert.ok(places.every((p) => !p.occupee));
});

test('payee mais encore assis : la table reste prise', () => {
  // Les clients ont regle, ils n'ont pas quitte la table.
  const payee = {
    id: 5, libelle: 'Table 1', statut: 'payee', libereeLe: null,
    totalTtc: 9000, nombreArticles: 2, aEnvoyer: 0,
  };
  const places = plan.construirePlan({ tables: 'Table 1-2', notes: [payee] });
  const table1 = places.find((p) => p.libelle === 'Table 1');
  assert.equal(table1.occupee, true, 'la place est toujours prise');
  assert.equal(table1.toutPaye, true);
  assert.equal(table1.nombrePayes, 1);
  assert.equal(table1.resteAEncaisser, 0, 'il n y a plus rien a encaisser');

  const resume = plan.resumerPlan(places);
  assert.equal(resume.libres, 1, 'une seule table reste libre');
  assert.equal(resume.aLiberer, 1);
  assert.equal(resume.encaisse, 0, 'ce total ne compte que ce qui reste a encaisser');
});

test('encaisser la note libere la table du plan, et le nom redevient ouvrable', () => {
  const { base, patron } = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 2', utilisateurId: patron.id });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite: 2, utilisateurId: patron.id });

  const occupee = plan.construirePlan({
    tables: 'Table 1-4', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.equal(occupee.find((p) => p.libelle === 'Table 2').occupee, true);

  notes.encaisser(base, note.id, { paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: patron.id });

  const apres = plan.construirePlan({
    tables: 'Table 1-4', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.ok(apres.every((p) => !p.occupee), 'la table doit etre libre apres encaissement');

  // Et le nom est de nouveau disponible pour les clients suivants.
  const suivante = notes.ouvrir(base, { libelle: 'Table 2', utilisateurId: patron.id });
  assert.equal(suivante.statut, 'ouverte');
  base.close();
});

test('abandonner une note libere aussi la table, mais exige un motif', () => {
  const { base, patron } = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 5', utilisateurId: patron.id });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite: 1, utilisateurId: patron.id });

  assert.throws(() => notes.annuler(base, note.id, '', patron.id), /motif|Motif/i);
  notes.annuler(base, note.id, 'Partis sans payer', patron.id);

  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.ok(places.every((p) => !p.occupee));
  base.close();
});

test('le plan est un reglage livre par defaut, modifiable dans Reglages', () => {
  assert.equal(PARAMETRES_PAR_DEFAUT['restaurant.tables'], 'Table 1-12');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'index.html'), 'utf8');
  assert.match(html, /name="restaurant\.tables"/, 'le reglage doit avoir son champ');
  assert.match(html, /metier\/plan-salle\.js/, 'l ecran de vente doit charger le plan de salle');
});

test('l ecran de vente dessine le plan et n ouvre une table que par son nom', () => {
  const vente = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8');
  assert.match(vente, /construirePlanDeSalle/);
  assert.match(vente, /ouvrirTable\(/, 'cliquer une table libre doit l ouvrir sans redemander son nom');
  assert.match(vente, /de nouveau libre/, 'l encaissement doit annoncer que la table est liberee');
  assert.match(vente, /plan-salle-entete/, 'le plan doit se dessiner dans l entete, pas dans la colonne du panier');
  assert.match(vente, /masquerPlanDeSalle/, 'le plan doit disparaitre hors du mode restaurant');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'index.html'), 'utf8');
  assert.match(html, /id="plan-salle-entete"/, 'l entete doit reserver la place du plan');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'app.js'), 'utf8');
  assert.match(app, /plan-salle-entete/, 'changer d ecran doit vider le plan de l entete');
  const style = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8');
  assert.match(style, /\.table-salle\.libre/);
  assert.match(style, /\.table-salle\.occupee/);
});

/* --- Prendre la commande, puis designer la table ----------------------------
   Le geste du maquis : on tape la commande au comptoir, ensuite seulement on
   dit a quelle table elle appartient. */
test('la commande tapee au comptoir se pose sur la table choisie', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  const tranche = (debut, fin) => source.slice(source.indexOf(debut), source.indexOf(fin));
  const code = tranche('  modeRestaurant()', '  async chargerNotes()')
    + tranche('  /** Les lignes libres du panier', '  async nouvelleNote()')
    + tranche('  async ouvrirTable(libelle) {', '  /** Demande un nom de table');

  const notes = new Map();
  let suivant = 1;
  const messages = [];
  const contexte = {
    annoncer: (texte) => messages.push(texte),
    appeler: (promesse) => promesse,
    document: { body: { dataset: { activite: 'restaurant' } } },
    $: () => ({ focus() {} }),
    window: { caisse: { notes: {
      async ouvrir({ libelle }) {
        const note = { id: suivant, numero: 'N' + suivant, libelle, lignes: [] };
        suivant += 1;
        notes.set(note.id, note);
        return note;
      },
      async lire({ id }) { return JSON.parse(JSON.stringify(notes.get(id))); },
      async ajouterLigne({ id, reference, quantite, uniteVente }) {
        const note = notes.get(id);
        const deja = note.lignes.find((l) => l.reference === reference);
        if (deja) deja.quantite += quantite;
        else note.lignes.push({ id: note.lignes.length + 1, reference, designation: reference, quantite, uniteVente });
        return JSON.parse(JSON.stringify(note));
      },
    } } },
  };
  vm.createContext(contexte);
  vm.runInContext(
    'globalThis.Vente = { panier: [], noteActive: null, notesOuvertes: [], clientCredit: null,\n' + code
    + '\n planDeSalle() { return globalThis.LESPLACES ?? []; },'
    + '\n chargerNotes: async function () { this.notesOuvertes = [...globalThis.LESNOTES.values()]; },'
    + ' afficherBandeauNotes() {}, afficherPanier() {},'
    + ' chargerPanierDepuisNote() { this.panier = (this.noteActive?.lignes ?? []).map((l) => ({'
    + '   ligneNoteId: l.id, reference: l.reference, designation: l.designation,'
    + '   quantite: l.quantite, uniteVente: l.uniteVente })); } };',
    contexte
  );
  contexte.LESNOTES = notes;
  const Vente = contexte.Vente;

  Vente.panier = [
    { reference: 'POULET', designation: 'Poulet', quantite: 2, uniteVente: 'piece' },
    { reference: 'FLAG', designation: 'Flag', quantite: 3, uniteVente: 'piece' },
  ];
  await Vente.ouvrirTable('Table 5');

  // La commande est posee sur la table, sans question intermediaire.
  assert.deepEqual(
    notes.get(1).lignes.map((l) => l.reference + ' x' + l.quantite),
    ['POULET x2', 'FLAG x3']
  );
  assert.deepEqual(
    Vente.panier.map((l) => l.reference + ' x' + l.quantite),
    ['POULET x2', 'FLAG x3']
  );
  assert.match(messages.join(' '), /posees sur Table 5/);

  // Une tournee de plus sur la meme table : on complete, on ne cree pas un double.
  Vente.noteActive = null;
  Vente.panier = [{ reference: 'FLAG', designation: 'Flag', quantite: 2, uniteVente: 'piece' }];
  await Vente.ouvrirTable('table 5');
  assert.equal(notes.size, 1, 'la table existante doit etre reprise, meme ecrite autrement');
  assert.deepEqual(
    notes.get(1).lignes.map((l) => l.reference + ' x' + l.quantite),
    ['POULET x2', 'FLAG x5']
  );
});

test('le bandeau propose la table des qu une commande est tapee au comptoir', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8')
    .replace(/\s+/g, ' ');

  assert.match(ecran, /texte: articles \+ ' article\(s\) au comptoir'/);
  assert.match(ecran, /texte: this\.modeRestaurant\(\) \? 'Envoyer sur une table' : 'Mettre ce ticket en attente'/);
  assert.match(ecran, /async choisirTable\(\)/);
  assert.match(ecran, /creer\('h3', \{ texte: 'Sur quelle table \?' \}\)/);
  // Le bandeau suit le panier, sinon le bouton n apparait qu au rafraichissement suivant.
  assert.match(ecran, /afficherPanier\(\) \{ \/\/ Le bandeau annonce/);
});
