'use strict';

/* Papiers de la salle : addition provisoire et bons de preparation. */

const test = require('node:test');
const assert = require('node:assert/strict');

const salle = require('../src/metier/service-salle');
const { ouvrir: ouvrirBase, ecrireParametres } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const notes = require('../src/donnees/notes');
const utilisateurs = require('../src/donnees/utilisateurs');

const BOUTIQUE = { nom: 'Maquis du Rond-Point', adresse: 'Yopougon', telephone: '0707070707' };

function maquis() {
  const base = ouvrirBase(':memory:');
  // Sans familles de bar reglees, aucune ligne ne part au bar : c'est la
  // regle depuis qu'il n'y a plus de bon de cuisine.
  ecrireParametres(base, { 'restaurant.familles_bar': 'Bieres, Sucreries' });
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  articles.creer(base, { reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, prixAchatPiece: 700, stock: 50, seuilAlerte: 2, tauxTva: 18, categorie: 'Bieres' });
  articles.creer(base, { reference: 'POU', designation: 'Poulet braise', prixUnitaire: 3500, prixAchatPiece: 2000, stock: 0, seuilAlerte: 0, tauxTva: 18, suiviStock: false, categorie: 'Grillades' });
  return { base, patron };
}

test('les boissons partent au bar, le reste en cuisine', () => {
  const familles = salle.listeFamilles('Bieres, Sucreries');
  assert.equal(salle.destinationLigne({ categorie: 'Bieres' }, familles), 'bar');
  assert.equal(salle.destinationLigne({ categorie: 'bieres' }, familles), 'bar');
  assert.equal(salle.destinationLigne({ categorie: 'Grillades' }, familles), 'cuisine');
  assert.equal(salle.destinationLigne({ categorie: null }, familles), 'cuisine');
});

test('seul le bar recoit un bon, et sans aucun prix', () => {
  const note = { numero: 'N-1', libelle: 'Table 4', ouverteLe: new Date().toISOString(), ouverteParNom: 'Awa' };
  const bons = salle.construireBons({
    note,
    lignes: [
      { designation: 'Biere 66', quantite: 3, uniteVente: 'piece', categorie: 'Bieres', prixUnitaire: 1000 },
      { designation: 'Poulet braise', quantite: 2, uniteVente: 'piece', categorie: 'Grillades', prixUnitaire: 3500 },
    ],
    famillesBar: 'Bieres',
  });
  // Plus de bon de cuisine : le trajet jusqu'a la cuisine faisait perdre
  // trop de temps au serveur. Le bar, lui, est a cote de la caisse.
  assert.deepEqual(bons.map((b) => b.poste), ['bar']);
  const texteBar = bons[0].lignes.join('\n');
  assert.match(texteBar, /BON DE BAR/);
  assert.match(texteBar, /Biere 66/);
  assert.doesNotMatch(texteBar, /BON DE CUISINE/);
  assert.doesNotMatch(texteBar, /Poulet braise/, 'le plat ne figure sur aucun bon');
  assert.doesNotMatch(texteBar, /1 000|1000 F/);
});

test('aucun bon quand il n y a rien a envoyer', () => {
  assert.deepEqual(salle.construireBons({ note: { numero: 'N-1', libelle: 'T1' }, lignes: [] }), []);
});

test('l addition dit clairement qu elle n est pas un recu', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 4', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 3, utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'POU', quantite: 1, utilisateurId: patron.id });

  const lignes = salle.construireAddition({ boutique: BOUTIQUE, note: notes.lire(base, table.id) });
  const texte = lignes.join('\n');
  assert.match(texte, /ADDITION/);
  assert.match(texte, /Ne fait pas office de recu/);
  assert.match(texte, /A PAYER/);
  assert.match(texte, /6 500/);
  assert.ok(lignes.every((l) => l.length <= 32));
});

test('une ligne deja envoyee ne repart pas au bar', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 5', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 2, utilisateurId: patron.id });
  assert.equal(notes.lire(base, table.id).aEnvoyer, 2);

  notes.marquerEnvoyees(base, table.id);
  assert.equal(notes.lire(base, table.id).aEnvoyer, 0);
  assert.deepEqual(notes.lignesAEnvoyer(base, table.id), []);

  // Deuxieme tournee : seule la nouvelle quantite part.
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 3, utilisateurId: patron.id });
  const restant = notes.lignesAEnvoyer(base, table.id);
  assert.equal(restant.length, 1);
  assert.equal(restant[0].quantite, 3);
});

test('separer l addition n oblige pas a refaire ce qui est deja servi', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 6', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'BIE', quantite: 4, utilisateurId: patron.id });
  notes.marquerEnvoyees(base, table.id);
  const ligne = notes.lire(base, table.id).lignes[0];

  const { source, nouvelle } = notes.scinder(base, table.id, {
    libelle: 'Table 6 bis', parts: [{ ligneId: ligne.id, quantite: 3 }], utilisateurId: patron.id,
  });
  assert.equal(nouvelle.aEnvoyer, 0);
  assert.equal(source.aEnvoyer, 0);
});
