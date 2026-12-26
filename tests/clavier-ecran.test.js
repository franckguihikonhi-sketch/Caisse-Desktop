'use strict';

/* Les deux claviers a l'ecran : chiffres et lettres, appelables de partout.
   La caisse est tactile : sans eux, impossible de taper un montant ou un nom
   sur un poste sans clavier physique. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const clavier = require('../src/metier/clavier-ecran');

const lire = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

/* --- Les touches ---------------------------------------------------------- */

test('le pave des chiffres porte 0 a 9 et l effacement', () => {
  const touches = clavier.TOUCHES_CHIFFRES.flat();
  for (const chiffre of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']) {
    assert.ok(touches.includes(chiffre), 'chiffre manquant : ' + chiffre);
  }
  assert.ok(touches.includes(clavier.EFFACER), 'il faut pouvoir effacer');
  // Ordre de calculatrice : 7 en haut a gauche, 0 en bas.
  assert.deepEqual(clavier.TOUCHES_CHIFFRES[0], ['7', '8', '9']);
  assert.equal(clavier.TOUCHES_CHIFFRES[3][0], '0');
});

test('le pave des lettres porte les 26 lettres', () => {
  const touches = clavier.TOUCHES_LETTRES.flat();
  for (const lettre of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    assert.ok(touches.includes(lettre), 'lettre manquante : ' + lettre);
  }
  // Un nom de client ou de table a besoin de l'espace et de l'effacement.
  assert.ok(touches.includes('Espace'));
  assert.ok(touches.includes(clavier.EFFACER));
  assert.equal(clavier.texteDeLaTouche('Espace'), ' ');
  // Disposition AZERTY : celle que le personnel a sous les yeux.
  assert.equal(clavier.TOUCHES_LETTRES[0].join(''), 'AZERTYUIOP');
});

/* --- La frappe ------------------------------------------------------------ */

test('taper ajoute a la fin quand le curseur n est pas connu', () => {
  assert.deepEqual(clavier.appliquer('150', '0'), { valeur: '1500', curseur: 4 });
  assert.deepEqual(clavier.appliquer('', '7'), { valeur: '7', curseur: 1 });
  // « 00 » evite trois appuis sur chaque prix.
  assert.deepEqual(clavier.appliquer('15', '00'), { valeur: '1500', curseur: 4 });
});

test('taper au milieu respecte le curseur', () => {
  assert.deepEqual(
    clavier.appliquer('1500', '9', { debut: 2, fin: 2 }),
    { valeur: '15900', curseur: 3 }
  );
});

test('taper par-dessus une selection la remplace', () => {
  assert.deepEqual(
    clavier.appliquer('KONAN', 'B', { debut: 0, fin: 5 }),
    { valeur: 'B', curseur: 1 }
  );
});

test('effacer retire un seul caractere, jamais tout le champ', () => {
  assert.deepEqual(clavier.appliquer('1500', clavier.EFFACER), { valeur: '150', curseur: 3 });
  assert.deepEqual(
    clavier.appliquer('1500', clavier.EFFACER, { debut: 2, fin: 2 }),
    { valeur: '100', curseur: 1 }
  );
  // Une selection s'efface en entier.
  assert.deepEqual(
    clavier.appliquer('1500', clavier.EFFACER, { debut: 1, fin: 4 }),
    { valeur: '1', curseur: 1 }
  );
});

test('effacer un champ vide ne casse rien', () => {
  assert.deepEqual(clavier.appliquer('', clavier.EFFACER), { valeur: '', curseur: 0 });
  assert.deepEqual(
    clavier.appliquer('abc', clavier.EFFACER, { debut: 0, fin: 0 }),
    { valeur: 'abc', curseur: 0 }
  );
});

test('un curseur aberrant est ramene dans le texte', () => {
  assert.deepEqual(clavier.appliquer('12', '3', { debut: 99, fin: 99 }), { valeur: '123', curseur: 3 });
  assert.deepEqual(clavier.appliquer('12', '3', { debut: -5, fin: -5 }), { valeur: '312', curseur: 1 });
});

/* --- Ou peut-on taper ? --------------------------------------------------- */

test('on tape dans les champs de saisie, pas sur les cases a cocher', () => {
  assert.equal(clavier.accepteLaFrappe({ balise: 'INPUT', type: 'text' }), true);
  assert.equal(clavier.accepteLaFrappe({ balise: 'input', type: 'number' }), true);
  assert.equal(clavier.accepteLaFrappe({ balise: 'input', type: 'password' }), true);
  assert.equal(clavier.accepteLaFrappe({ balise: 'TEXTAREA' }), true);

  assert.equal(clavier.accepteLaFrappe({ balise: 'input', type: 'checkbox' }), false);
  assert.equal(clavier.accepteLaFrappe({ balise: 'input', type: 'file' }), false);
  assert.equal(clavier.accepteLaFrappe({ balise: 'select' }), false);
  assert.equal(clavier.accepteLaFrappe({ balise: 'div' }), false);
  // Un champ verrouille le reste, meme avec le clavier a l'ecran.
  assert.equal(clavier.accepteLaFrappe({ balise: 'input', type: 'text', lectureSeule: true }), false);
  assert.equal(clavier.accepteLaFrappe({ balise: 'input', type: 'text', desactive: true }), false);
  assert.equal(clavier.accepteLaFrappe({}), false);
});

test('une case de nombre refuse les lettres, mais jamais l effacement', () => {
  assert.equal(clavier.toucheAutorisee('A', { type: 'number' }), false);
  assert.equal(clavier.toucheAutorisee('Espace', { type: 'number' }), false);
  assert.equal(clavier.toucheAutorisee('7', { type: 'number' }), true);
  assert.equal(clavier.toucheAutorisee('00', { type: 'number' }), true);
  assert.equal(clavier.toucheAutorisee(clavier.EFFACER, { type: 'number' }), true);
  // Un champ texte accepte tout.
  assert.equal(clavier.toucheAutorisee('A', { type: 'text' }), true);
});

/* --- Le branchement a l'ecran --------------------------------------------- */

test('les deux boutons sont poses une fois, au-dessus de tous les onglets', () => {
  const rendu = lire('src', 'rendu', 'clavier-ecran.js');
  assert.match(rendu, /classe: 'appel-clavier chiffres'/);
  assert.match(rendu, /classe: 'appel-clavier lettres'/);
  assert.match(rendu, /texte: '123'/);
  assert.match(rendu, /texte: 'ABC'/);
  // Pose sur le corps de page : present dans chaque onglet sans recopie.
  assert.match(rendu, /document\.body\.append\(this\.dock\)/);

  const app = lire('src', 'rendu', 'app.js');
  assert.match(app, /ClavierEcran\.installer\(\)/, 'le clavier doit etre installe au demarrage');

  const html = lire('src', 'rendu', 'index.html');
  assert.match(html, /metier\/clavier-ecran\.js/);
  assert.match(html, /src="clavier-ecran\.js"/);
});

test('le clavier ne vole pas le curseur du champ', () => {
  const rendu = lire('src', 'rendu', 'clavier-ecran.js');
  // Sans cela, poser le doigt sur une touche sortirait du champ et la frappe
  // partirait dans le vide.
  const gardes = rendu.match(/mousedown', \(e\) => e\.preventDefault\(\)/g) ?? [];
  assert.ok(gardes.length >= 2, 'le cadre et les touches doivent garder le focus');
  assert.match(rendu, /champ\.focus\(\)/);
});

test('la frappe previent l application, sinon rien ne se recalcule', () => {
  const rendu = lire('src', 'rendu', 'clavier-ecran.js');
  assert.match(rendu, /dispatchEvent\(new Event\('input', \{ bubbles: true \}\)\)/);
  assert.match(rendu, /dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/);
});

test('les classes citees par le clavier existent bien dans la feuille de style', () => {
  const style = lire('src', 'rendu', 'style.css');
  for (const classe of [
    '.dock-clavier', '.appel-clavier', '.pave-clavier', '.entete-pave',
    '.cible-pave', '.fermer-pave', '.rangee-pave', '.touche-pave',
    '.touche-pave.effacer', '.touche-pave.espace',
  ]) {
    assert.ok(style.includes(classe), 'style manquant : ' + classe);
  }
  // Le clavier doit passer au-dessus du voile des boites de saisie (z-index 10).
  const dock = style.slice(style.indexOf('.dock-clavier'), style.indexOf('.appel-clavier'));
  const couche = Number((dock.match(/z-index:\s*(\d+)/) ?? [])[1]);
  assert.ok(couche > 10, 'les boutons doivent rester atteignables dans les boites');
});
