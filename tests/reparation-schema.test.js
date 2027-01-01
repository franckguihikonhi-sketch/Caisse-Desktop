'use strict';

/* Reparation du schema a l'ouverture.
   Panne vue chez un client : le tableau de bord s'ouvrait sur
   « no such table: lignes_depense ». Une migration avait ete annulee en bloc
   par SQLite alors que le numero de palier, lui, avait avance : la base se
   croyait a jour en etant incomplete, et rien ne la reparait jamais. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ouvrir } = require('../src/donnees/base');
const { BaseSqlite } = require('../src/donnees/sqlite');
const {
  migrer, reparerSchema, reparerObjetsManquants, schemaAttendu, DERNIERE_VERSION,
} = require('../src/donnees/migrations');

/** Un fichier de base jetable, comme celui d'un commercant. */
function fichierTemporaire(nom) {
  const chemin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-')), nom);
  return chemin;
}

test('une table disparue revient a l ouverture suivante', () => {
  const chemin = fichierTemporaire('abimee.db');
  let base = ouvrir(chemin);
  base.exec('DROP TABLE lignes_depense;');
  base.close();

  // Le patron relance simplement le logiciel.
  base = ouvrir(chemin);
  assert.doesNotThrow(() => base.prepare('SELECT * FROM lignes_depense').all(),
    'le tableau de bord doit se rouvrir sans « no such table »');
  base.close();
});

test('toutes les tables du logiciel savent se reconstruire', () => {
  const tables = schemaAttendu().filter((objet) => objet.type === 'table').map((o) => o.nom);
  assert.equal(tables.length >= 25, true, 'le schema de reference parait incomplet');

  for (const table of tables) {
    const chemin = fichierTemporaire('sans-' + table + '.db');
    let base = ouvrir(chemin);
    base.exec('PRAGMA foreign_keys=OFF; DROP TABLE ' + table + ';');
    base.close();

    base = ouvrir(chemin);
    assert.doesNotThrow(() => base.prepare('SELECT * FROM ' + table + ' LIMIT 1').all(),
      'table non reparee : ' + table);
    base.close();
  }
});

test('un index perdu est repose, sans toucher aux donnees', () => {
  const chemin = fichierTemporaire('sans-index.db');
  let base = ouvrir(chemin);
  base.prepare("INSERT INTO parametres (cle, valeur) VALUES ('essai.temoin', 'garde-moi')")
    .run();
  base.exec('DROP INDEX idx_depenses_date;');
  base.close();

  base = ouvrir(chemin);
  const index = base
    .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_depenses_date'")
    .all();
  assert.equal(index.length, 1, 'l index doit etre repose');

  const temoin = base.prepare("SELECT valeur FROM parametres WHERE cle='essai.temoin'").get();
  assert.equal(temoin.valeur, 'garde-moi', 'une reparation ne doit effacer aucune donnee');
  base.close();
});

test('la reparation ne touche a rien quand la base est saine', () => {
  const chemin = fichierTemporaire('saine.db');
  const base = ouvrir(chemin);
  assert.deepEqual(reparerObjetsManquants(base), [],
    'une base complete ne doit subir aucune reconstruction');
  base.close();
});

test('un palier annule a mi-chemin ne laisse plus de base incomplete', () => {
  const base = new BaseSqlite(':memory:');
  migrer(base);

  // On rejoue la panne : la table disparait et le palier reste au maximum,
  // exactement l'etat trouve chez le client.
  base.exec('DROP TABLE lignes_depense;');
  assert.equal(base.pragma('user_version', { simple: true }), DERNIERE_VERSION);

  const recrees = reparerSchema(base);
  assert.equal(recrees.includes('lignes_depense'), true,
    'la reparation doit annoncer ce qu elle a remis');
  assert.doesNotThrow(() => base.prepare('SELECT * FROM lignes_depense').all());
  base.close();
});

test('le schema de reference se lit sur une base neuve, sans liste a tenir', () => {
  const source = fs
    .readFileSync(path.join(__dirname, '..', 'src', 'donnees', 'migrations.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  // Une liste ecrite a la main prendrait du retard sur les migrations : le
  // schema attendu doit etre deduit d'une base construite pour l'occasion.
  assert.match(source, /function schemaAttendu\(\)/);
  assert.match(source, /new BaseSqlite\(':memory:'\)/);

  const objets = schemaAttendu();
  assert.equal(objets.every((objet) => typeof objet.sql === 'string' && objet.sql.length > 0), true);
  assert.equal(objets.some((objet) => objet.nom === 'lignes_depense'), true);
});

test('les ecrans des depenses fonctionnent apres reparation', () => {
  const chemin = fichierTemporaire('depenses.db');
  let base = ouvrir(chemin);
  base.exec('DROP TABLE lignes_depense;');
  base.close();

  base = ouvrir(chemin);
  const depenses = require('../src/donnees/depenses');
  // Le tableau de bord appelle cette ventilation : c'est elle qui tombait.
  assert.doesNotThrow(() => depenses.parPoste(base, {}));
  base.close();
});

/* --- Une table manquante ET un palier en retard ---------------------------- */

test('une table perdue ne ferme plus la caisse, meme si des paliers restent a poser', () => {
  /* Le cas rencontre en salle : « Base de donnees inaccessible - no such
     table: fiches_plat ». Le fichier portait un palier de l'epoque de la
     cuisine, mais la table n'y etait plus - migration coupee, fichier
     restaure a moitie. Le palier suivant cherchait la table, ne la trouvait
     pas, et la caisse refusait de s'ouvrir avec toutes les ventes dedans. */
  const utilisateurs = require('../src/donnees/utilisateurs');
  const articles = require('../src/donnees/articles');
  const caisse = require('../src/donnees/caisse');
  const ventes = require('../src/donnees/ventes');
  const { ecrireParametres } = require('../src/donnees/base');

  const chemin = fichierTemporaire('toit-rouge.db');
  let base = ouvrir(chemin);
  ecrireParametres(base, { 'activite.mode': 'restaurant', 'boutique.nom': 'Toit Rouge' });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 50,
  });
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'FLAG', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
    utilisateurId: patron.id,
  });
  base.close();

  // La base telle qu'elle arrive chez le patron : table disparue, palier
  // revenu en arriere, donc des migrations encore a poser par-dessus.
  const abimee = new BaseSqlite(chemin);
  abimee.exec('PRAGMA foreign_keys=OFF');
  abimee.exec('DROP TABLE fiches_plat');
  abimee.pragma('user_version = 26');
  abimee.close();

  base = ouvrir(chemin);
  assert.equal(base.pragma('user_version', { simple: true }), DERNIERE_VERSION,
    'la base est bien remontee au dernier palier');
  assert.doesNotThrow(() => base.prepare('SELECT * FROM fiches_plat LIMIT 1').all(),
    'la table perdue est revenue');

  // Et surtout : rien n'a ete perdu au passage.
  assert.equal(base.prepare('SELECT COUNT(*) AS n FROM ventes').get().n, 1);
  assert.equal(
    base.prepare("SELECT valeur FROM parametres WHERE cle = 'boutique.nom'").get().valeur,
    'Toit Rouge'
  );
  assert.equal(base.prepare('SELECT COUNT(*) AS n FROM articles').get().n, 1);
  base.close();
});

test('chaque table peut manquer a un palier ancien sans bloquer l ouverture', () => {
  // Le meme accident, teste sur toutes les tables du logiciel : aucune ne
  // doit pouvoir empecher la caisse d'ouvrir un matin de service.
  const tables = schemaAttendu().filter((objet) => objet.type === 'table').map((o) => o.nom);

  for (const table of tables) {
    const chemin = fichierTemporaire('vieille-sans-' + table + '.db');
    ouvrir(chemin).close();

    const abimee = new BaseSqlite(chemin);
    abimee.exec('PRAGMA foreign_keys=OFF');
    abimee.exec('DROP TABLE ' + table);
    abimee.pragma('user_version = 20');
    abimee.close();

    let base;
    assert.doesNotThrow(() => { base = ouvrir(chemin); },
      'la caisse refuse d ouvrir quand il manque ' + table);
    assert.equal(base.pragma('user_version', { simple: true }), DERNIERE_VERSION);
    assert.doesNotThrow(() => base.prepare('SELECT * FROM ' + table + ' LIMIT 1').all(),
      'table non reparee : ' + table);
    base.close();
  }
});

test('la migration dit ce qu elle a du reparer en chemin', () => {
  const chemin = fichierTemporaire('tracee.db');
  ouvrir(chemin).close();

  const abimee = new BaseSqlite(chemin);
  abimee.exec('PRAGMA foreign_keys=OFF');
  abimee.exec('DROP TABLE fiches_plat');
  abimee.pragma('user_version = 26');
  abimee.close();

  const base = new BaseSqlite(chemin);
  const bilan = migrer(base);
  assert.ok(Array.isArray(bilan.reparees), 'le bilan porte la liste des paliers repares');
  assert.ok(bilan.reparees.length > 0, 'et elle n est pas vide apres un accident pareil');
  assert.equal(bilan.arrivee, DERNIERE_VERSION);
  base.close();
});
