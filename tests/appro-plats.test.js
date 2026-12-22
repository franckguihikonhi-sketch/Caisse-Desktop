'use strict';

/* Appro plats : le stock de la cuisine, et rien que la cuisine.
   Le patron prepare des portions le matin, la caisse les decompte, il declare
   les invendus le soir. Les boissons n'entrent jamais dans cet ecran. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const approPlats = require('../src/donnees/appro-plats');
const metier = require('../src/metier/appro-plats');

const racine = path.join(__dirname, '..');
const lire = (...bouts) => fs.readFileSync(path.join(racine, ...bouts), 'utf8');

function carte() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  const plat = articles.creer(base, {
    reference: 'ATT', designation: 'Attieke poisson', prixUnitaire: 2500,
    categorie: 'Plats', suiviStock: false,
  });
  const biere = articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1500,
    categorie: 'Bieres', stock: 40,
  });
  return { base, plat, biere };
}

test('un plat est ce qui part en cuisine, une boisson reste au bar', () => {
  const familles = 'Bieres, Sucreries, Boissons';
  assert.equal(metier.estPlat({ categorie: 'Plats' }, familles), true);
  assert.equal(metier.estPlat({ categorie: 'Grillades' }, familles), true);
  assert.equal(metier.estPlat({ categorie: 'Bieres' }, familles), false);
  // La casse et les espaces ne doivent pas faire basculer un article de cote.
  assert.equal(metier.estPlat({ categorie: '  bieres ' }, familles), false);
  // Sans famille, c'est de la cuisine : on prefere le montrer que le perdre.
  assert.equal(metier.estPlat({ categorie: null }, familles), true);
});

test('l ecran ne liste que les plats', () => {
  const { base } = carte();
  const { plats } = approPlats.lister(base);
  assert.deepEqual(plats.map((p) => p.designation), ['Attieke poisson']);
  base.close();
});

test('approvisionner ajoute des portions et retient le cout matiere', () => {
  const { base, plat } = carte();
  const apres = approPlats.approvisionner(base, { articleId: plat.id, quantite: 20, prixAchatUnitaire: 900 });

  assert.equal(apres.stock, 20);
  assert.equal(apres.prixAchat, 900);
  assert.equal(apres.prixVente, 2500);
  assert.equal(apres.marge.gain, 1600);
  assert.equal(apres.marge.taux, 64);
  assert.equal(apres.etat, 'ok');
  base.close();
});

test('un plat sans decompte se met a decompter des le premier appro', () => {
  const { base, plat } = carte();
  // Livre sans suivi : sinon le patron approvisionne et le stock ne bouge
  // jamais, sans aucun message pour le lui dire.
  assert.equal(articles.lireParId(base, plat.id).suiviStock, false);
  const apres = approPlats.approvisionner(base, { articleId: plat.id, quantite: 10 });
  assert.equal(apres.suiviStock, true);
  assert.equal(apres.stock, 10);
  base.close();
});

test('une boisson est refusee, meme en appelant directement', () => {
  const { base, biere } = carte();
  for (const appel of [
    () => approPlats.approvisionner(base, { articleId: biere.id, quantite: 5 }),
    () => approPlats.declarerPerte(base, { articleId: biere.id, quantite: 1, motif: 'casse' }),
    () => approPlats.fixerPrix(base, { articleId: biere.id, prixVente: 2000 }),
  ]) {
    assert.throws(appel, /servi au bar/, 'le bar ne doit pas etre touche depuis Appro plats');
  }
  // Et son stock n'a pas bouge d'une unite.
  assert.equal(articles.lireParId(base, biere.id).stock, 40);
  base.close();
});

test('les invendus du soir sortent du stock et exigent une explication', () => {
  const { base, plat } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 20, prixAchatUnitaire: 900 });

  assert.throws(
    () => approPlats.declarerPerte(base, { articleId: plat.id, quantite: 3, motif: '   ' }),
    /pourquoi/,
    'une perte sans motif ne doit pas passer'
  );

  const apres = approPlats.declarerPerte(base, { articleId: plat.id, quantite: 3, motif: 'invendus du soir' });
  assert.equal(apres.stock, 17);
  base.close();
});

test('on ne peut pas perdre plus de portions qu il n en reste', () => {
  const { base, plat } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 5 });
  assert.throws(
    () => approPlats.declarerPerte(base, { articleId: plat.id, quantite: 9, motif: 'jetes' }),
    /Stock insuffisant/
  );
  assert.equal(approPlats.lister(base).plats[0].stock, 5);
  base.close();
});

test('les prix se corrigent sans ouvrir la fiche article complete', () => {
  const { base, plat } = carte();
  const apres = approPlats.fixerPrix(base, { articleId: plat.id, prixVente: 3000, prixAchatUnitaire: 1200 });
  assert.equal(apres.prixVente, 3000);
  assert.equal(apres.prixAchat, 1200);
  assert.equal(apres.marge.gain, 1800);

  assert.throws(() => approPlats.fixerPrix(base, { articleId: plat.id, prixVente: 0 }), /positif/);
  assert.throws(() => approPlats.fixerPrix(base, { articleId: plat.id, prixAchatUnitaire: -5 }), /negatif/);
  assert.throws(() => approPlats.fixerPrix(base, { articleId: plat.id }), /Aucun prix/);
  base.close();
});

test('un plat qui coute plus cher qu il ne rapporte est signale', () => {
  const perte = metier.marge(1000, 1400);
  assert.equal(perte.gain, -400);
  assert.equal(perte.perte, true);
  // Sans prix d'achat on n'invente pas un taux de marge.
  assert.equal(metier.marge(2500, 0).taux, null);
  assert.equal(metier.marge(2500, 0).perte, false);
});

test('l etat dit ce qui est epuise et ce qui va manquer', () => {
  assert.equal(metier.etatStock({ stock: 0, seuilAlerte: 5, suiviStock: true }), 'epuise');
  assert.equal(metier.etatStock({ stock: 4, seuilAlerte: 5, suiviStock: true }), 'bientot');
  assert.equal(metier.etatStock({ stock: 30, seuilAlerte: 5, suiviStock: true }), 'ok');
  assert.equal(metier.etatStock({ stock: 0, suiviStock: false }), 'non-suivi');
  // Sans seuil, on ne crie pas avant que ce soit reellement fini.
  assert.equal(metier.etatStock({ stock: 1, seuilAlerte: 0, suiviStock: true }), 'ok');
});

test('le resume compte ce qui manque et la matiere immobilisee', () => {
  const r = metier.resume([
    { stock: 0, seuilAlerte: 2, suiviStock: true, prixAchat: 900 },
    { stock: 2, seuilAlerte: 5, suiviStock: true, prixAchat: 500 },
    { stock: 10, seuilAlerte: 2, suiviStock: true, prixAchat: 300 },
    { stock: 0, suiviStock: false, prixAchat: 0 },
  ]);
  assert.equal(r.total, 4);
  assert.equal(r.suivis, 3);
  assert.equal(r.epuises, 1);
  assert.equal(r.bientot, 1);
  assert.equal(r.sansPrixAchat, 1);
  assert.equal(r.valeurStock, 2 * 500 + 10 * 300);
});

test('le cout d un appro se calcule avant d enregistrer', () => {
  assert.equal(metier.coutAppro(20, 900), 18000);
  assert.equal(metier.coutAppro(0, 900), 0);
  assert.equal(metier.coutAppro(-3, 900), 0);
  assert.equal(metier.coutAppro('abc', 900), 0);
});

test('l onglet est branche, reserve au restaurant, et passe par le pont', () => {
  const html = lire('src', 'rendu', 'index.html');
  assert.match(html, /data-vue="approPlats"[^>]*data-restaurant="oui"/,
    'une boutique sans cuisine ne doit pas voir cet onglet');
  assert.match(html, /id="vue-approPlats"/);
  assert.match(html, /<script src="appro-plats\.js"><\/script>/);

  assert.match(lire('src', 'rendu', 'app.js'), /approPlats: \{ titre:/);

  const pont = lire('src', 'principal', 'passerelle.js');
  for (const canal of ['approPlats:lister', 'approPlats:approvisionner', 'approPlats:perte',
    'approPlats:fixerPrix', 'approPlats:suivreStock']) {
    assert.equal(pont.includes(canal), true, 'canal manquant : ' + canal);
  }
  // Changer un stock ou un prix est un droit, pas un geste de passage.
  const canaux = lire('src', 'principal', 'canaux.js');
  assert.match(canaux, /approPlats:approvisionner[\s\S]{0,300}STOCK_MOUVEMENT/);
  assert.match(canaux, /approPlats:fixerPrix[\s\S]{0,300}ARTICLES_GERER/);
});

test('le ticket d encaissement propose le retour tout de suite', () => {
  const vente = lire('src', 'rendu', 'vente.js');
  assert.match(vente, /texte: 'Retour ticket'/);
  // Reserve a qui en a le droit.
  assert.match(vente, /App\.peut\('vente:retour'\)[\s\S]{0,300}Retour ticket/);
  // Et c'est le MEME retour que depuis l'onglet Caisse : une seule mecanique.
  assert.match(vente, /Journal\.retourner\(vente\)/);
});

test('un onglet n apparait que si le role ET le metier le permettent', () => {
  const app = lire('src', 'rendu', 'app.js');

  // Les deux regles vivaient a deux endroits : la seconde boucle ecrasait la
  // premiere, donc l'appro des plats restait invisible au maquis et les
  // ecrans de maquis apparaissaient dans une boutique.
  assert.match(app, /function ongletVisible\(bouton\)[\s\S]{0,400}vueAutorisee\(bouton\)[\s\S]{0,300}dataset\.restaurant/);
  assert.equal(/bouton\.hidden = !vueAutorisee\(bouton\)/.test(app), false,
    'plus aucune boucle ne doit fixer la visibilite en ignorant le metier');
  // Une seule fonction fixe la visibilite, appelee au demarrage et au
  // changement de metier.
  assert.equal((app.match(/appliquerVisibiliteOnglets\(\)/g) || []).length >= 3, true);
  assert.match(lire('src', 'rendu', 'reglages.js'), /appliquerActivite\(\)/,
    'basculer en restaurant doit faire apparaitre l onglet sans redemarrer');
});

test('l ecran client affiche le nom du plat, pas seulement la quantite', () => {
  const ecran = require('../src/metier/ecran-client');

  // La caisse nomme ses lignes « designation ». L'ecran client lisait
  // « libelle » : l'acheteur voyait « x1 » sans nom et sans prix.
  const etat = ecran.etatAffiche({
    panier: [{ designation: 'Attieke poisson', quantite: 2, totalTtc: 5000 }],
    totaux: { totalTtc: 5000 },
  });
  assert.equal(etat.lignes[0].libelle, 'Attieke poisson');
  assert.equal(etat.lignes[0].total, 5000);

  // Repli quand le total n'a pas encore ete calcule.
  const repli = ecran.etatAffiche({
    panier: [{ designation: 'Poulet braise', quantite: 2, prixUnitaire: 3000 }],
  });
  assert.equal(repli.lignes[0].libelle, 'Poulet braise');
  assert.equal(repli.lignes[0].total, 6000);

  // L'ecran de vente doit envoyer les lignes calculees, remise comprise.
  const vente = lire('src', 'rendu', 'vente.js');
  assert.match(vente, /this\.totaux\?\.lignes \?\? this\.panier/);
  assert.match(vente, /libelle: ligne\.designation/);
});

test('chaque classe de l ecran Appro plats existe vraiment dans le style', () => {
  // « doux », « bloc » et « petit » n'existaient pas : le texte secondaire
  // n'etait pas mis en forme et les trois boutons d'une ligne poussaient le
  // tableau hors de l ecran.
  const js = lire('src', 'rendu', 'appro-plats.js');
  const css = lire('src', 'rendu', 'style.css');
  const html = lire('src', 'rendu', 'index.html');

  const utilisees = new Set();
  for (const m of js.matchAll(/classe: '([^']+)'/g)) {
    for (const c of m[1].split(/\s+/)) if (c) utilisees.add(c);
  }
  const manquantes = [...utilisees].sort()
    .filter((c) => !css.includes('.' + c) && !html.includes(c));
  assert.deepEqual(manquantes, [], 'classes sans style : ' + manquantes.join(', '));
});

test('la liste de choix des plats est bien posee dans la boite', () => {
  const js = lire('src', 'rendu', 'appro-plats.js');
  // marquerBoiteDefilante ne RENVOIE rien : passee comme enfant, elle
  // ajoutait « undefined » et la liste des plats n'apparaissait jamais.
  assert.equal(/marquerBoiteDefilante\([^)]*\),\n/.test(js), false,
    'une fonction sans valeur de retour ne doit pas servir d enfant');
  assert.match(js, /creer\('h3', \{ texte: 'Quel plat preparez-vous \?' \}\),\s*\n\s*liste,/);
});

test('le tableau des plats a autant de colonnes que son en-tete', () => {
  const html = lire('src', 'rendu', 'index.html');
  const table = html.slice(html.indexOf('tableau-appro'));
  const entete = table.slice(0, table.indexOf('</thead>'));
  // Attention : « <thead> » contient aussi « <th ».
  const colonnes = (entete.match(/<th[\s>]/g) || []).length;

  const js = lire('src', 'rendu', 'appro-plats.js');
  const colspan = Number((js.match(/colspan: '(\d+)'/) || [])[1]);
  assert.equal(colspan, colonnes,
    'la ligne « aucun plat » doit couvrir exactement ' + colonnes + ' colonnes');
});

test('annuler un appro remet le stock comme avant', () => {
  const { base, plat } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 200, prixAchatUnitaire: 900 });
  assert.equal(approPlats.lister(base).plats[0].stock, 200);

  const [appro] = approPlats.listerAppros(base);
  assert.equal(appro.quantite, 200);
  assert.equal(appro.cout, 180000);
  assert.equal(appro.annule, false);

  const fait = approPlats.annulerAppro(base, { mouvementId: appro.id, motif: '20 et non 200' });
  assert.equal(fait.annule, true);
  assert.equal(fait.plat.stock, 0);
  base.close();
});

test('l appro annule reste dans l historique, jamais efface', () => {
  const { base, plat } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 30 });
  const [appro] = approPlats.listerAppros(base);
  approPlats.annulerAppro(base, { mouvementId: appro.id, motif: 'mauvais plat' });

  const historique = approPlats.listerAppros(base);
  assert.equal(historique.length, 1, 'la trace du premier geste doit rester');
  assert.equal(historique[0].annule, true);
  assert.match(historique[0].motifAnnulation, /mauvais plat/);

  // Le mouvement d'annulation n'est pas lui-meme un appro.
  assert.equal(historique.filter((a) => a.quantite === 30).length, 1);
  base.close();
});

test('on ne peut pas annuler deux fois, ni sans raison', () => {
  const { base, plat } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 10 });
  const [appro] = approPlats.listerAppros(base);

  assert.throws(() => approPlats.annulerAppro(base, { mouvementId: appro.id, motif: '  ' }), /pourquoi/);
  approPlats.annulerAppro(base, { mouvementId: appro.id, motif: 'erreur' });
  assert.throws(() => approPlats.annulerAppro(base, { mouvementId: appro.id, motif: 'encore' }), /deja ete annule/);
  assert.throws(() => approPlats.annulerAppro(base, { mouvementId: 9999, motif: 'x' }), /introuvable/);
  base.close();
});

test('un appro deja vendu ne peut pas etre annule en creant du stock negatif', () => {
  const { base, plat } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 20 });
  const [appro] = approPlats.listerAppros(base);

  // Quinze portions parties en salle.
  base.prepare('UPDATE articles SET stock = 5 WHERE id = ?').run(plat.id);
  assert.throws(
    () => approPlats.annulerAppro(base, { mouvementId: appro.id, motif: 'trop tard' }),
    /il ne reste que 5 portion/
  );
  assert.equal(approPlats.lister(base).plats[0].stock, 5, 'le stock ne doit pas avoir bouge');
  base.close();
});

test('l historique ne montre que la cuisine', () => {
  const { base, plat, biere } = carte();
  approPlats.approvisionner(base, { articleId: plat.id, quantite: 5 });
  // Une entree de boissons, faite par Achats.
  require('../src/donnees/stocks').mouvement(base, {
    articleId: biere.id, type: 'entree', quantite: 24, unite: 'piece', motif: 'Achat casier',
  });

  const historique = approPlats.listerAppros(base);
  assert.deepEqual(historique.map((a) => a.designation), ['Attieke poisson']);
  base.close();
});

test('seul l administrateur peut annuler un appro', () => {
  const utilisateurs = require('../src/donnees/utilisateurs');
  assert.equal(utilisateurs.PERMISSIONS.APPRO_ANNULER, 'appro:annuler');
  assert.equal(utilisateurs.permissionsDuRole('administrateur').includes('appro:annuler'), true);
  for (const role of ['gerant', 'caissier', 'stock', 'comptable']) {
    assert.equal(utilisateurs.permissionsDuRole(role).includes('appro:annuler'), false,
      'le role ' + role + ' ne doit pas pouvoir annuler un appro');
  }

  // Le canal exige ce droit, et l'ecran cache le bouton sans lui.
  assert.match(lire('src', 'principal', 'canaux.js'), /approPlats:annuler[\s\S]{0,400}APPRO_ANNULER/);
  assert.match(lire('src', 'rendu', 'appro-plats.js'), /App\.peut\('appro:annuler'\)/);
});
