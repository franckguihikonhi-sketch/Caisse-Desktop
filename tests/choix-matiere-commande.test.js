'use strict';

/* Le choix de la matiere a la commande.
   Une brochette peut etre au cabri, au poulet ou au poisson. La caisse
   propose, le serveur tranche, et la viande sort de la reserve tout de
   suite - pas a l'encaissement : le cuisinier la prend quand la commande
   arrive. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir, ecrireParametres } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const notes = require('../src/donnees/notes');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const cuisine = require('../src/donnees/cuisine');
const metier = require('../src/metier/cuisine');
const serviceSalle = require('../src/metier/service-salle');

const racine = path.join(__dirname, '..');
const lire = (...bouts) => fs.readFileSync(path.join(racine, ...bouts), 'utf8');

/** Un maquis qui sert la brochette au cabri, au poulet ou au poisson. */
function maquis() {
  const base = ouvrir(':memory:');
  ecrireParametres(base, {
    'activite.mode': 'restaurant',
    'restaurant.familles_bar': 'Bieres',
    'restaurant.tables': 'Table 1-4',
  });
  const brochette = articles.creer(base, {
    reference: 'BRO', designation: 'Brochette', prixUnitaire: 2000,
    categorie: 'Grillades', suiviStock: false,
  });
  const biere = articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1500,
    categorie: 'Bieres', stock: 40,
  });

  const m = {};
  for (const [cle, nom, unite, prix] of [
    ['cabri', 'Cabri', 'kg', 3800],
    ['poulet', 'Poulet', 'piece', 2500],
    ['poisson', 'Poisson', 'piece', 1200],
    ['attieke', 'Attieke', 'kg', 600],
  ]) {
    m[cle] = cuisine.creerMatiere(base, { nom, unite, prixUnitaire: prix });
  }
  cuisine.approvisionner(base, { matiereId: m.cabri.id, quantite: 3 });
  cuisine.approvisionner(base, { matiereId: m.poulet.id, quantite: 5 });
  cuisine.approvisionner(base, { matiereId: m.poisson.id, quantite: 10 });
  cuisine.approvisionner(base, { matiereId: m.attieke.id, quantite: 8 });

  cuisine.enregistrerFiche(base, {
    articleId: brochette.id,
    lignes: [
      { matiereId: m.attieke.id, quantite: 0.2 },
      { matiereId: m.cabri.id, quantite: 0.3, choix: true },
      { matiereId: m.poulet.id, quantite: 1, choix: true },
      { matiereId: m.poisson.id, quantite: 1, choix: true },
    ],
  });
  return { base, brochette, biere, ...m };
}

const stockDe = (base, matiere) => cuisine.lireMatiere(base, matiere.id).stock;

/* --- Ce que la caisse propose --------------------------------------------- */

test('la caisse propose les matieres possibles du plat, avec ce qui reste', () => {
  const { base, brochette } = maquis();
  const propose = cuisine.choixPourPlat(base, brochette.id);

  assert.equal(propose.obligatoire, true, 'ce plat exige qu on tranche');
  assert.deepEqual(propose.options.map((o) => o.matiere).sort(), ['Cabri', 'Poisson', 'Poulet']);
  // Ce qui part de toute facon est rappele a part : le serveur voit que
  // l'attieke suit, quel que soit son choix.
  assert.deepEqual(propose.fixes.map((f) => f.matiere), ['Attieke']);

  const cabri = propose.options.find((o) => o.matiere === 'Cabri');
  assert.equal(cabri.quantiteLibelle, '0,3 kg');
  assert.equal(cabri.stockLibelle, '3 kg');
  assert.equal(cabri.portionsPossibles, 10, '3 kg de cabri a 0,3 kg la portion');
  assert.equal(cabri.epuisee, false);
  base.close();
});

test('un plat a matiere unique ne pose aucune question', () => {
  const { base, brochette, poisson, attieke } = maquis();
  cuisine.enregistrerFiche(base, {
    articleId: brochette.id,
    lignes: [{ matiereId: poisson.id, quantite: 1 }, { matiereId: attieke.id, quantite: 0.25 }],
  });
  assert.equal(cuisine.choixPourPlat(base, brochette.id).obligatoire, false);
  base.close();
});

test('une viande epuisee reste proposee, mais signalee', () => {
  const { base, brochette, cabri } = maquis();
  cuisine.declarerPerte(base, { matiereId: cabri.id, quantite: 3, motif: 'avarie' });
  const option = cuisine.choixPourPlat(base, brochette.id).options.find((o) => o.matiere === 'Cabri');
  // On n'interdit pas : la cuisine se depanne. Mais le serveur doit le voir
  // avant de promettre le plat.
  assert.equal(option.epuisee, true);
  assert.equal(option.portionsPossibles, 0);
  base.close();
});

/* --- Le decompte, des la commande ------------------------------------------ */

test('commander un plat a choix sans trancher est refuse', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  assert.throws(
    () => notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 1 }),
    /avec quelle matiere/
  );
  // Rien ne doit avoir bouge : la commande est refusee en entier, aucune
  // viande n'est prise au hasard.
  assert.equal(notes.lire(m.base, note.id).lignes.length, 0);
  assert.equal(stockDe(m.base, m.cabri), 3);
  assert.equal(stockDe(m.base, m.poulet), 5);
  assert.equal(stockDe(m.base, m.poisson), 10);
  assert.equal(stockDe(m.base, m.attieke), 8);
  m.base.close();
});

test('la matiere sort de la reserve des la commande, pas a l encaissement', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 2, matiereId: m.cabri.id });

  // 2 brochettes de cabri : 0,6 kg de cabri et 0,4 kg d'attieke, tout de suite.
  assert.equal(stockDe(m.base, m.cabri), 2.4);
  assert.equal(stockDe(m.base, m.attieke), 7.6);
  // Et surtout : les autres viandes n'ont pas bouge.
  assert.equal(stockDe(m.base, m.poulet), 5);
  assert.equal(stockDe(m.base, m.poisson), 10);

  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  notes.encaisser(m.base, note.id, {
    paiement: { mode: 'especes', montantRecu: 10000 }, utilisateurId: 1,
  });
  // L'encaissement ne doit RIEN retirer de plus : sinon le cabri serait
  // compte deux fois.
  assert.equal(stockDe(m.base, m.cabri), 2.4);
  assert.equal(stockDe(m.base, m.attieke), 7.6);
  m.base.close();
});

test('deux viandes differentes font deux lignes distinctes', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 2, matiereId: m.cabri.id });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 1, matiereId: m.poulet.id });

  const lignes = notes.lire(m.base, note.id).lignes;
  assert.equal(lignes.length, 2, 'le cuisinier doit voir les deux viandes separement');
  assert.deepEqual(lignes.map((l) => l.designationServie).sort(),
    ['Brochette (Cabri)', 'Brochette (Poulet)']);
  assert.equal(stockDe(m.base, m.cabri), 2.4);
  assert.equal(stockDe(m.base, m.poulet), 4);
  m.base.close();
});

test('deux tournees de la meme viande se regroupent sur une ligne', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 1, matiereId: m.poulet.id });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 2, matiereId: m.poulet.id });

  const lignes = notes.lire(m.base, note.id).lignes;
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].quantite, 3);
  assert.equal(stockDe(m.base, m.poulet), 2, '3 poulets sortis au total');
  m.base.close();
});

/* --- Corrections et annulations -------------------------------------------- */

test('retirer une portion rend la viande a la reserve', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 3, matiereId: m.cabri.id });
  assert.equal(stockDe(m.base, m.cabri), 2.1);

  const ligne = notes.lire(m.base, note.id).lignes[0];
  notes.changerQuantite(m.base, note.id, ligne.id, 1);
  // Le client s'est ravise avant la preparation : 2 portions reviennent.
  assert.equal(stockDe(m.base, m.cabri), 2.7);
  assert.equal(stockDe(m.base, m.attieke), 7.8);
  m.base.close();
});

test('ajouter une portion a une ligne existante sort la viande en plus', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 1, matiereId: m.poisson.id });
  const ligne = notes.lire(m.base, note.id).lignes[0];
  notes.changerQuantite(m.base, note.id, ligne.id, 4);
  assert.equal(stockDe(m.base, m.poisson), 6);
  m.base.close();
});

test('retirer la ligne entiere rend tout', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 2, matiereId: m.poulet.id });
  const ligne = notes.lire(m.base, note.id).lignes[0];
  notes.retirerLigne(m.base, note.id, ligne.id);
  assert.equal(stockDe(m.base, m.poulet), 5);
  assert.equal(stockDe(m.base, m.attieke), 8);
  m.base.close();
});

test('une addition abandonnee rend toute sa matiere', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 2, matiereId: m.cabri.id });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 1, matiereId: m.poisson.id });
  notes.annuler(m.base, note.id, 'les clients sont partis', 1);

  assert.equal(stockDe(m.base, m.cabri), 3);
  assert.equal(stockDe(m.base, m.poisson), 10);
  assert.equal(stockDe(m.base, m.attieke), 8);
  m.base.close();
});

test('une boisson ne declenche ni question ni decompte de cuisine', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BIE', quantite: 4 });
  assert.equal(cuisine.choixPourPlat(m.base, m.biere.id).obligatoire, false);
  assert.equal(stockDe(m.base, m.cabri), 3);
  m.base.close();
});

/* --- La vente directe au comptoir ------------------------------------------ */

test('au comptoir aussi, la viande choisie est celle qui sort', () => {
  const m = maquis();
  caisse.ouvrir(m.base, { fondOuverture: 10000, utilisateurId: 1 });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'BRO', quantite: 2, matiereId: m.poulet.id }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: 1,
  });
  assert.equal(stockDe(m.base, m.poulet), 3);
  assert.equal(stockDe(m.base, m.cabri), 3, 'le cabri ne doit pas bouger');
  assert.equal(stockDe(m.base, m.attieke), 7.6);
  m.base.close();
});

/* --- Le bon de cuisine ------------------------------------------------------ */

test('plus de bon de cuisine, mais l addition precise la viande', () => {
  const m = maquis();
  const note = notes.ouvrirSurTable(m.base, { table: 'Table 1' });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 2, matiereId: m.cabri.id });
  notes.ajouterLigne(m.base, note.id, { reference: 'BRO', quantite: 1, matiereId: m.poisson.id });

  const bons = serviceSalle.construireBons({
    note: notes.lire(m.base, note.id),
    lignes: notes.lignesAEnvoyer(m.base, note.id),
    famillesBar: 'Bieres',
  });
  // Le bon de cuisine n'existe plus : la commande est annoncee de vive voix
  // et la viande est deja sortie de la reserve a la saisie.
  assert.equal(bons.find((b) => b.poste === 'cuisine'), undefined);
  assert.equal(bons.length, 0, 'aucune boisson ici, donc aucun bon');

  // La viande reste lisible sur l'addition du client.
  const lignes = notes.lire(m.base, note.id).lignes.map((l) => l.designationServie ?? l.designation);
  assert.ok(lignes.some((d) => /Cabri/.test(d)), String(lignes));
  assert.ok(lignes.some((d) => /Poisson/.test(d)), String(lignes));
  m.base.close();
});

/* --- Les chiffres ----------------------------------------------------------- */

test('les matieres au choix ne s additionnent pas dans le cout', () => {
  const { base, brochette } = maquis();
  const plat = cuisine.listerPlats(base).plats.find((p) => p.id === brochette.id);
  // Attieke 0,2 kg a 600 = 120, plus la viande la plus chere des trois :
  // le poulet, 1 piece a 2500. Soit 2620, et surtout pas 120 + 1140 + 2500
  // + 1200 : une brochette est au cabri OU au poulet, jamais aux deux.
  assert.equal(plat.coutMatiere, 2620);
  // Conséquence voulue : la marge annoncee est la plus prudente. Ici elle
  // revele que la brochette au poulet est vendue a perte a 2000 F.
  assert.equal(plat.marge.gain, -620);
  assert.equal(plat.marge.perte, true);
  base.close();
});

test('les viandes au choix s ajoutent pour dire combien de portions restent', () => {
  const { base, brochette } = maquis();
  const plat = cuisine.listerPlats(base).plats.find((p) => p.id === brochette.id);
  // 10 au cabri + 5 au poulet + 10 au poisson = 25 ; l'attieke en permet 40.
  // Il reste donc de quoi servir 25 brochettes, toutes viandes confondues.
  assert.equal(plat.portionsPossibles, 25);
  base.close();
});

test('la consommation refuse un choix qui n est pas sur la fiche', () => {
  const fiche = [
    { matiereId: 1, quantite: 0.2, choix: false },
    { matiereId: 2, quantite: 1, choix: true },
    { matiereId: 3, quantite: 1, choix: true },
  ];
  assert.deepEqual(metier.consommationDUneCommande(fiche, 2, 3), [
    { matiereId: 1, quantite: 0.4 },
    { matiereId: 3, quantite: 2 },
  ]);
  // Une matiere qui n'est pas proposee pour ce plat n'est jamais retiree.
  assert.throws(() => metier.consommationDUneCommande(fiche, 1, 99), /avec quelle matiere/);
  assert.throws(() => metier.consommationDUneCommande(fiche, 1, null), /avec quelle matiere/);
  // Sans ligne au choix, aucun choix n'est reclame.
  assert.deepEqual(
    metier.consommationDUneCommande([{ matiereId: 1, quantite: 1, choix: false }], 3),
    [{ matiereId: 1, quantite: 3 }]
  );
});

/* --- L'ecran ---------------------------------------------------------------- */

test('l ecran de vente demande la viande avant de poser la commande', () => {
  const vente = lire('src', 'rendu', 'vente.js');
  assert.match(vente, /demanderLaMatiere\(article\)/);
  assert.match(vente, /cuisine\.choixPourPlat/);
  // La question doit precéder l'ajout, sur les deux chemins.
  assert.ok(vente.indexOf('const choisi = await this.demanderLaMatiere') <
    vente.indexOf('await this.ajouterSurNote(article, uniteVente, qte'));
  assert.match(vente, /matiereId: l\.matiereId \?\? null/, 'la vente directe doit transmettre la viande');

  const canaux = lire('src', 'principal', 'canaux.js');
  assert.match(canaux, /cuisine:choixPourPlat/);
  assert.match(lire('src', 'principal', 'passerelle.js'), /choixPourPlat: appeler\('cuisine:choixPourPlat'\)/);
  assert.match(lire('scripts', 'apercu-navigateur.js'), /choixPourPlat:/, 'l apercu doit avoir son bouchon');
});

test('l ecran Cuisine permet de cocher une matiere au choix', () => {
  const ecran = lire('src', 'rendu', 'cuisine.js');
  assert.match(ecran, /classe: 'case-choix'/);
  assert.match(ecran, /texte: 'au choix'/);
  assert.match(ecran, /choix: Boolean\(l\.choix\)/);
  assert.ok(lire('src', 'rendu', 'style.css').includes('.case-choix'));
  assert.ok(lire('src', 'rendu', 'style.css').includes('.choix-ligne.epuise'));
});
