'use strict';

/* Paye, mais encore assis.
   Les clients reglent l'addition et restent a discuter : la table ne doit pas
   repasser au vert sous eux. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir: ouvrirBase } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const notes = require('../src/donnees/notes');
const caisse = require('../src/donnees/caisse');
const plan = require('../src/metier/plan-salle');

function maquis() {
  const base = ouvrirBase(':memory:');
  articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, categorie: 'Bieres', stock: 48,
  });
  caisse.ouvrir(base, { fondOuverture: 20000, utilisateurId: 1 });
  return base;
}

function servir(base, libelle, quantite = 2) {
  const note = notes.ouvrir(base, { libelle, utilisateurId: 1 });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite, utilisateurId: 1 });
  return note;
}

function places(base) {
  return plan.construirePlan({ tables: 'Table 1-4', notes: notes.occupants(base) });
}

test('payer en restant assis ne libere pas la table', () => {
  const base = maquis();
  const note = servir(base, 'Table 1');

  const regle = notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });
  // La vente est bien faite : c'est seulement la place qui n'est pas rendue.
  assert.equal(regle.note.statut, 'payee');
  assert.equal(regle.vente.montantNet, 2000);
  assert.equal(regle.note.encoreAssis, true);
  assert.equal(regle.note.libereeLe, null);

  const table1 = places(base).find((p) => p.libelle === 'Table 1');
  assert.equal(table1.occupee, true, 'la place est toujours prise');
  assert.equal(table1.toutPaye, true);
  assert.equal(table1.resteAEncaisser, 0);
  base.close();
});

test('sans rien dire, encaisser libere la table comme avant', () => {
  const base = maquis();
  const note = servir(base, 'Table 1');
  notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: 1,
  });

  assert.equal(notes.lire(base, note.id).encoreAssis, false);
  assert.equal(places(base).find((p) => p.libelle === 'Table 1').occupee, false);
  base.close();
});

test('liberer la table rend la place, sans toucher a la vente', () => {
  const base = maquis();
  const note = servir(base, 'Table 2');
  const regle = notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });

  const libre = notes.libererTable(base, note.id, { utilisateurId: 1 });
  assert.ok(libre.libereeLe, 'l heure de depart est gardee');
  assert.equal(libre.statut, 'payee', 'la vente reste payee');
  assert.equal(libre.venteId, regle.vente.id);
  assert.equal(places(base).find((p) => p.libelle === 'Table 2').occupee, false);
  base.close();
});

test('on ne libere pas une table dont l argent n est pas passe', () => {
  const base = maquis();
  const note = servir(base, 'Table 3');
  assert.throws(
    () => notes.libererTable(base, note.id, { utilisateurId: 1 }),
    /n est pas encore payee/
  );
  // Et on ne libere pas deux fois.
  notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });
  notes.libererTable(base, note.id, { utilisateurId: 1 });
  assert.throws(() => notes.libererTable(base, note.id, { utilisateurId: 1 }), /deja liberee/);
  base.close();
});

test('une table payee peut reprendre une tournee sans attendre', () => {
  const base = maquis();
  const note = servir(base, 'Table 1');
  notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });

  // Les memes clients recommandent : une nouvelle addition s'ouvre a cote.
  const seconde = notes.ouvrirSurTable(base, { table: 'Table 1', utilisateurId: 1 });
  notes.ajouterLigne(base, seconde.id, { reference: 'BIE', quantite: 1, utilisateurId: 1 });

  const table1 = places(base).find((p) => p.libelle === 'Table 1');
  assert.equal(table1.nombreGroupes, 2);
  assert.equal(table1.nombrePayes, 1);
  assert.equal(table1.toutPaye, false, 'il reste une addition a encaisser');
  assert.equal(table1.resteAEncaisser, 1000, 'le total affiche ne recompte pas ce qui est paye');
  assert.equal(table1.noteId, seconde.id, 'un clic tombe sur l addition a servir');
  base.close();
});

test('la table payee ne compte pas comme libre dans le resume de salle', () => {
  const base = maquis();
  const paye = servir(base, 'Table 1');
  notes.encaisser(base, paye.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });
  servir(base, 'Table 2', 3);

  const resume = plan.resumerPlan(places(base));
  assert.equal(resume.total, 4);
  assert.equal(resume.occupees, 2);
  assert.equal(resume.libres, 2);
  assert.equal(resume.aLiberer, 1);
  assert.equal(resume.encaisse, 3000, 'seul ce qui reste a encaisser est annonce');
  base.close();
});

test('la note payee quitte les onglets mais garde sa place au plan', () => {
  const base = maquis();
  const note = servir(base, 'Table 1');
  notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });

  // Les onglets ne montrent que ce qui reste a encaisser.
  assert.deepEqual(notes.lister(base, { statut: 'ouverte' }), []);
  // Le plan, lui, voit toujours la table prise.
  assert.deepEqual(notes.occupants(base).map((n) => n.libelle), ['Table 1']);
  assert.equal(notes.enCours(base).total, 0, 'rien de plus a encaisser');
  base.close();
});

test('fermer la caisse libere les tables payees qu on a oublie de debarrasser', () => {
  const base = maquis();
  const paye = servir(base, 'Table 1');
  notes.encaisser(base, paye.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, resteAssis: true, utilisateurId: 1,
  });
  const ardoise = servir(base, 'Table 2');

  caisse.fermer(base, { fondFermeture: 22000, utilisateurId: 1 });

  // Fin de service : plus personne n'est assis.
  assert.equal(notes.lire(base, paye.id).encoreAssis, false);
  // Mais une note non payee n'est pas effacee en fermant la caisse.
  assert.equal(notes.lire(base, ardoise.id).statut, 'ouverte');
  assert.deepEqual(notes.occupants(base).map((n) => n.libelle), ['Table 2']);
  base.close();
});

test('abandonner une note rend la place tout de suite', () => {
  const base = maquis();
  const note = servir(base, 'Table 1');
  notes.annuler(base, note.id, 'Clients partis sans payer', 1);
  assert.ok(notes.lire(base, note.id).libereeLe);
  assert.equal(places(base).find((p) => p.libelle === 'Table 1').occupee, false);
  base.close();
});

test('l ecran de vente propose de garder la table et de la liberer', () => {
  const vente = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8');
  // Le serveur l'annonce avant d'encaisser.
  assert.match(vente, /Reste a table apres paiement/);
  assert.match(vente, /Libere la table en payant/);
  assert.match(vente, /resteAssis/);
  // Et il rend la place ensuite.
  assert.match(vente, /async libererPlace\(place\)/);
  assert.match(vente, /notes\.liberer\(\{ id: groupe\.noteId \}\)/);
  assert.match(vente, /if \(place\.toutPaye\) return this\.libererPlace\(place\);/);
  // Le plan doit regarder les occupants, pas seulement les notes ouvertes.
  assert.match(vente, /notes\.occupants\(\)/);

  const style = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8');
  assert.ok(style.includes('.table-salle.occupee.payee'), 'la table payee doit se distinguer');
  assert.ok(style.includes('.mini-action.bascule.actif'));

  const canaux = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'canaux.js'), 'utf8');
  assert.match(canaux, /notes:liberer/);
  assert.match(canaux, /notes:occupants/);
  const passerelle = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'passerelle.js'), 'utf8');
  assert.match(passerelle, /liberer: appeler\('notes:liberer'\)/);
});
