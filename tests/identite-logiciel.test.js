'use strict';

/* La paternite du logiciel doit rester visible : ces controles empechent
   qu'une refonte de l'interface la fasse disparaitre sans qu'on s'en rende
   compte. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RACINE = path.join(__dirname, '..');
const CONCEPTEUR = 'Franck Guihi Konhi';
const lire = (relatif) => fs.readFileSync(path.join(RACINE, relatif), 'utf8');

test('le concepteur est declare dans package.json', () => {
  const paquet = JSON.parse(lire('package.json'));
  assert.equal(paquet.author, CONCEPTEUR);
});

test('l ecran de connexion porte la signature du concepteur', () => {
  const html = lire('src/rendu/index.html');
  const signatures = html.match(/signature-concepteur/g) ?? [];
  assert.ok(signatures.length >= 2, 'connexion et premiere ouverture doivent etre signees');
  assert.ok(html.includes(CONCEPTEUR));
});

test('le processus principal expose le nom du concepteur a l interface', () => {
  const canaux = lire('src/principal/canaux.js');
  assert.ok(canaux.includes("concepteur: '" + CONCEPTEUR + "'"));
  assert.ok(canaux.includes('logiciel: LOGICIEL'));
});

test('la rubrique A propos cite le concepteur et la version', () => {
  const aide = lire('src/rendu/aide.js');
  assert.ok(aide.includes('App.logiciel.concepteur'));
  assert.ok(aide.includes('App.logiciel.version'));
});

test('le README annonce le concepteur des la premiere page', () => {
  const entete = lire('README.md').split('\n').slice(0, 6).join('\n');
  assert.ok(entete.includes(CONCEPTEUR));
});
