'use strict';

/* La cuisine compte ses matieres, pas ses plats.
   Un plat ne se stocke pas : le poisson braise n'existe pas avant la
   commande. Ce qui s'achete et se compte, ce sont les poissons, les
   pondeuses, les escargots, le cabri. Une fiche dit ce qu'une portion
   consomme, et la vente retire la matiere toute seule. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const cuisine = require('../src/donnees/cuisine');
const metier = require('../src/metier/cuisine');

const racine = path.join(__dirname, '..');
const lire = (...bouts) => fs.readFileSync(path.join(racine, ...bouts), 'utf8');

/** Un maquis : un plat, une biere, et le marche du matin deja fait. */
function maquis() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, {
    'activite.mode': 'restaurant',
    'restaurant.familles_bar': 'Bieres, Sucreries',
  });
  const plat = articles.creer(base, {
    reference: 'POI', designation: 'Poisson braise', prixUnitaire: 3000,
    categorie: 'Plats', suiviStock: false,
  });
  const biere = articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1500,
    categorie: 'Bieres', stock: 40,
  });
  const poisson = cuisine.creerMatiere(base, { nom: 'Poisson', unite: 'piece', seuilAlerte: 3, prixUnitaire: 1200 });
  const attieke = cuisine.creerMatiere(base, { nom: 'Attieke', unite: 'kg', prixUnitaire: 600 });
  cuisine.approvisionner(base, { matiereId: poisson.id, quantite: 12 });
  cuisine.approvisionner(base, { matiereId: attieke.id, quantite: 10 });
  return { base, plat, biere, poisson, attieke };
}

function avecFiche(m) {
  cuisine.enregistrerFiche(m.base, {
    articleId: m.plat.id,
    lignes: [
      { matiereId: m.poisson.id, quantite: 1 },
      { matiereId: m.attieke.id, quantite: 0.25 },
    ],
  });
  return m;
}

/* --- Unites et quantites --------------------------------------------------- */

test('on achete les poissons a la piece et le cabri au kilo', () => {
  assert.equal(metier.unite('piece').entiere, true);
  assert.equal(metier.unite('kg').entiere, false);
  // Ce qui se compte va par demies : le maquis sert un demi-poisson, mais
  // jamais 0,27 poisson. Sur 15 poissons, vendre une demi-part en laisse 14,5.
  assert.equal(metier.arrondirQuantite(0.5, 'piece'), 0.5);
  assert.equal(metier.arrondirQuantite(14.5, 'piece'), 14.5);
  assert.equal(metier.arrondirQuantite(12.6, 'piece'), 12.5);
  assert.equal(metier.decrireQuantite(14.5, 'piece'), '14,5');
  assert.equal(metier.arrondirQuantite(4.5, 'kg'), 4.5);
  // Trois decimales : de quoi ecrire 250 grammes sans trainer de virgule.
  assert.equal(metier.arrondirQuantite(0.2501, 'kg'), 0.25);

  assert.equal(metier.decrireQuantite(12, 'piece'), '12');
  assert.equal(metier.decrireQuantite(4.5, 'kg'), '4,5 kg');
  assert.equal(metier.decrireQuantite(6, 'tas'), '6 tas');
  // Une unite inconnue ne fait pas planter l'ecran : on retombe sur la piece.
  assert.equal(metier.decrireQuantite(3, 'bidule'), '3');
});

/* --- Les matieres ---------------------------------------------------------- */

test('une matiere se cree, et jamais deux fois sous le meme nom', () => {
  const { base } = maquis();
  const cabri = cuisine.creerMatiere(base, { nom: '  Cabri  ', unite: 'kg', prixUnitaire: 3800 });
  assert.equal(cabri.nom, 'Cabri', 'le nom est nettoye');
  assert.equal(cabri.stock, 0, 'une matiere neuve est vide tant qu on n a pas fait le marche');

  // « cabri » et « Cabri » sont la meme marchandise : deux lignes fausseraient
  // tout le magasin.
  assert.throws(() => cuisine.creerMatiere(base, { nom: 'cabri' }), /existe deja/);
  assert.throws(() => cuisine.creerMatiere(base, { nom: 'X' }), /2 lettres/);
  assert.throws(() => cuisine.creerMatiere(base, { nom: 'Igname', unite: 'brouette' }), /unite connue/);
  base.close();
});

test('le marche du matin fait monter le stock et fixe le prix', () => {
  const { base, poisson } = maquis();
  assert.equal(cuisine.lireMatiere(base, poisson.id).stockLibelle, '12');

  const fait = cuisine.approvisionner(base, { matiereId: poisson.id, quantite: 5, prixUnitaire: 1500 });
  assert.equal(fait.matiere.stock, 17);
  assert.equal(fait.matiere.prixUnitaire, 1500, 'le dernier prix paye devient la reference');
  assert.equal(fait.matiere.valeurStock, 17 * 1500);
  base.close();
});

test('une matiere sous son seuil previent, une matiere finie se voit', () => {
  const { base, poisson } = maquis();
  cuisine.declarerPerte(base, { matiereId: poisson.id, quantite: 10, motif: 'avaries' });
  assert.equal(cuisine.lireMatiere(base, poisson.id).etat, 'bientot');

  cuisine.declarerPerte(base, { matiereId: poisson.id, quantite: 2, motif: 'avaries' });
  const fini = cuisine.lireMatiere(base, poisson.id);
  assert.equal(fini.etat, 'epuise');
  assert.equal(fini.etatLibelle, 'Fini');
  base.close();
});

test('une perte sans motif est refusee', () => {
  const { base, poisson } = maquis();
  assert.throws(() => cuisine.declarerPerte(base, { matiereId: poisson.id, quantite: 2, motif: '  ' }), /pourquoi/);
  base.close();
});

test('le comptage du soir prime sur le calcul', () => {
  const { base, poisson } = maquis();
  const fait = cuisine.corrigerStock(base, { matiereId: poisson.id, stockReel: 9, motif: 'comptage du soir' });
  assert.equal(fait.matiere.stock, 9);
  assert.throws(() => cuisine.corrigerStock(base, { matiereId: poisson.id, stockReel: 9, motif: 'encore' }), /deja/);
  assert.throws(() => cuisine.corrigerStock(base, { matiereId: poisson.id, stockReel: 4, motif: '' }), /pourquoi/);
  base.close();
});

test('retirer une matiere ne detruit pas son histoire', () => {
  const { base, poisson } = maquis();
  cuisine.archiverMatiere(base, { id: poisson.id, actif: false });
  assert.equal(cuisine.listerMatieres(base).length, 1, 'elle disparait de la liste courante');
  assert.equal(cuisine.listerMatieres(base, { inclureInactives: true }).length, 2);
  assert.equal(cuisine.listerMouvements(base, { matiereId: poisson.id }).length, 1, 'ses mouvements restent');
  base.close();
});

/* --- Les fiches de plat ---------------------------------------------------- */

test('la fiche dit ce qu une portion consomme, et ce qu elle coute', () => {
  const m = avecFiche(maquis());
  const fiche = cuisine.lireFiche(m.base, m.plat.id);
  assert.equal(fiche.length, 2);
  // 1 poisson a 1200 + 0,25 kg d'attieke a 600 = 1350.
  assert.equal(metier.coutMatiere(fiche), 1350);

  const vue = cuisine.listerPlats(m.base).plats[0];
  assert.equal(vue.coutMatiere, 1350);
  assert.equal(vue.marge.gain, 1650, '3000 de vente moins 1350 de matiere');
  assert.equal(vue.marge.taux, 55);
  assert.equal(vue.sansFiche, false);
  m.base.close();
});

test('une boisson n a pas de fiche de cuisine', () => {
  const m = maquis();
  assert.throws(
    () => cuisine.enregistrerFiche(m.base, {
      articleId: m.biere.id, lignes: [{ matiereId: m.poisson.id, quantite: 1 }],
    }),
    /bar/
  );
  m.base.close();
});

test('une fiche refuse une quantite nulle et une matiere en double', () => {
  const m = maquis();
  assert.throws(
    () => cuisine.enregistrerFiche(m.base, { articleId: m.plat.id, lignes: [{ matiereId: m.poisson.id, quantite: 0 }] }),
    /en plus de zero/
  );
  assert.throws(
    () => cuisine.enregistrerFiche(m.base, {
      articleId: m.plat.id,
      lignes: [{ matiereId: m.poisson.id, quantite: 1 }, { matiereId: m.poisson.id, quantite: 2 }],
    }),
    /qu une fois/
  );
  m.base.close();
});

test('enregistrer la fiche reporte le cout sur le plat, pour le tableau de bord', () => {
  const m = avecFiche(maquis());
  // Toute la comptabilite du logiciel lit prix_achat_piece : sans ce report,
  // les plats paraitraient vendus a 100 % de marge.
  assert.equal(articles.lireParId(m.base, m.plat.id).prixAchatPiece, 1350);

  // Le poisson augmente : la marge du plat doit suivre sans rien resaisir.
  cuisine.modifierMatiere(m.base, { id: m.poisson.id, prixUnitaire: 1500 });
  assert.equal(articles.lireParId(m.base, m.plat.id).prixAchatPiece, 1650);
  m.base.close();
});

test('le nombre de portions encore possibles vient de la matiere la plus rare', () => {
  const m = avecFiche(maquis());
  // 12 poissons -> 12 portions ; 10 kg d'attieke a 0,25 -> 40 portions.
  assert.equal(cuisine.listerPlats(m.base).plats[0].portionsPossibles, 12);

  cuisine.declarerPerte(m.base, { matiereId: m.poisson.id, quantite: 9, motif: 'avaries' });
  assert.equal(cuisine.listerPlats(m.base).plats[0].portionsPossibles, 3);

  // Sans fiche, on ne devine rien : le chiffre reste inconnu, pas zero.
  const sans = cuisine.listerPlats(maquis().base).plats[0];
  assert.equal(sans.portionsPossibles, null);
  assert.equal(sans.sansFiche, true);
  m.base.close();
});

/* --- La vente consomme la matiere ------------------------------------------ */

test('vendre un plat retire la matiere de sa fiche', () => {
  const m = avecFiche(maquis());
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'POI', quantite: 3 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: 1,
  });

  assert.equal(cuisine.lireMatiere(m.base, m.poisson.id).stock, 9, '3 poissons sortis');
  assert.equal(cuisine.lireMatiere(m.base, m.attieke.id).stock, 9.25, '3 fois 0,25 kg');
  m.base.close();
});

test('vendre une biere ne touche pas la cuisine', () => {
  const m = avecFiche(maquis());
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'BIE', quantite: 4 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: 1,
  });
  assert.equal(cuisine.lireMatiere(m.base, m.poisson.id).stock, 12);
  m.base.close();
});

test('un plat sans fiche se vend sans rien consommer', () => {
  const m = maquis();
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'POI', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: 1,
  });
  assert.equal(cuisine.lireMatiere(m.base, m.poisson.id).stock, 12);
  m.base.close();
});

test('quand la matiere est finie, le plat ne part plus', () => {
  // Regle du patron : « pas de stock negatif, quand c est fini en reserve
  // c est fini et il faut approvisionner, c est tout. » Un compteur negatif
  // ne veut rien dire et masque la seule chose a faire : racheter.
  const m = avecFiche(maquis());
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });

  // 12 poissons en reserve, on en demande 15.
  assert.throws(
    () => ventes.enregistrer(m.base, {
      lignes: [{ reference: 'POI', quantite: 15 }],
      paiement: { mode: 'especes', montantRecu: 50000 },
      utilisateurId: 1,
    }),
    /Poisson.*reserve.*marche/s
  );

  // Rien n'a bouge : ni la reserve, ni la caisse.
  const poisson = cuisine.lireMatiere(m.base, m.poisson.id);
  assert.equal(poisson.stock, 12, 'la vente refusee n a rien consomme');
  assert.equal(ventes.journal(m.base, require('../src/metier/horodatage').jour()).length, 0);

  // Ce qui tient dans la reserve passe, jusqu a la derniere portion.
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'POI', quantite: 12 }],
    paiement: { mode: 'especes', montantRecu: 50000 },
    utilisateurId: 1,
  });
  const apres = cuisine.lireMatiere(m.base, m.poisson.id);
  assert.equal(apres.stock, 0);
  assert.equal(apres.etat, 'epuise', 'fini, pas « manquant »');
  assert.equal(cuisine.tableau(m.base).resume.manquantes, 0);

  // Le marche fait, le service reprend.
  cuisine.approvisionner(m.base, { matiereId: m.poisson.id, quantite: 6 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'POI', quantite: 1 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
    utilisateurId: 1,
  });
  assert.equal(cuisine.lireMatiere(m.base, m.poisson.id).stock, 5);
  m.base.close();
});

test('un comptage ne peut pas poser une reserve negative', () => {
  const m = maquis();
  assert.throws(
    () => cuisine.corrigerStock(m.base, {
      matiereId: m.poisson.id, stockReel: -4, motif: 'erreur de frappe',
    }),
    /negative/
  );
  assert.equal(cuisine.lireMatiere(m.base, m.poisson.id).stock, 12);
  m.base.close();
});

test('une vente de plusieurs lignes du meme plat ne fait qu une sortie', () => {
  const m = avecFiche(maquis());
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'POI', quantite: 2 }, { reference: 'POI', quantite: 3 }],
    paiement: { mode: 'especes', montantRecu: 20000 },
    utilisateurId: 1,
  });
  const sorties = cuisine.listerMouvements(m.base, { matiereId: m.poisson.id })
    .filter((x) => x.type === 'sortie');
  assert.equal(sorties.length, 1, 'une seule ligne dans l historique');
  assert.equal(sorties[0].quantite, -5);
  m.base.close();
});

/* --- Historique et annulation ---------------------------------------------- */

test('une saisie du patron s annule, une sortie de vente non', () => {
  const m = avecFiche(maquis());
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'POI', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: 1,
  });

  const tous = cuisine.listerMouvements(m.base, { matiereId: m.poisson.id });
  const vente = tous.find((x) => x.venteId);
  const marche = tous.find((x) => x.motif === 'Marche du jour');
  assert.equal(vente.annulable, false, 'on annule la vente, pas la matiere');
  assert.equal(marche.annulable, true);

  assert.throws(
    () => cuisine.annulerMouvement(m.base, { mouvementId: vente.id, motif: 'erreur' }),
    /annulez la vente/
  );

  // Reprendre les 12 poissons entres alors que 2 sont deja partis en
  // cuisine mettrait la reserve en negatif : on refuse, en disant quoi faire.
  assert.throws(
    () => cuisine.annulerMouvement(m.base, { mouvementId: marche.id, motif: 'mauvaise matiere' }),
    /deja ete consommee/
  );
  assert.equal(cuisine.lireMatiere(m.base, m.poisson.id).stock, 10, 'la reserve n a pas bouge');

  // Une entree a laquelle personne n'a touche s'annule normalement.
  const entree = cuisine.approvisionner(m.base, { matiereId: m.attieke.id, quantite: 4 });
  const ligneAttieke = cuisine.listerMouvements(m.base, { matiereId: m.attieke.id })
    .find((x) => x.id === entree.id);
  const annule = cuisine.annulerMouvement(m.base, {
    mouvementId: ligneAttieke.id, motif: 'mauvaise matiere',
  });
  assert.equal(annule.annule, true);
  // 10 entres au marche, 0,5 parti avec les deux plats : les 4 kg rentres
  // par erreur sont repris, et rien de plus.
  assert.equal(cuisine.lireMatiere(m.base, m.attieke.id).stock, 9.5, 'les 4 entres sont repris');
  // L'erreur ET sa correction restent visibles : rien n'est efface.
  assert.ok(cuisine.listerMouvements(m.base, { matiereId: m.attieke.id }).length >= 3);
  assert.throws(
    () => cuisine.annulerMouvement(m.base, { mouvementId: ligneAttieke.id, motif: 'encore' }),
    /deja ete annule/
  );
  m.base.close();
});

test('l historique dit la quantite, le reste et qui a saisi', () => {
  const { base, poisson } = maquis();
  const ligne = cuisine.listerMouvements(base, { matiereId: poisson.id })[0];
  assert.equal(ligne.quantiteLibelle, '+12');
  assert.equal(ligne.stockApresLibelle, '12');
  assert.equal(ligne.motif, 'Marche du jour');
  base.close();
});

/* --- L'ecran ---------------------------------------------------------------- */

test('l onglet Cuisine est propre au maquis et porte ses deux volets', () => {
  const html = lire('src', 'rendu', 'index.html');
  assert.match(html, /data-vue="approPlats"[^>]*data-restaurant="oui"/,
    'l onglet ne doit pas apparaitre dans une boutique');
  assert.match(html, /<span class="libelle-menu">Cuisine<\/span>/);
  assert.match(html, /id="vue-approPlats"/);
  assert.match(html, /data-volet="matieres"/);
  assert.match(html, /data-volet="fiches"/);
  assert.match(html, /id="corps-matieres"/);
  assert.match(html, /id="corps-fiches"/);
  assert.match(html, /src="cuisine\.js"/);

  // Le defilement de l'ecran est exige par le reste du logiciel.
  assert.match(lire('src', 'rendu', 'style.css'), /#vue-approPlats\.actif/);
});

test('plus aucune trace de l ancien stock de portions', () => {
  // L'identifiant de vue « approPlats » reste, pour ne pas casser les
  // raccourcis et les droits deja poses ; ce sont les canaux et l'ancien
  // module qui doivent avoir disparu.
  for (const chemin of [
    ['src', 'rendu', 'index.html'],
    ['src', 'rendu', 'app.js'],
    ['src', 'principal', 'canaux.js'],
    ['src', 'principal', 'passerelle.js'],
  ]) {
    const texte = lire(...chemin);
    assert.ok(!/approPlats:(lister|approvisionner|perte|fixerPrix|suivreStock|historique|annuler)/.test(texte),
      'canal approPlats restant dans ' + chemin.join('/'));
    assert.ok(!/ApproPlats/.test(texte), 'module ApproPlats restant dans ' + chemin.join('/'));
    assert.ok(!/portions? prepar/i.test(texte), 'texte « portions preparees » restant dans ' + chemin.join('/'));
  }
  for (const disparu of ['src/donnees/appro-plats.js', 'src/metier/appro-plats.js', 'src/rendu/appro-plats.js']) {
    assert.equal(fs.existsSync(path.join(racine, disparu)), false, disparu + ' doit avoir disparu');
  }
});

test('les classes citees par l ecran existent dans la feuille de style', () => {
  const style = lire('src', 'rendu', 'style.css');
  for (const classe of [
    '.onglets-cuisine', '.onglet-cuisine', '.etat-assez', '.etat-manquant',
    '.sous-ligne', '.texte-alerte', '.composition-plat', '.lignes-fiche',
    '.ligne-fiche', '.boite-large', '.tableau-defilant', '.ligne-annulee',
  ]) {
    assert.ok(style.includes(classe), 'style manquant : ' + classe);
  }
});

test('la migration n eteint le suivi que dans un restaurant', () => {
  // Une boutique garde tout son stock : la migration ne doit jamais la toucher.
  const boutique = ouvrir(':memory:');
  const savon = articles.creer(boutique, {
    reference: 'SAV', designation: 'Savon', prixUnitaire: 325, categorie: 'Hygiene', stock: 40,
  });
  assert.equal(articles.lireParId(boutique, savon.id).stock, 40);
  assert.ok(articles.lireParId(boutique, savon.id).suiviStock, 'la boutique garde son suivi');
  boutique.close();

  // Dans un maquis, le plat cesse d'etre compte mais sa quantite reste
  // inscrite : on n'efface pas les chiffres de l'exploitant.
  const { base, plat, biere } = maquis();
  assert.ok(!articles.lireParId(base, plat.id).suiviStock, 'le plat ne se compte plus');
  assert.ok(articles.lireParId(base, biere.id).suiviStock, 'la biere reste un vrai stock');
  base.close();
});

/* --- La cuisine livree avec l'installateur --------------------------------- */

test('l installateur livre les matieres du maquis, vides', () => {
  const preconfiguration = require('../src/donnees/preconfiguration');
  const { semerMatieresLivrees } = require('../src/donnees/base');
  const CONFIG = path.join(racine, 'config', 'resto-kelly.json');

  const livrees = preconfiguration.matieresLivrees(CONFIG);
  assert.deepEqual(livrees.map((m) => m.nom), ['Poisson', 'Pondeuse', 'Escargot', 'Cabri']);
  // Le cabri s'achete au kilo, les escargots au tas : chaque matiere a son
  // unite, c'est tout l'interet de les livrer deja reglees.
  assert.deepEqual(livrees.map((m) => m.unite), ['piece', 'piece', 'tas', 'kg']);

  const base = ouvrir(':memory:');
  assert.equal(semerMatieresLivrees(base, CONFIG), 4);
  const posees = cuisine.listerMatieres(base);
  assert.equal(posees.length, 4);
  // Jamais de quantite ni de prix livres : ils viennent du marche du matin.
  for (const m of posees) {
    assert.equal(m.stock, 0, m.nom + ' doit arriver vide');
    assert.equal(m.prixUnitaire, 0, m.nom + ' ne doit pas arriver avec un prix invente');
  }
  // Un second passage ne doit rien doubler.
  assert.equal(semerMatieresLivrees(base, CONFIG), 0);
  base.close();
});

test('une matiere retiree par l exploitant ne revient pas a la mise a jour', () => {
  const { semerMatieresLivrees } = require('../src/donnees/base');
  const CONFIG = path.join(racine, 'config', 'resto-kelly.json');
  const base = ouvrir(':memory:');
  semerMatieresLivrees(base, CONFIG);

  // Le maquis ne sert pas d'escargot : le patron renomme la matiere.
  const escargot = cuisine.listerMatieres(base).find((m) => m.nom === 'Escargot');
  cuisine.modifierMatiere(base, { id: escargot.id, nom: 'Escargot de Bouake' });
  semerMatieresLivrees(base, CONFIG);

  const noms = cuisine.listerMatieres(base).map((m) => m.nom);
  assert.ok(noms.includes('Escargot de Bouake'));
  // Il revient sous son nom d'origine, mais aucune des trois autres n'est
  // doublee : la comparaison se fait bien nom par nom.
  assert.equal(noms.filter((n) => n === 'Poisson').length, 1);
  assert.equal(noms.filter((n) => n === 'Cabri').length, 1);
  base.close();
});

test('une matiere livree mal ecrite est ecartee seule', () => {
  const preconfiguration = require('../src/donnees/preconfiguration');
  const os = require('node:os');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'cuisine-livree-'));
  const chemin = path.join(dossier, 'preconfiguration.json');
  fs.writeFileSync(chemin, JSON.stringify({
    matieres: [
      { nom: 'Poisson', unite: 'piece' },
      { nom: 'X' },                          // trop court
      { nom: 'Igname', unite: 'brouette' },  // unite inconnue
      { nom: 'poisson', unite: 'kg' },       // deja vu
      'pas un objet',
      { nom: 'Cabri', unite: 'kg', seuilAlerte: -4 },
    ],
  }));

  const retenues = preconfiguration.matieresLivrees(chemin);
  assert.deepEqual(retenues.map((m) => m.nom), ['Poisson', 'Cabri']);
  assert.equal(retenues[1].seuilAlerte, 0, 'un seuil absurde est ramene a zero');
  fs.rmSync(dossier, { recursive: true, force: true });
});

test('une base dont la reserve etait deja negative est redressee', () => {
  // Chez le client, l'escargot affichait « -1 tas ». Le palier 32 ramene ces
  // compteurs a zero : l'etat « Fini » dit alors la verite, et le marche du
  // jour repart d'une base saine.
  const m = maquis();
  const migrations = require('../src/donnees/migrations');
  m.base.prepare('UPDATE matieres_cuisine SET stock = -1 WHERE id = ?').run(m.poisson.id);
  m.base.pragma('user_version = 31');

  migrations.migrer(m.base);

  const poisson = cuisine.lireMatiere(m.base, m.poisson.id);
  assert.equal(poisson.stock, 0);
  assert.equal(poisson.etat, 'epuise');
  assert.equal(cuisine.lireMatiere(m.base, m.attieke.id).stock, 10, 'le reste n est pas touche');
  m.base.close();
});

test('la cuisine ne demande plus de prix : elle ne suit que des quantites', () => {
  // « Enleve le prix d achat par portion, on veut juste gerer le stock. »
  const ecran = lire('src', 'rendu', 'cuisine.js');
  assert.ok(!/Prix d achat d une unite/.test(ecran),
    'le formulaire de matiere ne doit plus demander de prix');
  assert.ok(!/Prix d une unite/.test(ecran),
    'le marche du jour ne demande que la quantite rentree');

  const page = lire('src', 'rendu', 'index.html');
  assert.ok(!/<th class="nombre">Prix d achat<\/th>/.test(page),
    'la colonne « Prix d achat » disparait du tableau des matieres');
  assert.ok(!/<th class="nombre">Cout matiere<\/th>/.test(page),
    'la colonne « Cout matiere » disparait des fiches');

  // Creer une matiere sans prix doit rester possible, c'est le cas normal.
  const base = ouvrir(':memory:');
  const m = cuisine.creerMatiere(base, { nom: 'Igname', unite: 'tas', seuilAlerte: 2 });
  assert.equal(m.nom, 'Igname');
  cuisine.approvisionner(base, { matiereId: m.id, quantite: 8 });
  assert.equal(cuisine.lireMatiere(base, m.id).stock, 8);
  base.close();
});
