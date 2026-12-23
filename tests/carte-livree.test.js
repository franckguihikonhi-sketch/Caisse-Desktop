'use strict';

/* La carte livree avec l'installateur de l'enseigne, et les produits vendus
   en plusieurs formats. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const preconfiguration = require('../src/donnees/preconfiguration');
const declinaisons = require('../src/metier/declinaisons');

const CONFIG = path.join(__dirname, '..', 'config', 'resto-kelly.json');

function ecrire(contenu) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'carte-'));
  const chemin = path.join(dossier, 'preconfiguration.json');
  fs.writeFileSync(chemin, typeof contenu === 'string' ? contenu : JSON.stringify(contenu));
  return chemin;
}

/* --- La carte de Resto Kelly ---------------------------------------------- */

test('la carte livree porte tous les articles demandes, avec leur prix', () => {
  const carte = preconfiguration.carteLivree(CONFIG);
  const prix = new Map(carte.map((a) => [a.designation, a.prixUnitaire]));

  const attendu = {
    'Salade nicoise': 4000,
    'Salade fait maison': 2500,
    'Creme au chocolat': 2500,
    'Creme a la vanille': 2500,
    Fanta: 1000,
    'Coca-Cola': 1000,
    'Malta Guinness': 1500,
    'Fanta Cocktail': 1000,
    Orangina: 1500,
    'Cocktail alcoolise': 5000,
    'Cocktail sans alcool': 4000,
    'Canette de Codis': 1500,
    'Canette de Heineken': 1500,
    'Canette de Bock': 1500,
    Castel: 1500,
    Guinness: 1500,
    Beaufort: 1500,
    'Racine forte': 2000,
    Heineken: 2000,
    DSP: 2000,
    Beauviseur: 2000,
    'Petit Valpierre': 2000,
    'Grand Valpierre': 3000,
    'APF - Petit': 2000,
    'APF - Moyen': 2500,
    'APF - Grand': 3000,
    'Jus d ananas': 2000,
    'Jus d orange': 2000,
    'Jus de bissap': 1000,
    'Jus de Nyamakou': 1500,
    'Jus de passion': 2000,
    'Jus de tamarin': 1000,
    'Jus de baobab': 1500,
  };

  for (const [designation, montant] of Object.entries(attendu)) {
    assert.equal(prix.get(designation), montant, designation + ' : prix attendu ' + montant);
  }
  assert.equal(carte.length, Object.keys(attendu).length, 'ni article en trop, ni doublon');
});

test('chaque article de la carte est range dans une famille connue', () => {
  const carte = preconfiguration.carteLivree(CONFIG);
  const connues = ['Entrees', 'Desserts', 'Sucreries', 'Bieres', 'Alcools', 'Boissons'];
  for (const article of carte) {
    assert.ok(connues.includes(article.categorie),
      article.designation + ' : famille inattendue ' + article.categorie);
  }
  // Les familles de bar reglees pour l'enseigne doivent couvrir les boissons,
  // sinon les bons partiraient en cuisine au lieu du bar.
  const reglages = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).parametres;
  const familles = reglages['restaurant.familles_bar'].toLowerCase();
  for (const famille of ['Sucreries', 'Bieres', 'Alcools', 'Boissons']) {
    assert.ok(familles.includes(famille.toLowerCase()), famille + ' doit etre une famille de bar');
  }
  // Ce qui se prepare en cuisine n'y est pas.
  for (const famille of ['Entrees', 'Desserts']) {
    assert.ok(!familles.includes(famille.toLowerCase()), famille + ' doit rester en cuisine');
  }
});

test('ce qui se prepare a la demande ne reclame pas de stock', () => {
  const carte = preconfiguration.carteLivree(CONFIG);
  const parNom = new Map(carte.map((a) => [a.designation, a]));
  for (const nom of ['Salade nicoise', 'Creme au chocolat', 'Jus de bissap', 'Cocktail alcoolise']) {
    assert.equal(parNom.get(nom).suiviStock, false, nom + ' se prepare a la demande');
  }
  // Une bouteille, elle, se compte.
  for (const nom of ['Castel', 'Heineken', 'Coca-Cola']) {
    assert.equal(parNom.get(nom).suiviStock, true, nom + ' doit avoir un stock');
  }
});

/* --- Robustesse du fichier livre ------------------------------------------ */

test('une ligne abimee est ecartee seule, le reste de la carte passe', () => {
  const chemin = ecrire({
    carte: [
      { reference: 'BON', designation: 'Attieke poisson', prixUnitaire: 3000 },
      { reference: '', designation: 'Sans reference', prixUnitaire: 1000 },
      { reference: 'SANSNOM', designation: '   ', prixUnitaire: 1000 },
      { reference: 'GRATUIT', designation: 'Prix zero', prixUnitaire: 0 },
      { reference: 'TEXTE', designation: 'Prix en lettres', prixUnitaire: 'mille' },
      { reference: 'BON', designation: 'Doublon de reference', prixUnitaire: 500 },
      { reference: 'AUTRE', designation: 'Alloco', prixUnitaire: 1000, suiviStock: false },
    ],
  });
  const carte = preconfiguration.carteLivree(chemin);
  assert.deepEqual(carte.map((a) => a.reference), ['BON', 'AUTRE']);
  assert.equal(carte[0].designation, 'Attieke poisson');
});

test('un fichier sans carte, vide ou illisible ne fait pas tomber la caisse', () => {
  assert.deepEqual(preconfiguration.carteLivree(ecrire({ parametres: { 'boutique.nom': 'X' } })), []);
  assert.deepEqual(preconfiguration.carteLivree(ecrire('{ ceci n est pas du json')), []);
  assert.deepEqual(preconfiguration.carteLivree(ecrire({ carte: 'Fanta' })), []);
  assert.deepEqual(preconfiguration.carteLivree('/chemin/qui/n/existe/pas.json'), []);
});

test('la carte livree est bornee', () => {
  const trop = [];
  for (let n = 0; n < preconfiguration.MAXIMUM_ARTICLES + 40; n += 1) {
    trop.push({ reference: 'A' + n, designation: 'Article ' + n, prixUnitaire: 500 });
  }
  assert.equal(preconfiguration.carteLivree(ecrire({ carte: trop })).length,
    preconfiguration.MAXIMUM_ARTICLES);
});

/* --- Semis dans la base --------------------------------------------------- */

test('une base neuve de l enseigne s ouvre avec sa carte deja saisie', () => {
  const racine = path.join(__dirname, '..');
  const livre = path.join(racine, 'preconfiguration.json');
  const existait = fs.existsSync(livre);
  const sauvegarde = existait ? fs.readFileSync(livre) : null;
  fs.copyFileSync(CONFIG, livre);

  try {
    // Les modules lisent le fichier a l'ouverture de la base : on recharge.
    for (const cle of Object.keys(require.cache)) {
      if (cle.includes(path.join('src', 'donnees'))) delete require.cache[cle];
    }
    const { ouvrir } = require('../src/donnees/base');
    const articles = require('../src/donnees/articles');
    const base = ouvrir(':memory:');

    const liste = articles.lister(base, {});
    const tous = liste.articles ?? liste;
    assert.equal(tous.length, 33, 'la carte doit etre posee a la creation');

    const fanta = articles.lireParReference(base, 'SUC-FAN');
    assert.equal(fanta.designation, 'Fanta');
    assert.equal(fanta.prixUnitaire, 1000);
    // Rien n'est invente sur le stock : il se compte au premier inventaire.
    assert.equal(fanta.stock, 0);

    // Une deuxieme ouverture ne duplique rien, et un catalogue deja rempli
    // n'est jamais complete d'office.
    const { semerCarteLivree } = require('../src/donnees/base');
    assert.equal(semerCarteLivree(base), 0);
    base.close();
  } finally {
    if (existait) fs.writeFileSync(livre, sauvegarde);
    else fs.unlinkSync(livre);
    for (const cle of Object.keys(require.cache)) {
      if (cle.includes(path.join('src', 'donnees'))) delete require.cache[cle];
    }
  }
});

/* --- Un produit, plusieurs prix ------------------------------------------- */

test('un nom en deux parties se lit produit et format', () => {
  assert.deepEqual(declinaisons.separer('APF - Grand'), { produit: 'APF', format: 'Grand' });
  assert.deepEqual(declinaisons.separer('Castel'), { produit: 'Castel', format: null });
  // Un tiret colle a un mot n'est pas un format : Coca-Cola reste Coca-Cola.
  assert.deepEqual(declinaisons.separer('Coca-Cola'), { produit: 'Coca-Cola', format: null });
});

test('les trois APF forment une seule carte, les autres restent seules', () => {
  const carte = preconfiguration.carteLivree(CONFIG);
  const entrees = declinaisons.grouper(carte);

  const groupes = entrees.filter((e) => e.groupe);
  assert.equal(groupes.length, 1, 'seul l APF est decline');
  const apf = groupes[0];
  assert.equal(apf.produit, 'APF');
  assert.equal(apf.categorie, 'Alcools');
  assert.deepEqual(apf.formats.map((f) => f.libelle), ['Petit', 'Moyen', 'Grand']);
  assert.equal(apf.prixMini, 2000);
  assert.equal(apf.prixMaxi, 3000);
  assert.equal(declinaisons.fourchette(apf, (n) => n + ' F'), '2000 F a 3000 F');

  // Les 33 articles tiennent sur 31 cartes : trois APF n'en font qu'une.
  assert.equal(entrees.length, 31);
  // Coca-Cola n'a pas ete pris pour une declinaison.
  assert.ok(entrees.some((e) => !e.groupe && e.article.designation === 'Coca-Cola'));
});

test('une declinaison seule reste une carte ordinaire', () => {
  const entrees = declinaisons.grouper([
    { designation: 'Pastis - Grand', categorie: 'Alcools', prixUnitaire: 2000 },
    { designation: 'Castel', categorie: 'Bieres', prixUnitaire: 1500 },
  ]);
  assert.equal(entrees.filter((e) => e.groupe).length, 0, 'un format unique ne fait pas un choix');
});

test('deux produits de familles differentes ne se melangent pas', () => {
  const entrees = declinaisons.grouper([
    { designation: 'Royal - Petit', categorie: 'Alcools', prixUnitaire: 2000 },
    { designation: 'Royal - Grand', categorie: 'Alcools', prixUnitaire: 3000 },
    { designation: 'Royal - Petit', categorie: 'Sucreries', prixUnitaire: 500 },
    { designation: 'Royal - Grand', categorie: 'Sucreries', prixUnitaire: 800 },
  ]);
  const groupes = entrees.filter((e) => e.groupe);
  assert.equal(groupes.length, 2);
  assert.deepEqual(groupes.map((g) => g.categorie), ['Alcools', 'Sucreries']);
});

test('le groupe prend la place de sa premiere declinaison dans la carte', () => {
  const entrees = declinaisons.grouper([
    { designation: 'Castel', categorie: 'Bieres', prixUnitaire: 1500 },
    { designation: 'APF - Petit', categorie: 'Alcools', prixUnitaire: 2000 },
    { designation: 'Guinness', categorie: 'Bieres', prixUnitaire: 1500 },
    { designation: 'APF - Grand', categorie: 'Alcools', prixUnitaire: 3000 },
  ]);
  assert.deepEqual(
    entrees.map((e) => (e.groupe ? e.produit : e.article.designation)),
    ['Castel', 'APF', 'Guinness']
  );
});

test('un prix identique partout s affiche sans fourchette', () => {
  const entrees = declinaisons.grouper([
    { designation: 'Sucrerie - 33 cl', categorie: 'Sucreries', prixUnitaire: 1000 },
    { designation: 'Sucrerie - 50 cl', categorie: 'Sucreries', prixUnitaire: 1000 },
  ]);
  assert.equal(declinaisons.fourchette(entrees[0], (n) => n + ' F'), '1000 F');
});

test('l ecran de vente sait afficher et servir un produit decline', () => {
  const vente = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8');
  assert.match(vente, /Declinaisons\.grouper\(visibles\)/);
  assert.match(vente, /carteDeclinaisons\(entree\)/);
  assert.match(vente, /async choisirFormat\(entree\)/);
  // Le format choisi repart dans le chemin de vente ordinaire.
  assert.match(vente, /return this\.choisirQuantites\(choix\);/);

  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'index.html'), 'utf8');
  assert.match(html, /metier\/declinaisons\.js/, 'le module doit etre charge par l application');

  const style = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8');
  for (const classe of ['.article.fiche.declinee', '.etiquette-format']) {
    assert.ok(style.includes(classe), 'style manquant : ' + classe);
  }
});
