'use strict';

/* Une table se libere en encaissant, et seulement ainsi.
   Regle voulue par l'exploitant : pas d'etat intermediaire « paye mais encore
   assis », qui laissait des tables bloquees que personne ne liberait. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir: ouvrirBase } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const notes = require('../src/donnees/notes');
const caisse = require('../src/donnees/caisse');
const plan = require('../src/metier/plan-salle');
const { MIGRATIONS } = require('../src/donnees/migrations');

function maquis() {
  const base = ouvrirBase(':memory:');
  articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, categorie: 'Bieres', stock: 48,
  });
  caisse.ouvrir(base, { fondOuverture: 20000, utilisateurId: 1 });
  return base;
}

function places(base) {
  return plan.construirePlan({ tables: 'Table 1-4', notes: notes.lister(base, { statut: 'ouverte' }) });
}

test('encaisser rend la table libre tout de suite', () => {
  const base = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: 1 });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite: 2, utilisateurId: 1 });
  assert.equal(places(base).find((p) => p.libelle === 'Table 1').occupee, true);

  notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: 1,
  });
  assert.equal(places(base).find((p) => p.libelle === 'Table 1').occupee, false);
  // Et le nom se reouvre aussitot pour les clients suivants.
  assert.equal(notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: 1 }).libelle, 'Table 1');
  base.close();
});

test('aucun etat intermediaire ne peut retenir une table payee', () => {
  const base = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 2', utilisateurId: 1 });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite: 1, utilisateurId: 1 });
  const regle = notes.encaisser(base, note.id, {
    // Meme si un ancien appel transmet encore cette option, elle ne fait rien.
    paiement: { mode: 'especes', montantRecu: 1000 }, resteAssis: true, utilisateurId: 1,
  });
  assert.equal(regle.note.statut, 'payee');
  assert.ok(regle.note.libereeLe, 'la place est rendue dans le meme geste');
  assert.equal(places(base).find((p) => p.libelle === 'Table 2').occupee, false);
  base.close();
});

test('les tables restees bloquees par l essai precedent sont debloquees', () => {
  const base = maquis();
  const note = notes.ouvrir(base, { libelle: 'Table 3', utilisateurId: 1 });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite: 2, utilisateurId: 1 });
  notes.encaisser(base, note.id, {
    paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: 1,
  });
  // Etat laisse par la version intermediaire : payee, mais jamais liberee.
  base.prepare('UPDATE notes_table SET liberee_le = NULL WHERE id = ?').run(note.id);

  MIGRATIONS.find((m) => m.version === 25).appliquer(base);
  assert.ok(notes.lire(base, note.id).libereeLe, 'la mise a jour debloque la table');
  assert.equal(places(base).find((p) => p.libelle === 'Table 3').occupee, false);
  base.close();
});

test('le plan ne regarde que les additions encore ouvertes', () => {
  const payee = { id: 9, libelle: 'Table 1', statut: 'payee', totalTtc: 9000, nombreArticles: 2, aEnvoyer: 0 };
  const ouverte = { id: 10, libelle: 'Table 2', statut: 'ouverte', totalTtc: 3000, nombreArticles: 1, aEnvoyer: 1 };
  const liste = plan.construirePlan({ tables: 'Table 1-2', notes: [payee, ouverte] });
  assert.equal(liste.find((p) => p.libelle === 'Table 1').occupee, false);
  assert.equal(liste.find((p) => p.libelle === 'Table 2').occupee, true);

  const resume = plan.resumerPlan(liste);
  assert.equal(resume.libres, 1);
  assert.equal(resume.encaisse, 3000);
});

test('plus rien dans l ecran ne parle de table payee et encore assise', () => {
  const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  for (const fichier of [
    ['src', 'rendu', 'vente.js'],
    ['src', 'metier', 'plan-salle.js'],
    ['src', 'donnees', 'notes.js'],
    ['src', 'principal', 'canaux.js'],
  ]) {
    const source = lire(...fichier);
    for (const trace of ['toutPaye', 'resteAssis', 'Paye - a table', 'libererTable']) {
      assert.ok(!source.includes(trace), fichier.join('/') + ' contient encore ' + trace);
    }
  }
  // Et la table partagee, elle, reste en place.
  assert.match(lire('src', 'rendu', 'vente.js'), /async nouveauGroupe\(table\)/);
});
