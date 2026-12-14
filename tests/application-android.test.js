'use strict';

/* Application Android de salle.
   Elle n'est qu'une fenetre sur le poste de caisse : pas de base, pas
   d'imprimante, pas d'argent. Ces tests gardent cette promesse, et verifient
   que l'APK reste fabricable par GitHub. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const racine = path.join(__dirname, '..');

function lire(...morceaux) {
  return fs.readFileSync(path.join(racine, ...morceaux), 'utf8').replace(/\r\n/g, '\n');
}

test('le projet Android a tout ce qu il faut pour se construire', () => {
  for (const fichier of [
    ['android', 'settings.gradle'],
    ['android', 'build.gradle'],
    ['android', 'app', 'build.gradle'],
    ['android', 'app', 'src', 'main', 'AndroidManifest.xml'],
    ['android', 'app', 'src', 'main', 'java', 'ci', 'ivoiregestion', 'salle', 'ActiviteSalle.java'],
    ['android', 'app', 'src', 'main', 'res', 'layout', 'activite_salle.xml'],
    ['.github', 'workflows', 'build-android.yml'],
  ]) {
    assert.equal(fs.existsSync(path.join(racine, ...fichier)), true, fichier.join('/') + ' manque');
  }
});

test('l application tourne sur les telephones encore en service', () => {
  const build = lire('android', 'app', 'build.gradle');
  // Android 7 : un telephone achete il y a dix ans doit encore prendre la commande.
  assert.match(build, /minSdk 24/);
  assert.match(build, /applicationId 'ci\.ivoiregestion\.salle'/);
});

test('le telephone peut joindre le poste de caisse en Wi-Fi', () => {
  const manifeste = lire('android', 'app', 'src', 'main', 'AndroidManifest.xml');
  assert.match(manifeste, /android\.permission\.INTERNET/);
  assert.match(manifeste, /networkSecurityConfig="@xml\/reseau_local"/);

  const reseau = lire('android', 'app', 'src', 'main', 'res', 'xml', 'reseau_local.xml');
  // Le poste de caisse n'a pas de certificat : le texte clair doit passer.
  assert.match(reseau, /<base-config cleartextTrafficPermitted="true" \/>/);
  // Piege deja tombe une fois : Android compare les <domain> par nom exact et
  // non par plage d'adresses, donc « 192.168.0.0 » ne couvre pas
  // « 192.168.1.10 » et bloquait la connexion au poste de caisse.
  const sansCommentaires = reseau.replace(/<!--[\s\S]*?-->/g, '');
  assert.equal(/<domain/.test(sansCommentaires), false,
    'pas de liste de domaines : elle ne sait pas couvrir une plage d adresses');
});

test('le telephone sait retrouver la caisse sans qu on tape une adresse', () => {
  const source = lire('android', 'app', 'src', 'main', 'java', 'ci', 'ivoiregestion', 'salle',
    'ActiviteSalle.java');
  assert.match(source, /api\/sante/);
  assert.match(source, /ivoire-gestion-salle/);
  assert.match(source, /PORT_PAR_DEFAUT = 8787/);

  // La carte d'identite doit exister cote poste de caisse, et sans jeton.
  const serveur = lire('src', 'principal', 'serveur-salle.js');
  assert.match(serveur, /\/api\/sante/);
  assert.match(serveur, /application: 'ivoire-gestion-salle'/);
});

test('les pannes de salle se disent en mots clairs', () => {
  const textes = lire('android', 'app', 'src', 'main', 'res', 'values', 'strings.xml');
  // Le serveur en 4G ne doit pas chercher une faute dans l'adresse.
  assert.match(textes, /n\\'est pas sur le Wi-Fi/);
  assert.match(textes, /erreur_vide/);
  const source = lire('android', 'app', 'src', 'main', 'java', 'ci', 'ivoiregestion', 'salle',
    'ActiviteSalle.java');
  assert.match(source, /TRANSPORT_WIFI/);
});

test('l application ne demande aucune permission intrusive', () => {
  const manifeste = lire('android', 'app', 'src', 'main', 'AndroidManifest.xml');
  for (const abus of ['CAMERA', 'ACCESS_FINE_LOCATION', 'READ_CONTACTS', 'RECORD_AUDIO',
    'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE']) {
    assert.equal(manifeste.includes(abus), false, 'permission inutile demandee : ' + abus);
  }
});

test('aucune cle de signature n est gardee dans le depot', () => {
  const build = lire('android', 'app', 'build.gradle');
  assert.equal(/storePassword|keyPassword|signingConfigs/.test(build), false,
    'la signature de debogage suffit : rien a cacher dans le depot');
  for (const fichier of fs.readdirSync(path.join(racine, 'android'), { recursive: true })) {
    assert.equal(/\.(jks|keystore)$/.test(String(fichier)), false,
      'cle de signature versionnee : ' + fichier);
  }
});

test('l adresse tapee par le serveur est completee toute seule', () => {
  const source = lire('android', 'app', 'src', 'main', 'java', 'ci', 'ivoiregestion', 'salle',
    'ActiviteSalle.java');
  // Le serveur tape « 192.168.1.10 » : le code ajoute http:// et le port 8787.
  assert.match(source, /propre = "http:\/\/" \+ propre;/);
  assert.match(source, /propre \+ ":" \+ PORT_PAR_DEFAUT/);
  // L'adresse est retenue : on ne la retape pas a chaque service.
  assert.match(source, /CLE_ADRESSE/);
});

test('le telephone ne touche ni au fichier du poste ni a l argent', () => {
  const source = lire('android', 'app', 'src', 'main', 'java', 'ci', 'ivoiregestion', 'salle',
    'ActiviteSalle.java');
  assert.match(source, /setAllowFileAccess\(false\)/);
  assert.match(source, /setAllowContentAccess\(false\)/);
  assert.equal(/sqlite|SQLite|encaisser/i.test(source), false,
    'aucune donnee de caisse ne vit sur le telephone');
});

test('l APK se publie a part, sans effacer la version Windows', () => {
  const android = lire('.github', 'workflows', 'build-android.yml');
  const windows = lire('.github', 'workflows', 'build-windows.yml');
  assert.match(android, /gh release create salle-android/);
  assert.equal(android.includes('release delete derniere-version'), false,
    'le workflow Android ne doit jamais toucher a la release Windows');
  assert.match(windows, /gh release delete derniere-version/);
  assert.equal(windows.includes('salle-android'), false,
    'le workflow Windows ne doit jamais toucher a la release Android');
});

test('le build Electron n embarque pas le projet Android', () => {
  const paquet = JSON.parse(lire('package.json'));
  const embarques = paquet.build.files.join(' ');
  assert.equal(embarques.includes('android'), false,
    'le projet Android alourdirait l installateur Windows pour rien');
  const ignores = lire('.gitignore');
  assert.match(ignores, /android\/app\/build\//);
  assert.match(ignores, /\*\.apk/);
});
