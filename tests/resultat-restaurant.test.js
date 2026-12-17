'use strict';

/* Le vrai benefice d'un maquis.
   La marge classique (prix de vente moins prix d'achat de l'article) ne vaut
   que pour ce qui passe par le stock : les boissons. Un plat n'a pas de prix
   d'achat a l'unite, la cuisine achete des vivres en vrac au marche. Compter
   le prix entier du plat comme un benefice gonfle le resultat et les depenses
   de marche n'etaient soustraites nulle part.

   Ces tests figent le calcul honnete :
       chiffre d'affaires net
     - cout d'achat des marchandises vendues
     - depenses de marche validees
     = resultat. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const fournisseurs = require('../src/donnees/fournisseurs');
const caisse = require('../src/donnees/caisse');
const achats = require('../src/donnees/achats');
const ventes = require('../src/donnees/ventes');
const depenses = require('../src/donnees/depenses');
const tableauDeBord = require('../src/donnees/tableau-de-bord');
const { jour } = require('../src/metier/horodatage');

/** Un maquis : une biere suivie en stock, un plat sans prix d'achat. */
function maquis() {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  const brasseur = fournisseurs.creer(base, { nom: 'Brasserie' });
  const biere = articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 0,
  });
  articles.creer(base, {
    reference: 'ATT', designation: 'Attieke poisson', categorie: 'Plats', prixUnitaire: 2500,
    stock: 0, suiviStock: false,
  });
  achats.enregistrer(base, {
    fournisseurId: brasseur.id,
    dateAchat: jour(),
    modeReglement: 'credit',
    utilisateurId: patron.id,
    lignes: [{ articleId: biere.id, quantite: 24, prixAchatUnitaire: 650 }],
  });
  caisse.ouvrir(base, { fondOuverture: 50000, utilisateurId: patron.id });
  return { base, patron };
}

test('le resultat du jour soustrait les achats de boissons et les depenses de marche', () => {
  const { base, patron } = maquis();

  // 10 bieres a 1000 (achetees 650) et 4 plats a 2500 : 20 000 de CA.
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 10 }, { reference: 'ATT', quantite: 4 }],
    paiement: { mode: 'especes', montantRecu: 20000 },
    utilisateurId: patron.id,
  });
  // Le marche du matin : 6 000 de vivres, 2 000 de gaz.
  depenses.enregistrer(base, {
    montant: 8000,
    libelle: 'tomates gombo',
    modeReglement: 'especes',
    utilisateurId: patron.id,
    lignes: [{ poste: 'vivres', montant: 6000 }, { poste: 'energie', montant: 2000 }],
  });

  const r = tableauDeBord.resultatPeriode(base, { du: jour() });

  assert.equal(r.chiffreAffaires, 20000);
  assert.equal(r.coutMarchandises, 6500, 'les 10 bieres ont coute 650 piece');
  assert.equal(r.depenses.total, 8000);
  assert.equal(r.depenses.matiere, 6000);
  assert.equal(r.depenses.fonctionnement, 2000);
  assert.equal(r.resultat, 5500, '20 000 - 6 500 - 8 000');
  assert.equal(r.taux, 27.5);
});

test('un plat sans prix d achat ne passe plus pour du benefice pur', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'ATT', quantite: 4 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: patron.id,
  });

  const tableau = tableauDeBord.lire(base, { date: jour() });
  // L'ancienne marge annonce toujours 10 000 de benefice sur 10 000 de ventes.
  assert.equal(tableau.rentabilite.margeNette, 10000);
  // Le resultat, lui, voit la part de chiffre d'affaires sans cout connu.
  assert.equal(tableau.resultat.ventesSansCoutAchat, 10000);
  assert.equal(tableau.resultat.resultat, 10000, 'sans depense saisie, rien n est encore deduit');

  depenses.enregistrer(base, {
    montant: 7000,
    libelle: 'poisson',
    modeReglement: 'especes',
    utilisateurId: patron.id,
  });
  const apres = tableauDeBord.lire(base, { date: jour() });
  assert.equal(apres.resultat.resultat, 3000, 'le marche du jour pese enfin sur le resultat');
  assert.equal(apres.rentabilite.margeNette, 10000, 'la marge article reste ce qu elle est');
});

test('le resultat du mois accompagne celui du jour', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 2000 },
    utilisateurId: patron.id,
  });
  const tableau = tableauDeBord.lire(base, { date: jour() });
  assert.ok(tableau.proprietaire.resultatMois, 'le mois doit porter son resultat');
  assert.equal(tableau.proprietaire.resultatMois.resultat, 2000 - 1300);
});

test('une boutique garde sa marge article intacte', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 4 }],
    paiement: { mode: 'carte' },
    utilisateurId: patron.id,
  });
  const tableau = tableauDeBord.lire(base, { date: jour() });
  assert.equal(tableau.rentabilite.margeNette, 1400, '4 x (1000 - 650)');
  assert.equal(tableau.resultat.ventesSansCoutAchat, 0);
});

/* --- Onglet « Boissons » ----------------------------------------------------
   Au maquis, l'onglet Achats ne doit montrer que ce qui passe par le stock. */
const RENDU = (nom) => fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', nom), 'utf8');

test('au maquis, l onglet Achats s appelle Boissons et ne montre que les boissons', () => {
  const app = RENDU('app.js');
  assert.match(app, /function estBoisson/, 'il faut savoir reconnaitre une boisson');
  assert.match(app, /restaurant\.familles_bar/, 'la liste des familles de bar est reglable');
  assert.match(app, /restaurant \? 'Boissons' : 'Achats'/);

  const achatsRendu = RENDU('achats.js');
  assert.match(achatsRendu, /articles\.filter\(estBoisson\)/,
    'les plats n ont rien a faire dans une reception de stock');
});

test('le tableau de bord du maquis affiche le resultat a la place de la marge', () => {
  const bord = RENDU('tableau-bord.js');
  assert.match(bord, /Resultat du jour/);
  assert.match(bord, /Resultat du mois/);
  assert.match(bord, /dont matiere/);
  assert.match(bord, /dont fonctionnement/);
});

test('un retour client se retire du chiffre d affaires ET du cout', () => {
  const { ouvrir } = require('../src/donnees/base');
  const utilisateurs = require('../src/donnees/utilisateurs');
  const articles = require('../src/donnees/articles');
  const fournisseurs = require('../src/donnees/fournisseurs');
  const caisse = require('../src/donnees/caisse');
  const achats = require('../src/donnees/achats');
  const ventes = require('../src/donnees/ventes');
  const tableauBord = require('../src/donnees/tableau-de-bord');
  const clotures = require('../src/donnees/clotures');

  const base = ouvrir(':memory:');
  const admin = utilisateurs.creer(base, {
    identifiant: 'admin', nom: 'Administrateur', role: 'administrateur', motDePasse: 'secret123',
  });
  const depot = fournisseurs.creer(base, { nom: 'Depot Solibra' });
  const flag = articles.creer(base, {
    reference: 'FLAG', designation: 'Flag', categorie: 'Bieres', prixUnitaire: 1000, stock: 0,
  });
  const jour = new Date().toISOString().slice(0, 10);

  achats.enregistrer(base, {
    fournisseurId: depot.id, dateAchat: jour, modeReglement: 'credit', utilisateurId: admin.id,
    lignes: [{ articleId: flag.id, uniteAchat: 'piece', quantite: 10, prixAchatUnitaire: 600 }],
  });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: admin.id });
  const vente = ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 5 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
    utilisateurId: admin.id,
  });
  const ligneId = base.prepare('SELECT id FROM lignes_vente WHERE vente_id = ?').get(vente.id).id;

  // Le client rend 2 bouteilles sur 5 : il reste 3 x 1000 vendues, 3 x 600 achetees.
  ventes.retourner(base, {
    venteId: vente.id,
    lignes: [{ ligneVenteId: ligneId, quantite: 2 }],
    modeRemboursement: 'especes',
    utilisateurId: admin.id,
  });

  const bord = tableauBord.resultatPeriode(base, { du: jour });
  assert.equal(bord.chiffreAffaires, 3000, 'le CA se lit apres retour');
  assert.equal(bord.coutMarchandises, 1800, 'le cout aussi : sinon le retour est compte deux fois');
  assert.equal(bord.resultat, 1200);

  const vue = clotures.apercu(base, { du: jour, au: jour });
  assert.equal(vue.ventesPeriode, 3000, 'la cloture ne garde pas une recette rendue au client');
  assert.equal(vue.coutMarchandises, 1800);
  assert.equal(vue.resultat, 1200);

  // Les deux ecrans doivent donner le meme resultat, c'est le point entier.
  assert.equal(bord.resultat, vue.resultat);
});
