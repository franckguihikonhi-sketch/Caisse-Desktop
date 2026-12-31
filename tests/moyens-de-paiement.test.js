'use strict';

/* Especes, Wave, MTN, Orange, carte bancaire.
 *
 * « Mobile money » en bloc ne sert a rien au moment de rapprocher les
 * comptes : le soir, la patronne ouvre Wave sur son telephone, MTN sur un
 * autre, et doit retrouver le compte exact de chacun dans l'onglet Caisse.
 * Chaque ticket garde donc le reseau par lequel il a ete paye. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const notes = require('../src/donnees/notes');
const tableauDeBord = require('../src/donnees/tableau-de-bord');
const migrations = require('../src/donnees/migrations');
const paiements = require('../src/metier/paiements');
const { jour } = require('../src/metier/horodatage');

const racine = path.join(__dirname, '..');

function maquis() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres',
    prixUnitaire: 1000, stock: 100,
  });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  return { base, patron };
}

const vendre = (base, patron, mode, quantite = 1) => ventes.enregistrer(base, {
  lignes: [{ reference: 'FLAG', quantite }],
  paiement: { mode, montantRecu: 20000 },
  utilisateurId: patron.id,
});

/* --- Ce que le caissier peut choisir --------------------------------------- */

test('la caisse propose especes, Wave, MTN, Orange et carte bancaire', () => {
  assert.deepEqual(paiements.CODES_VENTE,
    ['especes', 'wave', 'mtn', 'orange', 'carte', 'credit']);
  assert.equal(paiements.libelle('wave'), 'Wave');
  assert.equal(paiements.libelle('mtn'), 'MTN Money');
  assert.equal(paiements.libelle('orange'), 'Orange Money');
  assert.equal(paiements.libelle('carte'), 'Carte bancaire');

  // Seules les especes tombent dans le tiroir : le reste part sur un compte.
  assert.equal(paiements.alimenteLeTiroir('especes'), true);
  for (const code of ['wave', 'mtn', 'orange', 'carte', 'credit']) {
    assert.equal(paiements.alimenteLeTiroir(code), false, code + ' ne remplit pas le tiroir');
  }

  // Les tickets d'avant la separation restent lisibles.
  assert.equal(paiements.libelle('mobile'), 'Mobile money');
  assert.equal(paiements.estMoyenDeVente('mobile'), false, 'mais on n en cree plus');
  assert.equal(paiements.estMoyenDeVente('bitcoin'), false);
});

test('les boutons de l ecran de vente suivent exactement cette liste', () => {
  const html = fs.readFileSync(path.join(racine, 'src/rendu/index.html'), 'utf8');
  const bloc = html.match(/<div class="modes" id="modes-paiement">([\s\S]*?)<\/div>/);
  assert.ok(bloc, 'le bloc des moyens de paiement existe');
  const modes = [...bloc[1].matchAll(/data-mode="([a-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(modes, ['especes', 'wave', 'mtn', 'orange', 'carte', 'credit']);
  assert.match(bloc[1], /Wave/);
  assert.match(bloc[1], /MTN/);
  assert.match(bloc[1], /Orange/);
  assert.match(bloc[1], /Carte bancaire/);
});

/* --- Chaque reseau est compte a part ---------------------------------------- */

test('une vente garde le reseau par lequel elle a ete payee', () => {
  const { base, patron } = maquis();
  const w = vendre(base, patron, 'wave');
  assert.equal(ventes.lire(base, w.id).paiement.mode, 'wave');

  const o = vendre(base, patron, 'orange');
  assert.equal(ventes.lire(base, o.id).paiement.mode, 'orange');

  // La famille rangee en base reste celle que la base a toujours controlee.
  const brut = base.prepare('SELECT mode_paiement, canal_paiement FROM ventes WHERE id = ?').get(w.id);
  assert.equal(brut.mode_paiement, 'mobile');
  assert.equal(brut.canal_paiement, 'wave');
  base.close();
});

test('l onglet Caisse donne le detail de chaque moyen de paiement', () => {
  const { base, patron } = maquis();
  vendre(base, patron, 'especes', 2);
  vendre(base, patron, 'wave', 3);
  vendre(base, patron, 'wave');
  vendre(base, patron, 'mtn', 5);
  vendre(base, patron, 'orange', 4);
  vendre(base, patron, 'carte', 6);

  const z = ventes.cloture(base, jour());
  const parMode = new Map(z.parPaiement.map((p) => [p.mode, p]));
  assert.deepEqual([...parMode.keys()].sort(),
    ['carte', 'especes', 'mtn', 'orange', 'wave']);
  assert.equal(parMode.get('wave').nombre, 2, 'deux tickets Wave');
  assert.equal(parMode.get('wave').ttc, 4000);
  assert.equal(parMode.get('mtn').ttc, 5000);
  assert.equal(parMode.get('orange').ttc, 4000);
  assert.equal(parMode.get('carte').ttc, 6000);
  assert.equal(parMode.get('especes').ttc, 2000);

  // Le tiroir, lui, ne contient que les especes : rien de Wave ni de MTN.
  assert.equal(caisse.etat(base).resume.totalTheorique, 2000);

  // Et le journal nomme le reseau sur chaque ligne.
  const lus = ventes.journal(base, jour()).map((v) => v.modePaiement);
  assert.deepEqual(lus.sort(), ['carte', 'especes', 'mtn', 'orange', 'wave', 'wave']);
  base.close();
});

test('le tableau de bord ventile lui aussi par reseau', () => {
  const { base, patron } = maquis();
  vendre(base, patron, 'wave', 2);
  vendre(base, patron, 'especes');

  const d = tableauDeBord.lire(base);
  const modes = new Map(d.ventes.parMode.map((p) => [p.mode, p.total]));
  assert.equal(modes.get('wave'), 2000);
  assert.equal(modes.get('especes'), 1000);
  base.close();
});

test('une table payee par Wave le reste jusqu au journal', () => {
  const { base, patron } = maquis();
  const table = notes.ouvrirSurTable(base, { table: '3', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'FLAG', quantite: 2, utilisateurId: patron.id });
  const { vente } = notes.encaisser(base, table.id, {
    paiement: { mode: 'mtn' }, utilisateurId: patron.id,
  });
  assert.equal(vente.paiement.mode, 'mtn');
  assert.equal(ventes.journal(base, jour())[0].modePaiement, 'mtn');
  base.close();
});

test('un moyen de paiement invente est refuse', () => {
  const { base, patron } = maquis();
  assert.throws(() => vendre(base, patron, 'troc'), /Mode de paiement inconnu/);
  base.close();
});

/* --- L historique ne se perd pas -------------------------------------------- */

test('les anciens tickets mobile money restent lisibles apres la migration', () => {
  const { base, patron } = maquis();
  // Une vente telle que l'ancienne version la posait : famille seule.
  const v = vendre(base, patron, 'wave');
  base.prepare('UPDATE ventes SET canal_paiement = NULL WHERE id = ?').run(v.id);
  base.pragma('user_version = 32');
  migrations.migrer(base);

  const releve = base.prepare('SELECT canal_paiement FROM ventes WHERE id = ?').get(v.id);
  assert.equal(releve.canal_paiement, 'mobile', 'on n invente pas un reseau');
  assert.equal(ventes.journal(base, jour())[0].modePaiement, 'mobile');
  assert.equal(paiements.libelle('mobile'), 'Mobile money');
  base.close();
});

test('les totaux se rangent dans l ordre des boutons', () => {
  const ranges = paiements.classer([
    { mode: 'carte', ttc: 1 }, { mode: 'orange', ttc: 1 },
    { mode: 'especes', ttc: 1 }, { mode: 'wave', ttc: 1 },
  ]);
  assert.deepEqual(ranges.map((p) => p.mode), ['especes', 'wave', 'orange', 'carte']);
  assert.deepEqual(ranges.map((p) => p.libelle),
    ['Especes', 'Wave', 'Orange Money', 'Carte bancaire']);
});

/* --- Ce que la patronne voit dans l onglet Caisse --------------------------- */

test('l onglet Caisse affiche un compteur par moyen, et il filtre les tickets', () => {
  const html = fs.readFileSync(path.join(racine, 'src/rendu/index.html'), 'utf8');
  const journal = fs.readFileSync(path.join(racine, 'src/rendu/journal.js'), 'utf8');
  const css = fs.readFileSync(path.join(racine, 'src/rendu/style.css'), 'utf8');

  assert.match(html, /id="detail-paiements"/, 'la zone des compteurs existe');
  assert.match(journal, /afficherDetailPaiements/, 'le journal la remplit');
  assert.match(journal, /moyenFiltre/, 'et toucher un compteur filtre la liste');
  assert.match(css, /\.carte-paiement/, 'les compteurs sont assez grands pour le tactile');
});

/* --- Onglet Carte : retrouver un plat sans parcourir trente lignes --------- */

test('la carte a une barre de recherche qui filtre les plats', () => {
  const html = fs.readFileSync(path.join(racine, 'src/rendu/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(racine, 'src/rendu/articles.js'), 'utf8');
  const css = fs.readFileSync(path.join(racine, 'src/rendu/style.css'), 'utf8');

  // Le champ est dans l onglet Carte, pas ailleurs.
  const vue = html.match(/<div id="vue-articles"[\s\S]*?<tbody id="corps-articles">/);
  assert.ok(vue, 'la vue de la carte existe');
  assert.match(vue[0], /id="recherche-articles"/, 'avec sa barre de recherche');
  assert.match(vue[0], /type="search"/);
  assert.match(js, /listeAffichee/, 'la liste affichee est filtree');
  assert.match(css, /\.recherche-carte input/, 'le champ est assez haut pour un doigt');
});

test('la recherche de la carte trouve par nom, famille ou reference', () => {
  // On rejoue la regle de filtrage telle qu'elle est ecrite dans l ecran,
  // sans navigateur : c'est elle qui doit retrouver « cabri braise ».
  const source = fs.readFileSync(path.join(racine, 'src/rendu/articles.js'), 'utf8');
  const corps = source.match(/listeAffichee\(\) \{([\s\S]*?)\n  \},/);
  assert.ok(corps, 'la methode listeAffichee est lisible');

  const ecran = {
    recherche: '',
    liste: [
      { designation: 'Cabri braise', reference: 'CAB', categorie: 'Extra', codeBarres: null },
      { designation: 'Poisson braise', reference: 'POI', categorie: 'Extra', codeBarres: null },
      { designation: 'Flag 60cl', reference: 'FLAG', categorie: 'Bieres', codeBarres: '123' },
    ],
  };
  // eslint-disable-next-line no-new-func
  ecran.listeAffichee = new Function('return function listeAffichee() {' + corps[1] + '\n};')();

  assert.equal(ecran.listeAffichee().length, 3, 'sans recherche, toute la carte');

  ecran.recherche = 'cabri';
  assert.deepEqual(ecran.listeAffichee().map((a) => a.reference), ['CAB']);

  // Les mots peuvent venir dans le desordre, et la casse ne compte pas.
  ecran.recherche = 'BRAISE poisson';
  assert.deepEqual(ecran.listeAffichee().map((a) => a.reference), ['POI']);

  ecran.recherche = 'bieres';
  assert.deepEqual(ecran.listeAffichee().map((a) => a.reference), ['FLAG'], 'par famille');

  ecran.recherche = 'flag';
  assert.deepEqual(ecran.listeAffichee().map((a) => a.reference), ['FLAG'], 'par nom');

  ecran.recherche = '  ';
  assert.equal(ecran.listeAffichee().length, 3, 'des espaces ne cachent pas la carte');

  ecran.recherche = 'tiramisu';
  assert.deepEqual(ecran.listeAffichee(), [], 'et rien quand le plat n existe pas');
});
