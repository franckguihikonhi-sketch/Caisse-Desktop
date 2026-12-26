'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const panier = require('../metier/panier');
const monnaie = require('../metier/monnaie');
const ticket = require('../metier/ticket');
const graphiques = require('../metier/graphiques');
const politiqueMotDePasse = require('../metier/mot-de-passe');
const codeBarres = require('../metier/code-barres');
const codeBarresImage = require('../metier/code-barres-image');
const etiquettes = require('../metier/etiquettes');

/**
 * Seul pont entre la page et l'application. Le rendu ne recoit ni require, ni
 * ipcRenderer, ni acces au disque : uniquement les fonctions listees ici.
 *
 * Les calculs de panier et de monnaie sont exposes directement parce qu'ils
 * sont purs : ils servent a afficher un total pendant la saisie. La vente,
 * elle, est toujours recalculee cote principal au moment de l'enregistrement.
 */
const appeler = (canal) => (argument) => ipcRenderer.invoke(canal, argument);

contextBridge.exposeInMainWorld('caisse', {
  session: {
    etat: appeler('session:etat'),
    comptes: appeler('session:comptes'),
    creerAdministrateur: appeler('session:creerAdministrateur'),
    connexion: appeler('session:connexion'),
    deconnexion: appeler('session:deconnexion'),
    verrouillage: appeler('session:verrouillage'),
    verrouiller: appeler('session:verrouiller'),
  },
  tableauDeBord: {
    lire: appeler('tableauDeBord:lire'),
  },
  // Caisses a double ecran : ce que voit l'acheteur.
  ecranClient: {
    etat: appeler('ecranClient:etat'),
    appliquer: appeler('ecranClient:appliquer'),
    afficher: appeler('ecranClient:afficher'),
  },
  benefices: {
    lister: appeler('benefices:lister'),
  },
  audit: {
    lister: appeler('audit:lister'),
  },
  caisseJournee: {
    etat: appeler('caisse:etat'),
    ouvrir: appeler('caisse:ouvrir'),
    fermer: appeler('caisse:fermer'),
    sessions: appeler('caisse:sessions'),
  },
  articles: {
    lister: appeler('articles:lister'),
    chercher: appeler('articles:chercher'),
    parCodeBarres: appeler('articles:parCodeBarres'),
    creer: appeler('articles:creer'),
    modifier: appeler('articles:modifier'),
    retirer: appeler('articles:retirer'),
    attribuerCodeInterne: appeler('articles:attribuerCodeInterne'),
    sousLeSeuil: appeler('articles:sousLeSeuil'),
    categories: appeler('articles:categories'),
  },
  notes: {
    lister: appeler('notes:lister'),
    lire: appeler('notes:lire'),
    enCours: appeler('notes:enCours'),
    ouvrir: appeler('notes:ouvrir'),
    ouvrirSurTable: appeler('notes:ouvrirSurTable'),
    ajouterLigne: appeler('notes:ajouterLigne'),
    changerQuantite: appeler('notes:changerQuantite'),
    renommer: appeler('notes:renommer'),
    scinder: appeler('notes:scinder'),
    encaisser: appeler('notes:encaisser'),
    annuler: appeler('notes:annuler'),
    addition: appeler('notes:addition'),
    envoyer: appeler('notes:envoyer'),
  },
  stock: {
    mouvement: appeler('stock:mouvement'),
    lister: appeler('stock:lister'),
  },
  // Cuisine : le magasin des matieres, jamais le bar.
  cuisine: {
    tableau: appeler('cuisine:tableau'),
    matieres: appeler('cuisine:matieres'),
    plats: appeler('cuisine:plats'),
    mouvements: appeler('cuisine:mouvements'),
    creerMatiere: appeler('cuisine:creerMatiere'),
    modifierMatiere: appeler('cuisine:modifierMatiere'),
    archiverMatiere: appeler('cuisine:archiverMatiere'),
    approvisionner: appeler('cuisine:approvisionner'),
    perte: appeler('cuisine:perte'),
    corriger: appeler('cuisine:corriger'),
    fiche: appeler('cuisine:fiche'),
    choixPourPlat: appeler('cuisine:choixPourPlat'),
    enregistrerFiche: appeler('cuisine:enregistrerFiche'),
    annuler: appeler('cuisine:annuler'),
  },
  inventaires: {
    preparer: appeler('inventaires:preparer'),
    enregistrer: appeler('inventaires:enregistrer'),
    lister: appeler('inventaires:lister'),
  },
  clients: {
    lister: appeler('clients:lister'),
    creer: appeler('clients:creer'),
    modifier: appeler('clients:modifier'),
    retirer: appeler('clients:retirer'),
    creances: appeler('clients:creances'),
    creance: appeler('clients:creance'),
    creanceAnterieure: appeler('clients:creanceAnterieure'),
    regler: appeler('clients:regler'),
  },
  fournisseurs: {
    lister: appeler('fournisseurs:lister'),
    creer: appeler('fournisseurs:creer'),
    modifier: appeler('fournisseurs:modifier'),
    retirer: appeler('fournisseurs:retirer'),
    dettes: appeler('fournisseurs:dettes'),
    detteAnterieure: appeler('fournisseurs:detteAnterieure'),
    regler: appeler('fournisseurs:regler'),
  },
  achats: {
    enregistrer: appeler('achats:enregistrer'),
    lister: appeler('achats:lister'),
    lire: appeler('achats:lire'),
    annuler: appeler('achats:annuler'),
    retourner: appeler('achats:retourner'),
    retours: appeler('achats:retours'),
    annulerRetour: appeler('achats:annulerRetour'),
  },
  clotures: {
    lister: appeler('clotures:lister'),
    lire: appeler('clotures:lire'),
    apercu: appeler('clotures:apercu'),
    periodeDe: appeler('clotures:periodeDe'),
    cloturer: appeler('clotures:cloturer'),
    rouvrir: appeler('clotures:rouvrir'),
  },
  depenses: {
    postes: appeler('depenses:postes'),
    proposer: appeler('depenses:proposer'),
    enregistrer: appeler('depenses:enregistrer'),
    lister: appeler('depenses:lister'),
    lire: appeler('depenses:lire'),
    annuler: appeler('depenses:annuler'),
    parPoste: appeler('depenses:parPoste'),
    ratio: appeler('depenses:ratio'),
  },
  ventes: {
    enregistrer: appeler('ventes:enregistrer'),
    lire: appeler('ventes:lire'),
    journal: appeler('ventes:journal'),
    cloture: appeler('ventes:cloture'),
    parServeur: appeler('ventes:parServeur'),
    annuler: appeler('ventes:annuler'),
    retourner: appeler('ventes:retourner'),
    retours: appeler('ventes:retours'),
    annulerRetour: appeler('ventes:annulerRetour'),
  },
  utilisateurs: {
    roles: appeler('utilisateurs:roles'),
    lister: appeler('utilisateurs:lister'),
    creer: appeler('utilisateurs:creer'),
    motDePasse: appeler('utilisateurs:motDePasse'),
    activer: appeler('utilisateurs:activer'),
    avatar: appeler('utilisateurs:avatar'),
    role: appeler('utilisateurs:role'),
  },
  parametres: {
    lire: appeler('parametres:lire'),
    ecrire: appeler('parametres:ecrire'),
  },
  base: {
    infos: appeler('base:infos'),
    testerReseau: appeler('base:testerReseau'),
    choisirDossier: appeler('base:choisirDossier'),
    retablirLocale: appeler('base:retablirLocale'),
    sauvegardes: appeler('base:sauvegardes'),
    sauvegarder: appeler('base:sauvegarder'),
    restaurerSauvegarde: appeler('base:restaurerSauvegarde'),
    redemarrer: appeler('base:redemarrer'),
  },
  bases: {
    lister: appeler('bases:lister'),
    nouvelle: appeler('bases:nouvelle'),
    ouvrir: appeler('bases:ouvrir'),
    basculer: appeler('bases:basculer'),
    oublier: appeler('bases:oublier'),
  },
  salle: {
    infos: appeler('salle:infos'),
    appliquer: appeler('salle:appliquer'),
  },

  ticket: {
    imprimer: appeler('ticket:imprimer'),
    test: appeler('ticket:test'),
    pdf: appeler('ticket:pdf'),
    factureImprimer: appeler('ticket:factureImprimer'),
    facturePdf: appeler('ticket:facturePdf'),
  },
  etiquettes: {
    formats: () => etiquettes.FORMATS,
    imprimer: appeler('etiquettes:imprimer'),
    pdf: appeler('etiquettes:pdf'),
  },
  exports: {
    csv: appeler('exports:csv'),
  },
  motDePasse: {
    problemes: (valeur, contexte) => politiqueMotDePasse.problemes(valeur, contexte),
    force: (valeur, contexte) => politiqueMotDePasse.force(valeur, contexte),
    longueurMin: politiqueMotDePasse.LONGUEUR_MIN,
  },
  calcul: {
    panier: (lignes, options) => panier.calculer(lignes, options),
    formater: (montant) => monnaie.formater(montant),
    rendreMonnaie: (du, recu) => monnaie.rendreMonnaie(du, recu),
    arrondirEspeces: (montant) => monnaie.arrondirEspeces(montant),
    ticket: (donnees) => ticket.construireTicket(donnees),
    verifierCodeBarres: (code) => codeBarres.verifier(code),
    codeBarresEnSvg: (code, options) => codeBarresImage.enSvg(code, options),
    codeBarresDessinable: (code) => codeBarresImage.estDessinable(code),
    codeBarresUsageInterne: (code) => codeBarres.estUsageInterne(code),
    courbe: (points, options) => graphiques.courbe(points, options),
    barres: (points, options) => graphiques.barres(points, options),
    jourCourt: (date) => graphiques.jourCourt(date),
  },
});
