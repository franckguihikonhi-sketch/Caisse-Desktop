'use strict';

/* « Ma base a disparu apres la mise a jour. »
 *
 * Elle n'a pas disparu : le logiciel a ouvert un fichier neuf parce que
 * celui qu'il attendait n'etait plus a la meme place - dossier de l'ancienne
 * version, Documents deplace dans OneDrive, session Windows differente. La
 * vraie base est toujours sur le disque, avec les ventes dedans.
 *
 * Le logiciel doit donc savoir aller la chercher et la nommer comme le
 * patron la reconnait : « Toit Rouge », pas « caisse.db ». */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const recherche = require('../src/principal/recherche-bases');
const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');

/** Un faux poste Windows, avec ses dossiers habituels. */
function poste() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'poste-'));
  const dossiers = {
    appData: path.join(racine, 'AppData', 'Roaming'),
    documents: path.join(racine, 'Documents'),
    desktop: path.join(racine, 'Bureau'),
    downloads: path.join(racine, 'Telechargements'),
  };
  for (const d of Object.values(dossiers)) fs.mkdirSync(d, { recursive: true });
  const app = {
    getPath(nom) {
      if (!dossiers[nom]) throw new Error('chemin inconnu : ' + nom);
      return dossiers[nom];
    },
  };
  return { racine, dossiers, app };
}

/** Une base de restaurant bien remplie, comme celle du patron. */
function baseDuRestaurant(chemin, enseigne) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  const base = ouvrir(chemin);
  ecrireParametres(base, { 'activite.mode': 'restaurant', 'boutique.nom': enseigne });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 50,
  });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 3 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
    utilisateurId: patron.id,
  });
  base.close();
}

/** La base neuve et vide que la mise a jour vient de creer. */
function baseNeuve(chemin) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  ouvrir(chemin).close();
}

test('la base du restaurant est retrouvee, et nommee par son enseigne', () => {
  const { dossiers, app } = poste();
  const vraie = path.join(dossiers.documents, 'Ivoire-Gestion', 'toit-rouge.db');
  baseDuRestaurant(vraie, 'Toit Rouge');
  baseNeuve(path.join(dossiers.appData, 'caisse-desktop', 'donnees', 'caisse.db'));

  const trouvees = recherche.chercher(app, { env: {} });
  assert.ok(trouvees.length >= 2, 'les deux fichiers sont vus');

  // Celle qui porte une enseigne et des ventes passe devant la base vide :
  // c'est celle que le patron cherche.
  const premiere = trouvees[0];
  assert.equal(premiere.chemin, vraie);
  assert.equal(recherche.libelle(premiere), 'Toit Rouge');
  assert.equal(premiere.activite, 'restaurant');
  assert.equal(premiere.articles, 1);
  assert.equal(premiere.ventes, 1);
  assert.ok(premiere.derniereVente, 'la date de la derniere vente aide a reconnaitre');
  assert.equal(premiere.lisible, true);

  const vide = trouvees.find((b) => b.fichier === 'caisse.db');
  assert.equal(vide.ventes, 0);
  assert.equal(vide.articles, 0);
});

test('la recherche ne modifie aucun fichier', () => {
  const { dossiers, app } = poste();
  const vraie = path.join(dossiers.documents, 'toit-rouge.db');
  baseDuRestaurant(vraie, 'Toit Rouge');
  const avant = fs.statSync(vraie);

  recherche.chercher(app, { env: {} });

  const apres = fs.statSync(vraie);
  assert.equal(apres.size, avant.size, 'la taille n a pas bouge');
  assert.equal(apres.mtimeMs, avant.mtimeMs, 'la date de modification non plus');
});

test('une base des anciennes versions est retrouvee elle aussi', () => {
  const { dossiers, app } = poste();
  // Le nom visible du logiciel a change en cours de route : les donnees
  // sont restees dans le dossier de l'ancien nom.
  const ancienne = path.join(dossiers.appData, 'Ivoire-Gestion', 'donnees', 'caisse.db');
  baseDuRestaurant(ancienne, 'Toit Rouge');

  const trouvees = recherche.chercher(app, { env: {} });
  assert.ok(trouvees.some((b) => b.chemin === ancienne), 'l ancien dossier est explore');
});

test('une base rangee dans OneDrive est retrouvee', () => {
  const { racine, app } = poste();
  const oneDrive = path.join(racine, 'OneDrive');
  const dansLeNuage = path.join(oneDrive, 'Documents', 'toit-rouge.db');
  baseDuRestaurant(dansLeNuage, 'Toit Rouge');

  const trouvees = recherche.chercher(app, { env: { OneDrive: oneDrive } });
  assert.ok(trouvees.some((b) => b.chemin === dansLeNuage),
    'OneDrive deplace Documents sans prevenir : il faut y regarder');
});

test('un fichier qui n est pas une base ne fait pas tomber la recherche', () => {
  const { dossiers, app } = poste();
  fs.writeFileSync(path.join(dossiers.documents, 'notes.db'), 'ceci n est pas du sqlite');
  const vraie = path.join(dossiers.documents, 'toit-rouge.db');
  baseDuRestaurant(vraie, 'Toit Rouge');

  const trouvees = recherche.chercher(app, { env: {} });
  const faux = trouvees.find((b) => b.fichier === 'notes.db');
  assert.ok(faux, 'le fichier est quand meme liste');
  assert.equal(faux.lisible, false, 'mais marque illisible, donc jamais propose');
  assert.equal(recherche.libelle(trouvees[0]), 'Toit Rouge');
});

test('un dossier interdit en lecture n arrete pas la recherche', () => {
  const { dossiers, app } = poste();
  const vraie = path.join(dossiers.documents, 'toit-rouge.db');
  baseDuRestaurant(vraie, 'Toit Rouge');
  const ferme = path.join(dossiers.documents, 'prive');
  fs.mkdirSync(ferme);
  fs.chmodSync(ferme, 0o000);

  try {
    const trouvees = recherche.chercher(app, { env: {} });
    assert.ok(trouvees.some((b) => b.chemin === vraie));
  } finally {
    fs.chmodSync(ferme, 0o700);
  }
});

test('les dossiers explores sont ceux ou une base a une chance d etre', () => {
  const { dossiers, app } = poste();
  const explores = recherche.dossiersACouvrir(app, {}).map((d) => d.toLowerCase());

  assert.ok(explores.some((d) => d.endsWith(path.join('roaming', 'caisse-desktop'))),
    'le dossier de travail actuel');
  assert.ok(explores.some((d) => d.endsWith(path.join('roaming', 'ivoire-gestion'))),
    'celui des versions precedentes');
  assert.ok(explores.includes(path.resolve(dossiers.documents).toLowerCase()), 'Documents');
  assert.ok(explores.includes(path.resolve(dossiers.desktop).toLowerCase()), 'le Bureau');
  // Aucun doublon : on ne parcourt pas deux fois le meme disque.
  assert.equal(new Set(explores).size, explores.length);
});

test('l ecran Fichier sait chercher, rattacher et prevenir', () => {
  const racine = path.join(__dirname, '..');
  const ecran = fs.readFileSync(path.join(racine, 'src/rendu/fichier.js'), 'utf8');
  const principal = fs.readFileSync(path.join(racine, 'src/principal/principal.js'), 'utf8');
  const passerelle = fs.readFileSync(path.join(racine, 'src/principal/passerelle.js'), 'utf8');

  assert.match(passerelle, /rechercher: appeler\('bases:rechercher'\)/);
  assert.match(passerelle, /rattacher: appeler\('bases:rattacher'\)/);
  assert.match(principal, /repondreIpc\('bases:rechercher'/);
  assert.match(principal, /repondreIpc\('bases:rattacher'/);
  assert.match(ecran, /Retrouver mes bases/);
  assert.match(ecran, /baseManquanteAuDemarrage/,
    'le patron doit etre prevenu quand la base attendue manquait');

  // Une base trouvee s'ouvre directement, sans obliger a la rattacher avant.
  assert.match(principal, /Base inconnue du catalogue/);
  assert.match(principal, /catalogueBases\.inscrire\(cheminCatalogue\(\), inscrit\)/);
});
