'use strict';

/* Trois demandes de la salle, figees ici.

   1. Le prix se change pendant la vente. Le prix de la carte n'est pas
      toujours celui qu'on encaisse : geste commercial, prix du jour, fin de
      soiree. La caisse obeit, et garde le prix de la carte a cote.
   2. On vend la moitie d'un plat : moitie du prix, moitie de la matiere.
   3. Fermer la caisse remet le compteur du service a zero. Plusieurs
      caissieres se relaient en demi-journees : chacune doit comparer son
      tiroir a ce qu'elle a encaisse, elle. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const notes = require('../src/donnees/notes');
const cuisine = require('../src/donnees/cuisine');
const prixLigne = require('../src/metier/prix-ligne');
const tableauBord = require('../src/donnees/tableau-de-bord');
const { jour, horodater } = require('../src/metier/horodatage');

function maquis() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant', 'restaurant.familles_bar': 'Bieres' });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  const plat = articles.creer(base, {
    reference: 'ATT', designation: 'Attieke poisson', categorie: 'Plats', prixUnitaire: 2500,
  });
  articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 48,
  });
  const poisson = cuisine.creerMatiere(base, { nom: 'Poisson', unite: 'piece', prixUnitaire: 900 });
  cuisine.enregistrerFiche(base, {
    articleId: plat.id, lignes: [{ matiereId: poisson.id, quantite: 1 }],
  });
  cuisine.approvisionner(base, {
    matiereId: poisson.id, quantite: 20, prixUnitaire: 900, utilisateurId: patron.id,
  });

  // Un plat dont la matiere se pese : la demi-part s'y lit au gramme pres.
  const braise = articles.creer(base, {
    reference: 'BRA', designation: 'Poulet braise', categorie: 'Plats', prixUnitaire: 3000,
  });
  const poulet = cuisine.creerMatiere(base, { nom: 'Poulet', unite: 'kg', prixUnitaire: 2000 });
  cuisine.enregistrerFiche(base, {
    articleId: braise.id, lignes: [{ matiereId: poulet.id, quantite: 0.4 }],
  });
  cuisine.approvisionner(base, {
    matiereId: poulet.id, quantite: 10, prixUnitaire: 2000, utilisateurId: patron.id,
  });

  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  return { base, patron, plat, poisson, braise, poulet };
}

const stockPoisson = (base, id) =>
  cuisine.listerMatieres(base).find((m) => m.id === id).stock;

/* --- Le calcul du prix ------------------------------------------------------ */

test('la demi-portion arrondit au franc superieur', () => {
  // 2 500 / 2 tombe juste, mais 1 575 / 2 non : on ne rend pas 0,5 F, et
  // arrondir vers le bas ferait perdre un franc a chaque demi-assiette.
  assert.equal(prixLigne.prixApplique(2500, { demi: true }), 1250);
  assert.equal(prixLigne.prixApplique(1575, { demi: true }), 788);
});

test('le prix tape gagne sur tout le reste', () => {
  assert.equal(prixLigne.prixApplique(2500, { prixUnitaire: 2000 }), 2000);
  assert.equal(prixLigne.prixApplique(2500, { prixUnitaire: 2000, demi: true }), 2000);
  assert.equal(prixLigne.prixApplique(2500, {}), 2500);
  // Zero est un prix : une assiette offerte se saisit, elle ne se devine pas.
  assert.equal(prixLigne.prixApplique(2500, { prixUnitaire: 0 }), 0);
});

/* --- Sur une table ---------------------------------------------------------- */

test('la caissiere change le prix d une ligne deja posee', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'FLAG', quantite: 2, utilisateurId: patron.id });
  const ligne = notes.lire(base, table.id).lignes[0];

  const apres = notes.changerPrix(base, table.id, ligne.id, 800);
  assert.equal(apres.lignes[0].prixUnitaire, 800);
  assert.equal(apres.lignes[0].prixCatalogue, 1000, 'le prix de la carte reste lisible');
  assert.equal(apres.lignes[0].prixModifie, true);
  assert.equal(apres.totalTtc, 1600);
  base.close();
});

test('une demi-assiette coute la moitie du prix', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 2', utilisateurId: patron.id });
  const apres = notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, demi: true, utilisateurId: patron.id,
  });

  assert.equal(apres.lignes[0].demi, true);
  assert.equal(apres.lignes[0].prixUnitaire, 1250);
  assert.equal(apres.totalTtc, 1250);
  // Le serveur doit lire « 1/2 » sur l'addition.
  assert.match(apres.lignes[0].designationServie, /^1\/2 /);
  base.close();
});

test('la demi-part ne prend que la moitie de la matiere pesee', () => {
  const { base, patron, poulet } = maquis();
  const avant = stockPoisson(base, poulet.id);
  const table = notes.ouvrir(base, { libelle: 'Table 2 bis', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'BRA', quantite: 1, demi: true, utilisateurId: patron.id,
  });
  assert.equal(stockPoisson(base, poulet.id), avant - 0.2, '200 g au lieu de 400');
  base.close();
});

test('une demi-part ne prend qu un demi-poisson au magasin', () => {
  // Le cuisinier partage le poisson entre deux assiettes : le compteur doit
  // le dire. Sur 15 poissons, vendre une demi-part en laisse 14,5, pas 14,
  // sinon la caisse mange une demi-matiere a chaque demi-assiette.
  const { base, patron, poisson } = maquis();
  const avant = stockPoisson(base, poisson.id);
  const table = notes.ouvrir(base, { libelle: 'Table 2 ter', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, demi: true, utilisateurId: patron.id,
  });
  assert.equal(stockPoisson(base, poisson.id), avant - 0.5);

  // Et deux demi-assiettes prennent un poisson : la demie se cumule juste.
  const autre = notes.ouvrir(base, { libelle: 'Table 2 quater', utilisateurId: patron.id });
  notes.ajouterLigne(base, autre.id, {
    reference: 'ATT', quantite: 2, demi: true, utilisateurId: patron.id,
  });
  assert.equal(stockPoisson(base, poisson.id), avant - 1.5);
  base.close();
});

test('basculer une ligne en demi rend la moitie de la matiere', () => {
  const { base, patron, poisson } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 3', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'ATT', quantite: 2, utilisateurId: patron.id });
  const pleine = stockPoisson(base, poisson.id);
  const ligne = notes.lire(base, table.id).lignes[0];

  const demie = notes.changerDemi(base, table.id, ligne.id, true);
  assert.equal(demie.lignes[0].prixUnitaire, 1250);
  assert.equal(demie.totalTtc, 2500);
  assert.equal(stockPoisson(base, poisson.id), pleine + 1, 'deux demi-parts rendent un poisson');

  // Et l'inverse : revenir en assiette entiere reprend la matiere.
  const entiere = notes.changerDemi(base, table.id, ligne.id, false);
  assert.equal(entiere.lignes[0].prixUnitaire, 2500);
  assert.equal(stockPoisson(base, poisson.id), pleine);
  base.close();
});

test('une demi-assiette et une entiere restent deux lignes distinctes', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 4', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'ATT', quantite: 1, utilisateurId: patron.id });
  const apres = notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, demi: true, utilisateurId: patron.id,
  });
  assert.equal(apres.lignes.length, 2);
  assert.equal(apres.totalTtc, 2500 + 1250);
  base.close();
});

/* --- En vente directe ------------------------------------------------------- */

test('la vente directe accepte le prix tape et la demi-part', () => {
  const { base, patron, poulet } = maquis();
  const avant = stockPoisson(base, poulet.id);
  const vente = ventes.enregistrer(base, {
    lignes: [
      { reference: 'BRA', quantite: 1, demi: true },
      { reference: 'FLAG', quantite: 1, prixUnitaire: 700 },
    ],
    paiement: { mode: 'especes', montantRecu: 2500 },
    utilisateurId: patron.id,
  });

  assert.equal(vente.panier.totalTtc, 1500 + 700);
  const lignes = base
    .prepare('SELECT designation, prix_unitaire, prix_catalogue, demi FROM lignes_vente WHERE vente_id = ? ORDER BY id')
    .all(vente.id);
  assert.equal(lignes[0].designation, '1/2 Poulet braise');
  assert.equal(lignes[0].demi, 1);
  assert.equal(lignes[0].prix_catalogue, 3000);
  assert.equal(lignes[1].prix_unitaire, 700);
  assert.equal(lignes[1].prix_catalogue, 1000);
  assert.equal(stockPoisson(base, poulet.id), avant - 0.2);
  base.close();
});

/* --- La releve des caissieres ----------------------------------------------- */

test('fermer la caisse remet le compteur du service a zero', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 3 }],
    paiement: { mode: 'especes', montantRecu: 3000 },
    utilisateurId: patron.id,
  });
  caisse.fermer(base, { fondFermeture: 3000, utilisateurId: patron.id });

  // La caissiere de l'apres-midi prend la releve.
  const releve = caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  const neuf = ventes.cloture(base, jour(), { sessionId: releve.id, depuis: releve.ouverteLe });
  assert.equal(neuf.totalTtc, 0, 'elle part d une caisse neuve');
  assert.equal(neuf.nombreVentes, 0);
  assert.equal(ventes.journal(base, jour(), { sessionId: releve.id }).length, 0);

  // Mais le cumul de la maison n'est pas perdu pour autant.
  assert.equal(neuf.jourEntier.totalTtc, 3000);
  assert.equal(neuf.serviceEnCours, true);

  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 1 }],
    paiement: { mode: 'especes', montantRecu: 1000 },
    utilisateurId: patron.id,
  });
  const apres = ventes.cloture(base, jour(), { sessionId: releve.id, depuis: releve.ouverteLe });
  assert.equal(apres.totalTtc, 1000, 'son service a elle');
  assert.equal(apres.jourEntier.totalTtc, 4000, 'et la journee entiere pour la patronne');
  assert.equal(ventes.parServeur(base, jour(), { sessionId: releve.id })[0].total, 1000);
  base.close();
});

test('fermer la caisse suffit : le compteur tombe a zero sans attendre la suivante', () => {
  // Le defaut constate en salle : la caissiere fermait sa caisse et voyait
  // toujours le montant du jour a l'ecran. Une caisse fermee n'a plus de
  // service, donc plus rien a compter - c'est tout l'objet de la cloture.
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 2000 },
    utilisateurId: patron.id,
  });
  caisse.fermer(base, { fondFermeture: 2000, utilisateurId: patron.id });

  // Ce que le canal passe quand plus aucune session n'est ouverte.
  const ferme = { sessionId: -1, depuis: horodater() };
  const z = ventes.cloture(base, jour(), ferme);
  assert.equal(z.totalTtc, 0, 'plus rien au compteur');
  assert.equal(z.nombreVentes, 0);
  assert.equal(ventes.journal(base, jour(), ferme).length, 0);
  assert.deepEqual(ventes.parServeur(base, jour(), ferme), []);
  // Mais l'argent du jour n'est pas perdu de vue pour autant.
  assert.equal(z.jourEntier.totalTtc, 2000);
  assert.equal(ventes.cloture(base, jour()).totalTtc, 2000, 'la journee entiere reste lisible');
  base.close();
});

test('le tableau de bord distingue le jour entier et le service en cours', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 4 }],
    paiement: { mode: 'especes', montantRecu: 4000 },
    utilisateurId: patron.id,
  });

  const ouvert = tableauBord.lire(base).ventes;
  assert.equal(ouvert.total, 4000);
  assert.deepEqual(ouvert.service,
    { ouverte: true, nombre: 1, total: 4000, encaisse: 4000, credit: 0 });

  caisse.fermer(base, { fondFermeture: 4000, utilisateurId: patron.id });
  const ferme = tableauBord.lire(base).ventes;
  assert.equal(ferme.total, 4000, 'la journee de la maison ne bouge pas');
  assert.deepEqual(ferme.service,
    { ouverte: false, nombre: 0, total: 0, encaisse: 0, credit: 0 },
    'mais le service est a zero des la fermeture : c est ce que le tableau de bord montre en gros');
  base.close();
});

test('sans service precise, on relit bien toute la journee', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 2000 },
    utilisateurId: patron.id,
  });
  caisse.fermer(base, { fondFermeture: 2000, utilisateurId: patron.id });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 1 }],
    paiement: { mode: 'especes', montantRecu: 1000 },
    utilisateurId: patron.id,
  });

  const tout = ventes.cloture(base, jour());
  assert.equal(tout.totalTtc, 3000);
  assert.equal(tout.serviceEnCours, false);
  assert.equal(ventes.journal(base, jour()).length, 2);
  base.close();
});

test('le tableau de bord reflete la reserve de la cuisine', () => {
  // « Le tableau de bord doit etre a jour en fonction des onglets » : ce que
  // l'onglet Cuisine montre doit se retrouver ici, sinon le patron croit son
  // magasin plein alors que le cuisinier n'a plus de poisson.
  const cuisine = require('../src/donnees/cuisine');
  const { base, patron } = maquis();

  const avant = tableauBord.lire(base).cuisine;
  assert.equal(avant.matieres, 2, 'les deux matieres du maquis');
  assert.equal(avant.epuisees, 0);

  const poisson = cuisine.listerMatieres(base).find((m) => m.nom === 'Poisson');
  cuisine.declarerPerte(base, {
    matiereId: poisson.id, quantite: poisson.stock,
    motif: 'Panne de congelateur', utilisateurId: patron.id,
  });

  const apres = tableauBord.lire(base).cuisine;
  assert.equal(apres.epuisees, 1, 'la perte se voit tout de suite au tableau de bord');
  assert.ok(apres.valeurStock < avant.valeurStock, 'et la reserve vaut moins');
  base.close();
});

test('une base sans cuisine affiche quand meme son tableau de bord', () => {
  const { base } = maquis();
  base.exec('DROP TABLE matieres_cuisine');
  const d = tableauBord.lire(base);
  assert.deepEqual(d.cuisine, {
    matieres: 0, epuisees: 0, bientot: 0, valeurStock: 0, platsSansFiche: 0,
  });
  assert.ok(d.ventes, 'le reste du tableau de bord tient debout');
  base.close();
});
