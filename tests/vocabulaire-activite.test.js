'use strict';

/* Le mode restaurant change le vocabulaire affiche, jamais les donnees.
   On charge le vrai fichier du rendu dans un bac a sable : si quelqu'un
   casse motPiece, ces tests le disent. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RACINE = path.join(__dirname, '..');

function chargerCommun(mode) {
  const code = fs.readFileSync(path.join(RACINE, 'src', 'rendu', 'commun.js'), 'utf8');
  const bac = {
    document: { querySelector: () => null, querySelectorAll: () => [] },
    window: {},
    console,
  };
  bac.globalThis = bac;
  vm.createContext(bac);
  vm.runInContext(code, bac);
  // commun.js declare lui-meme App avec « const » : on passe par le contexte
  // pour poser les parametres, comme le fait app.js au demarrage.
  vm.runInContext('App.parametres = ' + JSON.stringify({ 'activite.mode': mode }) + ';', bac);
  return {
    evaluer: (expression) => vm.runInContext(expression, bac),
  };
}

test('en boutique le mot reste « piece »', () => {
  const boutique = chargerCommun('boutique');
  assert.equal(boutique.evaluer('motPiece()'), 'piece');
  assert.equal(boutique.evaluer('motPiece(3)'), 'pieces');
  assert.equal(boutique.evaluer('motPieces()'), 'piece(s)');
  assert.equal(boutique.evaluer('motPiece(2, { majuscule: true })'), 'Pieces');
});

test('au restaurant le mot devient « plat »', () => {
  const maquis = chargerCommun('restaurant');
  assert.equal(maquis.evaluer('motPiece()'), 'plat');
  assert.equal(maquis.evaluer('motPiece(3)'), 'plats');
  assert.equal(maquis.evaluer('motPieces()'), 'plat(s)');
  assert.equal(maquis.evaluer('motPiece(2, { majuscule: true })'), 'Plats');
});

test('le stock affiche se formule dans le vocabulaire du mode', () => {
  assert.equal(chargerCommun('boutique').evaluer('formaterStock(8, { piecesParCarton: 1 })'), '8 pieces');
  assert.equal(chargerCommun('restaurant').evaluer('formaterStock(8, { piecesParCarton: 1 })'), '8 plats');
  assert.equal(chargerCommun('restaurant').evaluer('formaterStock(1, { piecesParCarton: 1 })'), '1 plat');

  // Les cartons restent des cartons : une caisse de bieres n'est pas un plat.
  assert.equal(chargerCommun('restaurant').evaluer('formaterStock(13, { piecesParCarton: 6 })'), '2 cartons + 1 plat');
});

test('le vocabulaire ne touche jamais l unite stockee', () => {
  const maquis = chargerCommun('restaurant');
  // facteurUnite raisonne toujours sur l'unite technique « piece ».
  assert.equal(maquis.evaluer("facteurUnite({ piecesParCarton: 6 }, 'piece')"), 1);
  assert.equal(maquis.evaluer("facteurUnite({ piecesParCarton: 6 }, 'carton')"), 6);
  assert.equal(maquis.evaluer("libelleUnite('carton', 2)"), 'cartons');
});

test('sans parametres charges, on retombe sur le vocabulaire boutique', () => {
  const code = fs.readFileSync(path.join(RACINE, 'src', 'rendu', 'commun.js'), 'utf8');
  const bac = { console };
  bac.globalThis = bac;
  vm.createContext(bac);
  vm.runInContext(code, bac);
  assert.equal(
    vm.runInContext("App.parametres['activite.mode'] ?? null", bac), null,
    'aucun mode d activite charge'
  );
  assert.equal(vm.runInContext('motPiece()', bac), 'piece', 'vocabulaire boutique par defaut');
});

test('les libelles fixes du HTML sont marques pour etre traduits', () => {
  const html = fs.readFileSync(path.join(RACINE, 'src', 'rendu', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(RACINE, 'src', 'rendu', 'app.js'), 'utf8');
  assert.match(html, /data-mot="piece"/);
  assert.match(html, /data-mot="pieces-maj"/);
  assert.match(app, /\[data-mot\]/, 'appliquerActivite doit rafraichir ces libelles');
});
