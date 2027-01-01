'use strict';

/* Plusieurs clients sur la meme table.
   Un client seul a une table de huit ne doit pas empecher les suivants de
   s'asseoir : chaque groupe a son addition, tous partagent la place. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir: ouvrirBase } = require('../src/donnees/base');
const notes = require('../src/donnees/notes');
const articles = require('../src/donnees/articles');
const plan = require('../src/metier/plan-salle');

function salle() {
  const base = ouvrirBase(':memory:');
  articles.creer(base, { reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, categorie: 'Bieres', stock: 48 });
  articles.creer(base, { reference: 'ATT', designation: 'Attieke', prixUnitaire: 2000, categorie: 'Plats', suiviStock: false });
  return base;
}

test('un deuxieme client s installe sur une table deja occupee', () => {
  const base = salle();
  const premier = notes.ouvrir(base, { libelle: 'Table 4' });
  const second = notes.ouvrirSurTable(base, { table: 'Table 4' });

  // Deux additions distinctes, une seule table.
  assert.notEqual(premier.id, second.id);
  assert.equal(premier.table, 'Table 4');
  assert.equal(second.table, 'Table 4');
  assert.equal(second.libelle, 'Table 4 - Client 2');

  const troisieme = notes.ouvrirSurTable(base, { table: 'Table 4' });
  assert.equal(troisieme.libelle, 'Table 4 - Client 3');
  base.close();
});

test('le serveur peut nommer le groupe plutot que le numeroter', () => {
  const base = salle();
  notes.ouvrir(base, { libelle: 'Table 4' });
  const famille = notes.ouvrirSurTable(base, { table: 'Table 4', libelle: 'Famille Kone' });
  assert.equal(famille.libelle, 'Famille Kone');
  assert.equal(famille.table, 'Table 4');
  base.close();
});

test('deux additions sur une table ne se melangent pas', () => {
  const base = salle();
  const a = notes.ouvrir(base, { libelle: 'Table 4' });
  const b = notes.ouvrirSurTable(base, { table: 'Table 4' });
  notes.ajouterLigne(base, a.id, { reference: 'BIE', quantite: 2 });
  notes.ajouterLigne(base, b.id, { reference: 'ATT', quantite: 1 });

  assert.equal(notes.lire(base, a.id).totalTtc, 2000);
  assert.equal(notes.lire(base, b.id).totalTtc, 2000);
  assert.deepEqual(notes.lire(base, a.id).lignes.map((l) => l.reference), ['BIE']);
  assert.deepEqual(notes.lire(base, b.id).lignes.map((l) => l.reference), ['ATT']);
  base.close();
});

test('le plan montre une seule table, avec ses deux clients', () => {
  const base = salle();
  const a = notes.ouvrir(base, { libelle: 'Table 4' });
  const b = notes.ouvrirSurTable(base, { table: 'Table 4' });
  notes.ajouterLigne(base, a.id, { reference: 'BIE', quantite: 2 });
  notes.ajouterLigne(base, b.id, { reference: 'ATT', quantite: 3 });

  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  // La table ne se dedouble pas a l'ecran.
  assert.equal(places.length, 6);
  const table4 = places.find((p) => p.libelle === 'Table 4');
  assert.equal(table4.occupee, true);
  assert.equal(table4.partagee, true);
  assert.equal(table4.nombreGroupes, 2);
  assert.equal(table4.total, 2000 + 6000, 'le total de la table additionne les deux groupes');
  assert.equal(table4.nombreArticles, 5);
  // Seules les 2 bieres attendent un bon : les plats n'en ont plus.
  assert.equal(table4.aEnvoyer, 2);
  assert.deepEqual(table4.groupes.map((g) => g.libelle), ['Table 4', 'Table 4 - Client 2']);

  const resume = plan.resumerPlan(places);
  assert.equal(resume.occupees, 1, 'une seule table est prise');
  assert.equal(resume.libres, 5);
  assert.equal(resume.additions, 2, 'mais deux additions a encaisser');
  assert.equal(resume.partagees, 1);
  base.close();
});

test('encaisser un client ne libere pas la table de l autre', () => {
  const base = salle();
  const a = notes.ouvrir(base, { libelle: 'Table 4' });
  const b = notes.ouvrirSurTable(base, { table: 'Table 4' });
  notes.ajouterLigne(base, a.id, { reference: 'BIE', quantite: 2 });
  notes.ajouterLigne(base, b.id, { reference: 'ATT', quantite: 1 });

  const caisse = require('../src/donnees/caisse');
  caisse.ouvrir(base, { fondOuverture: 10000, utilisateurId: 1 });
  notes.encaisser(base, a.id, { paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: 1 });

  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  const table4 = places.find((p) => p.libelle === 'Table 4');
  assert.equal(table4.occupee, true, 'le second client est toujours la');
  assert.equal(table4.partagee, false);
  assert.equal(table4.nombreGroupes, 1);
  assert.equal(table4.noteId, b.id, 'un clic ouvre directement l addition restante');

  // La derniere addition payee libere la table.
  notes.encaisser(base, b.id, { paiement: { mode: 'especes', montantRecu: 2000 }, utilisateurId: 1 });
  const apres = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.equal(apres.find((p) => p.libelle === 'Table 4').occupee, false);
  base.close();
});

test('une table seule se comporte exactement comme avant', () => {
  const base = salle();
  const seule = notes.ouvrir(base, { libelle: 'Table 2' });
  notes.ajouterLigne(base, seule.id, { reference: 'BIE', quantite: 1 });

  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  const table2 = places.find((p) => p.libelle === 'Table 2');
  assert.equal(table2.partagee, false);
  assert.equal(table2.nombreGroupes, 1);
  assert.equal(table2.noteId, seule.id);
  assert.equal(table2.total, 1000);
  base.close();
});

test('une note ouverte avant la mise a jour garde sa table', () => {
  const base = salle();
  const ancienne = notes.ouvrir(base, { libelle: 'Table 3' });
  // Base d'avant la separation table / addition.
  base.prepare('UPDATE notes_table SET table_libelle = NULL WHERE id = ?').run(ancienne.id);

  const relue = notes.lire(base, ancienne.id);
  assert.equal(relue.table, 'Table 3');
  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.equal(places.find((p) => p.libelle === 'Table 3').occupee, true);
  // Et on peut asseoir quelqu'un a cote d'elle.
  assert.equal(notes.ouvrirSurTable(base, { table: 'Table 3' }).libelle, 'Table 3 - Client 2');
  base.close();
});

test('separer une addition laisse les deux groupes a leur table', () => {
  const base = salle();
  const note = notes.ouvrir(base, { libelle: 'Table 5' });
  notes.ajouterLigne(base, note.id, { reference: 'BIE', quantite: 4 });
  const ligne = notes.lire(base, note.id).lignes[0];
  const { nouvelle } = notes.scinder(base, note.id, {
    libelle: 'Table 5 bis', parts: [{ ligneId: ligne.id, quantite: 1 }],
  });

  assert.equal(nouvelle.table, 'Table 5');
  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.equal(places.find((p) => p.libelle === 'Table 5').nombreGroupes, 2);
  base.close();
});

test('regrouper deux tablees : la note deplacee prend un nom distinct', () => {
  const base = salle();
  notes.ouvrir(base, { libelle: 'Table 1' });
  const amis = notes.ouvrir(base, { libelle: 'Table 6' });

  const deplacee = notes.renommer(base, amis.id, 'Table 1');
  assert.equal(deplacee.table, 'Table 1');
  assert.equal(deplacee.libelle, 'Table 1 - Client 2', 'deux additions ne portent jamais le meme nom');

  const places = plan.construirePlan({
    tables: 'Table 1-6', notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.equal(places.find((p) => p.libelle === 'Table 1').nombreGroupes, 2);
  assert.equal(places.find((p) => p.libelle === 'Table 6').occupee, false);
  base.close();
});

test('deux additions ne peuvent pas porter le meme nom', () => {
  const base = salle();
  notes.ouvrir(base, { libelle: 'Table 4' });
  assert.throws(() => notes.ouvrir(base, { libelle: 'Table 4' }), /deja une note ouverte/);
  assert.throws(
    () => notes.ouvrirSurTable(base, { table: 'Table 4', libelle: 'table 4' }),
    /deja une note ouverte/
  );
  base.close();
});

test('l ecran de vente sait asseoir un client de plus et choisir l addition', () => {
  const vente = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8');
  assert.match(vente, /notes\.ouvrirSurTable/, 'il faut un chemin pour le nouveau groupe');
  assert.match(vente, /async nouveauGroupe\(table\)/);
  assert.match(vente, /async choisirGroupe\(place\)/);
  // Une table a plusieurs groupes demande de qui il s'agit avant d'ajouter.
  assert.match(vente, /if \(!place\.partagee\) return this\.ouvrirNote\(place\.noteId\);/);
  assert.match(vente, /Nouveau client sur cette table/);

  const style = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8');
  for (const classe of ['.case-table', '.ajout-groupe', '.part-table', '.table-salle.partagee']) {
    assert.ok(style.includes(classe), 'style manquant : ' + classe);
  }

  // Le canal et la passerelle doivent suivre, sinon le bouton ne fait rien.
  const canaux = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'canaux.js'), 'utf8');
  assert.match(canaux, /notes:ouvrirSurTable/);
  const passerelle = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'passerelle.js'), 'utf8');
  assert.match(passerelle, /ouvrirSurTable: appeler\('notes:ouvrirSurTable'\)/);
});
