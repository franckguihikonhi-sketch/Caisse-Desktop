'use strict';

/* Ecran client des caisses a double ecran.
   Ce que voit l'acheteur : ses articles, son total, sa monnaie. Jamais une
   marge, jamais un stock, jamais le panier du client precedent. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ecranClient = require('../src/metier/ecran-client');
const { ouvrir, lireParametres } = require('../src/donnees/base');

const racine = path.join(__dirname, '..');
const lire = (...bouts) => fs.readFileSync(path.join(racine, ...bouts), 'utf8');

const ecran = (id, x, largeur = 1920) => ({ id, bounds: { x, y: 0, width: largeur, height: 1080 } });

test('un seul ecran : on n ouvre rien par-dessus la caisse', () => {
  assert.equal(ecranClient.choisirEcranClient([ecran(1, 0)], 1), null);
  assert.equal(ecranClient.choisirEcranClient([], null), null);
  assert.equal(ecranClient.choisirEcranClient(null, null), null);
});

test('deux ecrans : le client prend celui qui n est pas la caisse', () => {
  const choisi = ecranClient.choisirEcranClient([ecran(1, 0), ecran(2, 1920)], 1);
  assert.equal(choisi.id, 2);
  // Le caissier peut avoir son ecran a droite : on suit l'ecran principal.
  const inverse = ecranClient.choisirEcranClient([ecran(1, 0), ecran(2, 1920)], 2);
  assert.equal(inverse.id, 1);
});

test('trois ecrans : le plus a droite est celui du comptoir', () => {
  const choisi = ecranClient.choisirEcranClient([ecran(1, 0), ecran(2, 1920), ecran(3, 3840)], 1);
  assert.equal(choisi.id, 3);
});

test('l ecran client est livre eteint', () => {
  const base = ouvrir(':memory:');
  assert.equal(lireParametres(base)['affichage.ecran_client'], '0');
  assert.equal(ecranClient.ecranClientDemande(lireParametres(base)), false);
  base.close();
  assert.equal(ecranClient.ecranClientDemande({ 'affichage.ecran_client': '1' }), true);
  assert.equal(ecranClient.ecranClientDemande({}), false);
});

test('l acheteur voit ses articles et son total', () => {
  const etat = ecranClient.etatAffiche({
    panier: [
      { libelle: 'Biere 66', quantite: 2, totalTtc: 3000 },
      { libelle: 'Attieke poisson', quantite: 1, totalTtc: 2500 },
    ],
    totaux: { totalTtc: 5500 },
    boutique: 'Resto Kelly',
  });
  assert.equal(etat.boutique, 'Resto Kelly');
  assert.equal(etat.lignes.length, 2);
  assert.equal(etat.lignes[0].libelle, 'Biere 66');
  assert.equal(etat.total, 5500);
  assert.equal(etat.nombreArticles, 3);
  assert.equal(etat.vide, false);
});

test('rien de confidentiel ne part vers la salle', () => {
  const etat = ecranClient.etatAffiche({
    panier: [{
      libelle: 'Biere 66', quantite: 1, totalTtc: 1500,
      prixAchatUnitaire: 900, marge: 600, stock: 42, clientCredit: 'Mme Kone',
    }],
    totaux: { totalTtc: 1500, totalBrut: 1500, margeTotale: 600 },
  });
  assert.deepEqual(Object.keys(etat.lignes[0]).sort(), ['libelle', 'quantite', 'total']);
  const texte = JSON.stringify(etat);
  for (const secret of ['900', 'marge', 'stock', 'Kone']) {
    assert.equal(texte.includes(secret), false, 'ne doit pas sortir : ' + secret);
  }
});

test('la monnaie a rendre s affiche, jamais une monnaie negative', () => {
  const base = { panier: [{ libelle: 'Riz', quantite: 1, totalTtc: 4000 }], totaux: { totalTtc: 4000 } };

  // Le client donne 5000 : on annonce 1000.
  assert.equal(ecranClient.etatAffiche({ ...base, mode: 'especes', recu: 5000 }).rendu, 1000);
  // Il n'a pas encore assez donne : on n'annonce rien.
  assert.equal(ecranClient.etatAffiche({ ...base, mode: 'especes', recu: 2000 }).rendu, null);
  assert.equal(ecranClient.etatAffiche({ ...base, mode: 'especes', recu: 0 }).rendu, null);
  // Paye par mobile money ou a credit : pas de monnaie.
  assert.equal(ecranClient.etatAffiche({ ...base, mode: 'mobile', recu: 5000 }).rendu, null);
  assert.equal(ecranClient.etatAffiche({ ...base, mode: 'credit' }).recu, 0);
});

test('un panier tres long ne deborde pas de l ecran', () => {
  const panier = Array.from({ length: 20 }, (_v, i) => ({
    libelle: 'Article ' + (i + 1), quantite: 1, totalTtc: 100,
  }));
  const etat = ecranClient.etatAffiche({ panier, totaux: { totalTtc: 2000 } });
  assert.equal(etat.lignes.length, ecranClient.LIGNES_VISIBLES);
  assert.equal(etat.lignesMasquees, 20 - ecranClient.LIGNES_VISIBLES);
  // On garde les DERNIERS articles : le client suit ce qu'on vient de scanner.
  assert.equal(etat.lignes.at(-1).libelle, 'Article 20');
  assert.equal(etat.nombreArticles, 20, 'le compte total reste juste');
});

test('entre deux clients, l ecran accueille au lieu de rester sur l ancien total', () => {
  const etat = ecranClient.etatAffiche({ panier: [], totaux: null, boutique: 'Resto Kelly' });
  assert.equal(etat.vide, true);
  assert.equal(etat.total, 0);
  assert.equal(etat.lignes.length, 0);
  assert.equal(ecranClient.messageAccueil('Resto Kelly'), 'Bienvenue chez Resto Kelly');
  assert.equal(ecranClient.messageAccueil(''), 'Bienvenue');
});

test('un panier abime n empeche pas d encaisser', () => {
  for (const panier of [null, undefined, 'nimporte', [null], [{}]]) {
    const etat = ecranClient.etatAffiche({ panier, totaux: null });
    assert.equal(Number.isFinite(etat.total), true);
    assert.equal(Array.isArray(etat.lignes), true);
  }
  assert.equal(ecranClient.etatAffiche().total, 0);
  assert.equal(ecranClient.etatAffiche({ totaux: { totalTtc: 'abc' } }).total, 0);
});

test('la page client n affiche rien par innerHTML', () => {
  // On cherche un usage reel, pas le mot dans un commentaire.
  const rendu = lire('src', 'rendu', 'ecran-client.js').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(rendu), false,
    'un libelle d article ne doit jamais pouvoir s executer');
  assert.match(rendu, /textContent/);
});

test('la page client n a aucun pouvoir sur la caisse', () => {
  const pont = lire('src', 'principal', 'passerelle-client.js');
  // Elle ecoute, et c'est tout : pas d'invoke, pas de send.
  assert.equal(pont.includes('ipcRenderer.invoke'), false);
  assert.equal(pont.includes('ipcRenderer.send'), false);
  assert.match(pont, /ipcRenderer\.on/);
  assert.match(pont, /contextIsolation|exposeInMainWorld/);

  const page = lire('src', 'rendu', 'ecran-client.html');
  assert.match(page, /Content-Security-Policy/);
  assert.match(page, /default-src 'none'/);
});

test('la fenetre client est isolee et ne vole pas la saisie du caissier', () => {
  const fenetre = lire('src', 'principal', 'fenetre-client.js');
  assert.match(fenetre, /contextIsolation: true/);
  assert.match(fenetre, /nodeIntegration: false/);
  assert.match(fenetre, /focusable: false/);
  assert.match(fenetre, /preload: path\.join\(__dirname, 'passerelle-client\.js'\)/);
  // Un ecran debranche en pleine journee ne doit pas figer la caisse.
  assert.match(fenetre, /display-removed/);
  assert.match(fenetre, /display-added/);
});

test('la caisse envoie l etat a chaque changement du panier et du montant recu', () => {
  const vente = lire('src', 'rendu', 'vente.js');
  assert.match(vente, /envoyerEcranClient\(\)/);
  // Dans rafraichirTotaux : chaque ajout, retrait ou remise.
  assert.match(vente, /afficheur-total-vente[\s\S]{0,200}this\.envoyerEcranClient\(\);/);
  // Et quand le caissier tape ce que le client lui donne.
  assert.match(vente, /montant-recu'\)\.addEventListener\('input'[\s\S]{0,300}envoyerEcranClient/);
  // Un ecran client en panne ne doit jamais bloquer un encaissement.
  assert.match(vente, /ecranClient\.afficher\(\{[\s\S]{0,600}\.catch\(\(\) => \{\}\)/);
});

test('le reglage existe dans l interface et passe par le pont', () => {
  const html = lire('src', 'rendu', 'index.html');
  assert.match(html, /formulaire-ecran-client/);
  assert.match(html, /name="affichage\.ecran_client"/);
  assert.match(html, /Etendre/, 'le mode Dupliquer est le piege a signaler');

  assert.match(lire('src', 'rendu', 'app.js'), /enregistrerEcranClient/);
  assert.match(lire('src', 'rendu', 'reglages.js'), /chargerEcranClient/);

  const pont = lire('src', 'principal', 'passerelle.js');
  for (const canal of ['ecranClient:etat', 'ecranClient:appliquer', 'ecranClient:afficher']) {
    assert.equal(pont.includes(canal), true, 'canal manquant : ' + canal);
  }
  // Allumer l'ecran client est un reglage : un vendeur ne le change pas.
  assert.match(lire('src', 'principal', 'principal.js'),
    /ecranClient:appliquer[\s\S]{0,200}PARAMETRES_GERER/);
});

test('un installateur d enseigne peut livrer l ecran client deja allume', () => {
  const preconfiguration = require('../src/donnees/preconfiguration');
  assert.equal(preconfiguration.CLES_AUTORISEES.includes('affichage.ecran_client'), true);
});

test('l ecran client est en fond blanc et ecriture rouge', () => {
  const page = lire('src', 'rendu', 'ecran-client.html');

  assert.match(page, /background: #fff;/, 'le fond doit etre blanc');
  assert.match(page, /--rouge: #c1121f/, 'le texte doit etre rouge');
  // Plus aucune trace du fond sombre d'origine, sinon des zones resteraient noires.
  assert.equal(page.includes('#0f1b2a'), false, 'fond sombre oublie quelque part');
  assert.equal(page.includes('#0b7f4d'), false, 'bandeau vert oublie en haut');
  assert.equal(page.includes('color: #fff;\n    display: flex'), false);

  // La fenetre s'ouvre en blanc : sinon l'acheteur voit un eclair noir.
  assert.match(lire('src', 'principal', 'fenetre-client.js'), /backgroundColor: '#ffffff'/);
});

test('fermer la caisse ferme aussi l ecran client', () => {
  const principal = lire('src', 'principal', 'principal.js');

  // Sans cela, l'ecran client -- sans cadre, absent de la barre des taches --
  // garde l'application en vie : la mise a jour affiche
  // « Ivoire-Gestion is running » et personne ne sait quoi fermer.
  assert.match(principal, /fenetre\.on\('closed'[\s\S]{0,400}fenetreClient\.fermer\(\)/);
  // Et a la fermeture complete de l'application.
  assert.match(principal, /before-quit[\s\S]{0,200}fenetreClient\.fermer\(\)/);
});

test('l ecriture de l ecran client ne descend jamais sous 18', () => {
  const page = lire('src', 'rendu', 'ecran-client.html');
  assert.match(page, /font-size: 18px;/, 'taille de base demandee');

  // Chaque taille garde un plancher en pixels : sur un petit deuxieme ecran,
  // les « vh » seuls donnaient un texte minuscule au bout du comptoir.
  const tailles = [...page.matchAll(/font-size: ([^;]+);/g)].map((m) => m[1].trim());
  for (const taille of tailles) {
    if (taille === '18px') continue;
    assert.match(taille, /^max\((\d+)px, [\d.]+vh\)$/, 'taille sans plancher : ' + taille);
    assert.ok(Number(taille.match(/(\d+)px/)[1]) >= 18, 'plancher sous 18 : ' + taille);
  }
  // Le total reste la plus grosse chose de l'ecran.
  assert.match(page, /\.total \{[\s\S]*?font-size: max\(52px/);
});
