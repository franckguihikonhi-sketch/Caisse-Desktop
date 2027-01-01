'use strict';

/*
 * Deux gestes de la salle, signales le meme soir par le patron :
 *
 *  1. « Quand le client choisit 2, 3 parts ou plus, le montant ne se met pas
 *     a jour. » La demi-portion baissait bien le prix, mais la double part
 *     restait au prix d'une seule : le maquis servait deux poissons et n'en
 *     facturait qu'un.
 *
 *  2. « Qu'on puisse imprimer l'addition du client quand on le desire, et que
 *     le ticket se mette en attente. » Le papier part sur la table, la caisse
 *     se libere pour le client suivant, et rien n'est encaisse.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const { BaseSqlite } = require('../src/donnees/sqlite');
const { colonneExiste } = require('../src/donnees/migrations');
const notes = require('../src/donnees/notes');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const compo = require('../src/metier/composition-commande');
const plan = require('../src/metier/plan-salle');

const ecranVente = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8');
const principal = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'principal.js'), 'utf8');

function maquis() {
  const chemin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-')), 'salle.db');
  const base = ouvrir(chemin);
  ecrireParametres(base, { 'activite.mode': 'restaurant', 'boutique.nom': 'Resto Kelly' });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  articles.creer(base, {
    reference: 'POIS', designation: 'Poisson braise', categorie: 'Plats',
    prixUnitaire: 3000, stock: 0, suiviStock: false,
  });
  return { base, chemin, patron };
}

/* --- 1. Le prix suit la part servie --------------------------------------- */

test('une part double ou triple double ou triple le prix', () => {
  assert.equal(compo.prixDeLaPart(3000, 1), 3000);
  assert.equal(compo.prixDeLaPart(3000, 2), 6000, 'deux poissons doivent se facturer deux fois');
  assert.equal(compo.prixDeLaPart(3000, 3), 9000);
  assert.equal(compo.prixDeLaPart(3000, 0.5), 1500, 'la demi-portion ne doit pas avoir change');
  // On arrondit au franc superieur : personne ne rend la monnaie a 0,5 F.
  assert.equal(compo.prixDeLaPart(2501, 0.5), 1251);
});

test('la part se lit dans les quantites cochees a la commande', () => {
  const double = [
    { matiereId: 1, quantite: 2, reference: 1, retenue: true },
    { matiereId: 2, quantite: 2, reference: 1, retenue: true },
  ];
  assert.equal(compo.partServie(double), 2);
  assert.equal(compo.prixDeLaPart(3000, compo.partServie(double)), 6000);

  const triple = [{ matiereId: 1, quantite: 3, reference: 1, retenue: true }];
  assert.equal(compo.partServie(triple), 3);

  // Une seule matiere augmentee, c'est un gout, pas une assiette de plus :
  // le prix ne bouge pas. La regle etait deja celle de la demi-portion.
  const arrange = [
    { matiereId: 1, quantite: 2, reference: 1, retenue: true },
    { matiereId: 2, quantite: 1, reference: 1, retenue: true },
  ];
  assert.equal(compo.partServie(arrange), 1);
});

test('la part se nomme sur la ligne, sans jamais ecrire x1', () => {
  assert.equal(compo.libellePart(1), '');
  assert.equal(compo.libellePart(0.5), '1/2');
  assert.equal(compo.libellePart(2), 'x2');
  assert.equal(compo.libellePart(1.5), 'x1,5');
});

test('l ecran de vente envoie la part et en tire le prix', () => {
  assert.match(ecranVente, /part: Number\(regle\?\.partServie\(lignes\) \?\? 1\)/,
    'la boite de composition doit rendre la part servie');
  assert.match(ecranVente, /regleCompo\.prixDeLaPart\(catalogue, part\)/,
    'le prix de la ligne doit se calculer sur la part');
  assert.match(ecranVente, /clePanier\(reference, unite, matiereId = null, demi = false, composition = null, part = 1\)/,
    'une assiette double ne doit pas se confondre avec une assiette simple');
  assert.match(ecranVente, /prixUnitaire: prixDeLaPart \?\? options\.prixUnitaire \?\? null/,
    'le prix de la part doit suivre jusque sur la note de la table');
});

test('une double part posee sur une table est facturee double', () => {
  const { base, patron } = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 3', utilisateurId: patron.id });

  // Ce que l'ecran envoie pour deux parts : la composition porte les
  // quantites doublees, et le prix de la part accompagne la ligne.
  const aJour = notes.ajouterLigne(base, note.id, {
    reference: 'POIS', quantite: 1, utilisateurId: patron.id,
    prixUnitaire: compo.prixDeLaPart(3000, 2),
  });

  assert.equal(aJour.lignes.length, 1);
  assert.equal(aJour.lignes[0].prixUnitaire, 6000, 'la double part doit etre facturee 6 000');
  assert.equal(aJour.totalTtc, 6000, 'le total de l addition doit suivre');
  base.close();
});

/* --- 2. L'addition imprimee, le ticket en attente ------------------------- */

test('remettre l addition laisse la note ouverte et sa trace', () => {
  const { base, patron } = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 5', utilisateurId: patron.id });
  notes.ajouterLigne(base, note.id, { reference: 'POIS', quantite: 2, utilisateurId: patron.id });

  const avant = notes.lire(base, note.id);
  assert.equal(avant.additionImprimee, false, 'rien n est remis tant qu on n a pas imprime');

  const apres = notes.marquerAdditionRemise(base, note.id);
  assert.equal(apres.additionImprimee, true);
  assert.ok(apres.additionLe, 'l heure de remise est enregistree');
  // Rien n'est encaisse : l'argent n'est pas encore la.
  assert.equal(apres.statut, 'ouverte');
  assert.equal(apres.lignes.length, 1);
  assert.equal(apres.totalTtc, 6000);
  base.close();
});

test('le client recommande apres son addition : la note l accepte encore', () => {
  const { base, patron } = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 6', utilisateurId: patron.id });
  notes.ajouterLigne(base, note.id, { reference: 'POIS', quantite: 1, utilisateurId: patron.id });
  notes.marquerAdditionRemise(base, note.id);

  const aJour = notes.ajouterLigne(base, note.id, {
    reference: 'POIS', quantite: 1, utilisateurId: patron.id,
  });
  assert.equal(aJour.totalTtc, 6000, 'la tournee de plus doit s ajouter a l addition');
  assert.equal(aJour.statut, 'ouverte');

  // Et l'addition peut repartir a jour.
  const seconde = notes.marquerAdditionRemise(base, note.id);
  assert.equal(seconde.additionImprimee, true);
  base.close();
});

test('une base d avant la mise a jour recoit la colonne de l addition', () => {
  const { base, chemin } = maquis();
  base.close();

  const abimee = new BaseSqlite(chemin);
  abimee.pragma('user_version = 33');
  abimee.exec('ALTER TABLE notes_table DROP COLUMN addition_le');
  abimee.close();

  const remontee = ouvrir(chemin);
  assert.equal(colonneExiste(remontee, 'notes_table', 'addition_le'), true);
  remontee.close();
});

test('la caisse marque l addition apres impression, jamais avant', () => {
  assert.match(principal, /await impression\.imprimerLignes\(lignes, lireParametres\(bd\)\);[\s\S]{0,400}?notes\.marquerAdditionRemise\(bd, id\)/,
    'une addition perdue dans l imprimante doit pouvoir repartir');
  assert.match(principal, /reimpression: Boolean\(note\.additionImprimee\)/);
});

test('imprimer l addition range le ticket et libere le comptoir', () => {
  // Une commande tapee au comptoir ne vit qu'a l'ecran : il faut lui ouvrir
  // une place avant d'imprimer, sinon elle serait perdue.
  assert.match(ecranVente, /nomAttenteLibre\(\)/, 'la caisse trouve un nom d attente toute seule');
  assert.match(ecranVente, /async imprimerAddition\(\)[\s\S]{0,1600}?notes\.ouvrir\(\{ libelle: this\.nomAttenteLibre\(\) \}\)/);
  assert.match(ecranVente, /async imprimerAddition\(\)[\s\S]{0,2200}?this\.quitterNote\(\);/,
    'apres impression, le comptoir doit etre libre pour le client suivant');
  // Le bouton doit exister aussi quand aucune note n'est ouverte.
  assert.match(ecranVente, /articles \(s\) au comptoir|article\(s\) au comptoir/);
  const comptoir = ecranVente.slice(ecranVente.indexOf("article(s) au comptoir"));
  assert.match(comptoir.slice(0, 1200), /imprimerAddition\(\)/,
    'le comptoir doit porter son bouton d addition');
});

test('le plan de salle montre les tables qui attendent leur monnaie', () => {
  const places = plan.construirePlan({
    tables: ['Table 1', 'Table 2'],
    notes: [
      { id: 1, numero: 'N-1', libelle: 'Table 1', table: 'Table 1', statut: 'ouverte', totalTtc: 6000, nombreArticles: 2, additionImprimee: true },
      { id: 2, numero: 'N-2', libelle: 'Table 2', table: 'Table 2', statut: 'ouverte', totalTtc: 3000, nombreArticles: 1 },
    ],
  });

  const une = places.find((p) => p.libelle === 'Table 1');
  const deux = places.find((p) => p.libelle === 'Table 2');
  assert.equal(une.additionRemise, true, 'Table 1 a recu son addition');
  assert.equal(une.additionsRemises, 1);
  assert.equal(deux.additionRemise, false, 'Table 2 commande encore');
});
