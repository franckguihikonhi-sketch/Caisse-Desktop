'use strict';

/* Photo personnelle d'un compte.
   Demande du client : pouvoir importer sa propre image a la place des
   portraits dessines. La photo est rangee dans la base elle-meme, reduite en
   vignette, pour qu'une base copiee sur un autre poste emporte les visages
   avec elle. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const avatars = require('../src/metier/avatars');

const racine = path.join(__dirname, '..');
const lire = (...morceaux) =>
  fs.readFileSync(path.join(racine, ...morceaux), 'utf8').replace(/\r\n/g, '\n');

/** Une photo plausible : un JPEG minuscule encode en base64. */
function photo(octets = 400, type = 'image/jpeg') {
  return 'data:' + type + ';base64,' + Buffer.from('p'.repeat(octets)).toString('base64');
}

test('une photo JPEG, PNG ou WebP est acceptee', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) {
    assert.equal(avatars.estPhotoValide(photo(300, type)), true, type + ' devrait passer');
    assert.equal(avatars.estPortraitValide(photo(300, type)), true);
  }
});

test('les dessins livres restent des portraits valables', () => {
  assert.equal(avatars.estPortraitValide('av-01'), true);
  assert.equal(avatars.estPortraitValide('av-16'), true);
  assert.equal(avatars.estPortraitValide('av-99'), false);
});

test('rien qui puisse porter du code n entre dans la base', () => {
  const refuses = [
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'javascript:alert(1)',
    'data:image/jpeg,<script>alert(1)</script>',
    'data:image/jpeg;base64,<svg onload=alert(1)>',
    '',
    null,
    42,
  ];
  for (const essai of refuses) {
    assert.equal(avatars.estPhotoValide(essai), false, 'devrait etre refuse : ' + String(essai));
    assert.equal(avatars.estPortraitValide(essai), false);
  }
});

test('une photo trop lourde est refusee, la base reste legere', () => {
  const enorme = 'data:image/jpeg;base64,' + 'A'.repeat(avatars.TAILLE_PHOTO_MAX + 4);
  assert.equal(avatars.estPhotoValide(enorme), false);
  assert.equal(avatars.TAILLE_PHOTO_MAX <= 512 * 1024, true,
    'la limite doit rester modeste : une base de caisse se sauvegarde souvent');
});

test('la photo enregistree se relit telle quelle', () => {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  const image = photo(600);

  utilisateurs.definirAvatar(base, patron.id, image);
  const relu = utilisateurs.lister(base).find((c) => c.id === patron.id);
  assert.equal(relu.avatar, image, 'la photo ne doit pas etre remplacee par un dessin');

  // L'ecran de connexion doit l'afficher aussi.
  const surConnexion = utilisateurs.comptesPourConnexion(base)
    .find((c) => c.identifiant === patron.identifiant);
  assert.equal(surConnexion.avatar, image);
  base.close();
});

test('une image douteuse est refusee avec un message comprehensible', () => {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');

  assert.throws(
    () => utilisateurs.definirAvatar(base, patron.id, 'data:image/svg+xml;base64,PHN2Zz4='),
    (erreur) => {
      assert.match(erreur.message, /JPEG ou PNG/);
      return true;
    }
  );
  // Le compte garde son portrait d'avant.
  const relu = utilisateurs.lister(base).find((c) => c.id === patron.id);
  assert.equal(avatars.estPortraitValide(relu.avatar), true);
  base.close();
});

test('on peut revenir a un dessin apres avoir mis une photo', () => {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');

  utilisateurs.definirAvatar(base, patron.id, photo());
  utilisateurs.definirAvatar(base, patron.id, 'av-04');
  const relu = utilisateurs.lister(base).find((c) => c.id === patron.id);
  assert.equal(relu.avatar, 'av-04');
  base.close();
});

test('la photo s affiche par une balise image, jamais par innerHTML', () => {
  const commun = lire('src', 'rendu', 'commun.js');
  const debut = commun.indexOf('function portraitDeCompte');
  const corps = commun.slice(debut, commun.indexOf('\nfunction ', debut + 10));

  // Le danger : une base venue d'ailleurs qui ferait executer du code.
  const avantDessin = corps.slice(0, corps.indexOf('modeles.find'));
  assert.equal(avantDessin.includes('innerHTML'), false,
    'une photo ne doit jamais passer par innerHTML');
  assert.match(corps, /creer\('img'/);
  assert.match(corps, /startsWith\('data:image\//);
});

test('les deux ecrans a portraits passent par la meme fonction', () => {
  for (const fichier of ['connexion.js', 'utilisateurs.js']) {
    const source = lire('src', 'rendu', fichier);
    assert.match(source, /portraitDeCompte\(/, fichier + ' doit utiliser la fonction commune');
    assert.equal(source.includes('.innerHTML = '), false,
      fichier + ' ne doit plus composer de portrait a la main');
  }
});

test('la photo est reduite avant d etre rangee dans la base', () => {
  const reglages = lire('src', 'rendu', 'reglages.js');
  assert.match(reglages, /reduirePhoto\(fichier\)/);
  // Recadrage carre, vignette, et compression jusqu'a tenir dans la limite.
  assert.match(reglages, /canvas/);
  assert.match(reglages, /toDataURL\('image\/jpeg'/);
  assert.match(reglages, /const COTE = 256/);
  // Le SVG est ecarte des le choix du fichier, pas seulement cote base.
  assert.match(reglages, /image\/svg\+xml/);
  assert.match(reglages, /accept: 'image\/jpeg,image\/png,image\/webp'/);
});

test('le bouton d import est propose dans la boite Portrait', () => {
  const reglages = lire('src', 'rendu', 'reglages.js');
  assert.match(reglages, /Importer une photo/);
  const style = lire('src', 'rendu', 'style.css');
  assert.match(style, /\.portrait img \{/);
  assert.match(style, /object-fit: cover/);
});
