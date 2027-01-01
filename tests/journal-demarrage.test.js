'use strict';

/* « Rien ne se passe quand je double-clique. »
   C'est le symptome le plus difficile a traiter : l'application meurt avant
   d'avoir une fenetre pour dire pourquoi. Le processus principal doit donc
   tracer chaque demarrage dans un fichier texte, et n'avaler aucune erreur en
   silence. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PRINCIPAL = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'principal', 'principal.js'), 'utf8'
);

test('le demarrage laisse une trace ecrite', () => {
  assert.match(PRINCIPAL, /journal-demarrage\.txt/, 'le journal doit avoir un nom de fichier fixe');
  assert.match(PRINCIPAL, /function noterDemarrage/);
  assert.match(PRINCIPAL, /noterDemarrage\(\s*\n?\s*'Demarrage/, 'chaque lancement doit etre note');
  assert.match(PRINCIPAL, /Fenetre ouverte sur la base/, 'un demarrage reussi doit se voir');
});

test('aucune erreur de demarrage n est avalee en silence', () => {
  assert.match(PRINCIPAL, /process\.on\('uncaughtException'/);
  assert.match(PRINCIPAL, /process\.on\('unhandledRejection'/);
  assert.match(PRINCIPAL, /showErrorBox\(\s*\n?\s*'Ivoire-Gestion n a pas pu demarrer'/,
    'l utilisateur doit voir le message, pas seulement le fichier');
});

test('le journal dit si on tourne en portable', () => {
  assert.match(PRINCIPAL, /PORTABLE_EXECUTABLE_DIR/,
    'il faut distinguer un lancement portable d une installation');
  assert.match(PRINCIPAL, /process\.versions\.electron/);
});

test('la livraison Windows propose un vrai dossier portable', () => {
  const flux = fs.readFileSync(
    path.join(__dirname, '..', '.github', 'workflows', 'build-windows.yml'), 'utf8'
  );
  const pathPackage = fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8');
  assert.match(flux, /Ivoire-Gestion-Portable-Dossier-x64\.zip/,
    'le dossier de l application doit etre publie, pas seulement l auto-extracteur');
  assert.match(flux, /\$chemins \+= \$dossier/, 'le zip du dossier doit rejoindre les fichiers publies');
  assert.match(flux, /ZipFile\]::OpenRead/,
    'une archive illisible ne doit jamais etre publiee : on l ouvre avant d envoyer');
  assert.match(
    pathPackage, /"zip"/,
    'electron-builder doit fabriquer l archive, Compress-Archive produisait un zip illisible'
  );
});
