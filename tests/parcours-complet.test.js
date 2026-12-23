'use strict';

/* Une soiree entiere au maquis, de A a Z, sur une base jetable.
 *
 * Les autres tests prennent chaque brique a part. Celui-ci refait le parcours
 * reel d'un patron : ouvrir la caisse, monter la carte, entrer les boissons,
 * prendre deux tables, envoyer en cuisine, separer une addition, encaisser,
 * vendre a credit, payer le marche, lire le tableau de bord, verifier le
 * stock, cloturer, puis relire l'audit. Chaque ecran du logiciel est touche
 * au moins une fois, et les chiffres doivent tomber juste au bout.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { ouvrir: ouvrirBase, lireParametres, ecrireParametres } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const achats = require('../src/donnees/achats');
const caisse = require('../src/donnees/caisse');
const notes = require('../src/donnees/notes');
const ventes = require('../src/donnees/ventes');
const stocks = require('../src/donnees/stocks');
const inventaires = require('../src/donnees/inventaires');
const clients = require('../src/donnees/clients');
const fournisseurs = require('../src/donnees/fournisseurs');
const depenses = require('../src/donnees/depenses');
const clotures = require('../src/donnees/clotures');
const tableauDeBord = require('../src/donnees/tableau-de-bord');
const benefices = require('../src/donnees/benefices');
const audit = require('../src/donnees/audit');
const plan = require('../src/metier/plan-salle');
const salle = require('../src/metier/service-salle');

const jour = () => new Date().toISOString().slice(0, 10);

test('une soiree complete au maquis, ecran par ecran', () => {
  const base = ouvrirBase(':memory:');

  // --- Reglages : on passe le logiciel en mode restaurant -------------------
  ecrireParametres(base, {
    'activite.mode': 'restaurant',
    'boutique.nom': 'Maquis du Rond-Point',
    'restaurant.tables': 'Table 1-4, Terrasse 1-2',
  });
  const parametres = lireParametres(base);
  assert.equal(parametres['activite.mode'], 'restaurant');
  assert.equal(plan.listerTables(parametres['restaurant.tables']).length, 6);

  // --- Utilisateurs : le patron, puis une serveuse --------------------------
  const patron = utilisateurs.authentifier(base, 'CIV', 'CIV');
  assert.equal(patron.role, 'administrateur');
  const serveuse = utilisateurs.creer(base, {
    nom: 'Akissi', identifiant: 'akissi', motDePasse: 'Service2026!',
    role: 'caissier', utilisateurId: patron.id,
  });
  assert.ok(utilisateurs.lister(base).some((u) => u.identifiant === 'akissi'));

  // --- Carte : les plats ne suivent pas de stock, les boissons si -----------
  articles.creer(base, {
    reference: 'POU', designation: 'Poulet braise', prixUnitaire: 4000,
    prixAchatPiece: 2200, stock: 0, seuilAlerte: 0, tauxTva: 18,
    suiviStock: false, categorie: 'Grillades',
  });
  articles.creer(base, {
    reference: 'ATT', designation: 'Attieke', prixUnitaire: 500,
    prixAchatPiece: 150, stock: 0, seuilAlerte: 0, tauxTva: 18,
    suiviStock: false, categorie: 'Accompagnements',
  });
  const biere = articles.creer(base, {
    reference: 'BIE', designation: 'Biere 66', prixUnitaire: 1000,
    prixAchatPiece: 700, stock: 0, seuilAlerte: 12, tauxTva: 18,
    categorie: 'Bieres',
  });
  assert.ok(articles.categories(base).includes('Bieres'));

  // --- Fournisseurs puis Boissons : la caisse de bieres entre en stock ------
  const brasseur = fournisseurs.creer(base, { nom: 'Depot Solibra', telephone: '0101010101' });
  const facture = achats.enregistrer(base, {
    fournisseurId: brasseur.id,
    modeReglement: 'credit',
    referenceDocument: 'FAC-SOLIBRA-1',
    lignes: [{ reference: 'BIE', uniteAchat: 'piece', quantite: 48, prixAchatUnitaire: 700 }],
    utilisateurId: patron.id,
  });
  assert.equal(articles.lireParReference(base, 'BIE').stock, 48);
  assert.ok(facture.numero);

  // --- Caisse : rien ne s'encaisse tant que le tiroir est ferme -------------
  assert.throws(() => notes.encaisser(base, 1, { paiement: { mode: 'especes' } }), /./);
  const session = caisse.ouvrir(base, { fondOuverture: 20000, utilisateurId: patron.id });
  assert.equal(caisse.ouverte(base).id, session.id);

  // --- Commande : deux tables ouvertes en meme temps ------------------------
  const table1 = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: serveuse.id });
  const terrasse = notes.ouvrir(base, { libelle: 'Terrasse 2', utilisateurId: serveuse.id });
  assert.throws(() => notes.ouvrir(base, { libelle: 'table 1' }), /deja une note ouverte/);

  notes.ajouterLigne(base, table1.id, { reference: 'POU', quantite: 2, utilisateurId: serveuse.id });
  notes.ajouterLigne(base, table1.id, { reference: 'ATT', quantite: 2, utilisateurId: serveuse.id });
  notes.ajouterLigne(base, table1.id, { reference: 'BIE', quantite: 4, utilisateurId: serveuse.id });
  notes.ajouterLigne(base, terrasse.id, { reference: 'BIE', quantite: 2, utilisateurId: serveuse.id });

  // Plan de salle : deux tables occupees, quatre libres.
  const places = plan.construirePlan({
    tables: parametres['restaurant.tables'], notes: notes.lister(base, { statut: 'ouverte' }),
  });
  const resume = plan.resumerPlan(places);
  assert.equal(resume.occupees, 2);
  assert.equal(resume.libres, 4);
  assert.equal(resume.encaisse, 2 * 4000 + 2 * 500 + 4 * 1000 + 2 * 1000);

  // --- Cuisine et bar : les bons partent une seule fois ---------------------
  const aEnvoyer = notes.lignesAEnvoyer(base, table1.id);
  const bons = salle.construireBons({
    note: notes.lire(base, table1.id), lignes: aEnvoyer,
    famillesBar: parametres['restaurant.familles_bar'],
  });
  assert.deepEqual(bons.map((b) => b.poste).sort(), ['bar', 'cuisine']);
  notes.marquerEnvoyees(base, table1.id);
  assert.equal(notes.lire(base, table1.id).aEnvoyer, 0);
  assert.deepEqual(notes.lignesAEnvoyer(base, table1.id), []);

  // L'addition provisoire s'imprime, et dit qu'elle n'est pas un recu.
  const addition = salle.construireAddition({
    boutique: { nom: 'Maquis du Rond-Point' }, note: notes.lire(base, table1.id),
  });
  assert.ok(addition.some((l) => l.includes('ADDITION')));
  assert.ok(addition.some((l) => l.includes('Ne fait pas office de recu')));

  // --- Separer l'addition : un client paie sa part a part -------------------
  const ligneBiere = notes.lire(base, table1.id).lignes.find((l) => l.reference === 'BIE');
  const scission = notes.scinder(base, table1.id, {
    libelle: 'Table 1 bis', parts: [{ ligneId: ligneBiere.id, quantite: 2 }],
    utilisateurId: serveuse.id,
  });
  assert.equal(scission.nouvelle.totalTtc, 2000);
  assert.equal(scission.source.totalTtc, 2 * 4000 + 2 * 500 + 2 * 1000);
  // Separer l'addition ne fait pas changer de place : les deux groupes sont
  // toujours assis a la Table 1.
  assert.equal(scission.nouvelle.table, 'Table 1');

  // --- Encaissement : c'est la, et seulement la, que tout bouge -------------
  const stockAvant = articles.lireParReference(base, 'BIE').stock;
  const regle = notes.encaisser(base, table1.id, {
    paiement: { mode: 'especes', montantRecu: 15000 }, utilisateurId: serveuse.id,
  });
  assert.equal(regle.note.statut, 'payee');
  assert.equal(regle.vente.montantNet, 11000);
  assert.equal(articles.lireParReference(base, 'BIE').stock, stockAvant - 2);

  // La Table 1 n'est pas libre pour autant : le client qui a fait separer son
  // addition est toujours assis la, avec sa propre note.
  const apres = plan.construirePlan({
    tables: parametres['restaurant.tables'], notes: notes.lister(base, { statut: 'ouverte' }),
  });
  const table1Apres = apres.find((p) => p.libelle === 'Table 1');
  assert.equal(table1Apres.occupee, true);
  assert.equal(table1Apres.nombreGroupes, 1);
  assert.deepEqual(table1Apres.groupes.map((g) => g.libelle), ['Table 1 bis']);

  notes.encaisser(base, scission.nouvelle.id, {
    paiement: { mode: 'mobile' }, utilisateurId: serveuse.id,
  });

  // Une fois la derniere addition payee, la table se libere d'elle-meme et son
  // nom se reouvre aussitot.
  const libre = plan.construirePlan({
    tables: parametres['restaurant.tables'], notes: notes.lister(base, { statut: 'ouverte' }),
  });
  assert.equal(libre.find((p) => p.libelle === 'Table 1').occupee, false);
  const rouverte = notes.ouvrir(base, { libelle: 'Table 1', utilisateurId: serveuse.id });
  notes.annuler(base, rouverte.id, 'Clients repartis', serveuse.id);

  // --- Clients et credits : l'habitue qui paie en fin de mois ---------------
  const habitue = clients.creer(base, { nom: 'Koffi', telephone: '0505050505', plafondCredit: 50000 });
  notes.encaisser(base, terrasse.id, {
    paiement: { mode: 'credit' }, clientId: habitue.id, utilisateurId: serveuse.id,
  });
  assert.equal(clients.soldeClient(base, habitue.id), 2000,
    'la table a credit doit creuser la creance');
  const creance = clients.listerCreances(base, { clientId: habitue.id })[0];
  clients.enregistrerReglement(base, {
    creanceId: creance.id, montant: 2000, modePaiement: 'especes', utilisateurId: patron.id,
  });
  assert.equal(clients.soldeClient(base, habitue.id), 0);

  // --- Depenses de marche : le poisson et le gaz ----------------------------
  const marche = depenses.enregistrer(base, {
    montant: 12000, libelle: 'poisson tomate piment', beneficiaire: 'Awa',
    utilisateurId: patron.id,
  });
  assert.match(marche.numero, /^DEP-\d{8}-\d{4}$/);
  assert.equal(marche.lignes.reduce((s, l) => s + l.montant, 0), 12000);
  const gaz = depenses.enregistrer(base, {
    montant: 8000, libelle: 'recharge gaz', modeReglement: 'mobile',
    lignes: [{ poste: 'energie', montant: 8000 }], utilisateurId: patron.id,
  });
  assert.equal(gaz.lignes[0].poste, 'energie');
  assert.equal(depenses.lister(base, { du: jour(), au: jour() }).length, 2);

  // --- Stock et inventaire : une biere cassee, comptee honnetement ----------
  stocks.mouvement(base, {
    articleId: biere.id, type: 'sortie', quantite: 1, motif: 'Casse', utilisateurId: patron.id,
  });
  const compte = articles.lireParReference(base, 'BIE').stock;
  const prepare = inventaires.preparer(base);
  assert.ok(prepare.some((l) => l.reference === 'BIE'), 'la feuille de comptage doit lister les bieres');
  const inventaire = inventaires.enregistrer(base, {
    lignes: [{ articleId: biere.id, stockCompte: compte }],
    utilisateurId: patron.id,
  });
  assert.ok(inventaire.numero);
  assert.equal(articles.lireParReference(base, 'BIE').stock, compte);

  // --- Tableau de bord et resultat de la periode ----------------------------
  const bord = tableauDeBord.lire(base);
  assert.equal(bord.ventes.nombre, 3, 'le tableau de bord doit voir les trois additions');
  assert.equal(bord.ventes.total, 11000 + 2000 + 2000);
  assert.equal(bord.ventes.credit, 2000, 'la table a credit n est pas de l encaisse');
  assert.equal(bord.caisse.ouverte, true);

  const resultat = tableauDeBord.resultatPeriode(base, { du: jour(), au: jour() });
  assert.equal(resultat.chiffreAffaires, 11000 + 2000 + 2000);
  assert.equal(resultat.depenses.total, 20000);
  assert.equal(resultat.depenses.matiere + resultat.depenses.fonctionnement, 20000);
  assert.equal(
    resultat.resultat,
    resultat.chiffreAffaires - resultat.coutMarchandises - resultat.depenses.total,
    'le resultat reel retire le cout des boissons vendues et les depenses de marche'
  );

  // Benefices par facture d'achat : seules les bieres vendues comptent.
  const parFacture = benefices.lister(base);
  assert.ok(parFacture.facturesDisponibles.some((f) => f.id === facture.id),
    'la facture du brasseur doit etre proposee');
  assert.ok(parFacture.resume.chiffreAffaires > 0,
    'les bieres vendues doivent rapporter un benefice lisible');

  // --- Caisse et journal : le tiroir doit tomber juste ----------------------
  const etat = caisse.etat(base);
  assert.equal(etat.ouverte, true);
  const resumeCaisse = caisse.resumeSession(base, session.id);
  assert.ok(resumeCaisse.totalTheorique > 0, 'le fond attendu doit tenir compte des especes');
  const journal = ventes.journal(base, jour());
  assert.equal(journal.length, 3, 'le journal de caisse doit montrer les trois additions');
  assert.ok(journal.some((v) => v.modePaiement === 'credit' || v.mode_paiement === 'credit'),
    'la vente a credit doit se distinguer dans le journal');

  // Le service par serveur : qui a encaisse quoi.
  const parServeur = ventes.parServeur(base, jour());
  assert.ok(JSON.stringify(parServeur).includes('Akissi'), 'la serveuse doit apparaitre au service');

  // --- Cloture de periode : apercu, verrou, puis reouverture ----------------
  const apercu = clotures.apercu(base, { du: jour(), au: jour() });
  assert.equal(apercu.ventesPeriode, resultat.chiffreAffaires,
    'l apercu de cloture doit lire le meme chiffre d affaires que le tableau de bord');
  assert.equal(apercu.depenses.total, 20000);
  assert.equal(apercu.resultat, apercu.ventesPeriode - apercu.coutMarchandises - 20000);
  assert.equal(apercu.conflit, null);
  assert.equal(apercu.methode, 'fifo');
  const fermeture = clotures.cloturer(base, {
    du: jour(), au: jour(), utilisateur: { id: patron.id, nom: 'Administrateur CIV' },
  });
  assert.match(fermeture.numero, /^CLO-\d{6}-\d{3}$/);
  assert.equal(fermeture.statut, 'fermee');

  // Verrou souple : on ne glisse plus une depense dans la periode fermee...
  assert.throws(() => depenses.enregistrer(base, {
    montant: 3000, libelle: 'oubli', utilisateurId: patron.id,
  }), /cloturee/i);
  // ...sauf a dire pourquoi, et l'administrateur seul peut forcer.
  const rattrapage = depenses.enregistrer(base, {
    montant: 3000, libelle: 'facture oubliee du boucher', utilisateurId: patron.id,
    utilisateur: { id: patron.id, role: 'administrateur' },
    forcerCloture: true, motifCloture: 'Facture remise en retard par le boucher',
  });
  assert.equal(rattrapage.montant, 3000);

  assert.throws(() => clotures.rouvrir(base, fermeture.id, { motif: '  ' }), /motif/i);
  const periodeRouverte = clotures.rouvrir(base, fermeture.id, {
    motif: 'Correction du marche', utilisateur: { id: patron.id },
  });
  assert.equal(periodeRouverte.statut, 'rouverte');
  assert.equal(clotures.lire(base, fermeture.id).statut, 'rouverte');

  // --- Audit : rien de tout cela n'a pu se faire en silence -----------------
  const lignes = audit.lister(base, { limite: 500 });
  assert.ok(lignes.length > 0, 'l audit ne peut pas etre vide apres une telle soiree');
  const texte = JSON.stringify(lignes).toLowerCase();
  // L'inventaire et les mouvements de stock sont traces au niveau des canaux,
  // pas de la couche de donnees : on ne les cherche pas ici.
  for (const trace of ['cloture', 'depense']) {
    assert.ok(texte.includes(trace), 'l audit doit garder la trace : ' + trace);
  }

  // --- Fermeture de la caisse, fin de soiree --------------------------------
  const attendu = caisse.resumeSession(base, session.id).totalTheorique;
  const fermee = caisse.fermer(base, {
    fondFermeture: attendu, utilisateurId: patron.id,
  });
  assert.equal(fermee.ecart, 0, 'le tiroir doit tomber juste');
  assert.equal(caisse.etat(base).ouverte, false);

  base.close();
});

test('la facture A4 part a l imprimante, et le PDF reste a cote', () => {
  const fsx = require('node:fs');
  const px = require('node:path');
  const racine = px.join(__dirname, '..');
  const lireF = (...bouts) => fsx.readFileSync(px.join(racine, ...bouts), 'utf8');

  const impression = lireF('src', 'principal', 'impression.js');
  const principalJs = lireF('src', 'principal', 'principal.js');
  const passerelle = lireF('src', 'principal', 'passerelle.js');
  const ecranVente = lireF('src', 'rendu', 'vente.js');
  const ecranJournal = lireF('src', 'rendu', 'journal.js');

  // Impression silencieuse, avec repli sur la boite de dialogue.
  assert.match(impression, /async function imprimerFactureVente\(vente, boutique\)/);
  assert.match(impression, /envoyerAvecSecours\(fenetre, \{ \.\.\.options, silent: true \}, 'A4'\)/);
  const secours = impression.slice(impression.indexOf('async function envoyerAvecSecours'));
  assert.match(secours, /if \(options\.silent\) \{[\s\S]*silent: false[\s\S]*\}/);

  // Canal et passerelle.
  assert.match(principalJs, /repondre\('ticket:factureImprimer'/);
  assert.match(passerelle, /factureImprimer: appeler\('ticket:factureImprimer'\)/);

  // Le bouton « Facture A4 » imprime ; un bouton « Facture PDF » garde le fichier.
  for (const ecran of [ecranVente, ecranJournal]) {
    assert.match(ecran, /texte: 'Facture A4'/);
    assert.match(ecran, /texte: 'Facture PDF'/);
    const a4 = ecran.slice(ecran.indexOf("texte: 'Facture A4'"), ecran.indexOf("texte: 'Facture PDF'"));
    assert.match(a4, /ticket\.factureImprimer/);
    assert.ok(!a4.includes('ticket.facturePdf'), 'Facture A4 ne doit plus ecrire un fichier');
  }
});

test('ouvrir une table ne fait plus disparaitre la commande deja saisie', () => {
  const fsx = require('node:fs');
  const px = require('node:path');
  const ecran = fsx.readFileSync(px.join(__dirname, '..', 'src', 'rendu', 'vente.js'), 'utf8');

  // On releve le panier libre avant de charger la note.
  assert.match(ecran, /const enAttente = this\.noteActive \? \[\] : this\.lignesHorsNote\(\);/);
  assert.match(ecran, /Les reporter sur /);
  assert.match(ecran, /'Reporter sur la note'/);
  assert.match(ecran, /this\.reporterPanierSur\(note, enAttente\)/);
  assert.match(ecran, /lignesHorsNote\(\) \{\s*return this\.panier\.filter/);

  // Et le panier n est remplace qu apres le report.
  const corps = ecran.slice(ecran.indexOf('async ouvrirNote(id)'), ecran.indexOf('  quitterNote({ silencieux'));
  assert.ok(
    corps.indexOf('enAttente.length > 0') < corps.indexOf('this.chargerPanierDepuisNote()'),
    'le report doit avoir lieu avant que le panier ne soit ecrase'
  );
});

test('on peut changer de base sans etre connecte, et on voit laquelle est ouverte', () => {
  const fsx = require('node:fs');
  const px = require('node:path');
  const racine = px.join(__dirname, '..');
  const lireF = (...bouts) => fsx.readFileSync(px.join(racine, ...bouts), 'utf8').replace(/\s+/g, ' ');

  const principalJs = lireF('src', 'principal', 'principal.js');
  const connexionJs = lireF('src', 'rendu', 'connexion.js');
  const page = lireF('src', 'rendu', 'index.html');

  // Plus de cul-de-sac : sans session, choisir un fichier de base reste permis.
  assert.ok(
    !principalJs.includes('Connectez-vous avant de changer de base'),
    'le refus enfermait l utilisateur dehors : ni connexion ni changement de base'
  );
  assert.match(principalJs, /function exigerDroitBase\(\) \{ if \(!session\.utilisateur\) return;/);
  // Mais un compte connecte sans le droit reste refuse.
  assert.match(principalJs, /exigerPermission\(session\.utilisateur, utilisateurs\.PERMISSIONS\.BASE_GERER\)/);

  // L audit ne doit pas planter quand personne n est connecte.
  assert.match(principalJs, /function tracerBase\(action, resume, details\) \{ if \(!bd \|\| !session\.utilisateur\) return;/);

  // L ecran de connexion annonce la base ouverte.
  assert.match(principalJs, /repondreIpc\('base:infos'.*\{ exigeSession: false \}\)/);
  assert.match(page, /id="base-connexion"/);
  assert.match(connexionJs, /async afficherBaseOuverte\(\)/);
  assert.match(connexionJs, /Menu Fichier > Ouvrir une base \(Ctrl\+O\)/);
});
