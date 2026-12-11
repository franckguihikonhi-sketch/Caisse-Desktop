'use strict';

/* Mode restaurant : un plat prepare se vend sans rayon a decompter, et la
   carte se range en familles. Le mode lui-meme n'est qu'un parametre : il ne
   transforme aucune donnee et reste reversible. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir, lireParametres, ecrireParametres } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const stocks = require('../src/donnees/stocks');
const utilisateurs = require('../src/donnees/utilisateurs');

function preparer() {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  return { base, patron };
}

function plat(extra = {}) {
  return {
    reference: 'PLAT-1', designation: 'Attieke poisson', prixUnitaire: 2000,
    prixAchatPiece: 1200, stock: 0, seuilAlerte: 0, tauxTva: 18,
    suiviStock: false, categorie: 'Grillades', ...extra,
  };
}

test('le mode d activite par defaut est la boutique', () => {
  const base = ouvrir(':memory:');
  assert.equal(lireParametres(base)['activite.mode'], 'boutique');
});

test('le mode restaurant est un simple parametre, donc reversible', () => {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  assert.equal(lireParametres(base)['activite.mode'], 'restaurant');
  ecrireParametres(base, { 'activite.mode': 'boutique' });
  assert.equal(lireParametres(base)['activite.mode'], 'boutique');
});

test('un article suit son stock par defaut', () => {
  const base = ouvrir(':memory:');
  const biere = articles.creer(base, { reference: 'BIE-1', designation: 'Biere 66', prixUnitaire: 1000, stock: 10, seuilAlerte: 2, tauxTva: 18 });
  assert.equal(biere.suiviStock, true);
});

test('un plat se vend sans stock et sans jamais etre epuise', () => {
  const { base, patron } = preparer();
  const article = articles.creer(base, plat());
  assert.equal(article.suiviStock, false);
  assert.equal(article.stock, 0);

  const vente = ventes.enregistrer(base, {
    lignes: [{ reference: 'PLAT-1', uniteVente: 'piece', quantite: 3 }],
    paiement: { mode: 'especes', montantRecu: 6000 },
    utilisateurId: patron.id,
  });
  assert.equal(vente.panier.totalTtc, 6000);
  assert.equal(articles.lireParId(base, article.id).stock, 0);
});

test('la marge d un plat vient du cout de revient saisi', () => {
  const { base, patron } = preparer();
  articles.creer(base, plat({ reference: 'PLAT-2' }));
  const vente = ventes.enregistrer(base, {
    lignes: [{ reference: 'PLAT-2', uniteVente: 'piece', quantite: 1 }],
    paiement: { mode: 'especes', montantRecu: 2000 },
    utilisateurId: patron.id,
  });
  const relue = ventes.lire(base, vente.id);
  assert.equal(relue.panier.lignes[0].margeTotale, 800);
});

test('une biere reste controlee par son stock, meme en restaurant', () => {
  const { base, patron } = preparer();
  articles.creer(base, { reference: 'BIE-2', designation: 'Biere 33', prixUnitaire: 1000, prixAchatPiece: 700, stock: 2, seuilAlerte: 0, tauxTva: 18, categorie: 'Bieres' });
  assert.throws(() => ventes.enregistrer(base, {
    lignes: [{ reference: 'BIE-2', uniteVente: 'piece', quantite: 5 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
    utilisateurId: patron.id,
  }), /Stock insuffisant/);
});

test('aucun mouvement de stock n est ecrit pour un article a la demande', () => {
  const { base } = preparer();
  const article = articles.creer(base, plat({ reference: 'PLAT-3' }));
  assert.equal(stocks.mouvement(base, { articleId: article.id, type: 'entree', unite: 'piece', quantite: 5, motif: 'Essai' }), null);
  assert.equal(articles.lireParId(base, article.id).stock, 0);
});

test('les familles de la carte se listent sans doublon et triees', () => {
  const base = ouvrir(':memory:');
  articles.creer(base, plat({ reference: 'P-A', categorie: 'Grillades' }));
  articles.creer(base, plat({ reference: 'P-B', categorie: 'Bieres' }));
  articles.creer(base, plat({ reference: 'P-C', categorie: 'Grillades' }));
  articles.creer(base, plat({ reference: 'P-D', categorie: '' }));
  assert.deepEqual(articles.categories(base), ['Bieres', 'Grillades']);
});

test('une base ancienne retrouve seule les colonnes du mode restaurant', () => {
  const base = ouvrir(':memory:');
  assert.equal(articles.creer(base, plat({ reference: 'P-E' })).categorie, 'Grillades');
  const colonnes = base.prepare('PRAGMA table_info(articles)').all().map((c) => c.name);
  assert.ok(colonnes.includes('suivi_stock'));
  assert.ok(colonnes.includes('categorie'));
});

test('creer une boisson depuis l onglet Boissons part deja reglee pour le stock', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const racine = path.join(__dirname, '..', 'src', 'rendu');
  const achatsEcran = fs.readFileSync(path.join(racine, 'achats.js'), 'utf8');
  const articlesEcran = fs.readFileSync(path.join(racine, 'articles.js'), 'utf8');

  // La fiche sait d ou elle est ouverte.
  assert.match(achatsEcran, /Articles\.editer\(null, maquis \? \{ boisson: true \} : \{\}\)/);
  assert.match(articlesEcran, /boissonSeule/);
  assert.match(articlesEcran, /texte: 'Famille de bar'|'Famille de bar'/);

  // Une boisson suit toujours son stock, meme au maquis ou les plats non.
  assert.match(
    articlesEcran,
    /suivi\.checked = article \? article\.suiviStock !== false : \(!restaurant \|\| Boolean\(valeursParDefaut\.boisson\)\)/
  );

  // Famille hors bar : on previent au lieu de laisser la boisson introuvable.
  assert.match(achatsEcran, /n apparaitra pas dans Boissons/);
  assert.match(achatsEcran, /Corriger la famille/);
});

test('l onglet Boissons porte le bouton d entree en stock dans le panneau', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const racine = path.join(__dirname, '..', 'src', 'rendu');
  const ecran = fs.readFileSync(path.join(racine, 'achats.js'), 'utf8');
  const html = fs.readFileSync(path.join(racine, 'index.html'), 'utf8');

  // Le panneau accueille les actions, pas seulement la barre du haut.
  assert.match(html, /id="actions-achats"/);
  assert.match(ecran, /const dansPanneau = \$\('#actions-achats'\)/);
  assert.match(ecran, /dansPanneau\.append\(\.\.\.this\.boutonsAction\(\)\)/);
  // Une seule serie : la barre du haut ne doit pas reafficher les memes boutons.
  assert.doesNotMatch(ecran, /actions\.append\(\.\.\.this\.boutonsAction\(\)\)/);
  assert.strictEqual((ecran.match(/this\.boutonsAction\(\)/g) || []).length, 1);

  // Les titres figes du HTML se traduisent au maquis.
  assert.match(html, /id="titre-ecran-achats"/);
  assert.match(ecran, /Achats de boissons et stock du bar/);
  assert.match(ecran, /Achats de boissons deja enregistres/);

  // L etat vide ne renvoie plus vers un bouton qui n existe pas au maquis.
  assert.match(ecran, /Aucun achat de boissons enregistre\. Cliquez sur « Achat de boissons »/);
  assert.doesNotMatch(ecran, /texte: 'Aucun achat enregistre\. Cliquez sur Nouvel achat\.'/);
});

test('la saisie d une entree de boissons ne parle ni d article ni de plats', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const racine = path.join(__dirname, '..', 'src', 'rendu');
  const ecran = fs.readFileSync(path.join(racine, 'achats.js'), 'utf8');
  const commun = fs.readFileSync(path.join(racine, 'commun.js'), 'utf8');

  // Le bouton de la boite « Aucune boisson » proposait de creer un article.
  assert.match(ecran, /texte: 'Creer une boisson'/);

  // Vocabulaire du formulaire de saisie.
  assert.match(ecran, /maquis \? 'Achat de boissons' : 'Nouvel achat de marchandise'/);
  assert.match(ecran, /maquis \? 'Boisson' : 'Article'/);
  assert.match(ecran, /maquis \? 'Bon de livraison' : 'Document'/);
  assert.match(ecran, /Valider l achat et le stock/);
  assert.match(ecran, /Choisissez une boisson\./);

  // Un casier ne contient pas des plats : bouteilles et casiers au maquis.
  assert.match(ecran, /motUnite\(unite, quantite = 1\)/);
  assert.match(ecran, /'casiers' : 'casier'/);
  assert.match(ecran, /'bouteilles' : 'bouteille'/);
  assert.doesNotMatch(ecran, /motPieces\(\)/);

  // formaterStock sait desormais qu une boisson se compte en bouteilles.
  assert.match(commun, /function libelleUnite\(unite, quantite = 1, article = null\)/);
  assert.match(commun, /libelleUnite\('piece', Math\.abs\(stock\), article\)/);
});

test('la boite Aucune boisson ne propose jamais de reclasser un plat', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'achats.js'), 'utf8');

  // Offrir de « classer en boisson » une brochette n a aucun sens : l ecran
  // ne receptionne que des boissons deja creees.
  assert.doesNotMatch(ecran, /Classer en boisson/);
  assert.doesNotMatch(ecran, /candidats/);
  assert.match(ecran, /Aucune boisson enregistree/);
  assert.match(ecran, /Cet ecran n achete que des boissons deja creees/);
  assert.match(ecran, /Vos familles de bar sont : /);
});

test('l ecran Boissons emploie un seul mot pour l operation : achat', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'achats.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'app.js'), 'utf8');

  assert.match(ecran, /texte: maquis \? 'Achat de boissons' : 'Nouvel achat'/);
  assert.match(app, /'Boissons - achats et stock'/);

  // « Livraison » ne subsiste que pour nommer le document papier.
  const visible = ecran.replace(/'Bon de livraison'/g, '').replace(/numero facture \/ bon livraison/g, '');
  // Seules les chaines affichees comptent : les commentaires du code peuvent
  // encore raconter l histoire du changement.
  const restes = (visible.match(/'[^']*'/g) || []).filter((m) => /[Ll]ivraison|[Ll]ivre /.test(m));
  assert.deepStrictEqual(restes, [], 'texte visible encore en « livraison » : ' + restes.join(' | '));
});

test('reconnaitre une famille de bar malgre le pluriel et les accents', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'app.js'), 'utf8');

  // App vit dans commun.js : on ne charge ici que les fonctions de famille.
  const bac = {
    console,
    document: { body: { dataset: {} } },
    App: { parametres: { 'restaurant.familles_bar': 'Bieres, Sucreries, Boissons, Eaux' } },
  };
  bac.globalThis = bac;
  vm.createContext(bac);
  const debut = code.indexOf('function famillesBar');
  vm.runInContext(code.slice(debut, code.indexOf('function appliquerActivite')), bac);

  const est = (famille) => vm.runInContext(
    'estBoisson(' + JSON.stringify({ categorie: famille }) + ')', bac
  );

  // Le cas qui bloquait : « Boisson » au singulier, « Bière » avec accent.
  assert.ok(est('Boissons'));
  assert.ok(est('Boisson'));
  assert.ok(est('Bieres'));
  assert.ok(est('Biere'));
  assert.ok(est('Bière'));
  assert.ok(est(' bieres '));
  assert.ok(est('Sucrerie'));

  // Et ce qui n en est pas reste dehors.
  assert.ok(!est('Brouchette'));
  assert.ok(!est('Grillades'));
  assert.ok(!est(''));
});

test('creer une boisson depuis la boite vide enchaine sur l achat', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'achats.js'), 'utf8');

  assert.match(ecran, /const creee = await this\.nouvelArticle\(\);/);
  assert.match(ecran, /if \(creee && this\.articles\.length > 0\) await this\.nouveau\(\);/);
  // nouvelArticle doit rendre la boisson creee pour que l enchainement marche.
  assert.match(ecran, /if \(!cree\) return null;/);
  // Sur Windows le depot peut etre en CRLF : on compare sans les retours.
  assert.ok(ecran.replace(/\s+/g, ' ').includes('await this.charger(); return cree;'));
});
