'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const avatars = require('../src/metier/avatars');
const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');

const ouvrirMemoire = () => ouvrir(':memory:');

test('seize portraits sont proposes, tous dessinables', () => {
  assert.equal(avatars.IDENTIFIANTS.length, 16);
  for (const id of avatars.IDENTIFIANTS) {
    const dessin = avatars.svg(id);
    assert.match(dessin, /^<svg /);
    assert.match(dessin, /<\/svg>$/);
    assert.ok(dessin.length > 300, 'un portrait doit vraiment etre dessine');
    // Hors ligne absolu : un portrait est dessine, il ne charge rien.
    // (xmlns est une declaration de norme, pas un telechargement.)
    assert.ok(!/(src|href|url\()\s*=?\s*["'(]?https?:/i.test(dessin), 'aucune ressource externe');
    assert.ok(!/<image|<script|<foreignObject/i.test(dessin), 'aucune image ni script embarque');
  }
});

test('un meme compte retombe toujours sur le meme portrait', () => {
  const premier = avatars.avatarParDefaut('awa');
  assert.equal(premier, avatars.avatarParDefaut('awa'));
  assert.ok(avatars.IDENTIFIANTS.includes(premier));
  assert.notEqual(avatars.avatarParDefaut('awa'), avatars.avatarParDefaut('franck'));
});

test('prenom et initiales se deduisent du nom complet', () => {
  assert.equal(avatars.prenom('Awa Kone Diallo'), 'Awa');
  assert.equal(avatars.initiales('Awa Kone Diallo'), 'AD');
  assert.equal(avatars.initiales('Franck'), 'FR');
  assert.equal(avatars.prenom('   '), '');
  assert.equal(avatars.initiales(''), '?');
});

test('un portrait inconnu est refuse', () => {
  assert.equal(avatars.estIdentifiantValide('av-01'), true);
  assert.equal(avatars.estIdentifiantValide('av-99'), false);
  assert.equal(avatars.estIdentifiantValide('<script>'), false);
});

test('l ecran de connexion ne reçoit jamais de secret', () => {
  const base = ouvrirMemoire();
  utilisateurs.creer(base, {
    nom: 'Awa Kone', identifiant: 'awa', motDePasse: 'Service2026', role: 'caissier',
  });

  const comptes = utilisateurs.comptesPourConnexion(base);
  const awa = comptes.find((compte) => compte.identifiant === 'awa');
  assert.ok(awa, 'le compte doit etre propose a la connexion');
  assert.equal(awa.prenom, 'Awa');
  assert.equal(awa.roleLibelle, 'Caissier');
  assert.ok(avatars.IDENTIFIANTS.includes(awa.avatar));

  for (const compte of comptes) {
    for (const champ of ['empreinte', 'sel', 'motDePasse', 'permissions']) {
      assert.equal(champ in compte, false, 'aucun ' + champ + ' ne doit sortir');
    }
  }
});

test('un compte desactive disparait de l ecran de connexion', () => {
  const base = ouvrirMemoire();
  const compte = utilisateurs.creer(base, {
    nom: 'Kouassi Yao', identifiant: 'kouassi', motDePasse: 'Service2026', role: 'caissier',
  });
  assert.ok(utilisateurs.comptesPourConnexion(base).some((c) => c.identifiant === 'kouassi'));

  utilisateurs.activer(base, compte.id, false);
  assert.ok(!utilisateurs.comptesPourConnexion(base).some((c) => c.identifiant === 'kouassi'));
});

test('chacun peut retenir son portrait, et seulement un portrait connu', () => {
  const base = ouvrirMemoire();
  const compte = utilisateurs.creer(base, {
    nom: 'Awa Kone', identifiant: 'awa', motDePasse: 'Service2026', role: 'caissier',
  });

  utilisateurs.definirAvatar(base, compte.id, 'av-12');
  const relu = utilisateurs.lister(base).find((c) => c.id === compte.id);
  assert.equal(relu.avatar, 'av-12');

  assert.throws(() => utilisateurs.definirAvatar(base, compte.id, 'av-99'), /Portrait inconnu/);
  assert.throws(() => utilisateurs.definirAvatar(base, 9999, 'av-01'), /introuvable/);
});

test('le portrait ne remplace jamais le mot de passe', () => {
  const base = ouvrirMemoire();
  utilisateurs.creer(base, {
    nom: 'Awa Kone', identifiant: 'awa', motDePasse: 'Service2026', role: 'caissier',
  });
  assert.equal(utilisateurs.authentifier(base, 'awa', ''), null);
  assert.equal(utilisateurs.authentifier(base, 'awa', 'av-01'), null);
  assert.ok(utilisateurs.authentifier(base, 'awa', 'Service2026'));
});

test('l ecran de connexion par portraits est cable', () => {
  const racine = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(racine, 'src', 'rendu', 'index.html'), 'utf8');
  const passerelle = fs.readFileSync(path.join(racine, 'src', 'principal', 'passerelle.js'), 'utf8');
  assert.match(html, /id="grille-comptes"/);
  assert.match(html, /<script src="connexion\.js"><\/script>/);
  assert.ok(passerelle.includes('session:comptes'));
  assert.ok(passerelle.includes('utilisateurs:avatar'));
});

/* --- Onglet Utilisateurs : qui peut faire quoi ----------------------------- */

test('seul l administrateur gere les comptes', () => {
  for (const role of utilisateurs.rolesDisponibles()) {
    const attendu = role.code === 'administrateur';
    assert.equal(
      role.permissions.includes('utilisateurs:gerer'), attendu,
      'le role ' + role.code + ' ne doit pas gerer les comptes'
    );
  }
});

test('interdire un acces conserve l historique et laisse un administrateur', () => {
  const base = ouvrirMemoire();
  const patron = utilisateurs.creer(base, {
    nom: 'Franck Konhi', identifiant: 'franck', motDePasse: 'Patron2026', role: 'administrateur',
  });
  const caissiere = utilisateurs.creer(base, {
    nom: 'Awa Kone', identifiant: 'awa', motDePasse: 'Service2026', role: 'caissier',
  });

  utilisateurs.activer(base, caissiere.id, false);
  assert.equal(utilisateurs.authentifier(base, 'awa', 'Service2026'), null, 'acces interdit');
  assert.ok(utilisateurs.lister(base).some((c) => c.id === caissiere.id), 'le compte reste en base');

  utilisateurs.activer(base, caissiere.id, true);
  assert.ok(utilisateurs.authentifier(base, 'awa', 'Service2026'), 'acces rendu');

  // Le dernier administrateur ne peut pas se verrouiller dehors. On ecarte
  // d'abord l'acces standard livre avec le logiciel.
  const standard = utilisateurs.lister(base).find((c) => c.identifiant === 'civ');
  utilisateurs.activer(base, standard.id, false);
  assert.equal(utilisateurs.administrateursActifs(base), 1, 'il ne reste que le patron');
  assert.throws(() => utilisateurs.activer(base, patron.id, false), /au moins un administrateur/);
  assert.throws(() => utilisateurs.changerRole(base, patron.id, 'caissier'), /au moins un administrateur/);
});

test('un deuxieme administrateur libere le premier', () => {
  const base = ouvrirMemoire();
  const premier = utilisateurs.creer(base, {
    nom: 'Premier Responsable', identifiant: 'resp1', motDePasse: 'Gestion2026', role: 'administrateur',
  });
  utilisateurs.creer(base, {
    nom: 'Second Responsable', identifiant: 'resp2', motDePasse: 'Gestion2026', role: 'administrateur',
  });
  assert.equal(utilisateurs.administrateursActifs(base), 3, 'CIV, resp1 et resp2');
  const change = utilisateurs.changerRole(base, premier.id, 'gerant');
  assert.equal(change.role, 'gerant');
  assert.equal(change.roleLibelle, 'Gerant');
});

test('l onglet Utilisateurs est cable', () => {
  const racine = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(racine, 'src', 'rendu', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(racine, 'src', 'rendu', 'app.js'), 'utf8');
  const passerelle = fs.readFileSync(path.join(racine, 'src', 'principal', 'passerelle.js'), 'utf8');

  assert.match(html, /data-vue="utilisateurs" data-permission="utilisateurs:gerer"/);
  assert.match(html, /id="vue-utilisateurs"/);
  assert.match(html, /<script src="utilisateurs\.js"><\/script>/);
  assert.match(app, /utilisateurs: \{ titre:/);
  assert.ok(passerelle.includes('utilisateurs:role'));
});
