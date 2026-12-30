'use strict';

/* Les boites de dialogue ne doivent rien couper.
 *
 * Le cadre `.boite` impose sa largeur. Un contenu plus large passe sous le
 * bord et disparait : le caissier voit une fenetre tronquee, sans meme
 * savoir ce qui lui manque. Cela s'est produit deux fois - la liste des
 * matieres a la commande, puis l'historique de la cuisine - parce que la
 * largeur avait ete posee sur l'enfant au lieu du cadre.
 *
 * Ces tests lisent la feuille de style et le code d'ecran pour que le piege
 * ne se retende pas tout seul. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(racine, 'src/rendu/style.css'), 'utf8');

/** Les classes que le code pose a la racine d'une boite de dialogue. */
function classesDeBoite() {
  const trouvees = new Set();
  for (const fichier of fs.readdirSync(path.join(racine, 'src/rendu'))) {
    if (!fichier.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(racine, 'src/rendu', fichier), 'utf8');
    // ouvrirBoite(... => creer('div', { classe: 'xxx' } : la racine de la boite.
    for (const m of source.matchAll(/ouvrirBoite\([^;]{0,400}?creer\('div',\s*\{\s*classe:\s*'([a-z0-9 -]+)'/gs)) {
      for (const classe of m[1].split(/\s+/)) if (classe) trouvees.add(classe);
    }
    // La boite peut aussi etre construite a part et rendue en fin de
    // fonction : on retient alors tout ce qui se nomme comme une boite.
    for (const m of source.matchAll(/creer\('div',\s*\{\s*classe:\s*'([a-z0-9 -]*boite[a-z0-9 -]*)'/g)) {
      for (const classe of m[1].split(/\s+/)) if (classe.includes('boite')) trouvees.add(classe);
    }
  }
  return trouvees;
}

test('une boite plus large que la normale elargit son cadre, pas son contenu', () => {
  const coupables = [];

  // Toute classe qui se donne une largeur fixe en pixels...
  for (const m of css.matchAll(/\.([a-z0-9-]+)\s*\{([^}]*)\}/g)) {
    const [, classe, corps] = m;
    if (!/\b(?:min-)?width:\s*min\(\s*\d{3,}px/.test(corps)) continue;
    // ...et qui sert de racine a une boite...
    if (!classesDeBoite().has(classe)) continue;
    // ...doit avoir une regle qui elargit le cadre lui-meme.
    if (!css.includes('.boite:has(.' + classe + ')')) coupables.push(classe);
  }

  assert.deepEqual(coupables, [],
    'Ces contenus de boite seront coupes : il manque une regle .boite:has(...) pour '
      + coupables.join(', '));
});

test('la boite laisse atteindre ce qui depasse', () => {
  const regle = css.match(/\n\.boite \{([^}]*)\}/);
  assert.ok(regle, 'la regle .boite existe');
  assert.match(regle[1], /overflow-x:\s*auto/,
    'un contenu trop large doit pouvoir defiler, pas disparaitre sous le bord');
});

test('un tableau en boite defile dans les deux sens', () => {
  const regle = css.match(/\.tableau-defilant \{([^}]*)\}/);
  assert.ok(regle, 'la regle .tableau-defilant existe');
  assert.match(regle[1], /overflow:\s*auto/,
    'six colonnes dans une boite : la derniere ne doit pas etre perdue');
});
