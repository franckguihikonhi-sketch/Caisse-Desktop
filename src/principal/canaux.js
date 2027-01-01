'use strict';

const { ipcMain } = require('electron');

const base = require('../donnees/base');
const utilisateurs = require('../donnees/utilisateurs');
const articles = require('../donnees/articles');
const notes = require('../donnees/notes');
const ventes = require('../donnees/ventes');
const clients = require('../donnees/clients');
const fournisseurs = require('../donnees/fournisseurs');
const achats = require('../donnees/achats');
const depenses = require('../donnees/depenses');
const caisse = require('../donnees/caisse');
const stocks = require('../donnees/stocks');
const inventaires = require('../donnees/inventaires');
const cuisine = require('../donnees/cuisine');
const tableauDeBord = require('../donnees/tableau-de-bord');
const benefices = require('../donnees/benefices');
const audit = require('../donnees/audit');
const { exigerMotif } = require('../metier/motif-obligatoire');
const { jour, horodater } = require('../metier/horodatage');

const P = utilisateurs.PERMISSIONS;

/** Identite du logiciel, affichee a la connexion et dans la rubrique A propos. */
const LOGICIEL = Object.freeze({
  nom: 'Ivoire-Gestion',
  version: require('../../package.json').version,
  concepteur: 'Franck KONHI',
  titreConcepteur: 'Specialiste systeme de gestion, consultant SAGE',
});

/**
 * Le processus de rendu n'a pas acces a la base : il passe par ces canaux.
 * Chacun rend {ok: true, valeur} ou {ok: false, erreur}, de sorte qu'une erreur
 * metier remonte a l'ecran comme un message lisible et non comme une exception
 * silencieuse. La session est tenue ici, cote principal : une page ne peut pas
 * se declarer administrateur.
 */
function enregistrerCanaux(bd, session) {
  // Tant que le mot de passe livre n'est pas remplace, seules ces operations
  // repondent : on ne peut pas encaisser avec un compte reste en CIV/CIV.
  const CANAUX_AVANT_CHANGEMENT = new Set([
    'session:etat', 'session:connexion', 'session:deconnexion',
    'session:creerAdministrateur', 'utilisateurs:motDePasse', 'parametres:lire',
    'session:comptes', 'utilisateurs:avatar',
  ]);

  const repondre = (nom, traitement, { exigeSession = true, permission = null, auditer = null } = {}) => {
    ipcMain.handle(nom, async (_evenement, argument) => {
      try {
        if (exigeSession && !session.utilisateur) {
          throw new Error('Aucune session ouverte.');
        }
        if (session.utilisateur?.doitChangerMotDePasse && !CANAUX_AVANT_CHANGEMENT.has(nom)) {
          throw new Error('Changez d abord le mot de passe de ce compte.');
        }
        if (permission) utilisateurs.exigerPermission(session.utilisateur, permission);
        const valeur = await traitement(argument);
        if (auditer) {
          const ligne = auditer(argument, valeur, session.utilisateur);
          if (ligne) audit.enregistrer(bd, { utilisateur: session.utilisateur, ...ligne });
        }
        return { ok: true, valeur };
      } catch (erreur) {
        return { ok: false, erreur: erreur.message };
      }
    });
  };

  const libre = { exigeSession: false };
  const droit = (permission, auditer = null) => ({ permission, auditer });

  // --- Session ---------------------------------------------------------------
  repondre('session:etat', () => ({
    premiereOuverture: utilisateurs.aucunCompte(bd),
    utilisateur: session.utilisateur,
    boutique: base.boutique(bd),
    roles: utilisateurs.rolesDisponibles(),
    logiciel: LOGICIEL,
  }), libre);

  // Portraits de connexion. Volontairement accessible sans session : c'est
  // l'ecran d'accueil. On n'y expose que prenom, fonction et dessin — jamais
  // une empreinte, jamais un indice. Le mot de passe reste seul juge.
  repondre('session:comptes', () => ({
    comptes: utilisateurs.comptesPourConnexion(bd),
    portraits: utilisateurs.avatars.catalogue(),
  }), libre);

  repondre('session:creerAdministrateur', (donnees) => {
    if (!utilisateurs.aucunCompte(bd)) {
      throw new Error('La caisse a deja un administrateur.');
    }
    const cree = utilisateurs.creer(bd, { ...donnees, role: 'administrateur' });
    session.utilisateur = cree;
    return cree;
  }, { ...libre, auditer: (_a, u) => ({ action: 'creation', entite: 'utilisateur', entiteId: u.id, resume: 'Creation du premier administrateur ' + u.identifiant }) });

  repondre('session:connexion', ({ identifiant, motDePasse }) => {
    const utilisateur = utilisateurs.authentifier(bd, identifiant, motDePasse);
    if (!utilisateur) {
      audit.enregistrer(bd, {
        action: 'connexion_refusee',
        entite: 'session',
        resume: 'Tentative de connexion refusee pour ' + String(identifiant ?? '').trim(),
        details: { identifiant: String(identifiant ?? '').trim().toLowerCase() },
      });
      throw new Error('Identifiant ou mot de passe incorrect.');
    }
    session.utilisateur = utilisateur;
    return utilisateur;
  }, { ...libre, auditer: (_a, u) => ({ action: 'connexion', entite: 'session', entiteId: u.id, resume: u.nom + ' connecte' }) });

  repondre('session:verrouillage', () => {
    const parametres = base.lireParametres(bd);
    const minutes = Number(parametres['securite.verrouillage_minutes']);
    return { minutes: Number.isFinite(minutes) ? Math.min(240, Math.max(0, Math.round(minutes))) : 10 };
  }, libre);

  repondre('session:verrouiller', () => {
    const utilisateur = session.utilisateur;
    audit.enregistrer(bd, {
      utilisateur,
      action: 'verrouillage',
      entite: 'session',
      entiteId: utilisateur?.id,
      resume: (utilisateur?.nom ?? 'Utilisateur') + ' verrouille pour inactivite',
    });
    session.utilisateur = null;
    return true;
  });

  repondre('session:deconnexion', () => {
    const utilisateur = session.utilisateur;
    audit.enregistrer(bd, {
      utilisateur,
      action: 'deconnexion',
      entite: 'session',
      entiteId: utilisateur?.id,
      resume: (utilisateur?.nom ?? 'Utilisateur') + ' deconnecte',
    });
    session.utilisateur = null;
    return true;
  }, libre);

  // --- Tableau de bord et caisse --------------------------------------------
  /* Le tableau de bord de la caissiere s'arrete aux ventes du jour. Les
     chiffres du proprietaire - benefice, resultat, mois, valeur du stock -
     ne sont meme pas envoyes a son ecran : ils ne peuvent donc pas fuir par
     une fenetre restee ouverte. */
  repondre('tableauDeBord:lire', (options) => tableauDeBord.lire(bd, {
    ...(options ?? {}),
    complet: Boolean(session.utilisateur?.permissions?.includes(P.RAPPORTS_BENEFICES)),
  }), droit(P.DASHBOARD_LIRE));
  repondre('benefices:lister', (options) => benefices.lister(bd, options ?? {}), droit(P.RAPPORTS_BENEFICES));
  repondre('audit:lister', (options) => ({
    resume: audit.resume(bd),
    lignes: audit.lister(bd, options ?? {}),
  }), droit(P.AUDIT_LIRE));
  repondre('caisse:etat', () => caisse.etat(bd), droit(P.CAISSE_JOURNAL));
  repondre('caisse:ouvrir', (donnees) => caisse.ouvrir(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.CAISSE_GERER,
    (_a, r) => ({ action: 'ouverture', entite: 'caisse', entiteId: r.id, resume: 'Ouverture de caisse avec fond ' + r.fondOuverture + ' F' })));
  repondre('caisse:fermer', (donnees) => caisse.fermer(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.CAISSE_GERER,
    (_a, r) => ({ action: 'fermeture', entite: 'caisse', entiteId: r.id, resume: 'Fermeture de caisse, ecart ' + r.ecart + ' F' })));
  repondre('caisse:sessions', (options) => caisse.lister(bd, options ?? {}), droit(P.CAISSE_JOURNAL));

  // --- Articles --------------------------------------------------------------
  repondre('articles:lister', (options) => articles.lister(bd, options ?? {}), droit(P.ARTICLES_LIRE));
  repondre('articles:chercher', ({ texte, options }) => articles.chercher(bd, texte, options), droit(P.ARTICLES_LIRE));
  repondre('articles:parCodeBarres', ({ code }) => articles.lireParCodeBarres(bd, code), droit(P.ARTICLES_LIRE));
  repondre('articles:creer', (article) => articles.creer(bd, article), droit(P.ARTICLES_GERER,
    (_a, r) => ({ action: 'creation', entite: 'article', entiteId: r.id, resume: r.reference + ' - ' + r.designation })));
  repondre('articles:modifier', ({ id, article }) => articles.modifier(bd, id, article), droit(P.ARTICLES_GERER,
    (_a, r) => ({ action: 'modification', entite: 'article', entiteId: r.id, resume: r.reference + ' - ' + r.designation })));
  repondre('articles:retirer', ({ id }) => articles.retirer(bd, id), droit(P.ARTICLES_GERER,
    (a) => ({ action: 'retrait', entite: 'article', entiteId: a.id, resume: 'Article retire du catalogue' })));
  repondre('articles:attribuerCodeInterne', () => articles.attribuerCodeInterne(bd), droit(P.ARTICLES_GERER));
  repondre('articles:sousLeSeuil', () => articles.sousLeSeuil(bd), droit(P.STOCK_LIRE));
  repondre('articles:categories', () => articles.categories(bd), droit(P.ARTICLES_LIRE));
  repondre('stock:mouvement', (demande) => {
    const motif = exigerMotif(demande?.motif, 'Le mouvement de stock manuel');
    return stocks.mouvement(bd, { ...demande, motif, utilisateurId: session.utilisateur.id });
  }, droit(P.STOCK_MOUVEMENT,
    (_a, r) => ({ action: 'mouvement', entite: 'stock', entiteId: r.id, resume: r.articleReference + ' ' + r.type + ' ' + r.quantiteLibelle + ' - ' + r.motif, details: r })));
  repondre('stock:lister', (options) => stocks.lister(bd, options ?? {}), droit(P.STOCK_LIRE));
  // Cuisine : le magasin des matieres. Un plat ne se stocke pas, ce sont les
  // poissons, les pondeuses, le cabri qui se comptent - et la fiche du plat
  // dit ce qu'une portion consomme. Lire demande le droit stock ; bouger une
  // quantite demande le droit de mouvement ; annuler est reserve au patron.
  repondre('cuisine:tableau', () => cuisine.tableau(bd), droit(P.STOCK_LIRE));
  repondre('cuisine:matieres', (options) => cuisine.listerMatieres(bd, options ?? {}), droit(P.STOCK_LIRE));
  repondre('cuisine:plats', () => cuisine.listerPlats(bd), droit(P.STOCK_LIRE));
  repondre('cuisine:mouvements', (options) => cuisine.listerMouvements(bd, options ?? {}), droit(P.STOCK_LIRE));

  // Declarer une matiere nouvelle fait partie du travail du comptoir : la
  // caissiere qui revient du marche avec du gombo doit pouvoir l'inscrire.
  repondre('cuisine:creerMatiere', (demande) => cuisine.creerMatiere(bd, demande ?? {}),
    droit(P.CUISINE_ENTREE,
      (_a, r) => ({ action: 'creation', entite: 'matiere', entiteId: r.id, resume: 'Matiere ' + r.nom + ' (' + r.uniteLibelle + ')', details: r })));
  // Changer le nom, l'unite ou le seuil d'une matiere, c'est toucher a la
  // definition de la reserve : patron et gestionnaire de stock seulement.
  repondre('cuisine:modifierMatiere', (demande) => cuisine.modifierMatiere(bd, demande ?? {}),
    droit(P.CUISINE_CORRIGER,
      (_a, r) => ({ action: 'modification', entite: 'matiere', entiteId: r.id, resume: r.nom + ' : seuil ' + r.seuilLibelle + ', prix ' + r.prixUnitaire, details: r })));
  repondre('cuisine:archiverMatiere', (demande) => cuisine.archiverMatiere(bd, demande ?? {}),
    droit(P.CUISINE_CORRIGER,
      (_a, r) => ({ action: 'archivage', entite: 'matiere', entiteId: r.id, resume: r.nom + (r.actif ? ' : remise en service' : ' : retiree de la cuisine'), details: r })));

  // Le marche du jour : la caissiere AJOUTE de la marchandise. Rien ne peut
  // disparaitre par ce chemin, donc rien a cacher au comptoir.
  repondre('cuisine:approvisionner', (demande) =>
    cuisine.approvisionner(bd, { ...demande, utilisateurId: session.utilisateur.id }),
  droit(P.CUISINE_ENTREE,
    (_a, r) => ({ action: 'appro', entite: 'matiere', entiteId: r.matiere.id, resume: 'Marche : ' + r.matiere.nom + ' -> ' + r.matiere.stockLibelle, details: r })));
  repondre('cuisine:perte', (demande) => {
    const motif = exigerMotif(demande?.motif, 'La perte de matiere');
    return cuisine.declarerPerte(bd, { ...demande, motif, utilisateurId: session.utilisateur.id });
  }, droit(P.CUISINE_CORRIGER,
    (_a, r) => ({ action: 'perte', entite: 'matiere', entiteId: r.matiere.id, resume: 'Perte : ' + r.matiere.nom + ' -> ' + r.matiere.stockLibelle, details: r })));
  repondre('cuisine:corriger', (demande) => {
    const motif = exigerMotif(demande?.motif, 'La correction du compteur');
    return cuisine.corrigerStock(bd, { ...demande, motif, utilisateurId: session.utilisateur.id });
  }, droit(P.CUISINE_CORRIGER,
    (_a, r) => ({ action: 'comptage', entite: 'matiere', entiteId: r.matiere.id, resume: 'Comptage : ' + r.matiere.nom + ' -> ' + r.matiere.stockLibelle, details: r })));

  repondre('cuisine:fiche', (demande) => cuisine.lireFiche(bd, demande?.articleId), droit(P.STOCK_LIRE));
  // Ce que la caisse propose quand on commande un plat : cabri, poulet ou
  // poisson. C'est un acte de vente, pas de gestion : droit de vendre.
  repondre('cuisine:choixPourPlat', (demande) => cuisine.choixPourPlat(bd, demande?.articleId),
    droit(P.VENTE_ENCAISSER));
  // La fiche dit ce qu'une portion consomme : c'est le reglage de la
  // reserve, pas un geste de comptoir.
  repondre('cuisine:enregistrerFiche', (demande) => cuisine.enregistrerFiche(bd, demande ?? {}),
    droit(P.CUISINE_CORRIGER,
      (a, r) => ({ action: 'fiche', entite: 'plat', entiteId: a.articleId, resume: 'Fiche du plat : ' + r.length + ' matiere(s)', details: r })));

  // Annuler une saisie refait le mouvement a l'envers : droit reserve au patron.
  repondre('cuisine:annuler', (demande) => {
    const motif = exigerMotif(demande?.motif, "L annulation d un mouvement de cuisine");
    return cuisine.annulerMouvement(bd, { ...demande, motif, utilisateurId: session.utilisateur.id });
  }, droit(P.APPRO_ANNULER,
    (_a, r) => ({ action: 'annulation', entite: 'matiere', entiteId: r.matiereId, resume: 'Mouvement annule : ' + r.matiere + ' ' + r.quantiteLibelle + ' - ' + r.motifAnnulation, details: r })));

  repondre('inventaires:preparer', () => inventaires.preparer(bd), droit(P.INVENTAIRE_GERER));
  repondre('inventaires:lister', (options) => inventaires.lister(bd, options ?? {}), droit(P.INVENTAIRE_GERER));
  repondre('inventaires:enregistrer', (donnees) => inventaires.enregistrer(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.INVENTAIRE_GERER,
    (_a, r) => ({ action: 'inventaire', entite: 'inventaire', entiteId: r.id, resume: r.numero + ' - ' + r.totalLignes + ' ligne(s), ecarts ' + r.totalEcarts + ' piece(s)', details: { numero: r.numero, lignes: r.lignes.length } })));

  // --- Clients et creances ---------------------------------------------------
  repondre('clients:lister', (options) => clients.lister(bd, options ?? {}), droit(P.CLIENTS_LIRE));
  repondre('clients:creer', (donnees) => clients.creer(bd, donnees), droit(P.CLIENTS_GERER,
    (_a, r) => ({ action: 'creation', entite: 'client', entiteId: r.id, resume: r.code + ' - ' + r.nom })));
  repondre('clients:modifier', ({ id, client }) => clients.modifier(bd, id, client), droit(P.CLIENTS_GERER,
    (_a, r) => ({ action: 'modification', entite: 'client', entiteId: r.id, resume: r.code + ' - ' + r.nom })));
  repondre('clients:retirer', ({ id }) => clients.retirer(bd, id), droit(P.CLIENTS_GERER,
    (a) => ({ action: 'retrait', entite: 'client', entiteId: a.id, resume: 'Client desactive' })));
  repondre('clients:creances', (options) => clients.listerCreances(bd, options ?? {}), droit(P.CLIENTS_LIRE));
  repondre('clients:creance', ({ id }) => {
    const creance = clients.lireCreance(bd, id);
    if (!creance) throw new Error('Creance client introuvable.');
    return {
      creance,
      vente: creance.venteId ? ventes.lire(bd, creance.venteId) : null,
      reglements: clients.listerReglements(bd, creance.id),
    };
  }, droit(P.CLIENTS_LIRE));
  repondre('clients:creanceAnterieure', (donnees) => clients.creerCreanceAnterieure(bd, donnees), droit(P.CLIENTS_GERER,
    (_a, r) => ({ action: 'creation', entite: 'creance_client', entiteId: r.id, resume: r.numero + ' - ' + r.clientNom + ' - ' + r.montantInitial + ' F' })));
  repondre('clients:regler', (donnees) =>
    clients.enregistrerReglement(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.CLIENTS_REGLER,
      (_a, r) => ({ action: 'reglement', entite: 'creance_client', entiteId: r.creance.id, resume: 'Reglement client, solde ' + r.creance.solde + ' F', details: r })));

  // --- Fournisseurs et dettes ------------------------------------------------
  repondre('fournisseurs:lister', (options) => fournisseurs.lister(bd, options ?? {}), droit(P.FOURNISSEURS_LIRE));
  repondre('fournisseurs:creer', (donnees) => fournisseurs.creer(bd, donnees), droit(P.FOURNISSEURS_GERER,
    (_a, r) => ({ action: 'creation', entite: 'fournisseur', entiteId: r.id, resume: r.code + ' - ' + r.nom })));
  repondre('fournisseurs:modifier', ({ id, fournisseur }) => fournisseurs.modifier(bd, id, fournisseur), droit(P.FOURNISSEURS_GERER,
    (_a, r) => ({ action: 'modification', entite: 'fournisseur', entiteId: r.id, resume: r.code + ' - ' + r.nom })));
  repondre('fournisseurs:retirer', ({ id }) => fournisseurs.retirer(bd, id), droit(P.FOURNISSEURS_GERER,
    (a) => ({ action: 'retrait', entite: 'fournisseur', entiteId: a.id, resume: 'Fournisseur desactive' })));
  repondre('fournisseurs:dettes', (options) => fournisseurs.listerDettes(bd, options ?? {}), droit(P.FOURNISSEURS_LIRE));
  repondre('fournisseurs:detteAnterieure', (donnees) => fournisseurs.creerDetteAnterieure(bd, donnees), droit(P.FOURNISSEURS_GERER,
    (_a, r) => ({ action: 'creation', entite: 'dette_fournisseur', entiteId: r.id, resume: r.numero + ' - ' + r.fournisseurNom + ' - ' + r.montantInitial + ' F' })));
  repondre('fournisseurs:regler', (donnees) =>
    fournisseurs.enregistrerReglement(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.FOURNISSEURS_REGLER,
      (_a, r) => ({ action: 'reglement', entite: 'dette_fournisseur', entiteId: r.dette.id, resume: 'Reglement fournisseur, solde ' + r.dette.solde + ' F', details: r })));

  // --- Achats marchandises ---------------------------------------------------
  repondre('achats:enregistrer', (donnees) =>
    achats.enregistrer(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.ACHATS_GERER,
      (_a, r) => ({ action: 'creation', entite: 'achat', entiteId: r.id, resume: r.numero + ' - ' + r.fournisseurNom + ' - ' + r.totalTtc + ' F', details: { lignes: r.lignes?.length } })));
  repondre('achats:lister', (options) => achats.lister(bd, options ?? {}), droit(P.ACHATS_LIRE));
  repondre('achats:lire', ({ id }) => achats.lire(bd, id), droit(P.ACHATS_LIRE));
  repondre('achats:annuler', ({ id, motif }) => achats.annuler(bd, id, motif, session.utilisateur.id), droit(P.ACHATS_GERER,
    (a, r) => ({ action: 'annulation', entite: 'achat', entiteId: a.id, resume: r.numero + ' annule - ' + (a.motif || '') })));
  repondre('achats:retourner', (donnees) =>
    achats.retourner(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.ACHATS_GERER,
      (_a, r) => ({ action: 'retour', entite: 'retour_fournisseur', entiteId: r.id, resume: r.numero + ' - ' + r.totalTtc + ' F', details: { achatId: r.achatId } })));
  repondre('achats:retours', (options) => achats.listerRetours(bd, options ?? {}), droit(P.ACHATS_LIRE));
  repondre('achats:annulerRetour', ({ id, motif }) => achats.annulerRetour(bd, id, motif, session.utilisateur.id), droit(P.ACHATS_GERER,
    (a, r) => ({ action: 'annulation', entite: 'retour_fournisseur', entiteId: a.id, resume: r.numero + ' annule - ' + (a.motif || '') })));

  // --- Depenses de marche (restaurant) ---------------------------------------
  repondre('depenses:postes', () => depenses.postes(bd), droit(P.ACHATS_LIRE));
  repondre('depenses:proposer', (donnees) => depenses.proposer(bd, donnees ?? {}), droit(P.ACHATS_LIRE));
  repondre('depenses:lister', (options) => depenses.lister(bd, options ?? {}), droit(P.ACHATS_LIRE));
  repondre('depenses:lire', ({ id }) => depenses.lire(bd, id), droit(P.ACHATS_LIRE));
  repondre('depenses:parPoste', (options) => depenses.parPoste(bd, options ?? {}), droit(P.ACHATS_LIRE));
  repondre('depenses:ratio', (options) => depenses.ratioMatiere(bd, options ?? {}), droit(P.ACHATS_LIRE));
  repondre('depenses:enregistrer', (donnees) =>
    depenses.enregistrer(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.ACHATS_GERER,
      (_a, r) => ({ action: 'creation', entite: 'depense', entiteId: r.id,
        resume: r.numero + ' - ' + r.montant + ' F - ' + r.lignes.map((l) => l.posteLibelle).join(', '),
        details: { montant: r.montant, postes: r.lignes.length } })));
  repondre('depenses:annuler', ({ id, motif }) => depenses.annuler(bd, id, motif, session.utilisateur.id),
    droit(P.ACHATS_GERER,
      (a, r) => ({ action: 'annulation', entite: 'depense', entiteId: r.id, resume: r.numero + ' annulee - ' + (a.motif || '') })));

  // --- Ventes ----------------------------------------------------------------
  repondre('ventes:enregistrer', (commande) =>
    ventes.lire(bd, ventes.enregistrer(bd, {
      ...commande,
      utilisateurId: session.utilisateur.id,
    }).id), droit(P.VENTE_ENCAISSER,
      (_a, r) => ({ action: 'creation', entite: 'vente', entiteId: r.id, resume: r.numero + ' - ' + r.panier.totalTtc + ' F', details: { lignes: r.panier.lignes.length, client: r.client?.nom || null } })));
  repondre('ventes:lire', ({ id }) => ventes.lire(bd, id), droit(P.VENTE_LIRE));
  /* Plusieurs caissieres se relaient, chacune sa demi-journee. Le journal et
     la cloture ne montrent donc que le **service en cours** : celui de la
     session de caisse ouverte. A la fermeture, tout repart de zero pour la
     suivante. On relit une journee passee en demandant explicitement
     `toutLeJour`, et le cumul du jour reste affiche en rappel. */
  const serviceEnCours = (demande = {}) => {
    if (demande.toutLeJour) return {};
    const session = caisse.ouverte(bd);
    if (session) return { sessionId: session.id, depuis: session.ouverteLe };
    // Caisse fermee : le service est termine, le compteur est donc a zero.
    // Rendre la journee entiere ici afficherait de nouveau l'argent de la
    // caissiere precedente, exactement ce que la fermeture doit effacer. Le
    // -1 ne correspond a aucune session : le compteur repart vide, et le
    // cumul du jour reste lisible en rappel et par « Voir toute la journee ».
    return { sessionId: -1, depuis: horodater() };
  };
  repondre('ventes:journal', (d = {}) =>
    ventes.journal(bd, d?.jour ?? jour(), serviceEnCours(d)), droit(P.CAISSE_JOURNAL));
  repondre('ventes:cloture', (d = {}) =>
    ventes.cloture(bd, d?.jour ?? jour(), serviceEnCours(d)), droit(P.CAISSE_JOURNAL));
  repondre('ventes:parServeur', (d = {}) =>
    ventes.parServeur(bd, d?.jour ?? jour(), serviceEnCours(d)), droit(P.CAISSE_JOURNAL));
  repondre('ventes:annuler', ({ id, motif }) => ventes.annuler(bd, id, motif, session.utilisateur.id), droit(P.VENTE_ANNULER,
    (a, r) => ({ action: 'annulation', entite: 'vente', entiteId: a.id, resume: r.numero + ' annulee - ' + (a.motif || '') })));
  repondre('ventes:retourner', (donnees) =>
    ventes.retourner(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.VENTE_RETOUR,
      (_a, r) => ({ action: 'retour', entite: 'retour_client', entiteId: r.id, resume: r.numero + ' - ' + r.totalTtc + ' F', details: { venteId: r.venteId } })));
  repondre('ventes:retours', (options) => ventes.listerRetours(bd, options ?? {}), droit(P.VENTE_RETOUR));
  repondre('ventes:annulerRetour', ({ id, motif }) => ventes.annulerRetour(bd, id, motif, session.utilisateur.id), droit(P.VENTE_RETOUR,
    (a, r) => ({ action: 'annulation', entite: 'retour_client', entiteId: a.id, resume: r.numero + ' annule - ' + (a.motif || '') })));

  // --- Notes de table (restaurant, bar) --------------------------------------
  repondre('notes:lister', (options) => notes.lister(bd, options ?? {}), droit(P.VENTE_ENCAISSER));
  repondre('notes:lire', ({ id }) => notes.lire(bd, id), droit(P.VENTE_ENCAISSER));
  repondre('notes:enCours', () => notes.enCours(bd), droit(P.VENTE_ENCAISSER));
  repondre('notes:ouvrir', (donnees) =>
    notes.ouvrir(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.VENTE_ENCAISSER,
      (_a, r) => ({ action: 'creation', entite: 'note_table', entiteId: r.id, resume: r.numero + ' - ' + r.libelle })));
  // Une table peut porter plusieurs additions : un client de plus s'assoit
  // sans deloger celui qui est deja la.
  repondre('notes:ouvrirSurTable', (donnees) =>
    notes.ouvrirSurTable(bd, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.VENTE_ENCAISSER,
      (_a, r) => ({ action: 'creation', entite: 'note_table', entiteId: r.id, resume: r.numero + ' - ' + r.libelle + ' sur ' + r.table })));
  repondre('notes:ajouterLigne', ({ id, ...ligne }) =>
    notes.ajouterLigne(bd, id, { ...ligne, utilisateurId: session.utilisateur.id }), droit(P.VENTE_ENCAISSER));
  repondre('notes:changerQuantite', ({ id, ligneId, quantite }) =>
    notes.changerQuantite(bd, id, ligneId, quantite), droit(P.VENTE_ENCAISSER));
  /* Changer le prix d'une ligne laisse une trace : c'est de l'argent qui ne
     rentre pas, le patron doit pouvoir le relire dans l'historique. */
  repondre('notes:changerPrix', ({ id, ligneId, prixUnitaire }) =>
    notes.changerPrix(bd, id, ligneId, prixUnitaire), droit(P.VENTE_ENCAISSER,
      (a, r) => ({ action: 'modification', entite: 'note_table', entiteId: r.id,
        resume: r.libelle + ' - prix d une ligne mis a ' + a.prixUnitaire + ' F' })));
  repondre('notes:changerDemi', ({ id, ligneId, demi }) =>
    notes.changerDemi(bd, id, ligneId, demi), droit(P.VENTE_ENCAISSER));
  repondre('notes:renommer', ({ id, libelle, table = null }) => notes.renommer(bd, id, libelle, { table }), droit(P.VENTE_ENCAISSER,
    (_a, r) => ({ action: 'modification', entite: 'note_table', entiteId: r.id, resume: r.numero + ' deplacee vers ' + r.libelle })));
  repondre('notes:scinder', ({ id, libelle, table = null, parts }) =>
    notes.scinder(bd, id, { libelle, table, parts, utilisateurId: session.utilisateur.id }), droit(P.VENTE_ENCAISSER,
      (_a, r) => ({ action: 'modification', entite: 'note_table', entiteId: r.nouvelle.id, resume: 'Addition separee : ' + r.nouvelle.libelle + ' - ' + r.nouvelle.totalTtc + ' F' })));
  repondre('notes:encaisser', ({ id, ...donnees }) =>
    notes.encaisser(bd, id, { ...donnees, utilisateurId: session.utilisateur.id }), droit(P.VENTE_ENCAISSER,
      (_a, r) => ({ action: 'creation', entite: 'vente', entiteId: r.vente.id, resume: r.vente.numero + ' - ' + r.note.libelle + ' - ' + r.vente.panier.totalTtc + ' F' })));
  repondre('notes:annuler', ({ id, motif }) => notes.annuler(bd, id, motif, session.utilisateur.id), droit(P.VENTE_ANNULER,
    (a, r) => ({ action: 'annulation', entite: 'note_table', entiteId: r.id, resume: r.numero + ' abandonnee - ' + (a.motif || '') })));

  // --- Utilisateurs ----------------------------------------------------------
  repondre('utilisateurs:roles', () => utilisateurs.rolesDisponibles(), droit(P.UTILISATEURS_GERER));
  repondre('utilisateurs:lister', () => utilisateurs.lister(bd), droit(P.UTILISATEURS_GERER));
  repondre('utilisateurs:creer', (donnees) => utilisateurs.creer(bd, donnees), droit(P.UTILISATEURS_GERER,
    (_a, r) => ({ action: 'creation', entite: 'utilisateur', entiteId: r.id, resume: r.identifiant + ' - ' + r.roleLibelle })));
  repondre('utilisateurs:motDePasse', ({ id, motDePasse }) => {
    // Chacun peut changer le sien ; changer celui d'autrui demande la permission comptes.
    if (id !== session.utilisateur.id) utilisateurs.exigerPermission(session.utilisateur, P.UTILISATEURS_GERER);
    utilisateurs.changerMotDePasse(bd, id, motDePasse);
    if (id === session.utilisateur.id) session.utilisateur = { ...session.utilisateur, doitChangerMotDePasse: false };
    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'mot_de_passe',
      entite: 'utilisateur',
      entiteId: id,
      resume: id === session.utilisateur.id ? 'Changement de son mot de passe' : 'Changement du mot de passe utilisateur #' + id,
    });
    return true;
  });
  // Chacun choisit son portrait : c'est son compte, pas une donnee sensible.
  // Un administrateur peut aussi le faire pour un autre compte.
  repondre('utilisateurs:avatar', ({ id, avatar } = {}) => {
    const cible = Number(id ?? session.utilisateur?.id);
    const soiMeme = cible === session.utilisateur?.id;
    if (!soiMeme) utilisateurs.exigerPermission(session.utilisateur, P.UTILISATEURS_GERER);
    return utilisateurs.definirAvatar(bd, cible, avatar);
  }, libre);

  repondre('utilisateurs:role', ({ id, role }) => {
    if (id === session.utilisateur.id) {
      throw new Error('On ne change pas sa propre fonction : demandez a un autre administrateur.');
    }
    return utilisateurs.changerRole(bd, id, role);
  }, droit(P.UTILISATEURS_GERER,
    (a) => ({ action: 'modification', entite: 'utilisateur', entiteId: a.id, resume: 'Changement de fonction du compte #' + a.id + ' vers ' + a.role })));

  repondre('utilisateurs:activer', ({ id, actif }) => {
    if (id === session.utilisateur.id && !actif) {
      throw new Error('On ne desactive pas le compte avec lequel on travaille.');
    }
    utilisateurs.activer(bd, id, actif);
    return true;
  }, droit(P.UTILISATEURS_GERER,
    (a) => ({ action: a.actif ? 'activation' : 'desactivation', entite: 'utilisateur', entiteId: a.id, resume: (a.actif ? 'Activation' : 'Desactivation') + ' du compte #' + a.id })));

  // --- Parametres ------------------------------------------------------------
  repondre('parametres:lire', () => base.lireParametres(bd));
  repondre('parametres:ecrire', (valeurs) => {
    base.ecrireParametres(bd, valeurs);
    return base.lireParametres(bd);
  }, droit(P.PARAMETRES_GERER,
    (a) => ({ action: 'modification', entite: 'parametres', resume: 'Parametres boutique modifies', details: { cles: Object.keys(a ?? {}) } })));
}

module.exports = { enregistrerCanaux };
