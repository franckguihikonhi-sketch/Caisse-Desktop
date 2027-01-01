'use strict';

/* Notes de table. Une note est une ardoise : tant qu'elle n'est pas encaissee,
   ni la caisse ni le stock ne bougent. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir: ouvrirBase } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const notes = require('../src/donnees/notes');
const utilisateurs = require('../src/donnees/utilisateurs');

function salle() {
  const base = ouvrirBase(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, prixAchatPiece: 700,
    stock: 20, seuilAlerte: 2, tauxTva: 18, categorie: 'Bieres',
  });
  articles.creer(base, {
    reference: 'POIS', designation: 'Poisson braise', prixUnitaire: 2500, prixAchatPiece: 1500,
    stock: 0, seuilAlerte: 0, tauxTva: 18, suiviStock: false, categorie: 'Grillades',
  });
  return { base, patron };
}

test('ouvrir une table ne vend rien et ne touche pas le stock', () => {
  const { base, patron } = salle();
  const note = notes.ouvrir(base, { libelle: 'Table 4', utilisateurId: patron.id });
  assert.match(note.numero, /^N-\d{8}-0001$/);
  assert.equal(note.statut, 'ouverte');
  assert.equal(note.totalTtc, 0);
  assert.equal(articles.lireParReference(base, 'BIE').stock, 20);
  assert.equal(ventes.journal(base, note.ouverteLe.slice(0, 10)).length, 0);
});

test('une table deja occupee ne peut pas etre ouverte deux fois', () => {
  const { base, patron } = salle();
  notes.ouvrir(base, { libelle: 'Table 4', utilisateurId: patron.id });
  assert.throws(() => notes.ouvrir(base, { libelle: 'table 4', utilisateurId: patron.id }), /deja une note ouverte/);
});

test('une note sans nom est refusee', () => {
  const { base } = salle();
  assert.throws(() => notes.ouvrir(base, { libelle: '   ' }), /Donnez un nom/);
});

test('les tournees s ajoutent et se regroupent sur une seule ligne', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 2, utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 3, utilisateurId: patron.id });
  const apres = notes.ajouterLigne(base, table.id, { reference: 'POIS', quantite: 1, utilisateurId: patron.id });

  assert.equal(apres.lignes.length, 2);
  assert.equal(apres.lignes[0].quantite, 5);
  assert.equal(apres.totalTtc, 5 * 1000 + 2500);
  assert.equal(apres.nombreArticles, 6);
  assert.equal(articles.lireParReference(base, 'BIE').stock, 20);
});

test('sans prix tape, le prix vient de la carte', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 2', utilisateurId: patron.id });
  const apres = notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 1, utilisateurId: patron.id });
  assert.equal(apres.lignes[0].prixUnitaire, 1000);
  assert.equal(apres.lignes[0].prixModifie, false);
});

test('un prix tape a la main s applique, et se voit sur la ligne', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 9', utilisateurId: patron.id });
  const apres = notes.ajouterLigne(base, table.id, {
    reference: 'BIE', quantite: 2, prixUnitaire: 800, utilisateurId: patron.id,
  });
  assert.equal(apres.lignes[0].prixUnitaire, 800);
  assert.equal(apres.lignes[0].prixCatalogue, 1000);
  assert.equal(apres.lignes[0].prixModifie, true);
  assert.equal(apres.totalTtc, 1600);
});

test('corriger une quantite, et la mettre a zero retire la ligne', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 3', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 4, utilisateurId: patron.id });
  const ligne = notes.lire(base, table.id).lignes[0];
  assert.equal(notes.changerQuantite(base, table.id, ligne.id, 2).totalTtc, 2000);
  assert.equal(notes.retirerLigne(base, table.id, ligne.id).lignes.length, 0);
});

test('changer de table garde la commande', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 5', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 2, utilisateurId: patron.id });
  const deplacee = notes.renommer(base, table.id, 'Terrasse 2');
  assert.equal(deplacee.libelle, 'Terrasse 2');
  assert.equal(deplacee.totalTtc, 2000);
});

test('separer l addition partage les quantites entre deux notes', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 6', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 4, utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'POIS', quantite: 2, utilisateurId: patron.id });
  const ligneBiere = notes.lire(base, table.id).lignes[0];

  const { source, nouvelle } = notes.scinder(base, table.id, {
    libelle: 'Table 6 bis',
    parts: [{ ligneId: ligneBiere.id, quantite: 3 }],
    utilisateurId: patron.id,
  });
  assert.equal(nouvelle.totalTtc, 3000);
  assert.equal(source.totalTtc, 1000 + 2 * 2500);
  assert.equal(source.lignes.length, 2);
});

test('separer plus que commande est refuse', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 7', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 2, utilisateurId: patron.id });
  const ligne = notes.lire(base, table.id).lignes[0];
  assert.throws(() => notes.scinder(base, table.id, {
    libelle: 'Table 7 bis', parts: [{ ligneId: ligne.id, quantite: 5 }], utilisateurId: patron.id,
  }), /superieure a la quantite/);
});

test('encaisser la note cree la vente, sort le stock et ferme la table', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 8', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 3, utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'POIS', quantite: 1, utilisateurId: patron.id });

  const { note, vente } = notes.encaisser(base, table.id, {
    paiement: { mode: 'especes', montantRecu: 6000 },
    utilisateurId: patron.id,
  });

  assert.equal(note.statut, 'payee');
  assert.equal(note.venteNumero, vente.numero);
  assert.equal(vente.panier.totalTtc, 3 * 1000 + 2500);
  assert.equal(articles.lireParReference(base, 'BIE').stock, 17);
  assert.equal(articles.lireParReference(base, 'POIS').stock, 0);
});

test('une note encaissee ne se modifie plus', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 9', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 1, utilisateurId: patron.id });
  notes.encaisser(base, table.id, { paiement: { mode: 'especes', montantRecu: 1000 }, utilisateurId: patron.id });
  assert.throws(() => notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 1 }), /deja payee/);
});

test('une note vide ne peut pas etre encaissee', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 10', utilisateurId: patron.id });
  assert.throws(() => notes.encaisser(base, table.id, {
    paiement: { mode: 'especes', montantRecu: 0 }, utilisateurId: patron.id,
  }), /est vide/);
});

test('un stock insuffisant bloque l encaissement, pas la prise de commande', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 11', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 50, utilisateurId: patron.id });
  assert.equal(notes.lire(base, table.id).lignes[0].quantite, 50);
  assert.throws(() => notes.encaisser(base, table.id, {
    paiement: { mode: 'especes', montantRecu: 50000 }, utilisateurId: patron.id,
  }), /Stock insuffisant/);
  assert.equal(notes.lire(base, table.id).statut, 'ouverte');
  assert.equal(articles.lireParReference(base, 'BIE').stock, 20);
});

test('abandonner une note exige un motif et la garde a l historique', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 12', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 1, utilisateurId: patron.id });
  assert.throws(() => notes.annuler(base, table.id, '', patron.id), /motif/i);
  const annulee = notes.annuler(base, table.id, 'Client parti sans consommer', patron.id);
  assert.equal(annulee.statut, 'annulee');
  assert.equal(annulee.motifAnnulation, 'Client parti sans consommer');
  assert.equal(notes.lister(base, { statut: 'ouverte' }).length, 0);
  assert.equal(notes.lister(base, { statut: 'annulee' }).length, 1);
});

test('la salle sait ce qu elle a en cours', () => {
  const { base, patron } = salle();
  const une = notes.ouvrir(base, { libelle: 'Table A', utilisateurId: patron.id });
  const deux = notes.ouvrir(base, { libelle: 'Table B', utilisateurId: patron.id });
  notes.ajouterLigne(base, une.id, { reference: 'BIE', quantite: 2, utilisateurId: patron.id });
  notes.ajouterLigne(base, deux.id, { reference: 'POIS', quantite: 1, utilisateurId: patron.id });
  const etat = notes.enCours(base);
  assert.equal(etat.nombre, 2);
  assert.equal(etat.total, 2000 + 2500);
});

test('une table liberee peut etre rouverte', () => {
  const { base, patron } = salle();
  const table = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 1, utilisateurId: patron.id });
  notes.encaisser(base, table.id, { paiement: { mode: 'especes', montantRecu: 1000 }, utilisateurId: patron.id });
  const suivante = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: patron.id });
  assert.equal(suivante.statut, 'ouverte');
  assert.match(suivante.numero, /-0002$/);
});

test('les ventes se repartissent par caissier ou serveur', () => {
  const { base, patron } = salle();
  const serveuse = utilisateurs.creer(base, {
    nom: 'Awa Kone', identifiant: 'awa', motDePasse: 'Service2026', role: 'caissier',
  });
  const table = notes.ouvrir(base, { libelle: 'Table 20', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 2, utilisateurId: serveuse.id });
  notes.encaisser(base, table.id, { paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: serveuse.id });

  const autre = notes.ouvrir(base, { libelle: 'Table 21', utilisateurId: patron.id });
  notes.ajouterLigne(base, autre.id, { reference: 'POIS', quantite: 1, utilisateurId: patron.id });
  notes.encaisser(base, autre.id, { paiement: { mode: 'especes', montantRecu: 2500 }, utilisateurId: patron.id });

  const jour = new Date().toISOString().slice(0, 10);
  const repartition = ventes.parServeur(base, jour);
  assert.equal(repartition.length, 2);
  assert.equal(repartition[0].total, 2500);
  assert.equal(repartition.find((r) => r.nom === 'Awa Kone').total, 2000);
  assert.equal(repartition.find((r) => r.nom === 'Awa Kone').nombre, 1);
});

/* --- Mise en attente d un ticket en boutique --------------------------------
   Le client est parti chercher de l argent : on range son ticket, on sert le
   suivant, on le rappelle intact. C est la meme ardoise qu une table de
   maquis, avec le vocabulaire de la boutique. */
test('en boutique, un ticket se met en attente puis se rappelle entier', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  const tranche = (debut, fin) => source.slice(source.indexOf(debut), source.indexOf(fin));
  const code = tranche('  modeRestaurant()', '  async chargerNotes()')
    + tranche('  /** Les lignes libres du panier', '  async ouvrirNote(id)')
    + tranche('  async ouvrirNote(id)', '  quitterNote(');

  const messages = [];
  const notes = new Map();
  let suivant = 1;
  const contexte = {
    annoncer: (texte, ton) => messages.push((ton || 'info') + ': ' + texte),
    appeler: (promesse) => promesse,
    confirmer: async () => contexte.reponseConfirmation,
    document: { body: { dataset: { activite: 'boutique' } } },
    $: () => ({ focus() {} }),
    window: { caisse: { notes: {
      async ouvrir({ libelle }) {
        const note = { id: suivant, numero: 'N-' + suivant, libelle, lignes: [] };
        suivant += 1;
        notes.set(note.id, note);
        return note;
      },
      async ajouterLigne({ id, reference, quantite, uniteVente }) {
        const note = notes.get(id);
        const deja = note.lignes.find((l) => l.reference === reference && l.uniteVente === uniteVente);
        if (deja) deja.quantite += quantite;
        else note.lignes.push({ id: note.lignes.length + 1, reference, designation: reference, quantite, uniteVente });
        return JSON.parse(JSON.stringify(note));
      },
      async lire({ id }) { return JSON.parse(JSON.stringify(notes.get(id))); },
    } } },
  };
  vm.createContext(contexte);
  vm.runInContext(
    'globalThis.Vente = { panier: [], noteActive: null, notesOuvertes: [], clientCredit: null,\n' + code
    + '\n chargerNotes: async function () {}, afficherPanier() {}, afficherBandeauNotes() {},'
    + ' masquerPlanDeSalle() {},'
    + ' chargerPanierDepuisNote() { this.panier = (this.noteActive?.lignes ?? []).map((l) => ({'
    + '   cle: "note-" + l.id, ligneNoteId: l.id, reference: l.reference, designation: l.designation,'
    + '   quantite: l.quantite, uniteVente: l.uniteVente })); },'
    + ' quitterNote() { this.noteActive = null; this.panier = []; },'
    + ' demanderLibelle: async function () { return globalThis.Vente.libelleSaisi; } };',
    contexte
  );
  const Vente = contexte.Vente;

  // Le vocabulaire est celui de la boutique, pas celui de la salle.
  assert.equal(Vente.motNote('nouvelle'), 'Mettre en attente');
  assert.equal(Vente.motNote('champ'), 'Nom du ticket');

  Vente.panier = [
    { cle: 'a', reference: 'FLAG', designation: 'Flag', quantite: 3, uniteVente: 'piece' },
    { cle: 'b', reference: 'PAIN', designation: 'Pain', quantite: 2, uniteVente: 'piece' },
  ];
  Vente.libelleSaisi = 'Mme Konan';
  await Vente.nouvelleNote();

  // Le comptoir se libere, le ticket part en base avec toutes ses lignes.
  assert.equal(Vente.panier.length, 0);
  assert.equal(Vente.noteActive, null);
  assert.deepEqual(notes.get(1).lignes.map((l) => l.reference + ' x' + l.quantite), ['FLAG x3', 'PAIN x2']);

  // Rappel : rien n'a disparu.
  contexte.reponseConfirmation = false;
  await Vente.ouvrirNote(1);
  assert.deepEqual(Vente.panier.map((l) => l.reference + ' x' + l.quantite), ['FLAG x3', 'PAIN x2']);

  // Rappel avec une saisie en cours : elle est reportee, pas perdue.
  Vente.quitterNote();
  Vente.panier = [{ cle: 'c', reference: 'COCA', designation: 'Coca', quantite: 1, uniteVente: 'piece' }];
  contexte.reponseConfirmation = true;
  await Vente.ouvrirNote(1);
  assert.deepEqual(
    Vente.panier.map((l) => l.reference + ' x' + l.quantite),
    ['FLAG x3', 'PAIN x2', 'COCA x1']
  );

  // Mettre en attente un panier vide n'a pas de sens.
  Vente.quitterNote();
  await Vente.nouvelleNote();
  assert.match(messages.join(' '), /Saisissez d abord les articles/);
  assert.equal(notes.size, 1);
});

test('le plan de salle et la cuisine restent au restaurant', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8')
    .replace(/\s+/g, ' ');

  // Une boutique n'a ni tables ni cuisine, mais garde le bandeau des tickets.
  assert.match(ecran, /planDeSalle\(\) \{ if \(!this\.modeRestaurant\(\)\) return \[\];/);
  assert.match(ecran, /if \(this\.modeRestaurant\(\)\) \{ actions\.push\(creer\('button', \{ classe: 'mini-action' \+ \(this\.noteActive\.aEnvoyer > 0/);
  assert.ok(!ecran.includes('if (!this.modeRestaurant()) { bandeau.hidden = true;'));
});
