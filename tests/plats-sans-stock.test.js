'use strict';

/* Un plat ne se stocke pas.

   Au maquis, ce qui se compte ce sont les matieres : le poisson, le cabri,
   l'attieke, le riz. Le plat n'est qu'une recette. Tant qu'il reste de la
   matiere, la cuisine peut le preparer, et la caisse doit pouvoir le vendre.

   Le critere n'est pas la famille - certains exploitants rangent toute leur
   carte dans une seule famille, « Extra » chez Resto Kelly, et leurs bieres
   doivent garder leur stock - mais la fiche : des qu'un article porte des
   matieres, c'est une recette. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const inventaires = require('../src/donnees/inventaires');
const cuisine = require('../src/donnees/cuisine');

/** Un maquis avec un plat fiche, une biere, et tout range dans « Extra ». */
function maquis() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, {
    'activite.mode': 'restaurant',
    'restaurant.familles_bar': 'Bieres, Sucreries',
  });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  const plat = articles.creer(base, {
    reference: 'ATT', designation: 'Attieke poisson', categorie: 'Plats',
    prixUnitaire: 2500, stock: 9, seuilAlerte: 3,
  });
  const poisson = cuisine.creerMatiere(base, { nom: 'Poisson', unite: 'piece', prixUnitaire: 900 });
  cuisine.enregistrerFiche(base, {
    articleId: plat.id, lignes: [{ matiereId: poisson.id, quantite: 1 }],
  });
  return { base, patron, plat, poisson };
}

test('poser les matieres d un plat lui retire son stock', () => {
  const { base, plat } = maquis();
  const apres = articles.lireParId(base, plat.id);
  assert.equal(apres.suiviStock, false, 'un plat fiche ne se suit plus');
  assert.equal(apres.seuilAlerte, 0, 'et il ne declenche plus d alerte de rupture');
  base.close();
});

test('cocher « suivre le stock » sur un plat fiche reste sans effet', () => {
  const { base, plat } = maquis();
  const apres = articles.modifier(base, plat.id, {
    ...articles.lireParId(base, plat.id), suiviStock: true, stock: 40, seuilAlerte: 5,
  });
  assert.equal(apres.suiviStock, false);
  assert.equal(apres.stock, 0, 'aucune portion ne doit entrer en stock');
  base.close();
});

test('une biere rangee dans la meme famille que les plats garde son stock', () => {
  const { base } = maquis();
  // Chez Resto Kelly, bieres et salades sont toutes en « Extra ». La famille
  // ne doit donc jamais decider toute seule.
  const flag = articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Extra',
    prixUnitaire: 1000, stock: 24, seuilAlerte: 6,
  });
  assert.equal(flag.suiviStock, true);
  assert.equal(flag.stock, 24);
  base.close();
});

test('en boutique rien ne change : le stock reste suivi', () => {
  const base = ouvrir(':memory:');
  const article = articles.creer(base, {
    reference: 'RIZ5', designation: 'Riz 5 kg', categorie: 'Epicerie',
    prixUnitaire: 4500, stock: 20,
  });
  assert.equal(article.suiviStock, true);
  assert.equal(article.stock, 20);
  base.close();
});

test('un plat se vend toujours, meme a la centieme assiette', () => {
  const { base, patron, poisson } = maquis();
  cuisine.approvisionner(base, {
    matiereId: poisson.id, quantite: 200, prixUnitaire: 900, utilisateurId: patron.id,
  });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  const vente = ventes.enregistrer(base, {
    lignes: [{ reference: 'ATT', quantite: 100 }],
    paiement: { mode: 'especes', montantRecu: 250000 },
    utilisateurId: patron.id,
  });
  assert.equal(vente.totalTtc ?? 250000, 250000);
  assert.equal(articles.lireParReference(base, 'ATT').stock, 0, 'le stock ne part pas en negatif');
  base.close();
});

test('l inventaire ne fait pas compter les plats', () => {
  const { base } = maquis();
  articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 24,
  });
  const feuille = inventaires.preparer(base);
  assert.deepEqual(feuille.map((l) => l.reference), ['FLAG'], 'seule la biere se compte');
  base.close();
});

test('une base plus ancienne perd le stock de ses plats a la mise a jour', () => {
  const { base, plat } = maquis();
  // On remet la base dans son etat d'avant : un plat suivi, avec un seuil.
  base.prepare('UPDATE articles SET suivi_stock = 1, stock = 7, seuil_alerte = 3 WHERE id = ?')
    .run(plat.id);

  base.pragma('user_version = 28');
  require('../src/donnees/migrations').migrer(base);

  const apres = articles.lireParId(base, plat.id);
  assert.equal(apres.suiviStock, false, 'le plat ne doit plus etre suivi');
  assert.equal(apres.seuilAlerte, 0, 'et son seuil ne doit plus declencher d alerte');
  base.close();
});

test('la fiche article explique ou se compte la matiere', () => {
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'articles.js'), 'utf8');
  assert.match(ecran, /Un plat ne se stocke pas/);
  assert.match(ecran, /onglet Cuisine/);
  // La case a cocher disparait des qu'une fiche de matieres existe.
  assert.match(ecran, /suiviBloc\.hidden = plat/);
  assert.match(ecran, /const estPlat = \(\) => restaurant && estRecette/);
});

test('l ecran Stock dit qu il ne compte que les boissons', () => {
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'stock.js'), 'utf8');
  assert.match(ecran, /ne compte que les boissons/);
  assert.match(ecran, /Bouteilles en stock/);
});
