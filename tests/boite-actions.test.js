'use strict';

/* Boutons des boites de dialogue.
   Panne vue chez un client : apres une vente, la boite propose cinq boutons
   (Imprimer, Ticket PDF, Facture A4, Facture PDF, Vente suivante) et le
   dernier sortait du cadre, coupe par le bord de la boite. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');

function lire(...morceaux) {
  return fs.readFileSync(path.join(racine, ...morceaux), 'utf8').replace(/\r\n/g, '\n');
}

/** Le bloc de style qui gouverne la rangee de boutons d'une boite. */
function reglesDesActions() {
  const css = lire('src', 'rendu', 'style.css');
  const debut = css.indexOf('.boite .actions {');
  assert.notEqual(debut, -1, 'la regle .boite .actions doit exister');
  return css.slice(debut, css.indexOf('pre.ticket'));
}

test('les boutons d une boite passent a la ligne au lieu de sortir du cadre', () => {
  const regles = reglesDesActions();
  assert.match(regles, /flex-wrap:\s*wrap/);
});

test('un bouton garde une largeur lisible une fois replie', () => {
  const regles = reglesDesActions();
  assert.match(regles, /min-width:\s*128px/);
  // « flex: 1 » tout court forcait les cinq boutons sur une seule ligne.
  assert.equal(/flex:\s*1;/.test(regles), false,
    'une base fixe empecherait le retour a la ligne');
  assert.match(regles, /flex:\s*1 1 auto/);
});

test('l action principale reste entiere sur un petit ecran', () => {
  const regles = reglesDesActions();
  // « Vente suivante » n'est pas un bouton discret : c'est celui qu'on cherche
  // apres chaque encaissement, il ne doit jamais etre tronque.
  assert.match(regles, /\.bouton:not\(\.discret\)/);
  assert.match(regles, /flex-basis:\s*100%/);
  assert.match(regles, /@media \(min-width: 760px\)/);
});

test('la boite de vente propose bien les cinq actions', () => {
  const vente = lire('src', 'rendu', 'vente.js');
  for (const bouton of ['Imprimer', 'Ticket PDF', 'Facture A4', 'Facture PDF', 'Vente suivante']) {
    assert.equal(vente.includes("texte: '" + bouton + "'"), true, 'bouton manquant : ' + bouton);
  }
});
