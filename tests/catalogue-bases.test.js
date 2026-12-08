'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const catalogue = require('../src/principal/catalogue-bases');

function dossierTemporaire() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-bases-'));
}

test('un nom de base devient un nom de fichier acceptable sous Windows', () => {
  assert.equal(catalogue.nettoyerNom('  Boutique  Treichville '), 'Boutique Treichville');
  assert.equal(catalogue.nettoyerNom('Depot: 2026/2027'), 'Depot 2026 2027');
  assert.throws(() => catalogue.nettoyerNom('   '), /Donnez un nom/);
  assert.throws(() => catalogue.nettoyerNom('x'.repeat(61)), /trop long/);
});

test('deux bases ne se marchent jamais dessus', () => {
  const dossier = dossierTemporaire();
  const premier = catalogue.nomFichierDisponible(dossier, 'Boutique Centre');
  assert.equal(path.basename(premier), 'boutique-centre.db');
  fs.writeFileSync(premier, '');
  const second = catalogue.nomFichierDisponible(dossier, 'Boutique Centre');
  assert.equal(path.basename(second), 'boutique-centre-2.db');
  assert.notEqual(premier, second);
});

test('la derniere base ouverte remonte en tete de la liste', () => {
  const dossier = dossierTemporaire();
  const fichier = path.join(dossier, 'bases.json');
  catalogue.inscrire(fichier, { chemin: path.join(dossier, 'magasin.db'), nom: 'Magasin' });
  catalogue.inscrire(fichier, { chemin: path.join(dossier, 'depot.db'), nom: 'Depot' });
  catalogue.inscrire(fichier, { chemin: path.join(dossier, 'magasin.db'), nom: 'Magasin' });

  const bases = catalogue.lire(fichier);
  assert.equal(bases.length, 2, 'une base reouverte ne doit pas etre comptee deux fois');
  assert.equal(bases[0].nom, 'Magasin');
});

test('la liste signale la base active et les fichiers disparus', () => {
  const dossier = dossierTemporaire();
  const fichier = path.join(dossier, 'bases.json');
  const presente = path.join(dossier, 'presente.db');
  const disparue = path.join(dossier, 'disparue.db');
  fs.writeFileSync(presente, '');
  catalogue.inscrire(fichier, { chemin: presente, nom: 'Presente' });
  catalogue.inscrire(fichier, { chemin: disparue, nom: 'Disparue' });

  const liste = catalogue.lister(fichier, { cheminActif: presente });
  const vue = Object.fromEntries(liste.map((base) => [base.nom, base]));
  assert.equal(vue.Presente.existe, true);
  assert.equal(vue.Presente.active, true);
  assert.equal(vue.Disparue.existe, false, 'une base absente est signalee, pas cachee');
  assert.equal(vue.Disparue.active, false);
});

test('oublier une base ne supprime pas son fichier de donnees', () => {
  const dossier = dossierTemporaire();
  const fichier = path.join(dossier, 'bases.json');
  const base = path.join(dossier, 'archives-2025.db');
  fs.writeFileSync(base, 'donnees precieuses');
  catalogue.inscrire(fichier, { chemin: base, nom: 'Archives 2025' });

  catalogue.oublier(fichier, base);
  assert.equal(catalogue.lire(fichier).length, 0);
  assert.equal(fs.existsSync(base), true, 'le fichier de donnees doit survivre');
  assert.equal(fs.readFileSync(base, 'utf8'), 'donnees precieuses');
});

test('un catalogue illisible ne bloque jamais le demarrage', () => {
  const dossier = dossierTemporaire();
  const fichier = path.join(dossier, 'bases.json');
  fs.writeFileSync(fichier, '{ ceci n est pas du json');
  assert.deepEqual(catalogue.lire(fichier), []);

  fs.writeFileSync(fichier, JSON.stringify({ bases: [{ nom: 'sans chemin' }, null, 42] }));
  assert.deepEqual(catalogue.lire(fichier), []);
});

test('la liste des bases recentes reste de taille raisonnable', () => {
  const dossier = dossierTemporaire();
  const fichier = path.join(dossier, 'bases.json');
  for (let i = 0; i < catalogue.MAXIMUM_RECENTES + 5; i += 1) {
    catalogue.inscrire(fichier, { chemin: path.join(dossier, 'base-' + i + '.db') });
  }
  assert.equal(catalogue.lire(fichier).length, catalogue.MAXIMUM_RECENTES);
});

test('une base sans nom prend le nom lisible de son fichier', () => {
  assert.equal(catalogue.nomParDefaut('/donnees/boutique-du-port.db'), 'boutique du port');
  assert.equal(catalogue.nomParDefaut(''), 'Base sans nom');
});
