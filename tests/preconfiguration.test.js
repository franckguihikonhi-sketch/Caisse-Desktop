'use strict';

/* Installateur prepare pour une enseigne.
   Le commercant ouvre le logiciel et trouve deja son nom, son metier et ses
   tables. Ces valeurs ne servent qu'a la creation d'une base neuve : une base
   qui existe deja ne doit jamais etre retouchee. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ouvrir, lireParametres, ecrireParametres } = require('../src/donnees/base');
const preconfiguration = require('../src/donnees/preconfiguration');
const planSalle = require('../src/metier/plan-salle');

const racine = path.join(__dirname, '..');

function fichierTemporaire(contenu, nom = 'preconfiguration.json') {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'preconf-'));
  const chemin = path.join(dossier, nom);
  fs.writeFileSync(chemin, typeof contenu === 'string' ? contenu : JSON.stringify(contenu));
  return chemin;
}

test('le preset Resto Kelly est complet et coherent', () => {
  const preset = JSON.parse(fs.readFileSync(path.join(racine, 'config', 'resto-kelly.json'), 'utf8'));
  const reglages = preconfiguration.reglagesLivres(path.join(racine, 'config', 'resto-kelly.json'));

  assert.equal(preset.enseigne, 'Resto Kelly');
  assert.equal(reglages['boutique.nom'], 'Resto Kelly');
  assert.equal(reglages['activite.mode'], 'restaurant');
  assert.equal(planSalle.listerTables(reglages['restaurant.tables']).length, 12,
    'douze tables, comme demande');
});

test('sans fichier livre, le logiciel reste generique', () => {
  assert.deepEqual(
    preconfiguration.reglagesLivres(path.join(os.tmpdir(), 'absent-' + Date.now() + '.json')),
    {}
  );
  // L'installateur ordinaire ne doit embarquer aucune enseigne.
  assert.equal(fs.existsSync(path.join(racine, 'preconfiguration.json')), false,
    'le depot ne doit pas contenir de preconfiguration : la chaine l ecrit au besoin');
});

test('une base neuve prend les reglages de l enseigne', () => {
  const chemin = preconfiguration.cheminFichier();
  fs.writeFileSync(chemin, fs.readFileSync(path.join(racine, 'config', 'resto-kelly.json')));
  try {
    const base = ouvrir(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kelly-')), 'caisse.db'));
    const parametres = lireParametres(base);
    assert.equal(parametres['boutique.nom'], 'Resto Kelly');
    assert.equal(parametres['activite.mode'], 'restaurant');
    assert.equal(parametres['restaurant.tables'], 'Table 1-12');
    base.close();
  } finally {
    fs.rmSync(chemin, { force: true });
  }
});

test('une base deja remplie n est jamais ecrasee', () => {
  const chemin = preconfiguration.cheminFichier();
  const fichierBase = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kelly2-')), 'caisse.db');
  fs.writeFileSync(chemin, fs.readFileSync(path.join(racine, 'config', 'resto-kelly.json')));
  try {
    let base = ouvrir(fichierBase);
    ecrireParametres(base, { 'boutique.nom': 'Chez Kelly - Yopougon' });
    base.close();

    base = ouvrir(fichierBase);
    assert.equal(lireParametres(base)['boutique.nom'], 'Chez Kelly - Yopougon',
      'le nom choisi par le commercant doit survivre a toute reouverture');
    base.close();
  } finally {
    fs.rmSync(chemin, { force: true });
  }
});

test('seules les cles prevues peuvent etre pre-reglees', () => {
  const chemin = fichierTemporaire({
    parametres: {
      'boutique.nom': 'Resto Kelly',
      // Interdites : elles touchent a la securite ou aux compteurs.
      'salle.serveur_port': '8787',
      'codeBarres.prochain_interne': '999',
      'inconnu.cle': 'x',
    },
  });
  const reglages = preconfiguration.reglagesLivres(chemin);
  assert.deepEqual(Object.keys(reglages), ['boutique.nom']);
  assert.equal(preconfiguration.CLES_AUTORISEES.includes('salle.serveur_port'), false,
    'un installateur ne doit pas ouvrir le reseau tout seul');
});

test('un metier inconnu est ignore plutot que recopie', () => {
  const chemin = fichierTemporaire({ parametres: { 'activite.mode': 'garage' } });
  assert.deepEqual(preconfiguration.reglagesLivres(chemin), {});
});

test('un fichier abime n empeche pas la caisse d ouvrir', () => {
  for (const contenu of ['{ ceci n est pas du json', '[]', 'null', '"texte"', '']) {
    const chemin = fichierTemporaire(contenu);
    assert.deepEqual(preconfiguration.reglagesLivres(chemin), {},
      'contenu refuse sans erreur : ' + contenu.slice(0, 20));
  }
});

test('les valeurs vides ou non textuelles sont ecartees', () => {
  const chemin = fichierTemporaire({
    parametres: {
      'boutique.nom': '   ',
      'boutique.adresse': { ville: 'Abidjan' },
      'boutique.telephone': ['01'],
      'tva.taux_par_defaut': 18,
    },
  });
  assert.deepEqual(preconfiguration.reglagesLivres(chemin), { 'tva.taux_par_defaut': '18' });
});

test('la chaine de construction publie l enseigne a part', () => {
  const enseigne = fs
    .readFileSync(path.join(racine, '.github', 'workflows', 'build-enseigne.yml'), 'utf8')
    .replace(/\r\n/g, '\n');
  const generique = fs
    .readFileSync(path.join(racine, '.github', 'workflows', 'build-windows.yml'), 'utf8')
    .replace(/\r\n/g, '\n');

  assert.match(enseigne, /gh release create resto-kelly/);
  assert.equal(enseigne.includes('release delete derniere-version'), false,
    'l installateur d enseigne ne doit jamais ecraser l installateur generique');
  assert.equal(generique.includes('preconfiguration.json'), false,
    'la chaine generique ne doit embarquer aucune enseigne');
  // Le fichier doit bien partir dans l'application empaquetee.
  const paquet = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8'));
  assert.equal(paquet.build.files.includes('preconfiguration.json'), true);
});
