'use strict';

/* Ce que la caissiere peut faire, et ce qu'elle ne peut pas.
 *
 * Deux regles de la maison :
 *  - en cuisine elle AJOUTE - le marche du jour, une matiere nouvelle - mais
 *    elle ne rectifie jamais un compteur de reserve : compter, declarer une
 *    perte, modifier ou retirer une matiere, regler une fiche, cela reste au
 *    patron et au gestionnaire de stock ;
 *  - son tableau de bord s'arrete aux ventes du jour, et l'onglet Benefices
 *    ne lui est pas ouvert.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const gestionnaires = new Map();
const chargerOriginal = Module._load;
Module._load = function (demande, parent, estPrincipal) {
  if (demande === 'electron') {
    return {
      ipcMain: {
        handle(nom, gestionnaire) { gestionnaires.set(nom, gestionnaire); },
      },
    };
  }
  return chargerOriginal(demande, parent, estPrincipal);
};

const { enregistrerCanaux } = require('../src/principal/canaux');
const { ouvrir: ouvrirBase, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const cuisine = require('../src/donnees/cuisine');

Module._load = chargerOriginal;

const racine = path.join(__dirname, '..');
const session = { utilisateur: null };
const bd = ouvrirBase(':memory:');
ecrireParametres(bd, { 'activite.mode': 'restaurant' });
enregistrerCanaux(bd, session);

const patron = utilisateurs.creer(bd, {
  identifiant: 'patron', nom: 'Patronne', role: 'administrateur', motDePasse: 'Maquis2026!',
});
const caissiere = utilisateurs.creer(bd, {
  identifiant: 'awa', nom: 'Awa', role: 'caissier', motDePasse: 'Service2026!',
});
const magasinier = utilisateurs.creer(bd, {
  identifiant: 'kone', nom: 'Kone', role: 'stock', motDePasse: 'Reserve2026!',
});

const plat = articles.creer(bd, {
  reference: 'ATT', designation: 'Attieke poisson', categorie: 'Plats', prixUnitaire: 2500,
});
const poisson = cuisine.creerMatiere(bd, { nom: 'Poisson', unite: 'piece' });

const appeler = (canal, argument) => {
  const gestionnaire = gestionnaires.get(canal);
  assert.ok(gestionnaire, 'Canal absent : ' + canal);
  return gestionnaire({}, argument);
};

async function reussir(canal, argument) {
  const reponse = await appeler(canal, argument);
  assert.equal(reponse.ok, true, canal + ' a echoue : ' + reponse.erreur);
  return reponse.valeur;
}

async function refuser(canal, argument) {
  const reponse = await appeler(canal, argument);
  assert.equal(reponse.ok, false, canal + ' aurait du etre refuse');
  return reponse.erreur;
}

const enTantQue = (utilisateur) => { session.utilisateur = utilisateur; };

/* --- Les droits eux-memes --------------------------------------------------- */

test('entrer du marche est ouvert au comptoir, rectifier ne l est pas', () => {
  const droits = (role) => utilisateurs.permissionsDuRole(role);

  for (const role of ['administrateur', 'gerant', 'caissier', 'stock']) {
    assert.ok(droits(role).includes('cuisine:entree'), role + ' entre le marche');
  }
  // Rectifier un compteur : le patron et le gestionnaire de stock, personne
  // d'autre. C'est la seule ecriture qui fait disparaitre de la marchandise
  // sans vente.
  assert.ok(droits('administrateur').includes('cuisine:corriger'));
  assert.ok(droits('stock').includes('cuisine:corriger'));
  assert.ok(!droits('caissier').includes('cuisine:corriger'), 'pas la caissiere');
  assert.ok(!droits('gerant').includes('cuisine:corriger'), 'pas le gerant non plus');
  assert.ok(!droits('comptable').includes('cuisine:corriger'));
});

test('la caissiere entre le marche et cree une matiere, mais ne touche a aucun compteur', async () => {
  enTantQue(patron);
  await reussir('caisse:ouvrir', { fondOuverture: 0 });

  enTantQue(caissiere);
  // Ce qu'elle doit pouvoir faire : voir, entrer le marche, declarer une
  // matiere nouvelle rapportee du marche.
  await reussir('cuisine:matieres', {});
  await reussir('cuisine:approvisionner', { matiereId: poisson.id, quantite: 10 });
  const gombo = await reussir('cuisine:creerMatiere', { nom: 'Gombo', unite: 'tas' });
  assert.equal(gombo.nom, 'Gombo');

  // Ce qu'elle ne doit jamais pouvoir faire.
  const interdits = [
    ['cuisine:corriger', { matiereId: poisson.id, stockReel: 2, motif: 'comptage du soir' }],
    ['cuisine:perte', { matiereId: poisson.id, quantite: 3, motif: 'pourri' }],
    ['cuisine:modifierMatiere', { id: poisson.id, seuilAlerte: 99 }],
    ['cuisine:archiverMatiere', { id: poisson.id, actif: false }],
    ['cuisine:enregistrerFiche', { articleId: plat.id, lignes: [{ matiereId: poisson.id, quantite: 1 }] }],
    ['cuisine:annuler', { mouvementId: 1, motif: 'erreur de saisie' }],
  ];
  for (const [canal, demande] of interdits) {
    assert.match(await refuser(canal, demande), /droit|permission|autoris/i,
      canal + ' doit etre refuse a la caissiere');
  }

  // Et la reserve n'a pas bouge d'un gramme pendant ces tentatives.
  assert.equal(cuisine.listerMatieres(bd).find((m) => m.id === poisson.id).stock, 10);
});

test('le gestionnaire de stock, lui, rectifie bien les compteurs', async () => {
  enTantQue(magasinier);
  const compte = await reussir('cuisine:corriger', {
    matiereId: poisson.id, stockReel: 8, motif: 'comptage de la reserve',
  });
  assert.equal(compte.matiere.stock, 8);
  await reussir('cuisine:perte', { matiereId: poisson.id, quantite: 1, motif: 'poisson gate' });
  assert.equal(cuisine.listerMatieres(bd).find((m) => m.id === poisson.id).stock, 7);
});

/* --- Le tableau de bord de la caissiere ------------------------------------- */

test('la caissiere ne recoit que les ventes du jour, pas les chiffres du patron', async () => {
  enTantQue(caissiere);
  const vu = await reussir('tableauDeBord:lire', {});

  assert.equal(vu.complet, false);
  assert.deepEqual(Object.keys(vu).sort(), ['caisse', 'complet', 'date', 'topArticles', 'ventes']);
  // Les montants du proprietaire ne sont meme pas envoyes a son ecran.
  for (const absent of ['proprietaire', 'resultat', 'rentabilite', 'stock', 'fournisseurs', 'achats']) {
    assert.equal(vu[absent], undefined, absent + ' ne doit pas partir vers le comptoir');
  }
  // Mais elle garde ce dont elle a besoin a son poste.
  assert.ok(vu.ventes.parMode, 'les ventes du jour par moyen de paiement');
  assert.ok(Object.prototype.hasOwnProperty.call(vu.caisse, 'ouverte'), 'l etat de sa caisse');
});

test('la patronne, elle, voit tout le tableau de bord', async () => {
  enTantQue(patron);
  const vu = await reussir('tableauDeBord:lire', {});
  assert.equal(vu.complet, true);
  assert.ok(vu.proprietaire, 'le mois, le benefice, la valeur du magasin');
  assert.ok(vu.resultat);
});

test('l onglet Benefices reste ferme a la caissiere', async () => {
  enTantQue(caissiere);
  assert.match(await refuser('benefices:lister', {}), /droit|permission|autoris/i);
  assert.ok(!utilisateurs.permissionsDuRole('caissier').includes('rapports:benefices'));

  // Et le bouton du menu porte bien la permission qui le fait disparaitre.
  const html = fs.readFileSync(path.join(racine, 'src/rendu/index.html'), 'utf8');
  const bouton = html.match(/<button data-vue="benefices"[^>]*>/);
  assert.ok(bouton, 'le bouton Benefices existe');
  assert.match(bouton[0], /data-permission="rapports:benefices"/);
});

test('l ecran de cuisine cache les boutons de rectification au comptoir', () => {
  const source = fs.readFileSync(path.join(racine, 'src/rendu/cuisine.js'), 'utf8');
  assert.match(source, /peutRectifier\(\) \{\s*return App\.peut\('cuisine:corriger'\);/);
  assert.match(source, /if \(this\.peutRectifier\(\)\) \{/,
    'Compter, Perte et Modifier ne s affichent que pour qui en a le droit');

  const bord = fs.readFileSync(path.join(racine, 'src/rendu/tableau-bord.js'), 'utf8');
  assert.match(bord, /afficherVentesDuJour/, 'le tableau de bord a sa vue comptoir');
  assert.match(bord, /d\.complet === false/);
});

test.after(() => bd.close());
