'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'ks-market-'));
const chemin = path.join(dossier, 'caisse.db');

const { ouvrir, lireParametres, ecrireParametres, boutique } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');
const articles = require('../src/donnees/articles');
const fournisseurs = require('../src/donnees/fournisseurs');
const clients = require('../src/donnees/clients');
const achats = require('../src/donnees/achats');
const ventes = require('../src/donnees/ventes');
const caisse = require('../src/donnees/caisse');
const stocks = require('../src/donnees/stocks');
const inventaires = require('../src/donnees/inventaires');
const benefices = require('../src/donnees/benefices');
const audit = require('../src/donnees/audit');
const tableauDeBord = require('../src/donnees/tableau-de-bord');
const ticket = require('../src/metier/ticket');

let n = 0, ko = 0;
const verifier = (titre, condition, detail = '') => {
  n += 1;
  if (condition) console.log('  OK   ' + titre + (detail ? '  -> ' + detail : ''));
  else { ko += 1; console.log('  ECHEC ' + titre + '  -> ' + detail); }
};

const bd = ouvrir(chemin);
console.log('\n=== 1. Comptes et securite ===');
const admin = utilisateurs.authentifier(bd, 'CIV', 'CIV');
verifier('acces standard CIV/CIV disponible', !!admin);
verifier('changement de mot de passe exige', admin.doitChangerMotDePasse === true);
let refus = '';
try { utilisateurs.changerMotDePasse(bd, admin.id, 'civ'); } catch (e) { refus = e.message; }
verifier('mot de passe faible refuse', /8 caracteres/.test(refus), refus);
utilisateurs.changerMotDePasse(bd, admin.id, 'KsMarket2026');
verifier('mot de passe fort accepte', !!utilisateurs.authentifier(bd, 'CIV', 'KsMarket2026'));
verifier('obligation levee', utilisateurs.doitChangerMotDePasse(bd, admin.id) === false);
const caissiere = utilisateurs.creer(bd, { identifiant: 'awa', nom: 'Awa Kone', role: 'caissier', motDePasse: 'Caisse2026' });
verifier('caissiere creee sans droit sur les reglages',
  !utilisateurs.aPermission(caissiere, 'parametres:gerer') && utilisateurs.aPermission(caissiere, 'vente:encaisser'));

console.log('\n=== 2. Boutique et catalogue ===');
ecrireParametres(bd, { 'boutique.nom': 'KS-MARKET', 'boutique.adresse': 'Abidjan', 'boutique.telephone': '0700000000' });
verifier('identite boutique enregistree', boutique(bd).nom === 'KS-MARKET');
const eau = articles.creer(bd, { reference: 'EAU-50', designation: 'Eau minerale 50 cl', prixUnitaire: 250, prixCarton: 2800, piecesParCarton: 12, prixAchatPiece: 175, prixAchatCarton: 2100, stock: 0, seuilAlerte: 24, tauxTva: 18, ventePiece: 1, venteCarton: 1 });
const riz = articles.creer(bd, { reference: 'RIZ-25', designation: 'Riz parfume 25 kg', prixUnitaire: 15000, prixAchatPiece: 12000, stock: 0, seuilAlerte: 3, tauxTva: 18 });
verifier('articles crees carton + piece', articles.lister(bd).length === 2, eau.designation + ' / ' + riz.designation);

console.log('\n=== 3. Achat fournisseur lie au stock ===');
const grossiste = fournisseurs.creer(bd, { nom: 'Grossiste Abidjan', telephone: '0100000000' });
const achat = achats.enregistrer(bd, {
  fournisseurId: grossiste.id, modeReglement: 'credit', utilisateurId: admin.id, reference: 'FAC-001',
  lignes: [
    { articleId: eau.id, uniteAchat: 'carton', quantite: 10, prixAchatUnitaire: 2100 },
    { articleId: riz.id, uniteAchat: 'piece', quantite: 5, prixAchatUnitaire: 12000 },
  ],
});
verifier('achat enregistre', achat.totalTtc === 10 * 2100 + 5 * 12000, achat.numero + ' = ' + achat.totalTtc + ' F');
verifier('stock entre en pieces (10 cartons x 12)', articles.lireParId(bd, eau.id).stock === 120);
verifier('dette fournisseur creee', fournisseurs.synthese(bd).solde === achat.totalTtc);

console.log('\n=== 4. Caisse et vente carton + piece ===');
caisse.ouvrir(bd, { fondOuverture: 20000, utilisateurId: admin.id });
verifier('caisse ouverte', Boolean(caisse.ouverte(bd)));
const vente = ventes.enregistrer(bd, {
  utilisateurId: admin.id, paiement: { mode: 'especes', montantRecu: 25000 },
  lignes: [
    { reference: eau.reference, uniteVente: 'carton', quantite: 2 },
    { reference: eau.reference, uniteVente: 'piece', quantite: 6 },
    { reference: riz.reference, uniteVente: 'piece', quantite: 1 },
  ],
});
verifier('vente 2 cartons + 6 pieces + 1 sac', vente.panier.totalTtc === 2 * 2800 + 6 * 250 + 15000, vente.numero + ' = ' + vente.panier.totalTtc + ' F');
verifier('stock decompte exactement (120 - 24 - 6)', articles.lireParId(bd, eau.id).stock === 90);
let blocage = '';
try { ventes.enregistrer(bd, { utilisateurId: admin.id, paiement: { mode: 'especes', montantRecu: 999999 }, lignes: [{ reference: riz.reference, uniteVente: 'piece', quantite: 99 }] }); }
catch (e) { blocage = e.message; }
verifier('vente a decouvert refusee', blocage.length > 0, blocage);

console.log('\n=== 5. Ticket ===');
const lignesTicket = ticket.construireTicket({ boutique: boutique(bd), vente: ventes.lire(bd, vente.id) });
verifier('ticket contient la boutique', lignesTicket.some((l) => l.includes('KS-MARKET')));
verifier('ticket contient le total', lignesTicket.some((l) => l.includes('TOTAL')));
verifier('ticket a la bonne largeur', lignesTicket.every((l) => l.length <= 32));
const page = require('../src/metier/page-impression').pageTicket(lignesTicket, require('../src/metier/impression-reglages').normaliser(lireParametres(bd)));
verifier('page imprimable declare un format', /@page \{ size: 58mm \d+mm/.test(page));

console.log('\n=== 6. Credit client ===');
const client = clients.creer(bd, { nom: 'Mme Traore', telephone: '0505050505', plafondCredit: 100000 });
const venteCredit = ventes.enregistrer(bd, { utilisateurId: admin.id, clientId: client.id, paiement: { mode: 'credit' }, lignes: [{ reference: riz.reference, uniteVente: 'piece', quantite: 2 }] });
verifier('vente a credit enregistree', venteCredit.panier.totalTtc === 30000);
verifier('creance client ouverte', clients.synthese(bd).solde === 30000);
const creance = clients.listerCreances(bd, { inclureReglees: false })[0];
clients.enregistrerReglement(bd, { creanceId: creance.id, montant: 10000, modePaiement: 'especes', utilisateurId: admin.id });
verifier('reglement partiel pris en compte', clients.synthese(bd).solde === 20000);

console.log('\n=== 7. Stock, inventaire, annulations ===');
let sansMotif = '';
try { ventes.annuler(bd, vente.id, '', admin.id); } catch (e) { sansMotif = e.message; }
verifier('annulation sans motif refusee', sansMotif.length > 0, sansMotif);
const avantAnnulation = articles.lireParId(bd, eau.id).stock;
ventes.annuler(bd, vente.id, 'Erreur de caisse', admin.id);
verifier('stock restitue apres annulation', articles.lireParId(bd, eau.id).stock === avantAnnulation + 30);
const inventaire = inventaires.enregistrer(bd, { utilisateurId: admin.id, note: 'Comptage du soir', lignes: [{ articleId: eau.id, stockCompte: 118 }] });
verifier('inventaire applique l ecart', articles.lireParId(bd, eau.id).stock === 118, inventaire.numero);
verifier('mouvement de stock trace', stocks.lister(bd, { articleId: eau.id }).length >= 3);

console.log('\n=== 8. Benefices et tableau de bord ===');
const profit = benefices.lister(bd, {});
verifier('benefices calcules par facture achat', profit.resume.chiffreAffaires > 0, 'CA ' + profit.resume.chiffreAffaires + ' F / benefice ' + profit.resume.benefice + ' F');
const tb = tableauDeBord.lire(bd);
verifier('tableau de bord complet', tb.proprietaire && tb.stock.valorisation.valeurAchat > 0, 'stock achat ' + tb.stock.valorisation.valeurAchat + ' F');
verifier('serie 14 jours pour la courbe', Array.isArray(tb.serieVentes) && tb.serieVentes.length === 14);

console.log('\n=== 9. Audit ===');
// Le journal est alimente par la couche IPC de l'application, pas par les
// modules de donnees : on rejoue donc ici ce que fait le processus principal.
audit.enregistrer(bd, { utilisateur: admin, action: 'annulation', entite: 'vente', entiteId: vente.id, resume: 'Annulation vente - Erreur de caisse' });
audit.enregistrer(bd, { utilisateur: admin, action: 'connexion', entite: 'session', entiteId: admin.id, resume: admin.nom + ' connecte' });
const journal = audit.lister(bd, { limite: 200 });
const entrees = Array.isArray(journal) ? journal : (journal.lignes ?? []);
verifier('journal audit alimente', entrees.length >= 2, entrees.length + ' entrees');
verifier('annulation tracee avec motif', JSON.stringify(entrees).includes('Erreur de caisse'));
verifier('resume audit disponible', audit.resume(bd).total >= 2);

console.log('\n=== 10. Sauvegarde, restauration, reparation ===');
const copie = path.join(dossier, 'sauvegarde.db');
bd.exec("VACUUM INTO '" + copie + "'");
verifier('sauvegarde creee', fs.existsSync(copie) && fs.statSync(copie).size > 0);
bd.exec('ALTER TABLE utilisateurs DROP COLUMN doit_changer_mot_de_passe');
bd.pragma('user_version = 99');
bd.close();
const bd2 = ouvrir(chemin);
verifier('base reparee a l ouverture', !!utilisateurs.authentifier(bd2, 'CIV', 'KsMarket2026'));
verifier('aucun changement de mot de passe impose a tort', utilisateurs.doitChangerMotDePasse(bd2, admin.id) === false);
verifier('donnees intactes apres reparation', articles.lireParId(bd2, eau.id).stock === 118 && clients.synthese(bd2).solde === 20000);
const bd3 = ouvrir(copie);
verifier('sauvegarde relisible et complete', bd3.prepare('SELECT COUNT(*) AS n FROM ventes').get().n === 2);
bd3.close(); bd2.close();

console.log('\n================================');
console.log(ko === 0 ? 'TOUT FONCTIONNE : ' + n + ' controles, 0 echec' : ko + ' ECHEC(S) sur ' + n + ' controles');
fs.rmSync(dossier, { recursive: true, force: true });
process.exit(ko === 0 ? 0 : 1);
