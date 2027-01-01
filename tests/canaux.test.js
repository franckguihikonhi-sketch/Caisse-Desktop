'use strict';

/* Parcours complet des canaux entre l'ecran et la base.
   Les tests par module verifient chaque brique ; ici on verifie le cablage :
   un canal annonce dans la passerelle doit exister, repondre, et refuser ce
   qu'il doit refuser. C'est ce qui manquait quand une fonction marchait en
   test unitaire mais restait morte a l'ecran. */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

// --- Faux electron -----------------------------------------------------------
// canaux.js exige ipcMain. On l'intercepte pour recuperer les gestionnaires et
// les appeler comme le ferait le processus de rendu.
const gestionnaires = new Map();
const chargerOriginal = Module._load;
Module._load = function (demande, parent, estPrincipal) {
  if (demande === 'electron') {
    return {
      ipcMain: {
        handle(nom, gestionnaire) {
          if (gestionnaires.has(nom)) throw new Error('Canal enregistre deux fois : ' + nom);
          gestionnaires.set(nom, gestionnaire);
        },
      },
    };
  }
  return chargerOriginal(demande, parent, estPrincipal);
};

const { enregistrerCanaux } = require('../src/principal/canaux');
const { ouvrir: ouvrirBase } = require('../src/donnees/base');
const utilisateurs = require('../src/donnees/utilisateurs');

Module._load = chargerOriginal;

// --- Banc d'essai ------------------------------------------------------------
const session = { utilisateur: null };
const bd = ouvrirBase(':memory:');
enregistrerCanaux(bd, session);

/** Appelle un canal comme la page le ferait et rend la reponse brute. */
const appeler = (canal, argument) => {
  const gestionnaire = gestionnaires.get(canal);
  assert.ok(gestionnaire, 'Canal absent : ' + canal);
  return gestionnaire({}, argument);
};

/** Appelle un canal et exige qu'il reussisse. Rend la valeur. */
async function reussir(canal, argument) {
  const reponse = await appeler(canal, argument);
  assert.equal(reponse.ok, true, canal + ' a echoue : ' + reponse.erreur);
  return reponse.valeur;
}

/** Appelle un canal et exige qu'il refuse. Rend le message. */
async function refuser(canal, argument) {
  const reponse = await appeler(canal, argument);
  assert.equal(reponse.ok, false, canal + ' aurait du etre refuse');
  return reponse.erreur;
}

// Liste de reference : tout ce que la passerelle annonce sous ces familles doit
// etre servi par canaux.js. Les familles base/bases/ticket/exports sont tenues
// par principal.js, qui a besoin d'Electron : elles sont hors de ce banc.
const ATTENDUS = [
  'session:etat', 'session:comptes', 'session:creerAdministrateur', 'session:connexion',
  'session:deconnexion', 'session:verrouillage', 'session:verrouiller',
  'tableauDeBord:lire', 'benefices:lister', 'audit:lister',
  'caisse:etat', 'caisse:ouvrir', 'caisse:fermer', 'caisse:sessions',
  'articles:lister', 'articles:chercher', 'articles:parCodeBarres', 'articles:creer',
  'articles:modifier', 'articles:retirer', 'articles:attribuerCodeInterne',
  'articles:sousLeSeuil', 'articles:categories',
  'stock:mouvement', 'stock:lister',
  'inventaires:preparer', 'inventaires:enregistrer', 'inventaires:lister',
  'clients:lister', 'clients:creer', 'clients:modifier', 'clients:retirer',
  'clients:creances', 'clients:creance', 'clients:creanceAnterieure', 'clients:regler',
  'fournisseurs:lister', 'fournisseurs:creer', 'fournisseurs:modifier', 'fournisseurs:retirer',
  'fournisseurs:dettes', 'fournisseurs:detteAnterieure', 'fournisseurs:regler',
  'achats:enregistrer', 'achats:lister', 'achats:lire', 'achats:annuler',
  'achats:retourner', 'achats:retours', 'achats:annulerRetour',
  'ventes:enregistrer', 'ventes:lire', 'ventes:journal', 'ventes:cloture',
  'ventes:parServeur', 'ventes:annuler', 'ventes:retourner', 'ventes:retours',
  'ventes:annulerRetour',
  'notes:lister', 'notes:lire', 'notes:enCours', 'notes:ouvrir', 'notes:ajouterLigne',
  'notes:changerQuantite', 'notes:renommer', 'notes:scinder', 'notes:encaisser', 'notes:annuler',
  'depenses:postes', 'depenses:proposer', 'depenses:enregistrer', 'depenses:lister',
  'depenses:lire', 'depenses:annuler', 'depenses:parPoste', 'depenses:ratio',
  'utilisateurs:roles', 'utilisateurs:lister', 'utilisateurs:creer', 'utilisateurs:motDePasse',
  'utilisateurs:activer', 'utilisateurs:avatar', 'utilisateurs:role',
  'parametres:lire', 'parametres:ecrire',
];

test('tous les canaux annonces a l ecran sont reellement branches', () => {
  const manquants = ATTENDUS.filter((canal) => !gestionnaires.has(canal));
  assert.deepEqual(manquants, [], 'Canaux morts : ' + manquants.join(', '));
});

test('aucune fonction de la passerelle ne pointe dans le vide', () => {
  const fs = require('node:fs');
  const passerelle = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'passerelle.js'), 'utf8');
  const principal = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'principal.js'), 'utf8');
  const annonces = [...passerelle.matchAll(/appeler\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(annonces.length > 60, 'La passerelle devrait annoncer plus de 60 canaux');
  const morts = annonces.filter((canal) =>
    !gestionnaires.has(canal) && !principal.includes("'" + canal + "'"));
  assert.deepEqual(morts, [], 'Canaux annonces mais jamais enregistres : ' + morts.join(', '));
});

test('sans session ouverte, rien de sensible ne repond', async () => {
  session.utilisateur = null;
  assert.match(await refuser('ventes:journal', {}), /session/i);
  assert.match(await refuser('articles:lister', {}), /session/i);
  assert.match(await refuser('utilisateurs:lister', {}), /session/i);
  // L'ecran d'accueil, lui, doit repondre : sinon on ne peut pas se connecter.
  const etat = await reussir('session:etat');
  assert.equal(etat.logiciel.nom, 'Ivoire-Gestion');
  assert.equal(etat.logiciel.concepteur, 'Franck KONHI');
  const accueil = await reussir('session:comptes');
  assert.ok(Array.isArray(accueil.comptes));
  assert.ok(accueil.portraits.length > 0, 'des portraits doivent etre proposes');
  for (const compte of accueil.comptes) {
    assert.equal(compte.motDePasse, undefined, 'aucune empreinte ne doit sortir');
    assert.equal(compte.empreinte, undefined);
  }
});

test('connexion CIV, mot de passe impose, puis caisse ouverte', async () => {
  assert.match(await refuser('session:connexion', { identifiant: 'CIV', motDePasse: 'faux' }), /incorrect/i);

  const patron = await reussir('session:connexion', { identifiant: 'CIV', motDePasse: 'CIV' });
  assert.equal(patron.doitChangerMotDePasse, true);
  // Tant que le mot de passe livre n'est pas remplace, on n'encaisse pas.
  assert.match(await refuser('articles:lister', {}), /mot de passe/i);

  await reussir('utilisateurs:motDePasse', { id: patron.id, motDePasse: 'Maquis2026!' });
  assert.equal(session.utilisateur.doitChangerMotDePasse, false);
  await reussir('articles:lister', {});

  await reussir('caisse:ouvrir', { fondOuverture: 10000 });
  const etat = await reussir('caisse:etat');
  assert.equal(etat.ouverte, true);
});

test('catalogue : creer, chercher, modifier, categories, seuil', async () => {
  const biere = await reussir('articles:creer', {
    reference: 'BIE33', designation: 'Biere 33 Export', prixUnitaire: 1000, prixAchatPiece: 700,
    stock: 24, seuilAlerte: 6, tauxTva: 18, categorie: 'Bieres',
  });
  await reussir('articles:creer', {
    reference: 'KED', designation: 'Kedjenou de poulet', prixUnitaire: 3500, prixAchatPiece: 2000,
    stock: 0, seuilAlerte: 0, tauxTva: 18, suiviStock: false, categorie: 'Plats',
  });
  const trouves = await reussir('articles:chercher', { texte: 'kedjenou' });
  assert.equal(trouves.length, 1);
  assert.equal(trouves[0].reference, 'KED');

  const modifie = await reussir('articles:modifier', { id: biere.id, article: { ...biere, prixUnitaire: 1100 } });
  assert.equal(modifie.prixUnitaire, 1100);

  const categories = await reussir('articles:categories');
  assert.ok(categories.includes('Bieres') && categories.includes('Plats'));

  await reussir('stock:mouvement', { articleId: biere.id, type: 'sortie', quantite: 20, motif: 'Casse au transport' });
  const alertes = await reussir('articles:sousLeSeuil');
  assert.ok(alertes.some((a) => a.reference === 'BIE33'), 'la biere doit remonter sous le seuil');
  assert.match(await refuser('stock:mouvement', { articleId: biere.id, type: 'entree', quantite: 5 }), /motif/i);
  await reussir('stock:mouvement', { articleId: biere.id, type: 'entree', quantite: 20, motif: 'Reapprovisionnement' });
});

test('vente comptant : encaisser, relire, journal, cloture', async () => {
  const biere = (await reussir('articles:chercher', { texte: 'BIE33' }))[0];
  const vente = await reussir('ventes:enregistrer', {
    lignes: [{ reference: 'BIE33', quantite: 2 }],
    paiement: { mode: 'especes', montantRecu: 5000 },
  });
  assert.match(vente.numero, /^V-\d{8}-\d{4}$/);
  assert.equal(vente.panier.totalTtc, 2200);

  const relue = await reussir('ventes:lire', { id: vente.id });
  assert.equal(relue.numero, vente.numero);

  const journal = await reussir('ventes:journal', {});
  assert.ok(journal.some((v) => v.numero === vente.numero));

  const cloture = await reussir('ventes:cloture', {});
  assert.ok(cloture.totalTtc >= 2200);

  assert.match(await refuser('ventes:annuler', { id: vente.id }), /motif/i);
  const annulee = await reussir('ventes:annuler', { id: vente.id, motif: 'Erreur de saisie du serveur' });
  assert.equal(annulee.annulee, true);
  assert.match(annulee.motifAnnulation, /Erreur de saisie/);
});

test('table : ouvrir, servir, changer de table, separer, encaisser', async () => {
  const biere = (await reussir('articles:chercher', { texte: 'BIE33' }))[0];
  const ked = (await reussir('articles:chercher', { texte: 'KED' }))[0];

  const table = await reussir('notes:ouvrir', { libelle: 'Table 4' });
  await reussir('notes:ajouterLigne', { id: table.id, reference: biere.reference, quantite: 4 });
  await reussir('notes:ajouterLigne', { id: table.id, reference: ked.reference, quantite: 2 });
  const pleine = await reussir('notes:lire', { id: table.id });
  assert.equal(pleine.nombreArticles, 6);

  // Le geste signale par l'exploitant : changer la table d'une note.
  const deplacee = await reussir('notes:renommer', { id: table.id, libelle: 'Terrasse 2' });
  assert.equal(deplacee.libelle, 'Terrasse 2');
  assert.equal((await reussir('notes:lire', { id: table.id })).libelle, 'Terrasse 2');
  // Deplacer une note vers une table deja occupee est permis : c'est ainsi
  // qu'on regroupe deux tablees, ou qu'on assoit un client a cote d'un autre.
  // L'addition recoit alors un nom distinct, pour ne pas confondre les deux.
  await reussir('notes:ouvrir', { libelle: 'Table 9' });
  const voisine = await reussir('notes:renommer', { id: table.id, libelle: 'Table 9' });
  assert.equal(voisine.table, 'Table 9');
  assert.equal(voisine.libelle, 'Table 9 - Client 2');
  await reussir('notes:renommer', { id: table.id, libelle: 'Terrasse 2' });
  // Renommer vers son propre nom ne doit pas bloquer le serveur.
  await reussir('notes:renommer', { id: table.id, libelle: 'Terrasse 2' });

  const scindee = await reussir('notes:scinder', {
    id: table.id, libelle: 'Terrasse 2 bis',
    parts: [{ ligneId: pleine.lignes[0].id, quantite: 2 }],
  });
  assert.equal(scindee.nouvelle.libelle, 'Terrasse 2 bis');

  const ouvertes = await reussir('notes:enCours');
  assert.ok(ouvertes.nombre >= 2, 'le bandeau doit annoncer les tables ouvertes');
  assert.ok(ouvertes.notes.some((n) => n.libelle === 'Terrasse 2'));

  const encaissee = await reussir('notes:encaisser', {
    id: table.id, paiement: { mode: 'especes', montantRecu: 100000 },
  });
  assert.ok(encaissee.vente.numero);
  assert.equal((await reussir('notes:lire', { id: table.id })).statut, 'payee');

  const parServeur = await reussir('ventes:parServeur', {});
  assert.ok(parServeur.length >= 1);
});

test('depenses de marche : ventilation, caisse et ratio matiere', async () => {
  const postes = await reussir('depenses:postes');
  assert.ok(postes.some((p) => p.code === 'vivres' && p.compte === '6022'));

  const proposition = await reussir('depenses:proposer', { montant: 15000, libelle: 'tomates et gombo' });
  assert.equal(proposition.origine, 'libelle');
  assert.equal(proposition.lignes[0].poste, 'vivres');

  const fiche = await reussir('depenses:enregistrer', {
    montant: 15000, libelle: 'tomates et gombo', beneficiaire: 'Awa',
  });
  assert.match(fiche.numero, /^DEP-/);
  assert.equal(fiche.lignes.reduce((s, l) => s + l.montant, 0), 15000);
  assert.equal((await reussir('depenses:lire', { id: fiche.id })).numero, fiche.numero);
  assert.ok((await reussir('depenses:lister', {})).length >= 1);

  // La sortie d'especes se voit immediatement dans la caisse.
  const caisseApres = await reussir('caisse:etat');
  assert.equal(caisseApres.resume.sortiesDepenses, 15000);

  const resume = await reussir('depenses:parPoste', {});
  assert.equal(resume.total, 15000);
  const ratio = await reussir('depenses:ratio', {});
  assert.ok(ratio.appreciation.length > 0);

  assert.match(await refuser('depenses:enregistrer', {
    montant: 9000, lignes: [{ poste: 'vivres', montant: 1000 }],
  }), /tombe pas juste/);
  assert.match(await refuser('depenses:annuler', { id: fiche.id }), /motif/i);
  const annulee = await reussir('depenses:annuler', { id: fiche.id, motif: 'Double saisie du matin' });
  assert.equal(annulee.annulee, true);
});

test('client a credit : creance, reglement, solde', async () => {
  const client = await reussir('clients:creer', { nom: 'Awa Kone', telephone: '0102030405' });
  const ked = (await reussir('articles:chercher', { texte: 'KED' }))[0];
  const vente = await reussir('ventes:enregistrer', {
    lignes: [{ reference: ked.reference, quantite: 2 }],
    paiement: { mode: 'credit' },
    clientId: client.id,
  });
  assert.equal(vente.client.nom, 'Awa Kone');

  const creances = await reussir('clients:creances', {});
  assert.equal(creances.length, 1);
  const fiche = await reussir('clients:creance', { id: creances[0].id });
  assert.equal(fiche.creance.solde, 7000);

  await reussir('clients:regler', { creanceId: creances[0].id, montant: 3000, modePaiement: 'especes' });
  assert.equal((await reussir('clients:creance', { id: creances[0].id })).creance.solde, 4000);
});

test('fournisseur et achat : stock entre, dette suivie, retour possible', async () => {
  const fournisseur = await reussir('fournisseurs:creer', { nom: 'Brasserie du Sud' });
  const biere = (await reussir('articles:chercher', { texte: 'BIE33' }))[0];
  const avant = (await reussir('articles:chercher', { texte: 'BIE33' }))[0].stock;

  const achat = await reussir('achats:enregistrer', {
    fournisseurId: fournisseur.id,
    lignes: [{ articleId: biere.id, quantite: 24, prixAchatUnitaire: 700 }],
    modeReglement: 'credit',
  });
  assert.ok(achat.numero);
  assert.equal((await reussir('articles:chercher', { texte: 'BIE33' }))[0].stock, avant + 24);

  const dettes = await reussir('fournisseurs:dettes', {});
  assert.ok(dettes.length >= 1);
  await reussir('fournisseurs:regler', { detteId: dettes[0].id, montant: 1000, modePaiement: 'especes' });

  const relu = await reussir('achats:lire', { id: achat.id });
  assert.equal(relu.numero, achat.numero);
  assert.ok((await reussir('achats:lister', {})).length >= 1);
});

test('inventaire, tableau de bord, benefices et journal d audit repondent', async () => {
  const feuille = await reussir('inventaires:preparer');
  assert.ok(feuille.length >= 1);
  // Un plat prepare a la commande n'a pas de stock a compter : il n'entre pas
  // dans la feuille d'inventaire.
  assert.ok(!feuille.some((ligne) => ligne.reference === 'KED'));
  assert.ok(feuille.some((ligne) => ligne.reference === 'BIE33'));
  const enregistre = await reussir('inventaires:enregistrer', {
    lignes: [{ articleId: feuille[0].articleId, stockCompte: feuille[0].stockTheorique }],
    note: 'Comptage du soir',
  });
  assert.ok(enregistre.numero);
  assert.ok((await reussir('inventaires:lister', {})).length >= 1);

  const bord = await reussir('tableauDeBord:lire', {});
  assert.ok(typeof bord === 'object' && bord !== null);
  const marges = await reussir('benefices:lister', {});
  assert.ok(Array.isArray(marges.factures));
  assert.ok(typeof marges.resume.benefice === 'number');
  const journal = await reussir('audit:lister', {});
  assert.ok(journal.lignes.length > 0, 'les gestes doivent laisser une trace');
  assert.ok(journal.lignes.some((l) => l.action === 'connexion_refusee'),
    'une tentative ratee doit etre tracee');
  assert.ok(await reussir('stock:lister', {}));
  assert.ok(await reussir('caisse:sessions', {}));
  assert.ok(Array.isArray(await reussir('ventes:retours', {})));
  assert.ok(Array.isArray(await reussir('achats:retours', {})));
});

test('comptes : l administrateur cree, interdit l acces, et ne se sabote pas', async () => {
  const roles = await reussir('utilisateurs:roles');
  assert.ok(roles.length >= 3);

  const caissiere = await reussir('utilisateurs:creer', {
    identifiant: 'awa', nom: 'Awa Kone', role: 'caissier', motDePasse: 'Service2026!',
  });
  assert.equal(caissiere.roleLibelle, 'Caissier');
  assert.ok((await reussir('utilisateurs:lister')).length >= 2);

  const portrait = (await reussir('session:comptes')).portraits[1].id;
  const avecPortrait = await reussir('utilisateurs:avatar', { id: caissiere.id, avatar: portrait });
  assert.ok(avecPortrait, 'le portrait doit etre enregistre');

  assert.match(await refuser('utilisateurs:role', { id: session.utilisateur.id, role: 'caissier' }), /propre fonction/i);
  assert.match(await refuser('utilisateurs:activer', { id: session.utilisateur.id, actif: false }), /travaill/i);

  // Acces interdit : le compte ne doit plus pouvoir entrer.
  await reussir('utilisateurs:activer', { id: caissiere.id, actif: false });
  const patron = session.utilisateur;
  assert.ok(await refuser('session:connexion', { identifiant: 'awa', motDePasse: 'Service2026!' }));
  session.utilisateur = patron;
  await reussir('utilisateurs:activer', { id: caissiere.id, actif: true });
});

test('un caissier ne depasse pas ses droits', async () => {
  await reussir('session:connexion', { identifiant: 'awa', motDePasse: 'Service2026!' });
  assert.equal(session.utilisateur.role, 'caissier');

  await reussir('articles:lister', {});
  await reussir('notes:enCours');

  assert.match(await refuser('utilisateurs:creer', {
    identifiant: 'pirate', nom: 'Pirate', role: 'administrateur', motDePasse: 'Pirate2026!',
  }), /droit|permission|autoris/i);
  assert.ok(await refuser('utilisateurs:lister'));
  assert.ok(await refuser('parametres:ecrire', { 'boutique.nom': 'Detournee' }));
  assert.ok(await refuser('audit:lister', {}));
  assert.ok(await refuser('depenses:enregistrer', { montant: 5000, libelle: 'tomates' }),
    'un caissier ne sort pas l argent du marche');
  // Il ne peut pas non plus changer le mot de passe d'un autre compte.
  assert.ok(await refuser('utilisateurs:motDePasse', { id: 1, motDePasse: 'Vole2026!' }));
  // Mais il change bien le sien.
  await reussir('utilisateurs:motDePasse', { id: session.utilisateur.id, motDePasse: 'Service2027!' });
});

test('parametres : mode restaurant lu et ecrit, puis deconnexion propre', async () => {
  await reussir('session:connexion', { identifiant: 'CIV', motDePasse: 'Maquis2026!' });
  const ecrits = await reussir('parametres:ecrire', {
    'activite.mode': 'restaurant',
    'boutique.nom': 'Maquis Le Bon Coin',
  });
  assert.equal(ecrits['activite.mode'], 'restaurant');
  assert.equal((await reussir('parametres:lire'))['boutique.nom'], 'Maquis Le Bon Coin');
  assert.equal((await reussir('session:etat')).boutique.nom, 'Maquis Le Bon Coin');

  const verrou = await reussir('session:verrouillage');
  assert.ok(Number.isFinite(verrou.minutes));
  await reussir('session:verrouiller');
  assert.equal(session.utilisateur, null);
  await reussir('session:deconnexion');
});

test('la caisse se ferme et garde la trace de l ecart', async () => {
  await reussir('session:connexion', { identifiant: 'CIV', motDePasse: 'Maquis2026!' });
  const fermeture = await reussir('caisse:fermer', { montantCompte: 0, commentaire: 'Fin de service' });
  assert.ok(Object.prototype.hasOwnProperty.call(fermeture, 'ecart'));
  assert.equal((await reussir('caisse:etat')).ouverte, false);
  assert.ok(utilisateurs.lister(bd).length >= 2);
});
