'use strict';

/* Pare-feu Windows et port de salle.
   Le serveur peut ecouter parfaitement et rester injoignable : Windows refuse
   par defaut les connexions entrantes. Le logiciel pose donc la regle lui-meme,
   sans quoi le patron devrait ecrire du netsh a la main. */

const test = require('node:test');
const assert = require('node:assert/strict');

const parefeu = require('../src/principal/parefeu');

/** Faux lanceur de commandes : retient ce qui aurait ete execute. */
function espion(reponse = { ok: true, sortie: 'Ok.', erreur: null }) {
  const appels = [];
  const executer = async (programme, arguments_) => {
    appels.push([programme, ...arguments_].join(' '));
    return typeof reponse === 'function' ? reponse(arguments_) : reponse;
  };
  return { appels, executer };
}

test('sous Windows, le port de la salle est ouvert tout seul', async () => {
  const { appels, executer } = espion();
  const resultat = await parefeu.autoriserPort(8787, { plateforme: 'win32', executer });

  assert.deepEqual(resultat, { applicable: true, ouvert: true });
  const ajout = appels.find((commande) => commande.includes('add rule'));
  assert.match(ajout, /netsh advfirewall firewall add rule/);
  assert.match(ajout, /localport=8787/);
  assert.match(ajout, /protocol=TCP/);
  assert.match(ajout, /dir=in/);
});

test('la regle ne s ouvre que sur le Wi-Fi du maquis, jamais en public', async () => {
  const { appels, executer } = espion();
  await parefeu.autoriserPort(8787, { plateforme: 'win32', executer });
  const ajout = appels.find((commande) => commande.includes('add rule'));
  assert.match(ajout, /profile=private/);
  assert.equal(/profile=(public|any)/.test(ajout), false,
    'la caisse ne doit jamais s ouvrir sur un reseau public');
});

test('changer de port ne laisse pas l ancien ouvert', async () => {
  const { appels, executer } = espion();
  await parefeu.autoriserPort(9000, { plateforme: 'win32', executer });
  assert.equal(appels[0].includes('delete rule'), true,
    'l ancienne regle part avant que la nouvelle arrive');
  assert.equal(appels.length, 2);
});

test('eteindre la salle referme le port', async () => {
  const { appels, executer } = espion();
  const resultat = await parefeu.refermer({ plateforme: 'win32', executer });
  assert.deepEqual(resultat, { applicable: true, retire: true });
  assert.match(appels[0], /delete rule/);
});

test('quand Windows refuse, le patron recoit une consigne utilisable', async () => {
  const { executer } = espion((arguments_) =>
    arguments_.includes('add')
      ? { ok: false, sortie: '', erreur: 'Acces refuse.' }
      : { ok: true, sortie: '', erreur: null });

  const resultat = await parefeu.autoriserPort(8787, { plateforme: 'win32', executer });
  assert.equal(resultat.ouvert, false);
  // Une consigne, pas un code d'erreur.
  assert.match(resultat.raison, /administrateur/i);
  assert.match(resultat.raison, /Reseaux prives/i);
  assert.equal(resultat.raison.includes('netsh'), false,
    'on ne demande pas au patron de taper une commande');
});

test('ailleurs que sous Windows, on ne touche a rien', async () => {
  const { appels, executer } = espion();
  const resultat = await parefeu.autoriserPort(8787, { plateforme: 'linux', executer });
  assert.deepEqual(resultat, { applicable: false, ouvert: true });
  assert.equal(appels.length, 0);
});

test('un port absurde n ouvre aucune regle', async () => {
  const { appels, executer } = espion();
  for (const port of [0, 80, 70000, 1.5]) {
    const resultat = await parefeu.autoriserPort(port, { plateforme: 'win32', executer });
    assert.equal(resultat.ouvert, false, 'port accepte a tort : ' + port);
  }
  assert.equal(appels.length, 0);
});

test('le demarrage de la salle passe par le pare-feu', () => {
  const source = require('node:fs')
    .readFileSync(require('node:path').join(__dirname, '..', 'src', 'principal', 'principal.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  assert.match(source, /parefeu\.autoriserPort\(ouvert\.port\)/);
  assert.match(source, /parefeu\.refermer\(\)/);
  // L'avertissement doit remonter jusqu'a l'ecran des reglages.
  assert.match(source, /avertissement: passage\.ouvert \? null : passage\.raison/);
});
