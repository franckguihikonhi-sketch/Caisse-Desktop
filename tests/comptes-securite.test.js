'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const politique = require('../src/metier/mot-de-passe');
const utilisateurs = require('../src/donnees/utilisateurs');
const { ouvrir, lireParametres } = require('../src/donnees/base');

test('un mot de passe trop court est refuse', () => {
  const raisons = politique.problemes('Civ12');
  assert.ok(raisons.length > 0);
  assert.match(raisons[0], /8 caracteres/);
});

test('les mots de passe livres ou trop courants sont refuses', () => {
  for (const essai of ['CIV', 'motdepasse', 'password', '12345678', 'azerty']) {
    assert.equal(politique.estValide(essai), false, essai + ' devrait etre refuse');
  }
});

test('un mot de passe sans chiffre ou sans lettre est refuse', () => {
  assert.equal(politique.estValide('boutiqueabc'), false);
  assert.equal(politique.estValide('12345678901'), false);
});

test('un mot de passe qui contient l identifiant est refuse', () => {
  assert.equal(politique.estValide('civ2026boutique', { identifiant: 'civ' }), false);
  assert.equal(politique.estValide('Kouassi2026', { nom: 'Kouassi Yao' }), false);
});

test('un mot de passe correct est accepte et note', () => {
  assert.equal(politique.estValide('Marche2026'), true);
  assert.equal(politique.force('Marche2026').niveau, 'moyen');
  assert.equal(politique.force('Marche2026!Abidjan').niveau, 'fort');
});

test('le compte livre CIV existe mais doit changer son mot de passe', () => {
  const bd = ouvrir(':memory:');
  const connecte = utilisateurs.authentifier(bd, 'CIV', 'CIV');

  assert.ok(connecte, 'le compte standard doit rester utilisable a la livraison');
  assert.equal(connecte.doitChangerMotDePasse, true);
  assert.equal(utilisateurs.doitChangerMotDePasse(bd, connecte.id), true);
  bd.close();
});

test('changer le mot de passe leve l obligation et refuse les mots faibles', () => {
  const bd = ouvrir(':memory:');
  const compte = utilisateurs.authentifier(bd, 'CIV', 'CIV');

  assert.throws(() => utilisateurs.changerMotDePasse(bd, compte.id, 'CIV'), /8 caracteres/);
  assert.throws(() => utilisateurs.changerMotDePasse(bd, compte.id, 'civ12345'), /identifiant/);

  utilisateurs.changerMotDePasse(bd, compte.id, 'Marche2026');
  assert.equal(utilisateurs.doitChangerMotDePasse(bd, compte.id), false);
  assert.equal(utilisateurs.authentifier(bd, 'CIV', 'CIV'), null);
  assert.ok(utilisateurs.authentifier(bd, 'CIV', 'Marche2026'));
  bd.close();
});

test('un compte cree par l entreprise respecte la politique des la creation', () => {
  const bd = ouvrir(':memory:');

  assert.throws(() => utilisateurs.creer(bd, {
    identifiant: 'awa', nom: 'Awa Kone', role: 'caissier', motDePasse: 'awa',
  }), /8 caracteres/);

  const cree = utilisateurs.creer(bd, {
    identifiant: 'awa', nom: 'Awa Kone', role: 'caissier', motDePasse: 'Caisse2026',
  });
  assert.equal(cree.doitChangerMotDePasse, false);
  assert.ok(utilisateurs.authentifier(bd, 'awa', 'Caisse2026'));
  bd.close();
});

test('le verrouillage automatique est regle a dix minutes par defaut', () => {
  const bd = ouvrir(':memory:');
  assert.equal(lireParametres(bd)['securite.verrouillage_minutes'], '10');
  bd.close();
});

test('une base privee de la colonne de securite se repare a l ouverture', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'caisse-reparation-'));
  const chemin = path.join(dossier, 'caisse.db');

  let bd = ouvrir(chemin);
  const compte = utilisateurs.authentifier(bd, 'CIV', 'CIV');
  utilisateurs.changerMotDePasse(bd, compte.id, 'KsMarket2026');

  // On rejoue la panne vue chez un utilisateur : colonne absente alors que le
  // palier de la base est deja plus avance, donc aucune migration ne rejoue.
  bd.exec('ALTER TABLE utilisateurs DROP COLUMN doit_changer_mot_de_passe');
  bd.pragma('user_version = 99');
  assert.throws(() => utilisateurs.authentifier(bd, 'CIV', 'KsMarket2026'),
    /doit_changer_mot_de_passe/);
  bd.close();

  bd = ouvrir(chemin);
  const apres = utilisateurs.authentifier(bd, 'CIV', 'KsMarket2026');
  assert.ok(apres, 'le mot de passe de l entreprise doit refonctionner');
  assert.equal(apres.doitChangerMotDePasse, false,
    'un mot de passe deja personnalise ne doit pas etre redemande');
  bd.close();
  fs.rmSync(dossier, { recursive: true, force: true });
});

test('la migration ne redemande pas un mot de passe deja personnalise', () => {
  const bd = ouvrir(':memory:');
  const compte = utilisateurs.authentifier(bd, 'CIV', 'CIV');
  utilisateurs.changerMotDePasse(bd, compte.id, 'KsMarket2026');

  // Palier remis en arriere : la migration 14 rejoue entierement.
  bd.exec('ALTER TABLE utilisateurs DROP COLUMN doit_changer_mot_de_passe');
  bd.pragma('user_version = 13');
  require('../src/donnees/migrations').migrer(bd);

  assert.equal(utilisateurs.doitChangerMotDePasse(bd, compte.id), false);
  bd.close();
});

test('un compte reste en CIV est bien marque a changer par la migration', () => {
  const bd = ouvrir(':memory:');
  const compte = utilisateurs.authentifier(bd, 'CIV', 'CIV');

  bd.exec('ALTER TABLE utilisateurs DROP COLUMN doit_changer_mot_de_passe');
  bd.pragma('user_version = 13');
  require('../src/donnees/migrations').migrer(bd);

  assert.equal(utilisateurs.doitChangerMotDePasse(bd, compte.id), true);
  bd.close();
});
