'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const fournisseurs = require('../src/donnees/fournisseurs');
const caisse = require('../src/donnees/caisse');
const achats = require('../src/donnees/achats');
const ventes = require('../src/donnees/ventes');
const benefices = require('../src/donnees/benefices');

test('le rapport benefices affiche seulement les articles achetes puis vendus', () => {
  const base = ouvrir(':memory:');
  const admin = utilisateurs.creer(base, {
    identifiant: 'admin', nom: 'Administrateur', role: 'administrateur', motDePasse: 'secret123',
  });
  const fournisseur = fournisseurs.creer(base, { nom: 'Grossiste Profit' });
  const vendu = articles.creer(base, { reference: 'VENDU', designation: 'Article vendu', prixUnitaire: 1500, stock: 0 });
  const nonVendu = articles.creer(base, { reference: 'DORMANT', designation: 'Article dormant', prixUnitaire: 900, stock: 0 });

  const achat = achats.enregistrer(base, {
    fournisseurId: fournisseur.id,
    dateAchat: '2026-09-20',
    referenceDocument: 'FAC-PROFIT',
    modeReglement: 'credit',
    utilisateurId: admin.id,
    lignes: [
      { articleId: vendu.id, uniteAchat: 'piece', quantite: 10, prixAchatUnitaire: 1000 },
      { articleId: nonVendu.id, uniteAchat: 'piece', quantite: 5, prixAchatUnitaire: 600 },
    ],
  });

  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: admin.id });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'VENDU', quantite: 3 }],
    paiement: { mode: 'carte' },
    utilisateurId: admin.id,
  });

  const rapport = benefices.lister(base);
  assert.equal(rapport.facturesDisponibles.length, 1);
  assert.equal(rapport.facturesDisponibles[0].id, achat.id);
  assert.equal(rapport.resume.factures, 1);
  assert.equal(rapport.resume.lignes, 1);
  assert.equal(rapport.resume.chiffreAffaires, 4500);
  assert.equal(rapport.resume.coutAchat, 3000);
  assert.equal(rapport.resume.benefice, 1500);
  assert.equal(rapport.resume.margePourcent, 33.3);

  assert.equal(rapport.factures[0].achatId, achat.id);
  assert.equal(rapport.factures[0].numero, achat.numero);
  assert.equal(rapport.factures[0].lignes.length, 1);
  assert.equal(rapport.factures[0].lignes[0].reference, 'VENDU');
  assert.equal(rapport.factures[0].lignes[0].quantiteStockVendue, 3);
  assert.equal(rapport.factures[0].lignes[0].benefice, 1500);
});

test('le rapport benefices peut etre limite a une facture choisie', () => {
  const base = ouvrir(':memory:');
  const admin = utilisateurs.creer(base, {
    identifiant: 'admin', nom: 'Administrateur', role: 'administrateur', motDePasse: 'secret123',
  });
  const fournisseur = fournisseurs.creer(base, { nom: 'Grossiste Selection' });
  const articleA = articles.creer(base, { reference: 'SEL-A', designation: 'Article selection A', prixUnitaire: 2000, stock: 0 });
  const articleB = articles.creer(base, { reference: 'SEL-B', designation: 'Article selection B', prixUnitaire: 3000, stock: 0 });

  const achatVendu = achats.enregistrer(base, {
    fournisseurId: fournisseur.id,
    dateAchat: '2026-09-20',
    referenceDocument: 'FAC-VENDUE',
    modeReglement: 'credit',
    utilisateurId: admin.id,
    lignes: [{ articleId: articleA.id, uniteAchat: 'piece', quantite: 4, prixAchatUnitaire: 1200 }],
  });
  const achatSansVente = achats.enregistrer(base, {
    fournisseurId: fournisseur.id,
    dateAchat: '2026-09-21',
    referenceDocument: 'FAC-NON-VENDUE',
    modeReglement: 'credit',
    utilisateurId: admin.id,
    lignes: [{ articleId: articleB.id, uniteAchat: 'piece', quantite: 4, prixAchatUnitaire: 1800 }],
  });

  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: admin.id });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'SEL-A', quantite: 2 }],
    paiement: { mode: 'carte' },
    utilisateurId: admin.id,
  });

  const global = benefices.lister(base);
  assert.deepEqual(new Set(global.facturesDisponibles.map((f) => f.id)), new Set([achatVendu.id, achatSansVente.id]));
  assert.equal(global.factures.length, 1);
  assert.equal(global.factures[0].achatId, achatVendu.id);

  const selectionVendue = benefices.lister(base, { achatId: achatVendu.id });
  assert.equal(selectionVendue.selection.achatId, achatVendu.id);
  assert.equal(selectionVendue.factures.length, 1);
  assert.equal(selectionVendue.factures[0].numero, achatVendu.numero);
  assert.equal(selectionVendue.resume.benefice, 1600);

  const selectionSansVente = benefices.lister(base, { achatId: achatSansVente.id });
  assert.equal(selectionSansVente.selection.achatId, achatSansVente.id);
  assert.equal(selectionSansVente.factures.length, 0);
  assert.equal(selectionSansVente.resume.lignes, 0);
  assert.deepEqual(new Set(selectionSansVente.facturesDisponibles.map((f) => f.id)), new Set([achatVendu.id, achatSansVente.id]));
});

test('au maquis, l ecran dit qu il ne couvre que les boissons et renvoie vers le tableau de bord', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'benefices.js'), 'utf8');

  assert.match(ecran, /modeActivite\(\) === 'restaurant'/,
    'l avertissement ne doit paraitre qu au maquis');
  assert.match(ecran, /ne couvre que les boissons/);
  assert.match(ecran, /ouvrirVue\('tableauBord'\)/,
    'le patron doit pouvoir sauter au resultat complet');

  // Le filtre porte sur la date des factures d achat, pas sur celle des ventes.
  assert.match(ecran, /texte: 'Facturees du'/);
  assert.ok(!ecran.includes("texte: 'Achats du'"), 'le libelle ambigu doit disparaitre');

  // Des colonnes dites en francais de tous les jours.
  for (const colonne of ['Achete', 'Deja vendu', 'Coute', 'Rapporte']) {
    assert.ok(ecran.includes("texte: '" + colonne + "'"), 'colonne manquante : ' + colonne);
  }
});

test('un plat sans facture d achat ne peut pas apparaitre dans les benefices', () => {
  const base = ouvrir(':memory:');
  const admin = utilisateurs.authentifier(base, 'CIV', 'CIV');
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: admin.id });
  articles.creer(base, {
    reference: 'KED', designation: 'Kedjenou', prixUnitaire: 6000, prixAchatPiece: 0,
    stock: 0, suiviStock: false, tauxTva: 18, categorie: 'Plats',
  });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'KED', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 12000 }, utilisateurId: admin.id,
  });

  const rapport = benefices.lister(base);
  assert.equal(rapport.factures.length, 0,
    'sans facture d achat, le plat n a pas de cout a opposer a sa vente');
  assert.equal(rapport.resume.chiffreAffaires, 0,
    'cet ecran ne doit pas compter un chiffre dont il ignore le cout');
  base.close();
});
