'use strict';

/* Depenses de marche d'un maquis.
   Le restaurateur n'achete pas ce qu'il revend : il sort de l'argent le matin
   et revient avec de la matiere qui part en cuisine. Ces tests verifient que
   l'argent sorti est bien suivi, bien reparti, et qu'il retombe juste dans la
   caisse du soir. */

const test = require('node:test');
const assert = require('node:assert/strict');

const ventilation = require('../src/metier/ventilation');
const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const depenses = require('../src/donnees/depenses');

function maquis({ fond = 100000 } = {}) {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  caisse.ouvrir(base, { fondOuverture: fond, utilisateurId: patron.id });
  articles.creer(base, {
    reference: 'KED', designation: 'Kedjenou de poulet', prixUnitaire: 3500,
    prixAchatPiece: 0, stock: 0, suiviStock: false, tauxTva: 18, categorie: 'Plats',
  });
  return { base, patron };
}

// --- Le calcul, sans base de donnees -----------------------------------------

test('le vocabulaire du marche designe le bon poste', () => {
  const attendus = [
    ['tomates et gombo', 'vivres'],
    ['poisson capitaine', 'viande'],
    ['huile et cube maggi', 'condiments'],
    ['casier de biere', 'boissons'],
    ['bouteille de gaz', 'energie'],
    ['sachets et barquettes', 'emballages'],
    ['taxi pour le marche', 'transport'],
    ['savon et eau de javel', 'entretien'],
  ];
  for (const [texte, poste] of attendus) {
    assert.equal(ventilation.posteDuTexte(texte), poste, texte + ' devrait aller en ' + poste);
  }
});

test('les accents, les pluriels et la casse ne changent rien', () => {
  assert.equal(ventilation.posteDuTexte('TOMATES'), 'vivres');
  assert.equal(ventilation.posteDuTexte('Oignon'), 'vivres');
  assert.equal(ventilation.posteDuTexte('crevettes fraiches'), 'viande');
  assert.equal(ventilation.posteDuTexte('   '), null);
  assert.equal(ventilation.posteDuTexte(''), null);
});

test('le mot le plus precis gagne : l eau minerale n est pas une charge d eau', () => {
  assert.equal(ventilation.posteDuTexte('eau minerale'), 'boissons');
  assert.equal(ventilation.posteDuTexte('bidon d eau'), 'energie');
});

test('la repartition tombe toujours sur le montant paye, au franc pres', () => {
  const cle = [{ poste: 'vivres', part: 2 }, { poste: 'viande', part: 1 }];
  for (const montant of [1, 7, 999, 1000, 12345, 7777]) {
    const lignes = ventilation.repartir(montant, cle);
    assert.equal(lignes.reduce((s, l) => s + l.montant, 0), montant,
      'la ventilation de ' + montant + ' F doit tomber juste');
  }
  assert.throws(() => ventilation.repartir(0, cle), RangeError);
  assert.throws(() => ventilation.repartir(-500, cle), RangeError);
});

test('sans cle de repartition, tout va dans un seul poste plutot que nulle part', () => {
  const lignes = ventilation.repartir(5000, []);
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].montant, 5000);
});

// --- La fiche de marche -------------------------------------------------------

test('les postes livres portent leur compte SYSCOHADA', () => {
  const { base } = maquis();
  const postes = depenses.postes(base);
  assert.equal(postes.length, 9);
  const parCode = Object.fromEntries(postes.map((p) => [p.code, p]));
  assert.equal(parCode.vivres.compte, '6022');
  assert.equal(parCode.viande.compte, '6021');
  assert.equal(parCode.transport.compte, '6141');
  assert.equal(parCode.vivres.matiere, true);
  assert.equal(parCode.transport.matiere, false,
    'le taxi n est pas de la matiere : il ne doit pas gonfler le ratio');
});

test('une depense se repartit toute seule d apres ce qui est ecrit', () => {
  const { base, patron } = maquis();
  const fiche = depenses.enregistrer(base, {
    montant: 14000, libelle: 'tomates gombo piment', beneficiaire: 'Awa', utilisateurId: patron.id,
  });
  assert.match(fiche.numero, /^DEP-\d{8}-0001$/);
  assert.equal(fiche.montant, 14000);
  assert.equal(fiche.lignes.length, 1);
  assert.equal(fiche.lignes[0].poste, 'vivres');
  assert.equal(fiche.lignes[0].compte, '6022');
  assert.equal(fiche.lignes[0].automatique, true);
  assert.equal(fiche.beneficiaire, 'Awa');
});

test('sans indice, le logiciel suit les habitudes de la maison', () => {
  const { base, patron } = maquis();
  depenses.enregistrer(base, { montant: 20000, libelle: 'tomates', utilisateurId: patron.id });
  depenses.enregistrer(base, { montant: 10000, libelle: 'poulet', utilisateurId: patron.id });

  const proposition = depenses.proposer(base, { montant: 9000, libelle: 'marche du jour' });
  assert.equal(proposition.origine, 'habitudes');
  assert.equal(proposition.lignes.reduce((s, l) => s + l.montant, 0), 9000);
  const vivres = proposition.lignes.find((l) => l.poste === 'vivres');
  const viande = proposition.lignes.find((l) => l.poste === 'viande');
  assert.ok(vivres.montant > viande.montant, 'la part la plus lourde suit l historique');
});

test('une maison toute neuve ne bloque pas : tout part en vivres, a corriger', () => {
  const { base } = maquis();
  const proposition = depenses.proposer(base, { montant: 5000, libelle: 'divers marche' });
  assert.equal(proposition.origine, 'defaut');
  assert.equal(proposition.lignes[0].poste, 'vivres');
});

test('une ventilation qui ne tombe pas juste est refusee', () => {
  const { base, patron } = maquis();
  assert.throws(() => depenses.enregistrer(base, {
    montant: 10000, utilisateurId: patron.id,
    lignes: [{ poste: 'vivres', montant: 6000 }, { poste: 'viande', montant: 3000 }],
  }), /tombe pas juste/);
});

test('un poste invente est refuse', () => {
  const { base, patron } = maquis();
  assert.throws(() => depenses.enregistrer(base, {
    montant: 1000, utilisateurId: patron.id, lignes: [{ poste: 'cadeaux', montant: 1000 }],
  }), /Poste de depense inconnu/);
});

test('le logiciel retient une correction et ne se trompe plus', () => {
  const { base, patron } = maquis();
  // « glacons » part en boissons par defaut ; la maison le compte en energie.
  assert.equal(ventilation.posteDuTexte('glacons'), 'boissons');
  depenses.enregistrer(base, {
    montant: 3000, libelle: 'glacons', utilisateurId: patron.id,
    lignes: [{ poste: 'energie', montant: 3000, libelle: 'glacons' }],
  });
  const suivante = depenses.proposer(base, { montant: 2000, libelle: 'glacons' });
  assert.equal(suivante.origine, 'libelle');
  assert.equal(suivante.lignes[0].poste, 'energie', 'la correction doit avoir ete retenue');
});

test('une depense en especes sort du tiroir et la caisse du soir tombe juste', () => {
  const { base, patron } = maquis({ fond: 100000 });
  ventes.enregistrer(base, {
    lignes: [{ reference: 'KED', quantite: 10 }],
    paiement: { mode: 'especes', montantRecu: 40000 },
    utilisateurId: patron.id,
  });
  depenses.enregistrer(base, { montant: 25000, libelle: 'poisson', utilisateurId: patron.id });

  const resume = caisse.etat(base).resume;
  assert.equal(resume.sortiesDepenses, 25000);
  // 100 000 de fond + 35 000 encaisses - 25 000 sortis.
  assert.equal(resume.totalTheorique, 110000);

  const fermeture = caisse.fermer(base, { fondFermeture: 110000, utilisateurId: patron.id });
  assert.equal(fermeture.ecart, 0, 'le fond compte doit tomber juste malgre la depense');
});

test('on ne sort pas d especes sans caisse ouverte', () => {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  assert.throws(() => depenses.enregistrer(base, {
    montant: 5000, libelle: 'tomates', utilisateurId: patron.id,
  }), /caisse n'est pas ouverte/i);

  // En mobile money, rien ne sort du tiroir : c'est accepte.
  const parTelephone = depenses.enregistrer(base, {
    montant: 5000, libelle: 'tomates', modeReglement: 'mobile', utilisateurId: patron.id,
  });
  assert.equal(parTelephone.caisseId, null);
});

test('une depense ne s efface pas : elle s annule avec un motif', () => {
  const { base, patron } = maquis();
  const fiche = depenses.enregistrer(base, { montant: 8000, libelle: 'igname', utilisateurId: patron.id });
  assert.throws(() => depenses.annuler(base, fiche.id, '', patron.id), /motif/i);

  const annulee = depenses.annuler(base, fiche.id, 'Erreur de montant', patron.id);
  assert.equal(annulee.annulee, true);
  assert.match(annulee.motifAnnulation, /Erreur de montant/);
  assert.throws(() => depenses.annuler(base, fiche.id, 'deux fois', patron.id), /deja annulee/);

  // Annulee, elle ne pese plus ni sur la caisse ni sur les totaux.
  assert.equal(caisse.etat(base).resume.sortiesDepenses, 0);
  assert.equal(depenses.parPoste(base, {}).total, 0);
  // Mais elle reste visible dans l'historique.
  assert.equal(depenses.lister(base, {}).length, 1);
});

test('la repartition par poste et le ratio matiere disent la verite', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'KED', quantite: 30 }],
    paiement: { mode: 'especes', montantRecu: 200000 },
    utilisateurId: patron.id,
  });
  depenses.enregistrer(base, { montant: 20000, libelle: 'tomates gombo', utilisateurId: patron.id });
  depenses.enregistrer(base, { montant: 10000, libelle: 'poulet', utilisateurId: patron.id });
  depenses.enregistrer(base, { montant: 5000, libelle: 'taxi marche', utilisateurId: patron.id });

  const resume = depenses.parPoste(base, {});
  assert.equal(resume.total, 35000);
  assert.equal(resume.matiere, 30000, 'le taxi ne compte pas dans la matiere');
  assert.equal(resume.autres, 5000);
  assert.equal(resume.lignes[0].code, 'vivres', 'le poste le plus lourd arrive en tete');
  assert.equal(resume.lignes.reduce((s, l) => s + l.total, 0), 35000);

  const ratio = depenses.ratioMatiere(base, {});
  assert.equal(ratio.chiffreAffaires, 105000);
  assert.equal(ratio.matiere, 30000);
  assert.equal(ratio.ratio, 28.6);
  assert.match(ratio.appreciation, /Bon/);
});

test('le ratio previent quand la matiere derape', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'KED', quantite: 10 }],
    paiement: { mode: 'especes', montantRecu: 40000 },
    utilisateurId: patron.id,
  });
  depenses.enregistrer(base, { montant: 25000, libelle: 'viande boeuf', utilisateurId: patron.id });
  const ratio = depenses.ratioMatiere(base, {});
  assert.ok(ratio.ratio > 45);
  assert.match(ratio.appreciation, /Alerte/);
});

test('sans depense, le ratio ne dit pas que tout va bien', () => {
  const { base, patron } = maquis();
  ventes.enregistrer(base, {
    lignes: [{ reference: 'KED', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: patron.id,
  });
  const ratio = depenses.ratioMatiere(base, {});
  assert.equal(ratio.ratio, null, 'un ratio de 0 % ferait croire a tort que la matiere est maitrisee');
  assert.match(ratio.appreciation, /Aucune depense/);
  assert.equal(ratio.totalDepenses, 0);
});

test('sans vente, le ratio ne raconte pas n importe quoi', () => {
  const { base, patron } = maquis();
  depenses.enregistrer(base, { montant: 10000, libelle: 'tomates', utilisateurId: patron.id });
  const ratio = depenses.ratioMatiere(base, {});
  assert.equal(ratio.ratio, null);
  assert.match(ratio.appreciation, /Pas encore de vente/);
});

test('l historique se filtre par poste et par periode', () => {
  const { base, patron } = maquis();
  depenses.enregistrer(base, { montant: 4000, libelle: 'tomates', utilisateurId: patron.id });
  depenses.enregistrer(base, { montant: 6000, libelle: 'charbon', utilisateurId: patron.id });

  assert.equal(depenses.lister(base, { poste: 'energie' }).length, 1);
  assert.equal(depenses.lister(base, { poste: 'vivres' }).length, 1);
  assert.equal(depenses.lister(base, { jour: '1999-01-01' }).length, 0);
  assert.equal(depenses.lister(base, {}).length, 2);
});

test('les montants absurdes sont refuses avant d entrer en base', () => {
  const { base, patron } = maquis();
  for (const montant of [0, -1000, 12.5, 'beaucoup', null]) {
    assert.throws(() => depenses.enregistrer(base, { montant, utilisateurId: patron.id }),
      RangeError, 'montant refuse : ' + montant);
  }
  assert.throws(() => depenses.enregistrer(base, {
    montant: 5000, modeReglement: 'troc', utilisateurId: patron.id,
  }), /Mode de reglement inconnu/);
});

test('la repartition par poste se lit en deux familles, matiere puis fonctionnement', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'depenses.js'), 'utf8');

  // Deux blocs separes, chacun avec son sous-total : c'est cette separation
  // qui donne le ratio matiere.
  assert.match(ecran, /titre: 'Matiere'/);
  assert.match(ecran, /titre: 'Fonctionnement'/);
  assert.match(ecran, /sousTotal: this\.resume\.matiere/);
  assert.match(ecran, /sousTotal: this\.resume\.autres/);

  // Le numero de compte n'occupe plus une colonne : il passe sous le libelle.
  assert.match(ecran, /compte-poste/);
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'index.html'), 'utf8');
  const entete = html.slice(html.indexOf('Repartition par poste'), html.indexOf('corps-postes-depense'));
  assert.ok(!entete.includes('<th>Compte</th>'), 'le numero de compte ne merite pas une colonne entiere');
  assert.ok(entete.includes('Part du total'), 'la colonne de part doit dire de quoi elle parle');

  // Le pourcentage s'ecrit a cote de la barre, lisible meme a 1 %.
  assert.match(ecran, /valeur-part/);
});

test('les deux familles couvrent toutes les lignes, sans en perdre une', () => {
  const { base, patron } = maquis();
  depenses.enregistrer(base, {
    montant: 10000, libelle: 'poisson', utilisateurId: patron.id,
    lignes: [{ poste: 'viande', montant: 10000 }],
  });
  depenses.enregistrer(base, {
    montant: 4000, libelle: 'gaz', modeReglement: 'mobile', utilisateurId: patron.id,
    lignes: [{ poste: 'energie', montant: 4000 }],
  });

  const resume = depenses.parPoste(base, {});
  const matiere = resume.lignes.filter((l) => l.matiere);
  const fonctionnement = resume.lignes.filter((l) => !l.matiere);
  assert.equal(matiere.length + fonctionnement.length, resume.lignes.length);
  assert.equal(matiere.reduce((s, l) => s + l.total, 0), resume.matiere);
  assert.equal(fonctionnement.reduce((s, l) => s + l.total, 0), resume.autres);
  assert.equal(resume.matiere + resume.autres, resume.total);
  assert.equal(resume.lignes.reduce((s, l) => s + l.part, 0), 100);
  base.close();
});
