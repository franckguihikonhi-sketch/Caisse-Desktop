'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { BaseSqlite } = require('../src/donnees/sqlite');

const { ouvrir } = require('../src/donnees/base');
const { migrer, MIGRATIONS, DERNIERE_VERSION } = require('../src/donnees/migrations');
const articles = require('../src/donnees/articles');

test('une base neuve arrive directement au dernier palier', () => {
  const base = ouvrir(':memory:');
  assert.equal(base.pragma('user_version', { simple: true }), DERNIERE_VERSION);
});

test('les migrations se suivent sans trou ni doublon', () => {
  const versions = MIGRATIONS.map((m) => m.version);
  assert.deepEqual(versions, versions.map((_, i) => i + 1));
});

test('reouvrir une base ne rejoue aucune migration', () => {
  const base = ouvrir(':memory:');
  const second = migrer(base);
  assert.equal(second.appliquees, 0);
  assert.equal(second.arrivee, DERNIERE_VERSION);
});

test('une caisse deja installee rattrape ce qui lui manque, sans perdre ses ventes', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-migration-'));
  const chemin = path.join(dossier, 'caisse.db');

  // Une base restee a l'etape 1 : les tables d'origine, sans code-barres.
  const ancienne = new BaseSqlite(chemin);
  MIGRATIONS[0].appliquer(ancienne);
  ancienne.pragma('user_version = 1');
  ancienne
    .prepare(
      'INSERT INTO articles (reference, designation, prix_unitaire, taux_tva, stock) ' +
        'VALUES (?, ?, ?, ?, ?)'
    )
    .run('SAV-01', 'Savon', 325, 18, 40);
  const colonnesAvant = ancienne.pragma('table_info(articles)').map((c) => c.name);
  assert.ok(!colonnesAvant.includes('code_barres'));
  ancienne.close();

  // La caisse s'ouvre : elle doit se mettre a jour toute seule.
  const base = ouvrir(chemin);
  assert.equal(base.pragma('user_version', { simple: true }), DERNIERE_VERSION);

  const colonnesApres = base.pragma('table_info(articles)').map((c) => c.name);
  assert.ok(colonnesApres.includes('code_barres'));
  assert.ok(colonnesApres.includes('prix_achat_piece'));
  assert.ok(colonnesApres.includes('prix_achat_carton'));
  const colonnesVente = base.pragma('table_info(lignes_vente)').map((c) => c.name);
  assert.ok(colonnesVente.includes('prix_achat_unitaire'));
  assert.ok(colonnesVente.includes('marge_totale'));

  const savon = articles.lireParReference(base, 'SAV-01');
  assert.equal(savon.designation, 'Savon');
  assert.equal(savon.stock, 40);
  assert.equal(savon.codeBarres, null);

  base.close();

  const dossierSauvegardes = path.join(dossier, 'sauvegardes-auto');
  const sauvegardes = fs.readdirSync(dossierSauvegardes).filter((nom) => nom.endsWith('.db'));
  assert.equal(sauvegardes.length, 1, 'une sauvegarde automatique doit preceder la migration');
  const sauvegarde = new BaseSqlite(path.join(dossierSauvegardes, sauvegardes[0]));
  assert.equal(sauvegarde.pragma('user_version', { simple: true }), 1);
  assert.ok(!sauvegarde.pragma('table_info(articles)').map((c) => c.name).includes('code_barres'));
  assert.equal(sauvegarde.prepare('SELECT stock FROM articles WHERE reference = ?').get('SAV-01').stock, 40);
  sauvegarde.close();

  const dejaAJour = ouvrir(chemin);
  dejaAJour.close();
  assert.equal(fs.readdirSync(dossierSauvegardes).filter((nom) => nom.endsWith('.db')).length, 1);

  fs.rmSync(dossier, { recursive: true, force: true });
});

test('deux articles ne peuvent pas porter le meme code-barres', () => {
  const base = ouvrir(':memory:');
  articles.creer(base, {
    reference: 'a', designation: 'Nutella', prixUnitaire: 3500, codeBarres: '3017620422003',
  });
  assert.throws(() => articles.creer(base, {
    reference: 'b', designation: 'Copie', prixUnitaire: 3500, codeBarres: '3017620422003',
  }), /deja porte par un autre article/);
});

test('les codes d usage interne s attribuent a la suite', () => {
  const base = ouvrir(':memory:');
  const premier = articles.attribuerCodeInterne(base);
  const second = articles.attribuerCodeInterne(base);

  assert.equal(premier.numero, 1);
  assert.equal(second.numero, 2);
  assert.notEqual(premier.code, second.code);
  for (const attribue of [premier, second]) {
    assert.ok(attribue.code.startsWith('2'));
    assert.equal(attribue.code.length, 13);
  }
});

test('un numero deja porte par un article est saute', () => {
  const base = ouvrir(':memory:');
  const codeBarres = require('../src/metier/code-barres');

  // Catalogue repris d'ailleurs : le numero 3 est deja pris.
  articles.creer(base, {
    reference: 'repris', designation: 'Beignets', prixUnitaire: 100,
    codeBarres: codeBarres.construireCodeInterne(3),
  });

  assert.equal(articles.attribuerCodeInterne(base).numero, 1);
  assert.equal(articles.attribuerCodeInterne(base).numero, 2);
  assert.equal(articles.attribuerCodeInterne(base).numero, 4, 'le 3 aurait du etre saute');
});

test('un code attribue s enregistre sans heurter la contrainte d unicite', () => {
  const base = ouvrir(':memory:');
  for (let i = 1; i <= 5; i += 1) {
    const { code } = articles.attribuerCodeInterne(base);
    articles.creer(base, {
      reference: 'art-' + i, designation: 'Article ' + i, prixUnitaire: 100, codeBarres: code,
    });
  }
  assert.equal(articles.lister(base).length, 5);
  assert.equal(new Set(articles.lister(base).map((a) => a.codeBarres)).size, 5);
});

test('le compteur survit a la fermeture de la caisse', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-compteur-'));
  const chemin = path.join(dossier, 'caisse.db');

  const premiere = ouvrir(chemin);
  articles.attribuerCodeInterne(premiere);
  articles.attribuerCodeInterne(premiere);
  premiere.close();

  const seconde = ouvrir(chemin);
  assert.equal(articles.attribuerCodeInterne(seconde).numero, 3);
  seconde.close();
  fs.rmSync(dossier, { recursive: true, force: true });
});

test('plusieurs articles peuvent n en porter aucun', () => {
  const base = ouvrir(':memory:');
  articles.creer(base, { reference: 'a', designation: 'Sans code 1', prixUnitaire: 100 });
  articles.creer(base, { reference: 'b', designation: 'Sans code 2', prixUnitaire: 100 });
  assert.equal(articles.lister(base).length, 2);
});

/* --- Photo de l'article ---------------------------------------------------
   Une photo rend le poste de caisse lisible d'un coup d'oeil. Elle est rangee
   dans la base pour qu'une sauvegarde suffise a tout emporter. */

const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';

function articleDeBase(extra = {}) {
  return {
    reference: 'PH-1', designation: 'Article avec photo', prixUnitaire: 500,
    prixAchatPiece: 300, stock: 0, seuilAlerte: 0, tauxTva: 18, ...extra,
  };
}

test('un article peut porter une photo et la rend telle quelle', () => {
  const base = ouvrir(':memory:');
  const cree = articles.creer(base, articleDeBase({ image: PHOTO }));
  assert.equal(cree.image, PHOTO);
  assert.equal(articles.lireParId(base, cree.id).image, PHOTO);
});

test('un article sans photo vaut null, jamais une chaine vide', () => {
  const base = ouvrir(':memory:');
  const cree = articles.creer(base, articleDeBase({ reference: 'PH-2' }));
  assert.equal(cree.image, null);
});

test('une modification sans champ image conserve la photo existante', () => {
  const base = ouvrir(':memory:');
  const cree = articles.creer(base, articleDeBase({ reference: 'PH-3', image: PHOTO }));
  const modifie = articles.modifier(base, cree.id, articleDeBase({ reference: 'PH-3', designation: 'Nouveau nom' }));
  assert.equal(modifie.image, PHOTO);
  assert.equal(modifie.designation, 'Nouveau nom');
});

test('une photo peut etre retiree en envoyant null', () => {
  const base = ouvrir(':memory:');
  const cree = articles.creer(base, articleDeBase({ reference: 'PH-4', image: PHOTO }));
  const modifie = articles.modifier(base, cree.id, articleDeBase({ reference: 'PH-4', image: null }));
  assert.equal(modifie.image, null);
});

test('un contenu qui n est pas une image est refuse', () => {
  const base = ouvrir(':memory:');
  assert.throws(
    () => articles.creer(base, articleDeBase({ reference: 'PH-5', image: 'data:text/html,<script>' })),
    /Image invalide/
  );
});

test('une photo trop lourde est refusee pour garder la base legere', () => {
  const base = ouvrir(':memory:');
  const enorme = 'data:image/jpeg;base64,' + 'A'.repeat(400001);
  assert.throws(() => articles.creer(base, articleDeBase({ reference: 'PH-6', image: enorme })), /trop lourde/);
});

test('une base ancienne retrouve la colonne image a l ouverture', () => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-'));
  const chemin = path.join(dossier, 'caisse.db');
  let base = ouvrir(chemin);
  const cree = articles.creer(base, articleDeBase({ reference: 'PH-7' }));
  base.exec('ALTER TABLE articles DROP COLUMN image');
  base.pragma('user_version = 99');
  base.close();

  base = ouvrir(chemin);
  assert.equal(articles.lireParId(base, cree.id).image, null);
  assert.equal(articles.modifier(base, cree.id, articleDeBase({ reference: 'PH-7', image: PHOTO })).image, PHOTO);
  base.close();
});
