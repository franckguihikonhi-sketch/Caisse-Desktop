'use strict';

/* Audit de A a Z des onglets.
 *
 * Les tests par module verifient chaque brique. Ici on verifie que l'ensemble
 * tient debout : chaque onglet de la barre mene a un ecran qui existe, qui est
 * charge par la page, dont le module sait s'activer, dont la permission est
 * une vraie permission, et dont tous les appels a la passerelle aboutissent a
 * un canal reellement enregistre.
 *
 * C'est ce qui attrape l'onglet qui ouvre un ecran vide, le bouton qui appelle
 * une fonction inexistante, et le canal oublie cote processus principal.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RACINE = path.join(__dirname, '..');
const lire = (...p) => fs.readFileSync(path.join(RACINE, ...p), 'utf8');

const HTML = lire('src', 'rendu', 'index.html');
const APP = lire('src', 'rendu', 'app.js');
const PASSERELLE = lire('src', 'principal', 'passerelle.js');
// Les canaux vivent a deux endroits : canaux.js pour le metier, principal.js
// pour ce qui touche a la fenetre, aux fichiers et aux bases.
const CANAUX = lire('src', 'principal', 'canaux.js') + lire('src', 'principal', 'principal.js');

const { PERMISSIONS } = require('../src/donnees/utilisateurs');

/** Les onglets, lus dans la barre de navigation elle-meme. */
function onglets() {
  const barre = HTML.slice(HTML.indexOf('<nav class="navigation">'), HTML.indexOf('</nav>'));
  return [...barre.matchAll(/<button([^>]*)>/g)].map((m) => {
    const attributs = m[1];
    const valeur = (nom) => (attributs.match(new RegExp(nom + '="([^"]*)"')) || [])[1] ?? null;
    return {
      vue: valeur('data-vue'),
      permission: valeur('data-permission'),
      permissionAny: valeur('data-permission-any'),
      restaurant: valeur('data-restaurant') === 'oui',
    };
  }).filter((o) => o.vue);
}

const ONGLETS = onglets();
const TOUTES_PERMISSIONS = new Set(Object.values(PERMISSIONS));

test('la barre porte bien tous les ecrans du logiciel', () => {
  const attendus = [
    'tableauBord', 'vente', 'achats', 'depenses', 'benefices', 'clotures', 'audit',
    'stock', 'articles', 'clients', 'fournisseurs', 'journal', 'utilisateurs',
    'fichier', 'reglages',
  ];
  const presents = ONGLETS.map((o) => o.vue);
  for (const vue of attendus) {
    assert.ok(presents.includes(vue), 'onglet manquant dans la barre : ' + vue);
  }
});

test('chaque onglet ouvre un ecran qui existe vraiment', () => {
  for (const onglet of ONGLETS) {
    assert.ok(
      HTML.includes('id="vue-' + onglet.vue + '"'),
      'l onglet ' + onglet.vue + ' n a pas d ecran dans la page'
    );
    assert.match(
      APP, new RegExp('\\n\\s*' + onglet.vue + ':\\s*\\{\\s*titre:'),
      'l onglet ' + onglet.vue + ' n a pas de titre declare'
    );
  }
});

test('chaque ecran a un module charge par la page et capable de s activer', () => {
  const declarations = [...APP.matchAll(/\n\s*([a-zA-Z]+):\s*\{\s*titre:\s*'[^']*',\s*module:\s*\(\)\s*=>\s*([A-Za-z]+)\s*\}/g)];
  const modules = new Map(declarations.map((m) => [m[1], m[2]]));

  for (const onglet of ONGLETS) {
    const nomModule = modules.get(onglet.vue);
    assert.ok(nomModule, 'aucun module branche sur l onglet ' + onglet.vue);

    // Le fichier qui declare ce module doit etre charge par index.html.
    const fichiers = fs.readdirSync(path.join(RACINE, 'src', 'rendu')).filter((f) => f.endsWith('.js'));
    const porteur = fichiers.find((f) => new RegExp('(const|var|let)\\s+' + nomModule + '\\s*=').test(lire('src', 'rendu', f)));
    assert.ok(porteur, 'le module ' + nomModule + ' n est declare dans aucun fichier du rendu');
    assert.ok(
      HTML.includes('src="' + porteur + '"'),
      'le fichier ' + porteur + ' n est pas charge par index.html'
    );

    const source = lire('src', 'rendu', porteur);
    assert.match(
      source, new RegExp('(async\\s+)?activer\\s*\\('),
      'le module ' + nomModule + ' ne sait pas s activer'
    );
  }
});

test('les permissions des onglets sont de vraies permissions', () => {
  for (const onglet of ONGLETS) {
    if (onglet.permission) {
      assert.ok(
        TOUTES_PERMISSIONS.has(onglet.permission),
        'permission inconnue sur l onglet ' + onglet.vue + ' : ' + onglet.permission
      );
    }
    for (const p of (onglet.permissionAny ?? '').split(',').map((v) => v.trim()).filter(Boolean)) {
      assert.ok(TOUTES_PERMISSIONS.has(p), 'permission inconnue sur l onglet ' + onglet.vue + ' : ' + p);
    }
  }
  // L'onglet Aide a ete retire a la demande du client : plus aucun ecran ne
  // doit y renvoyer, ni dans la barre, ni dans le code des vues.
  assert.ok(!ONGLETS.some((o) => o.vue === 'aide'), 'l onglet Aide ne doit plus exister');
  assert.ok(!HTML.includes('id="vue-aide"'), 'l ecran Aide ne doit plus exister');
  assert.ok(!HTML.includes('aide.js'), 'le script de l aide ne doit plus etre charge');
});

test('tout appel des ecrans a la passerelle aboutit a un canal enregistre', () => {
  const fichiers = fs.readdirSync(path.join(RACINE, 'src', 'rendu')).filter((f) => f.endsWith('.js'));
  const appels = new Set();
  for (const fichier of fichiers) {
    const source = lire('src', 'rendu', fichier);
    for (const m of source.matchAll(/window\.caisse\.([a-zA-Z]+)\.([a-zA-Z]+)/g)) {
      appels.add(m[1] + '.' + m[2]);
    }
  }
  assert.ok(appels.size > 40, 'l audit doit voir les appels des ecrans, il en a trouve ' + appels.size);

  for (const appel of [...appels].sort()) {
    const [famille, methode] = appel.split('.');
    // La famille doit exister dans la passerelle...
    const bloc = PASSERELLE.match(new RegExp('\\n  ' + famille + ':\\s*\\{([\\s\\S]*?)\\n  \\}'));
    assert.ok(bloc, 'famille absente de la passerelle : ' + famille);
    // ...et la methode y etre exposee.
    assert.match(
      bloc[1], new RegExp('(^|\\s)' + methode + ':'),
      'methode absente de la passerelle : ' + appel
    );

    // Un canal expose doit etre repondu par le processus principal.
    const canal = bloc[1].match(new RegExp('(^|\\s)' + methode + ":\\s*appeler\\('([^']+)'\\)"));
    if (canal) {
      assert.ok(
        CANAUX.includes("'" + canal[2] + "'"),
        'canal jamais enregistre cote principal : ' + canal[2] + ' (' + appel + ')'
      );
    }
  }
});

test('le mode restaurant renomme les onglets sans en supprimer aucun', () => {
  // Vente devient Commande, Articles devient Carte, Achats devient Boissons.
  assert.match(APP, /data-vue="vente"[^]*?restaurant \? 'Commande' : 'Vente'/);
  assert.match(APP, /data-vue="articles"[^]*?restaurant \? 'Carte' : 'Articles'/);
  assert.match(APP, /data-vue="achats"[^]*?restaurant \? 'Boissons' : 'Achats'/);
  assert.match(APP, /VUES\.vente\.titre = restaurant \? 'Prise de commande' : 'Vente'/);

  // Les onglets renommes restent dans la barre : le stock des boissons et le
  // controle des manquants doivent rester accessibles.
  for (const vue of ['vente', 'achats', 'articles']) {
    const onglet = ONGLETS.find((o) => o.vue === vue);
    assert.ok(onglet, 'onglet ' + vue + ' disparu de la barre');
    assert.equal(onglet.restaurant, false, 'l onglet ' + vue + ' ne doit pas etre reserve au restaurant');
  }

  // Propres au maquis : les depenses de marche et l'appro des plats. Une
  // boutique de revente n'a ni marche du matin ni cuisine.
  const propresAuMaquis = ONGLETS.filter((o) => o.restaurant).map((o) => o.vue);
  assert.deepEqual(propresAuMaquis, ['depenses', 'approPlats']);
});
