'use strict';

/* Reparation du schema a l'ouverture.
   Panne vue chez un client : le tableau de bord s'ouvrait sur
   « no such table: lignes_depense ». Une migration avait ete annulee en bloc
   par SQLite alors que le numero de palier, lui, avait avance : la base se
   croyait a jour en etant incomplete, et rien ne la reparait jamais. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ouvrir } = require('../src/donnees/base');
const { BaseSqlite } = require('../src/donnees/sqlite');
const {
  migrer, reparerSchema, reparerObjetsManquants, schemaAttendu, DERNIERE_VERSION,
} = require('../src/donnees/migrations');

/** Un fichier de base jetable, comme celui d'un commercant. */
function fichierTemporaire(nom) {
  const chemin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-')), nom);
  return chemin;
}

test('une table disparue revient a l ouverture suivante', () => {
  const chemin = fichierTemporaire('abimee.db');
  let base = ouvrir(chemin);
  base.exec('DROP TABLE lignes_depense;');
  base.close();

  // Le patron relance simplement le logiciel.
  base = ouvrir(chemin);
  assert.doesNotThrow(() => base.prepare('SELECT * FROM lignes_depense').all(),
    'le tableau de bord doit se rouvrir sans « no such table »');
  base.close();
});

test('toutes les tables du logiciel savent se reconstruire', () => {
  const tables = schemaAttendu().filter((objet) => objet.type === 'table').map((o) => o.nom);
  assert.equal(tables.length >= 25, true, 'le schema de reference parait incomplet');

  for (const table of tables) {
    const chemin = fichierTemporaire('sans-' + table + '.db');
    let base = ouvrir(chemin);
    base.exec('PRAGMA foreign_keys=OFF; DROP TABLE ' + table + ';');
    base.close();

    base = ouvrir(chemin);
    assert.doesNotThrow(() => base.prepare('SELECT * FROM ' + table + ' LIMIT 1').all(),
      'table non reparee : ' + table);
    base.close();
  }
});

test('un index perdu est repose, sans toucher aux donnees', () => {
  const chemin = fichierTemporaire('sans-index.db');
  let base = ouvrir(chemin);
  base.prepare("INSERT INTO parametres (cle, valeur) VALUES ('essai.temoin', 'garde-moi')")
    .run();
  base.exec('DROP INDEX idx_depenses_date;');
  base.close();

  base = ouvrir(chemin);
  const index = base
    .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_depenses_date'")
    .all();
  assert.equal(index.length, 1, 'l index doit etre repose');

  const temoin = base.prepare("SELECT valeur FROM parametres WHERE cle='essai.temoin'").get();
  assert.equal(temoin.valeur, 'garde-moi', 'une reparation ne doit effacer aucune donnee');
  base.close();
});

test('la reparation ne touche a rien quand la base est saine', () => {
  const chemin = fichierTemporaire('saine.db');
  const base = ouvrir(chemin);
  assert.deepEqual(reparerObjetsManquants(base), [],
    'une base complete ne doit subir aucune reconstruction');
  base.close();
});

test('un palier annule a mi-chemin ne laisse plus de base incomplete', () => {
  const base = new BaseSqlite(':memory:');
  migrer(base);

  // On rejoue la panne : la table disparait et le palier reste au maximum,
  // exactement l'etat trouve chez le client.
  base.exec('DROP TABLE lignes_depense;');
  assert.equal(base.pragma('user_version', { simple: true }), DERNIERE_VERSION);

  const recrees = reparerSchema(base);
  assert.equal(recrees.includes('lignes_depense'), true,
    'la reparation doit annoncer ce qu elle a remis');
  assert.doesNotThrow(() => base.prepare('SELECT * FROM lignes_depense').all());
  base.close();
});

test('le schema de reference se lit sur une base neuve, sans liste a tenir', () => {
  const source = fs
    .readFileSync(path.join(__dirname, '..', 'src', 'donnees', 'migrations.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  // Une liste ecrite a la main prendrait du retard sur les migrations : le
  // schema attendu doit etre deduit d'une base construite pour l'occasion.
  assert.match(source, /function schemaAttendu\(\)/);
  assert.match(source, /new BaseSqlite\(':memory:'\)/);

  const objets = schemaAttendu();
  assert.equal(objets.every((objet) => typeof objet.sql === 'string' && objet.sql.length > 0), true);
  assert.equal(objets.some((objet) => objet.nom === 'lignes_depense'), true);
});

test('les ecrans des depenses fonctionnent apres reparation', () => {
  const chemin = fichierTemporaire('depenses.db');
  let base = ouvrir(chemin);
  base.exec('DROP TABLE lignes_depense;');
  base.close();

  base = ouvrir(chemin);
  const depenses = require('../src/donnees/depenses');
  // Le tableau de bord appelle cette ventilation : c'est elle qui tombait.
  assert.doesNotThrow(() => depenses.parPoste(base, {}));
  base.close();
});
