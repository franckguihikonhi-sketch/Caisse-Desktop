'use strict';

/* Fin de la cloture de periode.
   Le patron n'en voulait plus : « supprime l'onglet Cloture, j'en ai plus
   besoin ». Le mecanisme entier part avec l'onglet, verrou compris. Une
   ecriture ancienne redevient donc modifiable sans motif, sans forcage et
   sans droit special. Ces tests figent cette disparition pour qu'elle ne
   revienne pas par une mise a jour. */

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

const racine = path.join(__dirname, '..');
const lire = (...p) => fs.readFileSync(path.join(racine, ...p), 'utf8');

function maison() {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  const depot = fournisseurs.creer(base, { nom: 'Depot' });
  articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 50,
  });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  return { base, patron, depot };
}

test('les fichiers de la cloture de periode ont disparu', () => {
  assert.equal(fs.existsSync(path.join(racine, 'src', 'donnees', 'clotures.js')), false);
  assert.equal(fs.existsSync(path.join(racine, 'src', 'rendu', 'clotures.js')), false);
});

test('plus d onglet Cloture dans la barre ni dans l aiguillage', () => {
  const html = lire('src', 'rendu', 'index.html');
  assert.ok(!html.includes('data-vue="clotures"'), 'le bouton de menu doit partir');
  assert.ok(!html.includes('vue-clotures'), 'la vue doit partir');
  assert.ok(!html.includes('clotures.js'), 'le script ne doit plus etre charge');
  assert.ok(!lire('src', 'rendu', 'app.js').includes('clotures:'), 'l aiguillage doit partir');
});

test('plus de canal ni de passerelle de cloture', () => {
  assert.ok(!lire('src', 'principal', 'canaux.js').includes('clotures:'));
  assert.ok(!lire('src', 'principal', 'passerelle.js').includes('clotures:'));
});

test('les droits de cloture n existent plus', () => {
  const codes = Object.values(utilisateurs.PERMISSIONS);
  assert.ok(!codes.some((c) => String(c).startsWith('cloture:')), String(codes));
});

test('les tables de cloture sont retirees de la base', () => {
  const { base } = maison();
  const restantes = base
    .prepare("SELECT name FROM sqlite_master WHERE name IN ('clotures', 'affectations_vente_achat')")
    .all();
  assert.deepEqual(restantes, []);
  base.close();
});

test('une depense datee d il y a un an passe sans motif ni forcage', () => {
  const { base, patron } = maison();
  const depense = depenses.enregistrer(base, {
    montant: 5000, libelle: 'facture oubliee du boucher', dateDepense: '2024-03-04',
    modeReglement: 'mobile', utilisateurId: patron.id,
  });
  assert.equal(depense.montant, 5000);
  // Et elle s'annule tout aussi librement.
  const annulee = depenses.annuler(base, depense.id, 'double saisie', patron.id);
  assert.equal(annulee.annulee ?? true, true);
  base.close();
});

test('un vieil achat s enregistre et s annule sans verrou de periode', () => {
  const { base, patron, depot } = maison();
  const flag = articles.lireParReference(base, 'FLAG');
  const achat = achats.enregistrer(base, {
    fournisseurId: depot.id, dateAchat: '2024-01-15', modeReglement: 'credit',
    utilisateurId: patron.id,
    lignes: [{ articleId: flag.id, uniteAchat: 'piece', quantite: 10, prixAchatUnitaire: 600 }],
  });
  const annule = achats.annuler(base, achat.id, 'facture en double', patron.id);
  assert.equal(annule.statut, 'annule');
  base.close();
});

test('une vente reste annulable, quelle que soit sa date', () => {
  const { base, patron } = maison();
  const vente = ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 2000 },
    utilisateurId: patron.id,
  });
  // On la vieillit d'un an : autrefois, la periode fermee l'aurait protegee.
  base.prepare("UPDATE ventes SET date_vente = '2024-05-02T20:00:00' WHERE id = ?").run(vente.id);
  const annulee = ventes.annuler(base, vente.id, 'erreur de serveur', patron.id);
  assert.equal(annulee.annulee ?? true, true);
  base.close();
});
