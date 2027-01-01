'use strict';

/* Ce qui entre dans le plat se decide a la commande.
 *
 * La fiche dit ce qu'un plat contient d'habitude. Le client, lui, dit ce
 * qu'il veut dans SON assiette : sans attieke, avec une part de viande en
 * plus, avec du piment. Le serveur voit donc la liste des matieres a chaque
 * commande, coche ce qui entre vraiment dedans, et la reserve baisse de cela
 * exactement - pas de ce que la fiche prevoyait. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const notes = require('../src/donnees/notes');
const ventes = require('../src/donnees/ventes');
const cuisine = require('../src/donnees/cuisine');
const metier = require('../src/metier/cuisine');
const { fautDemanderLaComposition } = require('../src/metier/composition-commande');

function maquis() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, { 'activite.mode': 'restaurant' });
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  const plat = articles.creer(base, {
    reference: 'ATT', designation: 'Attieke poisson', categorie: 'Plats', prixUnitaire: 2500,
  });
  const poisson = cuisine.creerMatiere(base, { nom: 'Poisson', unite: 'piece', prixUnitaire: 900 });
  const attieke = cuisine.creerMatiere(base, { nom: 'Attieke', unite: 'kg', prixUnitaire: 500 });
  const piment = cuisine.creerMatiere(base, { nom: 'Piment', unite: 'tas', prixUnitaire: 100 });
  cuisine.enregistrerFiche(base, {
    articleId: plat.id,
    lignes: [{ matiereId: poisson.id, quantite: 1 }, { matiereId: attieke.id, quantite: 0.3 }],
  });
  for (const [m, q] of [[poisson, 10], [attieke, 5], [piment, 20]]) {
    cuisine.approvisionner(base, {
      matiereId: m.id, quantite: q, prixUnitaire: 100, utilisateurId: patron.id,
    });
  }
  caisse.ouvrir(base, { fondOuverture: 0, utilisateurId: patron.id });
  return { base, patron, plat, poisson, attieke, piment };
}

const stock = (base, id) => cuisine.listerMatieres(base).find((m) => m.id === id).stock;

/* --- Ce que le serveur voit ------------------------------------------------ */

test('la commande montre toutes les matieres du plat, deja cochees', () => {
  const { base, plat, poisson, attieke, piment } = maquis();
  const choix = cuisine.choixPourPlat(base, plat.id);

  const vus = choix.composition.map((l) => l.matiere).sort();
  assert.deepEqual(vus, ['Attieke', 'Poisson'], 'la fiche entiere s affiche');
  for (const l of choix.composition) {
    assert.equal(l.retenue, true, 'sans choix a faire, tout est coche d avance');
    assert.ok(l.stockLibelle, 'le serveur voit ce qui reste en reserve');
  }
  assert.equal(choix.composition.find((l) => l.matiere === 'Attieke').quantite, 0.3);

  // Et de quoi ajouter une matiere que la fiche ne prevoyait pas.
  const aAjouter = choix.reserve.map((m) => m.matiereId);
  assert.ok(aAjouter.includes(piment.id), 'le piment peut etre ajoute');
  assert.ok(!aAjouter.includes(poisson.id), 'ce qui est deja sur la fiche n y figure pas');
  assert.ok(!aAjouter.includes(attieke.id));
  base.close();
});

test('un plat au choix laisse les options decochees tant qu on n a pas tranche', () => {
  const fiche = [
    { matiereId: 1, matiere: 'Attieke', quantite: 0.2, choix: false, stock: 5 },
    { matiereId: 2, matiere: 'Cabri', quantite: 0.3, choix: true, stock: 4 },
    { matiereId: 3, matiere: 'Poulet', quantite: 0.3, choix: true, stock: 0 },
  ];
  const propose = metier.compositionProposee(fiche, 2);
  assert.equal(propose.find((l) => l.matiere === 'Attieke').retenue, true);
  assert.equal(propose.find((l) => l.matiere === 'Cabri').retenue, true, 'la viande retenue');
  assert.equal(propose.find((l) => l.matiere === 'Poulet').retenue, false);
  assert.equal(propose.find((l) => l.matiere === 'Poulet').epuisee, true, 'et il n y en a plus');
});

test('un plat sans fiche voit quand meme toute la cuisine', () => {
  // Le cas du maquis : la plupart des plats n'ont aucune fiche, on cuisine
  // ce qu'on a trouve au marche. Le caissier doit pouvoir composer
  // l'assiette a partir de la reserve entiere.
  const { base, poisson, attieke, piment } = maquis();
  const sansFiche = articles.creer(base, {
    reference: 'KED', designation: 'Kedjenou', categorie: 'Extra',
    prixUnitaire: 3000, suiviStock: false,
  });

  const choix = cuisine.choixPourPlat(base, sansFiche.id);
  assert.equal(choix.composition.length, 0, 'aucune fiche a proposer');
  assert.equal(choix.estPlat, true, 'mais cela part bien en cuisine');
  const offertes = choix.reserve.map((m) => m.matiereId).sort();
  assert.deepEqual(offertes, [poisson.id, attieke.id, piment.id].sort(),
    'toutes les matieres de la cuisine sont proposees');
  base.close();
});

test('une boisson ne declenche aucune composition', () => {
  const { base } = maquis();
  const biere = articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres',
    prixUnitaire: 1000, stock: 24,
  });
  const choix = cuisine.choixPourPlat(base, biere.id);
  assert.equal(choix.estPlat, false, 'une biere ne passe pas par la cuisine');
  base.close();
});

test('le caissier compose un plat sans fiche, et la reserve suit', () => {
  const { base, patron, poisson, attieke, piment } = maquis();
  articles.creer(base, {
    reference: 'KED', designation: 'Kedjenou', categorie: 'Extra',
    prixUnitaire: 3000, suiviStock: false,
  });
  const table = notes.ouvrir(base, { libelle: 'Table 8', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'KED', quantite: 2, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: true },
      { matiereId: piment.id, quantite: 2, retenue: true },
      { matiereId: attieke.id, quantite: 0.3, retenue: false },
    ],
  });

  assert.equal(stock(base, poisson.id), 8, 'deux kedjenou, deux poissons');
  assert.equal(stock(base, piment.id), 16);
  assert.equal(stock(base, attieke.id), 5, 'ce qui n est pas coche ne sort pas');
  base.close();
});

/* --- Quand la fenetre s'ouvre ---------------------------------------------- */

test('la fenetre s ouvre pour un plat, fiche ou pas', () => {
  const reserve = [{ matiereId: 1 }, { matiereId: 2 }];

  // Plat avec fiche.
  assert.equal(fautDemanderLaComposition({
    estPlat: true, article: { suiviStock: true, stock: 0 }, fiche: [{ matiereId: 1 }], reserve: [],
  }), true);

  // Plat sans fiche, non stockable : le cas de la carte livree.
  assert.equal(fautDemanderLaComposition({
    estPlat: true, article: { suiviStock: false }, fiche: [], reserve,
  }), true);

  // Plat sans fiche qu'on a laisse « stockable » par megarde : il est a
  // zero, donc c'est bien un plat. C'est le cas qui manquait.
  assert.equal(fautDemanderLaComposition({
    estPlat: true, article: { suiviStock: true, stock: 0 }, fiche: [], reserve,
  }), true);
});

test('la fenetre ne s ouvre pas pour une boisson', () => {
  const reserve = [{ matiereId: 1 }];

  // Une famille de bar : la destination suffit.
  assert.equal(fautDemanderLaComposition({
    estPlat: false, article: { suiviStock: true, stock: 24 }, fiche: [], reserve,
  }), false);

  // Meme rangee avec les plats dans « Extra », une boisson a un stock.
  assert.equal(fautDemanderLaComposition({
    estPlat: true, article: { suiviStock: true, stock: 24 }, fiche: [], reserve,
  }), false);
});

test('une cuisine vide n ouvre aucune fenetre', () => {
  assert.equal(fautDemanderLaComposition({
    estPlat: true, article: { suiviStock: false }, fiche: [], reserve: [],
  }), false);
});

/* --- Ce qui sort de la reserve --------------------------------------------- */

test('decocher une matiere l empeche de sortir de la reserve', () => {
  const { base, patron, poisson, attieke } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: true },
      { matiereId: attieke.id, quantite: 0.3, retenue: false },
    ],
  });

  assert.equal(stock(base, poisson.id), 9);
  assert.equal(stock(base, attieke.id), 5, 'ce client-la ne mange pas d attieke');
  base.close();
});

test('on peut corriger une quantite et ajouter une matiere hors fiche', () => {
  const { base, patron, poisson, attieke, piment } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 2', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: true },
      // Grosse faim : double part d'attieke.
      { matiereId: attieke.id, quantite: 0.6, retenue: true },
      // Et du piment, que la fiche ne prevoyait pas.
      { matiereId: piment.id, quantite: 1, retenue: true },
    ],
  });

  assert.equal(stock(base, attieke.id), 4.4);
  assert.equal(stock(base, piment.id), 19);
  base.close();
});

test('deux assiettes composees differemment restent deux lignes', () => {
  const { base, patron, poisson, attieke } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 3', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: true },
      { matiereId: attieke.id, quantite: 0.3, retenue: false },
    ],
  });
  const apres = notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, utilisateurId: patron.id,
  });

  assert.equal(apres.lignes.length, 2, 'le cuisinier doit voir laquelle est sans attieke');
  assert.equal(stock(base, attieke.id), 4.7, 'une seule des deux a pris de l attieke');
  assert.equal(stock(base, poisson.id), 8);
  base.close();
});

test('retirer la ligne rend exactement ce qu elle avait pris', () => {
  const { base, patron, poisson, attieke } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 4', utilisateurId: patron.id });
  const posee = notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 2, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: true },
      { matiereId: attieke.id, quantite: 0.3, retenue: false },
    ],
  });
  assert.equal(stock(base, poisson.id), 8);

  notes.changerQuantite(base, table.id, posee.lignes[0].id, 0);
  assert.equal(stock(base, poisson.id), 10, 'les deux poissons reviennent');
  assert.equal(stock(base, attieke.id), 5, 'et pas un gramme d attieke en trop');
  base.close();
});

test('la composition retenue se relit sur l addition', () => {
  const { base, patron, poisson, attieke } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 5', utilisateurId: patron.id });
  const apres = notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: true },
      { matiereId: attieke.id, quantite: 0.3, retenue: false },
    ],
  });
  assert.deepEqual(apres.lignes[0].composition, [{ matiereId: poisson.id, quantite: 1 }]);
  base.close();
});

test('la vente directe suit elle aussi la composition choisie', () => {
  const { base, patron, poisson, attieke, piment } = maquis();
  const vente = ventes.enregistrer(base, {
    lignes: [{
      reference: 'ATT', quantite: 1,
      composition: [
        { matiereId: poisson.id, quantite: 1, retenue: true },
        { matiereId: attieke.id, quantite: 0.3, retenue: false },
        { matiereId: piment.id, quantite: 2, retenue: true },
      ],
    }],
    paiement: { mode: 'especes', montantRecu: 2500 },
    utilisateurId: patron.id,
  });

  assert.equal(stock(base, poisson.id), 9);
  assert.equal(stock(base, attieke.id), 5);
  assert.equal(stock(base, piment.id), 18);
  const range = base
    .prepare('SELECT composition FROM lignes_vente WHERE vente_id = ?')
    .get(vente.id).composition;
  assert.deepEqual(JSON.parse(range), [
    { matiereId: poisson.id, quantite: 1 },
    { matiereId: piment.id, quantite: 2 },
  ]);
  base.close();
});

test('sans composition envoyee, la fiche s applique comme avant', () => {
  const { base, patron, poisson, attieke } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 6', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, { reference: 'ATT', quantite: 1, utilisateurId: patron.id });
  assert.equal(stock(base, poisson.id), 9);
  assert.equal(stock(base, attieke.id), 4.7);
  base.close();
});

/* --- Le calcul lui-meme ----------------------------------------------------- */

test('la liste retenue additionne les doublons et ignore le reste', () => {
  assert.deepEqual(
    metier.nettoyerComposition([
      { matiereId: 1, quantite: 0.2 },
      { matiereId: 1, quantite: 0.1 },
      { matiereId: 2, quantite: 1, retenue: false },
      { matiereId: 3, quantite: 0 },
      { matiereId: null, quantite: 5 },
    ]),
    [{ matiereId: 1, quantite: 0.3 }]
  );
});

test('une assiette ou rien n est coche ne touche pas a la reserve', () => {
  const { base, patron, poisson, attieke } = maquis();
  const table = notes.ouvrir(base, { libelle: 'Table 7', utilisateurId: patron.id });
  notes.ajouterLigne(base, table.id, {
    reference: 'ATT', quantite: 1, utilisateurId: patron.id,
    composition: [
      { matiereId: poisson.id, quantite: 1, retenue: false },
      { matiereId: attieke.id, quantite: 0.3, retenue: false },
    ],
  });
  assert.equal(stock(base, poisson.id), 10);
  assert.equal(stock(base, attieke.id), 5);
  base.close();
});

/* --- Garde-fou de chargement ------------------------------------------------ */

test('les modules metier charges par la fenetre protegent leur module.exports', () => {
  // Dans la fenetre, ces fichiers sont de simples <script> : « module » n'y
  // existe pas. Un module.exports nu arrete le rendu sur une erreur de
  // console, et la verification de demarrage echoue. La regle vaut pour
  // tous, pas seulement pour le dernier arrive.
  const fs = require('node:fs');
  const path = require('node:path');
  const racine = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(racine, 'src/rendu/index.html'), 'utf8');

  const charges = [...html.matchAll(/<script src="\.\.\/metier\/([a-z0-9-]+\.js)"/g)]
    .map((m) => m[1]);
  assert.ok(charges.length > 0, 'la fenetre charge bien des modules metier');

  for (const fichier of charges) {
    const source = fs.readFileSync(path.join(racine, 'src/metier', fichier), 'utf8');
    if (!source.includes('module.exports')) continue;
    assert.match(
      source,
      /typeof module !== 'undefined'/,
      fichier + ' doit garder son module.exports derriere un test de presence'
    );
  }
});

/* --- La moitie de la preparation vaut la moitie du prix -------------------- */

test('servir la moitie de chaque matiere, c est une demi-portion', () => {
  const { estDemiPortion, partServie } = require('../src/metier/composition-commande');

  // Le serveur met un demi poisson et un demi attieke : demi-assiette.
  const demie = [
    { matiereId: 1, quantite: 0.5, reference: 1, retenue: true },
    { matiereId: 2, quantite: 0.15, reference: 0.3, retenue: true },
  ];
  assert.equal(partServie(demie), 0.5);
  assert.equal(estDemiPortion(demie), true);

  // Tout y est : portion entiere, prix entier.
  assert.equal(estDemiPortion([
    { matiereId: 1, quantite: 1, reference: 1, retenue: true },
    { matiereId: 2, quantite: 0.3, reference: 0.3, retenue: true },
  ]), false);

  // Juste moins de piment : c est un gout, pas une demi-assiette.
  assert.equal(estDemiPortion([
    { matiereId: 1, quantite: 1, reference: 1, retenue: true },
    { matiereId: 2, quantite: 0.15, reference: 0.3, retenue: true },
  ]), false);

  // Une matiere decochee ne compte pas dans la comparaison.
  assert.equal(estDemiPortion([
    { matiereId: 1, quantite: 0.5, reference: 1, retenue: true },
    { matiereId: 2, quantite: 0.3, reference: 0.3, retenue: false },
  ]), true);
});

test('une demi-assiette composee a la main se paie moitie prix sans sortir trop de matiere', () => {
  const { base, patron, plat, poisson, attieke } = maquis();
  const avantPoisson = stock(base, poisson.id);
  const avantAttieke = stock(base, attieke.id);

  // Le serveur a compose une demi-assiette : les quantites sont deja celles
  // qui partent. Le prix tombe de moitie, mais la reserve ne baisse qu une
  // fois - pas de quart d assiette.
  const vente = ventes.enregistrer(base, {
    lignes: [{
      reference: 'ATT',
      quantite: 1,
      demi: true,
      composition: [
        { matiereId: poisson.id, quantite: 0.5, retenue: true },
        { matiereId: attieke.id, quantite: 0.15, retenue: true },
      ],
    }],
    paiement: { mode: 'especes', montantRecu: 1250 },
    utilisateurId: patron.id,
  });

  assert.equal(vente.panier.totalTtc, 1250, "moitie de matiere, moitie des 2500 F");
  // Une demi-assiette ne prend qu un demi-poisson : sur 10 poissons il en
  // reste 9,5, pas 9.
  assert.equal(stock(base, poisson.id), avantPoisson - 0.5);
  assert.equal(stock(base, attieke.id), avantAttieke - 0.15);
  base.close();
});

test('une demi-assiette sans composition prend bien la moitie de la fiche', () => {
  const { base, patron, poisson, attieke } = maquis();
  const avantPoisson = stock(base, poisson.id);
  const avantAttieke = stock(base, attieke.id);

  const vente = ventes.enregistrer(base, {
    lignes: [{ reference: 'ATT', quantite: 1, demi: true }],
    paiement: { mode: 'especes', montantRecu: 1250 },
    utilisateurId: patron.id,
  });

  assert.equal(vente.panier.totalTtc, 1250);
  assert.equal(stock(base, poisson.id), avantPoisson - 0.5, 'un demi-poisson, pas un entier');
  assert.equal(stock(base, attieke.id), avantAttieke - 0.15);
  base.close();
});

test('la fenetre de composition propose le geste demi-portion', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const racine = path.join(__dirname, '..');
  const vente = fs.readFileSync(path.join(racine, 'src/rendu/vente.js'), 'utf8');
  const css = fs.readFileSync(path.join(racine, 'src/rendu/style.css'), 'utf8');

  assert.match(vente, /bouton-demi-portion/, 'le bouton existe dans la boite');
  assert.match(vente, /estDemiPortion\(lignes\)/, 'la caisse reconnait la demi-assiette servie');
  assert.match(css, /\.bouton-demi-portion/, 'le bouton est assez grand pour le tactile');
});

/* --- Toutes les matieres restent atteignables dans l onglet Cuisine -------- */

test('les listes de la cuisine defilent au lieu de passer sous l ecran', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const racine = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(racine, 'src/rendu/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(racine, 'src/rendu/style.css'), 'utf8');

  const enveloppes = html.match(/class="liste-cuisine"/g) ?? [];
  assert.equal(enveloppes.length, 2, 'les matieres ET les fiches defilent');

  const regle = css.match(/\.liste-cuisine\s*\{[^}]*\}/);
  assert.ok(regle, 'la regle .liste-cuisine existe');
  assert.match(regle[0], /max-height/, 'la liste est bornee en hauteur');
  assert.match(regle[0], /overflow:\s*auto/, 'et elle defile');
  assert.match(css, /\.liste-cuisine thead th\s*\{[^}]*position:\s*sticky/,
    'l en-tete reste visible pendant le defilement');
});

test('sur 15 poissons, vendre une demi-part en laisse 14,5 - jamais 14', () => {
  // Le cas signale au comptoir : la reserve ne doit jamais perdre plus que
  // ce qui est reellement parti en cuisine, dans l onglet Cuisine comme
  // dans l onglet Commande.
  const { base, patron, plat, poisson, attieke } = maquis();
  cuisine.corrigerStock(base, {
    matiereId: poisson.id, stockReel: 15, motif: 'Comptage', utilisateurId: patron.id,
  });
  assert.equal(stock(base, poisson.id), 15);

  // 1) Par la composition servie : un demi-poisson retenu.
  ventes.enregistrer(base, {
    lignes: [{
      reference: 'ATT', quantite: 1, demi: true,
      composition: [
        { matiereId: poisson.id, quantite: 0.5, retenue: true },
        { matiereId: attieke.id, quantite: 0.15, retenue: true },
      ],
    }],
    paiement: { mode: 'especes', montantRecu: 1250 },
    utilisateurId: patron.id,
  });
  assert.equal(stock(base, poisson.id), 14.5, 'la demi-part ne prend qu un demi-poisson');

  // 2) Et l onglet Cuisine affiche bien la demie, pas un entier arrondi.
  const vue = cuisine.listerMatieres(base).find((m) => m.id === poisson.id);
  assert.equal(vue.stock, 14.5);
  assert.match(String(vue.stockLibelle), /14,5/, 'la reserve se lit « 14,5 »');

  // 3) Une demi-part supplementaire ramene a 14 : les demies se cumulent.
  ventes.enregistrer(base, {
    lignes: [{ reference: 'ATT', quantite: 1, demi: true }],
    paiement: { mode: 'especes', montantRecu: 1250 },
    utilisateurId: patron.id,
  });
  assert.equal(stock(base, poisson.id), 14);
  assert.equal(cuisine.choixPourPlat(base, plat.id).composition.length, 2, 'la fiche n a pas bouge');
  base.close();
});
