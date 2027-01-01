'use strict';

/* Une mise a jour ne doit jamais bloquer une caisse deja en service.
   Le defaut vecu en production etait exactement celui-la : le code attendait
   une colonne qu'une base ancienne n'avait pas, et la caisse refusait de
   s'ouvrir le matin. Ces tests simulent des bases abimees et exigent que le
   logiciel se repare tout seul et continue a encaisser. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ouvrir } = require('../src/donnees/base');
const migrations = require('../src/donnees/migrations');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const utilisateurs = require('../src/donnees/utilisateurs');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-robustesse-'));
const SOURCE_MIGRATIONS = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'donnees', 'migrations.js'), 'utf8');

/** Colonnes que le code repare tout seul au demarrage. */
function colonnesReparees() {
  const bloc = SOURCE_MIGRATIONS.match(/COLONNES_ATTENDUES = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(bloc, 'COLONNES_ATTENDUES introuvable');
  return [...bloc[1].matchAll(/table: '([a-z_]+)', colonne: '([a-z_]+)'/g)]
    .map((m) => ({ table: m[1], colonne: m[2] }));
}

/** Une caisse realiste, prete a encaisser. */
function caisseEnService(chemin) {
  const bd = ouvrir(chemin);
  const patron = utilisateurs.authentifier(bd, 'CIV', 'CIV');
  utilisateurs.changerMotDePasse(bd, patron.id, 'Boutique2026!');
  caisse.ouvrir(bd, { fondOuverture: 5000, utilisateurId: patron.id });
  articles.creer(bd, {
    reference: 'RIZ5', designation: 'Riz parfume 5 kg', prixUnitaire: 4500,
    prixAchatPiece: 3800, stock: 20, seuilAlerte: 4, tauxTva: 18, categorie: 'Epicerie',
  });
  ventes.enregistrer(bd, {
    lignes: [{ reference: 'RIZ5', quantite: 1 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
    utilisateurId: patron.id,
  });
  bd.close();
  return chemin;
}

test('le filet de reparation couvre les colonnes des derniers paliers', () => {
  // schema.sql est le schema d'origine : tout le reste arrive par migration.
  // Une base neuve doit donc deja porter chaque colonne du filet.
  const bd = ouvrir(path.join(dossier, 'neuve.db'));
  for (const { table, colonne } of colonnesReparees()) {
    assert.ok(migrations.colonneExiste(bd, table, colonne),
      'une base neuve doit avoir ' + table + '.' + colonne);
  }
  bd.close();

  // Regle nee d'une panne reelle : une colonne ajoutee par un palier recent
  // doit aussi figurer dans le filet, sinon une base venue d'ailleurs refuse
  // de s'ouvrir avec un "no such column".
  const paliers = [...SOURCE_MIGRATIONS.matchAll(/version: (\d+)/g)].map((m) => Number(m[1]));
  const dernier = Math.max(...paliers);
  const blocs = SOURCE_MIGRATIONS.split(/\n  \{\n    version: /).slice(1);
  const reparees = new Set(colonnesReparees().map((c) => c.table + '.' + c.colonne));
  const oubliees = [];
  for (const bloc of blocs) {
    const version = Number(bloc.slice(0, bloc.indexOf(',')));
    if (version < dernier - 2) continue; // paliers anciens : deja partout
    for (const ajout of bloc.matchAll(/ALTER TABLE ([a-z_]+)\s+ADD COLUMN ([a-z_]+)/g)) {
      const nom = ajout[1] + '.' + ajout[2];
      if (!reparees.has(nom)) oubliees.push('palier ' + version + ' : ' + nom);
    }
  }
  assert.deepEqual(oubliees, [],
    'Colonnes recentes absentes de COLONNES_ATTENDUES : ' + oubliees.join(', '));
});

test('une base amputee d une colonne se repare et encaisse encore', () => {
  for (const { table, colonne } of colonnesReparees()) {
    const chemin = caisseEnService(path.join(dossier, 'amputee-' + table + '-' + colonne + '.db'));

    // On abime la base comme le ferait une version ancienne.
    const brute = ouvrir(chemin);
    try {
      brute.exec('ALTER TABLE ' + table + ' DROP COLUMN ' + colonne + ';');
    } catch (erreur) {
      brute.close();
      continue; // colonne indispensable a une contrainte : SQLite refuse, cas sans objet
    }
    brute.close();

    // Reouverture : le logiciel doit se reparer sans rien demander.
    const bd = ouvrir(chemin);
    assert.ok(migrations.colonneExiste(bd, table, colonne),
      'la colonne ' + table + '.' + colonne + ' doit etre remise en place');

    const patron = utilisateurs.authentifier(bd, 'CIV', 'Boutique2026!');
    assert.ok(patron, 'on doit encore pouvoir se connecter apres reparation de ' + table + '.' + colonne);
    const vente = ventes.enregistrer(bd, {
      lignes: [{ reference: 'RIZ5', quantite: 1 }],
      paiement: { mode: 'especes', montantRecu: 5000 },
      utilisateurId: patron.id,
    });
    assert.ok(vente.id, 'la caisse doit encaisser apres reparation de ' + table + '.' + colonne);
    assert.equal(articles.lireParReference(bd, 'RIZ5').stock, 18);
    bd.close();
  }
});

test('une base figee a un ancien palier se met a jour sans perdre une vente', () => {
  const chemin = caisseEnService(path.join(dossier, 'ancienne.db'));

  const brute = ouvrir(chemin);
  const avant = ventes.journal(brute, new Date().toISOString().slice(0, 10)).length;
  brute.pragma('user_version = 1'); // la base se croit tres ancienne
  brute.close();

  const bd = ouvrir(chemin);
  assert.equal(bd.pragma('user_version', { simple: true }), migrations.DERNIERE_VERSION);
  const patron = utilisateurs.authentifier(bd, 'CIV', 'Boutique2026!');
  assert.ok(patron, 'le mot de passe personnalise doit survivre a la mise a jour');
  assert.equal(patron.doitChangerMotDePasse, false, 'on ne redemande pas un changement sans raison');
  assert.equal(articles.lireParReference(bd, 'RIZ5').stock, 19, 'le stock doit etre intact');
  const aujourdhui = new Date().toISOString().slice(0, 10);
  assert.ok(ventes.journal(bd, aujourdhui).length >= avant, 'aucune vente ne doit disparaitre');
  bd.close();
});

test('un fichier qui n est pas une base ne fait pas planter le logiciel', () => {
  const chemin = path.join(dossier, 'pas-une-base.db');
  fs.writeFileSync(chemin, 'ceci est un document texte, pas une base de donnees');
  assert.throws(() => ouvrir(chemin), (erreur) => {
    assert.ok(erreur instanceof Error);
    assert.ok(erreur.message.length > 0, 'le refus doit etre explique');
    return true;
  });
});

test('la base se recree proprement si le fichier a disparu', () => {
  const chemin = path.join(dossier, 'disparue.db');
  caisseEnService(chemin);
  fs.rmSync(chemin);
  const bd = ouvrir(chemin);
  assert.ok(utilisateurs.authentifier(bd, 'CIV', 'CIV'), 'une base neuve repart sur le compte livre');
  assert.equal(utilisateurs.authentifier(bd, 'CIV', 'CIV').doitChangerMotDePasse, true);
  bd.close();
});
