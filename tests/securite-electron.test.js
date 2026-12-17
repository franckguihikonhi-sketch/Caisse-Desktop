'use strict';

/*
 * Garde-fous de securite Electron. Ces regles ne se voient pas a l'ecran : une
 * ligne changee par distraction ouvrirait l'application a du code exterieur
 * sans que rien ne casse visiblement. Ces tests echouent avant la livraison.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');
const lire = (relatif) => fs.readFileSync(path.join(racine, relatif), 'utf8');

test('la fenetre principale reste isolee du systeme', () => {
  const principal = lire('src/principal/principal.js');
  assert.match(principal, /contextIsolation:\s*true/);
  assert.match(principal, /nodeIntegration:\s*false/);
  assert.doesNotMatch(principal, /webSecurity:\s*false/);
  assert.doesNotMatch(principal, /allowRunningInsecureContent:\s*true/);
});

test('rien dans le rendu ne peut atteindre Node directement', () => {
  const dossier = path.join(racine, 'src', 'rendu');
  for (const fichier of fs.readdirSync(dossier).filter((f) => f.endsWith('.js'))) {
    const contenu = fs.readFileSync(path.join(dossier, fichier), 'utf8');
    assert.doesNotMatch(contenu, /\brequire\s*\(/, fichier + ' ne doit pas appeler require');
    assert.doesNotMatch(contenu, /\bprocess\.(env|binding)\b/, fichier + ' ne doit pas lire process');
    assert.doesNotMatch(contenu, /\beval\s*\(/, fichier + ' ne doit pas evaluer de code');
  }
});

test('la page declare une politique de securite de contenu stricte', () => {
  const page = lire('src/rendu/index.html');
  const csp = page.match(/Content-Security-Policy"\s*\n?\s*content="([^"]+)"/);

  assert.ok(csp, 'la page doit porter une politique de securite de contenu');
  assert.match(csp[1], /default-src 'none'/);
  assert.match(csp[1], /script-src 'self'/);
  assert.doesNotMatch(csp[1], /unsafe-inline/);
  assert.doesNotMatch(csp[1], /unsafe-eval/);
  assert.doesNotMatch(csp[1], /https?:/, 'aucune ressource exterieure ne doit etre autorisee');
});

test('aucune ressource distante ne se glisse dans l interface', () => {
  const page = lire('src/rendu/index.html');
  const feuille = lire('src/rendu/style.css');
  assert.doesNotMatch(page, /src="https?:/);
  assert.doesNotMatch(page, /href="https?:/);
  assert.doesNotMatch(feuille, /url\(\s*['"]?https?:/);
  assert.doesNotMatch(feuille, /@import\s+url\(\s*['"]?https?:/);
});

test('le lien vers l exterieur passe par le navigateur du systeme', () => {
  const principal = lire('src/principal/principal.js');
  assert.match(principal, /setWindowOpenHandler/);
  assert.match(principal, /action:\s*'deny'/);
});

test('l executable livre est verrouille par les fuses Electron', () => {
  const paquet = JSON.parse(lire('package.json'));
  assert.equal(paquet.build.afterPack, 'scripts/apres-empaquetage.js');
  assert.equal(paquet.build.asar, true);

  const script = lire('scripts/apres-empaquetage.js');
  for (const interrupteur of [
    'RunAsNode', 'EnableCookieEncryption', 'EnableNodeOptionsEnvironmentVariable',
    'EnableNodeCliInspectArguments', 'OnlyLoadAppFromAsar',
  ]) {
    assert.match(script, new RegExp('FuseV1Options\\.' + interrupteur), interrupteur + ' doit etre regle');
  }
});

test('la chaine de construction verifie les dependances livrees', () => {
  const paquet = JSON.parse(lire('package.json'));
  assert.match(paquet.scripts.audit, /--omit=dev/);
  assert.match(paquet.scripts.audit, /--audit-level=high/);

  for (const flux of ['build-windows', 'verification']) {
    assert.match(lire('.github/workflows/' + flux + '.yml'), /npm run audit/);
  }
  assert.ok(fs.existsSync(path.join(racine, '.github/dependabot.yml')));
  assert.ok(fs.existsSync(path.join(racine, '.github/workflows/codeql.yml')));
});

test('aucune dependance n est embarquee dans l application livree', () => {
  const paquet = JSON.parse(lire('package.json'));
  assert.deepEqual(paquet.dependencies ?? {}, {},
    'l application doit rester sans dependance de production');
});
