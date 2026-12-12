'use strict';

/* Cloturer une periode : arreter les comptes pour de bon.
   Avant, le benefice par facture d'achat se recalculait a chaque affichage :
   une facture saisie en retard faisait bouger un mois deja annonce. Ces tests
   figent le comportement attendu : rattachement vente -> lot ecrit en base,
   totaux geles, dates verrouillees, reouverture tracee. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const fournisseurs = require('../src/donnees/fournisseurs');
const caisse = require('../src/donnees/caisse');
const achats = require('../src/donnees/achats');
const ventes = require('../src/donnees/ventes');
const depenses = require('../src/donnees/depenses');
const clotures = require('../src/donnees/clotures');
const audit = require('../src/donnees/audit');
const { jour } = require('../src/metier/horodatage');

function maquis() {
  const base = ouvrir(':memory:');
  const patron = utilisateurs.creer(base, {
    identifiant: 'patron', nom: 'Patron', role: 'administrateur', motDePasse: 'secret123',
  });
  const brasseur = fournisseurs.creer(base, { nom: 'Brasserie' });
  const biere = articles.creer(base, {
    reference: 'FLAG', designation: 'Flag 60cl', categorie: 'Bieres', prixUnitaire: 1000, stock: 0,
  });
  caisse.ouvrir(base, { fondOuverture: 20000, utilisateurId: patron.id });
  return { base, patron, brasseur, biere };
}

function receptionner(base, { brasseur, biere, patron }, quantite, prix, date = jour()) {
  return achats.enregistrer(base, {
    fournisseurId: brasseur.id,
    dateAchat: date,
    modeReglement: 'credit',
    utilisateurId: patron.id,
    lignes: [{ articleId: biere.id, quantite, prixAchatUnitaire: prix }],
  });
}

test('la cloture ecrit le rattachement de chaque vente a son lot d achat', () => {
  const m = maquis();
  receptionner(m.base, m, 24, 650);
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 10 }],
    paiement: { mode: 'especes', montantRecu: 10000 },
    utilisateurId: m.patron.id,
  });
  depenses.enregistrer(m.base, {
    montant: 3000, libelle: 'tomates', modeReglement: 'especes', utilisateurId: m.patron.id,
  });

  const vue = clotures.apercu(m.base, { du: jour(), au: jour() });
  assert.equal(vue.ventesPeriode, 10000);
  assert.equal(vue.coutMarchandises, 6500);
  assert.equal(vue.depenses.total, 3000);
  assert.equal(vue.resultat, 500, '10 000 - 6 500 - 3 000');

  const faite = clotures.cloturer(m.base, {
    du: jour(), au: jour(), utilisateur: { id: m.patron.id, nom: 'Patron' },
  });
  assert.match(faite.numero, /^CLO-\d{6}-\d{3}$/);
  assert.equal(faite.statut, 'fermee');
  assert.equal(faite.totaux.resultat, 500);
  assert.equal(faite.affectations.length, 1);
  assert.equal(faite.affectations[0].quantiteStock, 10);
  assert.equal(faite.affectations[0].cout, 6500);
  assert.equal(faite.affectations[0].benefice, 3500);
  assert.equal(faite.parAchat.length, 1);
  assert.equal(faite.parAchat[0].benefice, 3500);
});

test('le premier entre sort le premier, meme si le second lot est moins cher', () => {
  const m = maquis();
  receptionner(m.base, m, 10, 700, '2026-01-05');
  receptionner(m.base, m, 10, 500, '2026-01-10');
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 14 }],
    paiement: { mode: 'carte' },
    utilisateurId: m.patron.id,
  });

  const vue = clotures.apercu(m.base, { du: jour(), au: jour() });
  // 10 pieces a 700 puis 4 a 500 : 7 000 + 2 000.
  assert.equal(vue.coutMarchandises, 9000);
  const lots = vue.affectations.map((a) => [a.quantiteStock, a.coutUnitaire]);
  assert.deepEqual(lots, [[10, 700], [4, 500]]);
});

test('une vente sans facture d achat connue est signalee, pas comptee en benefice pur', () => {
  const m = maquis();
  // Stock pose a la main : aucune reception derriere.
  const stocks = require('../src/donnees/stocks');
  stocks.mouvement(m.base, {
    articleId: m.biere.id, type: 'entree', quantite: 20,
    motif: 'stock initial', utilisateurId: m.patron.id,
  });
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 5 }],
    paiement: { mode: 'carte' },
    utilisateurId: m.patron.id,
  });
  const vue = clotures.apercu(m.base, { du: jour(), au: jour() });
  assert.equal(vue.coutMarchandises, 0);
  assert.equal(vue.ventesSansAchatConnu, 5000);
  assert.equal(vue.lignesSansAchatConnu, 1);
});

test('une periode cloturee refuse toute nouvelle ecriture a ses dates', () => {
  const m = maquis();
  receptionner(m.base, m, 24, 650);
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 2 }],
    paiement: { mode: 'carte' },
    utilisateurId: m.patron.id,
  });
  clotures.cloturer(m.base, { du: jour(), au: jour(), utilisateur: { id: m.patron.id } });

  assert.throws(() => ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 1 }],
    paiement: { mode: 'carte' },
    utilisateurId: m.patron.id,
  }), /periode cloturee/);

  assert.throws(() => depenses.enregistrer(m.base, {
    montant: 1000, libelle: 'sel', modeReglement: 'especes', utilisateurId: m.patron.id,
  }), /periode cloturee/);

  assert.throws(() => receptionner(m.base, m, 6, 650), /periode cloturee/);
});

test('un passage en force exige un motif et laisse une trace', () => {
  const m = maquis();
  clotures.cloturer(m.base, { du: jour(), au: jour(), utilisateur: { id: m.patron.id } });

  assert.throws(() => depenses.enregistrer(m.base, {
    montant: 2000, libelle: 'glacons', modeReglement: 'especes',
    utilisateurId: m.patron.id, forcerCloture: true,
  }), /motif obligatoire/);

  const fiche = depenses.enregistrer(m.base, {
    montant: 2000, libelle: 'glacons', modeReglement: 'especes',
    utilisateurId: m.patron.id, forcerCloture: true, motifCloture: 'ticket retrouve dans la caisse',
  });
  assert.equal(fiche.montant, 2000);

  const traces = audit.lister(m.base, { limite: 50 }).filter((l) => l.action === 'cloture:forcage');
  assert.equal(traces.length, 1, 'le passage en force doit etre journalise');
  assert.match(traces[0].resume, /forcee/);
});

test('deux periodes ne peuvent pas se chevaucher', () => {
  const m = maquis();
  clotures.cloturer(m.base, { du: '2026-01-01', au: '2026-01-31', utilisateur: { id: m.patron.id } });
  assert.throws(
    () => clotures.cloturer(m.base, { du: '2026-01-15', au: '2026-02-15', utilisateur: { id: m.patron.id } }),
    /chevauche/
  );
  // Une periode qui suit sans se chevaucher passe.
  const suivante = clotures.cloturer(m.base, {
    du: '2026-02-01', au: '2026-02-28', utilisateur: { id: m.patron.id },
  });
  assert.equal(suivante.statut, 'fermee');
});

test('rouvrir exige un motif, efface les rattachements et libere les dates', () => {
  const m = maquis();
  receptionner(m.base, m, 24, 650);
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 3 }],
    paiement: { mode: 'carte' },
    utilisateurId: m.patron.id,
  });
  const faite = clotures.cloturer(m.base, { du: jour(), au: jour(), utilisateur: { id: m.patron.id } });
  assert.equal(faite.affectations.length, 1);

  assert.throws(() => clotures.rouvrir(m.base, faite.id, { motif: '  ' }), /motif obligatoire/);

  const rouverte = clotures.rouvrir(m.base, faite.id, {
    motif: 'facture du 12 retrouvee', utilisateur: { id: m.patron.id },
  });
  assert.equal(rouverte.statut, 'rouverte');
  assert.equal(rouverte.affectations.length, 0);
  assert.equal(rouverte.motifReouverture, 'facture du 12 retrouvee');

  // Les dates redeviennent ecrivables.
  const fiche = depenses.enregistrer(m.base, {
    montant: 1500, libelle: 'piment', modeReglement: 'especes', utilisateurId: m.patron.id,
  });
  assert.equal(fiche.montant, 1500);
  assert.equal(clotures.periodeDe(m.base, jour()), null);
});

test('une facture saisie apres coup ne rebat pas les cartes d une periode arretee', () => {
  const m = maquis();
  receptionner(m.base, m, 10, 650, '2026-03-01');
  ventes.enregistrer(m.base, {
    lignes: [{ reference: 'FLAG', quantite: 10 }],
    paiement: { mode: 'carte' },
    utilisateurId: m.patron.id,
  });
  const faite = clotures.cloturer(m.base, { du: jour(), au: jour(), utilisateur: { id: m.patron.id } });
  assert.equal(faite.totaux.coutMarchandises, 6500);

  // Une facture plus ancienne et moins chere arrive apres la cloture. Elle est
  // datee hors periode, donc acceptee, mais elle ne doit rien changer au mois
  // deja arrete : le lot deja consomme reste consomme.
  receptionner(m.base, m, 10, 400, '2026-02-01');
  const relu = clotures.lire(m.base, faite.id);
  assert.equal(relu.totaux.coutMarchandises, 6500, 'les chiffres figes ne bougent plus');
  assert.equal(relu.affectations[0].coutUnitaire, 650);

  // Et le lot d'origine n'est pas re-consomme par les ventes suivantes.
  const apres = clotures.apercu(m.base, { du: '2026-02-01', au: '2026-02-28' });
  assert.equal(apres.nombreAffectations, 0, 'aucune vente de fevrier');
});

test('la liste des periodes et le detail restent lisibles', () => {
  const m = maquis();
  clotures.cloturer(m.base, { du: '2026-04-01', au: '2026-04-30', utilisateur: { id: m.patron.id }, note: 'avril' });
  clotures.cloturer(m.base, { du: '2026-05-01', au: '2026-05-31', utilisateur: { id: m.patron.id } });
  const liste = clotures.lister(m.base, {});
  assert.equal(liste.length, 2);
  assert.equal(liste[0].du, '2026-05-01', 'la plus recente en tete');
  assert.equal(liste[1].note, 'avril');
});

/* --- Cablage ---------------------------------------------------------------- */
test('l ecran de cloture est branche partout', () => {
  const lire = (...bouts) => fs.readFileSync(path.join(__dirname, '..', ...bouts), 'utf8');
  const html = lire('src', 'rendu', 'index.html');
  assert.match(html, /data-vue="clotures"/, 'un onglet doit exister');
  assert.match(html, /id="vue-clotures"/, 'l ecran doit exister');
  assert.match(html, /<script src="clotures\.js">/, 'le module doit etre charge');
  assert.match(lire('src', 'rendu', 'app.js'), /clotures: \{ titre:/);
  assert.match(lire('src', 'principal', 'passerelle.js'), /clotures: \{/);
  assert.match(lire('src', 'rendu', 'style.css'), /#vue-clotures\.actif/, 'l ecran doit pouvoir defiler');
  const permissions = lire('src', 'donnees', 'utilisateurs.js');
  assert.match(permissions, /CLOTURE_GERER: 'cloture:gerer'/);
  assert.match(permissions, /CLOTURE_ROUVRIR: 'cloture:rouvrir'/);
});
