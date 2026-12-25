'use strict';

/* Verification des chiffres du tableau de bord pour un maquis.
   Un plat ne se stocke pas : son cout vient de sa fiche - tant de poisson,
   tant d'attieke. Deux pieges demeurent : la matiere payee deux fois (en
   depense ET par la fiche), et les plats comptes comme ruptures de stock. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const cuisine = require('../src/donnees/cuisine');
const ventes = require('../src/donnees/ventes');
const caisse = require('../src/donnees/caisse');
const depensesDonnees = require('../src/donnees/depenses');
const achats = require('../src/donnees/achats');
const fournisseurs = require('../src/donnees/fournisseurs');
const tableauDeBord = require('../src/donnees/tableau-de-bord');
const clotures = require('../src/donnees/clotures');

/**
 * Un maquis avec un plat a la carte et le poisson qu'il consomme.
 * `coutPortion` est le prix d'un poisson : la fiche en met un par portion,
 * donc la matiere d'une portion vaut exactement ce prix.
 */
function maquis({ coutPortion = null } = {}) {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  const plat = articles.creer(base, {
    reference: 'ATT', designation: 'Attieke poisson', prixUnitaire: 2500,
    categorie: 'Plats', suiviStock: false,
  });
  caisse.ouvrir(base, { fondOuverture: 50000, utilisateurId: 1 });

  const poisson = cuisine.creerMatiere(base, { nom: 'Poisson', unite: 'piece' });
  if (coutPortion !== null) {
    cuisine.approvisionner(base, { matiereId: poisson.id, quantite: 20, prixUnitaire: coutPortion });
    cuisine.enregistrerFiche(base, {
      articleId: plat.id,
      lignes: [{ matiereId: poisson.id, quantite: 1 }],
    });
  }
  return { base, plat, poisson };
}

test('les plats servis a la demande ne sont pas des ruptures de stock', () => {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  for (const nom of ['Attieke', 'Poulet', 'Poisson', 'Alloco', 'Garba']) {
    articles.creer(base, {
      reference: nom.slice(0, 3).toUpperCase(), designation: nom,
      prixUnitaire: 2000, categorie: 'Plats', suiviStock: false,
    });
  }
  articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000,
    categorie: 'Bieres', stock: 24, seuilAlerte: 6,
  });
  articles.creer(base, {
    reference: 'SUC', designation: 'Coca', prixUnitaire: 1000,
    categorie: 'Sucreries', stock: 3, seuilAlerte: 6,
  });

  const vue = tableauDeBord.lire(base);
  // Un plat prepare a la demande a un stock de 0 en permanence : l'annoncer
  // en rupture donnait « 5 articles manquants » sur une carte bien servie.
  assert.equal(vue.stock.rupture, 0);
  assert.equal(vue.stock.valorisation.articlesSousSeuil, 1);
  // Le compteur et la liste doivent dire la meme chose.
  assert.deepEqual(vue.stock.alertes.map((a) => a.designation), ['Coca']);
  base.close();
});

test('un plat dont le stock est suivi redevient une vraie alerte', () => {
  const { base, plat } = maquis();
  // Cas rare mais permis : un plat vendu en bocal, que le patron compte
  // vraiment. S'il allume le suivi, l'alerte doit revenir.
  articles.modifier(base, plat.id, { ...plat, seuilAlerte: 5, suiviStock: true, stock: 2 });

  const vue = tableauDeBord.lire(base);
  assert.equal(vue.stock.valorisation.articlesSousSeuil, 1);
  assert.deepEqual(vue.stock.alertes.map((a) => a.designation), ['Attieke poisson']);
  base.close();
});

test('la matiere de la cuisine payee deux fois est signalee', () => {
  // Le patron renseigne la fiche du plat (un poisson a 900)...
  const { base } = maquis({ coutPortion: 900 });
  // ... ET passe son marche du matin en depense.
  depensesDonnees.enregistrer(base, { montant: 18000, libelle: 'vivres marche', utilisateurId: 1 });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'ATT', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 25000 },
    utilisateurId: 1,
  });

  const r = tableauDeBord.lire(base).resultat;
  assert.equal(r.chiffreAffaires, 25000);
  assert.equal(r.coutMarchandises, 9000, '10 portions a 900');
  assert.equal(r.depenses.matiere, 18000);

  // Le logiciel ne corrige aucun montant : il nomme le probleme.
  assert.ok(r.matiereDeuxFois, 'le double comptage doit etre signale');
  assert.equal(r.matiereDeuxFois.coutPlats, 9000);
  assert.equal(r.matiereDeuxFois.depensesMatiere, 18000);
  base.close();
});

test('une seule methode a la fois : aucune alerte, et le resultat est juste', () => {
  // Methode 1 : le marche en depense, pas de prix d achat sur les plats.
  const a = maquis();
  depensesDonnees.enregistrer(a.base, { montant: 18000, libelle: 'vivres marche', utilisateurId: 1 });
  ventes.enregistrer(a.base, {
    lignes: [{ reference: 'ATT', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 25000 },
    utilisateurId: 1,
  });
  const r1 = tableauDeBord.lire(a.base).resultat;
  assert.equal(r1.matiereDeuxFois, null);
  assert.equal(r1.resultat, 25000 - 18000, 'le marche seul');
  a.base.close();

  // Methode 2 : le prix d achat par portion, pas de depense matiere.
  const b = maquis({ coutPortion: 900 });
  ventes.enregistrer(b.base, {
    lignes: [{ reference: 'ATT', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 25000 },
    utilisateurId: 1,
  });
  const r2 = tableauDeBord.lire(b.base).resultat;
  assert.equal(r2.matiereDeuxFois, null);
  assert.equal(r2.resultat, 25000 - 9000, 'le cout par portion seul');
  b.base.close();
});

test('seule la cuisine declenche l alerte, pas les boissons du bar', () => {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, categorie: 'Bieres',
  });
  const f = fournisseurs.creer(base, { nom: 'Brasserie' });
  caisse.ouvrir(base, { fondOuverture: 50000, utilisateurId: 1 });
  achats.enregistrer(base, {
    fournisseurId: f.id,
    lignes: [{ reference: 'BIE', quantite: 24, prixAchatUnitaire: 650, uniteAchat: 'piece' }],
    reglement: { mode: 'especes', montant: 0 },
    utilisateurId: 1,
  });
  depensesDonnees.enregistrer(base, { montant: 5000, libelle: 'condiments', utilisateurId: 1 });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'BIE', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 10000 },
    utilisateurId: 1,
  });

  const r = tableauDeBord.lire(base).resultat;
  // Les bieres passent par Achats : leur cout n'a rien a voir avec le marche.
  assert.equal(r.matiereDeuxFois, null);
  assert.equal(tableauDeBord.coutMatierePlats(base, r.du, r.au), 0);
  base.close();
});

test('la cloture signale le meme double comptage que le tableau de bord', () => {
  const { base } = maquis({ coutPortion: 900 });
  depensesDonnees.enregistrer(base, { montant: 18000, libelle: 'vivres marche', utilisateurId: 1 });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'ATT', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 25000 },
    utilisateurId: 1,
  });

  const vue = tableauDeBord.lire(base);
  const apercu = clotures.apercu(base, { du: vue.date, au: vue.date });
  assert.ok(apercu.matiereDeuxFois, 'les deux ecrans doivent dire la meme chose');
  assert.equal(apercu.matiereDeuxFois.coutPlats, vue.resultat.matiereDeuxFois.coutPlats);
  assert.equal(apercu.matiereDeuxFois.depensesMatiere, vue.resultat.matiereDeuxFois.depensesMatiere);
  base.close();
});

test('les chiffres d une journee de bar restent exacts', () => {
  const base = ouvrir(':memory:');
  articles.creer(base, { reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000, categorie: 'Bieres' });
  const f = fournisseurs.creer(base, { nom: 'Brasserie' });
  caisse.ouvrir(base, { fondOuverture: 10000, utilisateurId: 1 });
  achats.enregistrer(base, {
    fournisseurId: f.id,
    lignes: [{ reference: 'BIE', quantite: 24, prixAchatUnitaire: 650, uniteAchat: 'piece' }],
    reglement: { mode: 'especes', montant: 0 },
    utilisateurId: 1,
  });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'BIE', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 10000 },
    utilisateurId: 1,
  });

  const vue = tableauDeBord.lire(base);
  assert.equal(vue.ventes.total, 10000);
  assert.equal(vue.ventes.nombre, 1);
  assert.equal(vue.rentabilite.coutRevient, 6500, '10 bieres a 650');
  assert.equal(vue.rentabilite.margeNette, 3500);
  assert.equal(vue.rentabilite.tauxMarge, 35);
  assert.equal(vue.resultat.resultat, 3500);
  // 14 bouteilles restantes.
  assert.equal(vue.stock.valorisation.valeurAchat, 14 * 650);
  assert.equal(vue.stock.valorisation.valeurVente, 14 * 1000);
  assert.deepEqual(vue.topArticles.map((a) => a.designation), ['Biere 66']);
  base.close();
});

test('les deux ecrans annoncent le double comptage a l utilisateur', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const lire = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', f), 'utf8');

  for (const fichier of ['tableau-bord.js', 'clotures.js']) {
    const rendu = lire(fichier);
    assert.match(rendu, /matiereDeuxFois/, fichier + ' doit afficher l alerte');
    assert.match(rendu, /comptee deux fois/, fichier + ' doit nommer le probleme');
  }
  // Le message « journee negative » ne doit plus masquer la vraie cause.
  assert.match(lire('tableau-bord.js'),
    /!jour\.matiereDeuxFois && jour\.resultat < 0/);
});
