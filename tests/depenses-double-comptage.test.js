'use strict';

/* Marchandise comptee deux fois.

   Inquietude du client : « les depenses doivent etre prises pour qu'on ait le
   vrai benefice ». Elles le sont, dans le tableau de bord comme dans la
   cloture. Le danger est ailleurs : un casier saisi a la fois dans Achats et
   dans Depenses (poste matiere) est retire DEUX fois du resultat, et le
   benefice affiche s'effondre sans raison visible. */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const caisse = require('../src/donnees/caisse');
const ventes = require('../src/donnees/ventes');
const achats = require('../src/donnees/achats');
const fournisseurs = require('../src/donnees/fournisseurs');
const depenses = require('../src/donnees/depenses');
const clotures = require('../src/donnees/clotures');
const tableauBord = require('../src/donnees/tableau-de-bord');

/** Un maquis qui achete un casier a 6 000 et le revend 10 000. */
function maquis() {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  articles.creer(base, {
    reference: 'BIE', designation: 'Flag', prixUnitaire: 1000, tauxTva: 0, stock: 0,
  });
  const brasserie = fournisseurs.creer(base, { nom: 'Brasserie' });
  caisse.ouvrir(base, { fondOuverture: 100000, utilisateurId: patron.id });
  return { base, patron, brasserie };
}

function acheterLeCasier({ base, patron, brasserie }) {
  return achats.enregistrer(base, {
    fournisseurId: brasserie.id,
    lignes: [{ reference: 'BIE', quantite: 10, prixAchatUnitaire: 600 }],
    modeReglement: 'especes',
    utilisateurId: patron.id,
    utilisateur: patron,
  });
}

function noterLaDepense({ base, patron }, montant = 6000) {
  return depenses.enregistrer(base, {
    libelle: 'Casier de Flag',
    montant,
    modeReglement: 'especes',
    utilisateurId: patron.id,
    utilisateur: patron,
    lignes: [{ poste: 'boissons', montant }],
  });
}

function vendreLeCasier({ base, patron }) {
  return ventes.enregistrer(base, {
    lignes: [{ reference: 'BIE', quantite: 10 }],
    paiement: { mode: 'especes', montantRemis: 10000 },
    utilisateurId: patron.id,
  });
}

test('les depenses sont bien retirees du benefice', () => {
  const maison = maquis();
  acheterLeCasier(maison);
  vendreLeCasier(maison);
  // Une depense de fonctionnement, celle-la n'est jamais un doublon.
  depenses.enregistrer(maison.base, {
    libelle: 'Charbon', montant: 1500, modeReglement: 'especes',
    utilisateurId: maison.patron.id, utilisateur: maison.patron,
    lignes: [{ poste: 'energie', montant: 1500 }],
  });

  const resultat = tableauBord.resultatPeriode(maison.base, {});
  assert.equal(resultat.chiffreAffaires, 10000);
  assert.equal(resultat.coutMarchandises, 6000);
  assert.equal(resultat.depenses.total, 1500);
  assert.equal(resultat.resultat, 2500, '10000 - 6000 de casier - 1500 de charbon');
  maison.base.close();
});

test('un casier saisi deux fois est detecte, pas corrige en douce', () => {
  const maison = maquis();
  acheterLeCasier(maison);
  noterLaDepense(maison);
  vendreLeCasier(maison);

  const resultat = tableauBord.resultatPeriode(maison.base, {});
  // Le resultat reste celui que disent les ecritures : on ne retouche pas les
  // chiffres du patron dans son dos.
  assert.equal(resultat.resultat, -2000);
  // Mais le doublon est nomme, avec de quoi le retrouver.
  assert.equal(resultat.montantDoublons, 6000);
  assert.equal(resultat.doublonsMatiere.length, 1);
  assert.match(resultat.doublonsMatiere[0].achat, /^ACH-/);
  assert.match(resultat.doublonsMatiere[0].depense, /^DEP-/);
  assert.equal(resultat.resultat + resultat.montantDoublons, 4000,
    'une fois le doublon retire, le benefice est juste');
  maison.base.close();
});

test('la cloture signale le meme doublon que le tableau de bord', () => {
  const maison = maquis();
  acheterLeCasier(maison);
  noterLaDepense(maison);
  vendreLeCasier(maison);

  const vue = clotures.apercu(maison.base, {});
  assert.equal(vue.montantDoublons, 6000);
  assert.equal(vue.doublonsMatiere.length, 1);
  maison.base.close();
});

test('une depense de marche sans achat correspondant n est pas un doublon', () => {
  const maison = maquis();
  // Le maquis achete ses vivres au marche : aucune facture d'achat, c'est
  // normal, et ce n'est pas un double comptage.
  depenses.enregistrer(maison.base, {
    libelle: 'Vivres du marche', montant: 6000, modeReglement: 'especes',
    utilisateurId: maison.patron.id, utilisateur: maison.patron,
    lignes: [{ poste: 'vivres', montant: 6000 }],
  });

  const resultat = tableauBord.resultatPeriode(maison.base, {});
  assert.equal(resultat.depenses.total, 6000, 'la depense compte bien');
  assert.deepEqual(resultat.doublonsMatiere, [], 'aucune alerte a tort');
  maison.base.close();
});

test('une depense de fonctionnement n est jamais prise pour un doublon', () => {
  const maison = maquis();
  acheterLeCasier(maison);
  // Meme jour, meme montant, mais poste « transport » : ce n'est pas de la
  // matiere, donc ce n'est pas la meme marchandise.
  depenses.enregistrer(maison.base, {
    libelle: 'Location camion', montant: 6000, modeReglement: 'especes',
    utilisateurId: maison.patron.id, utilisateur: maison.patron,
    lignes: [{ poste: 'transport', montant: 6000 }],
  });

  const resultat = tableauBord.resultatPeriode(maison.base, {});
  assert.deepEqual(resultat.doublonsMatiere, []);
  maison.base.close();
});

test('un montant different n est pas signale', () => {
  const maison = maquis();
  acheterLeCasier(maison);
  noterLaDepense(maison, 4500);

  const resultat = tableauBord.resultatPeriode(maison.base, {});
  assert.deepEqual(resultat.doublonsMatiere, []);
  maison.base.close();
});

test('deux depenses jumelles ne consomment pas le meme achat', () => {
  const maison = maquis();
  acheterLeCasier(maison);
  noterLaDepense(maison);
  noterLaDepense(maison);

  // Un seul achat : une seule des deux depenses peut en etre le doublon.
  const trouve = depenses.doublonsMatiere(maison.base, { du: resultatDuJour(maison) });
  assert.equal(trouve.lignes.length, 1);
  assert.equal(trouve.montant, 6000);
  maison.base.close();
});

function resultatDuJour(maison) {
  return tableauBord.resultatPeriode(maison.base, {}).du;
}

test('les deux ecrans annoncent le doublon au patron', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const lire = (fichier) => fs
    .readFileSync(path.join(__dirname, '..', 'src', 'rendu', fichier), 'utf8')
    .replace(/\r\n/g, '\n');

  for (const fichier of ['tableau-bord.js', 'clotures.js']) {
    const source = lire(fichier);
    assert.match(source, /doublonsMatiere/, fichier + ' doit lire la detection');
    assert.match(source, /comptes deux fois/, fichier + ' doit le dire en clair');
  }
});
