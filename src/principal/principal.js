'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');

const { ouvrir, boutique, lireParametres } = require('../donnees/base');
const { reparerSchema } = require('../donnees/migrations');
const utilisateurs = require('../donnees/utilisateurs');
const audit = require('../donnees/audit');
const ventes = require('../donnees/ventes');
const { enregistrerCanaux } = require('./canaux');
const impression = require('./impression');
const { creerServeurSalle } = require('./serveur-salle');
const parefeu = require('./parefeu');
const fenetreClient = require('./fenetre-client');
const metierEcranClient = require('../metier/ecran-client');
const configurationBase = require('./configuration-base');
const sauvegardes = require('./sauvegardes');
const exportsRapports = require('./exports');
const { exigerMotif } = require('../metier/motif-obligatoire');
const ticketMetier = require('../metier/ticket');
const notes = require('../donnees/notes');
const serviceSalle = require('../metier/service-salle');
const catalogueBases = require('./catalogue-bases');
const rechercheBases = require('./recherche-bases');

/** Le fichier de base attendu manquait-il au demarrage ? */
let baseManquanteAuDemarrage = false;

// L'utilisateur connecte est tenu ici, dans le processus principal. Le rendu ne
// fait que l'afficher : il ne peut ni le fabriquer ni s'attribuer un role.
const NOM_APPLICATION = 'Ivoire-Gestion';
const session = { utilisateur: null };

let fenetre = null;
let bd = null;
let baseActive = null;
let derniereSauvegardeAuto = null;

/* --- Journal de demarrage ----------------------------------------------------
   « Rien ne se passe » est le pire des symptomes : l'application meurt avant
   d'avoir une fenetre pour le dire. On ecrit donc chaque demarrage dans un
   fichier texte, a cote des donnees, et toute erreur non rattrapee y atterrit
   avec sa pile. Le fichier se lit dans le bloc-notes et se renvoie par
   message : c'est lui qui remplace le « ca ne marche pas ». */
function cheminJournalDemarrage() {
  try {
    return path.join(app.getPath('userData'), 'journal-demarrage.txt');
  } catch (_erreur) {
    return path.join(process.env.APPDATA || process.cwd(), 'caisse-desktop', 'journal-demarrage.txt');
  }
}

function noterDemarrage(texte) {
  try {
    const fichier = cheminJournalDemarrage();
    fs.mkdirSync(path.dirname(fichier), { recursive: true });
    // On garde le fichier court : seules les 200 dernieres lignes servent.
    let avant = '';
    if (fs.existsSync(fichier)) {
      avant = fs.readFileSync(fichier, 'utf8').split('\n').slice(-200).join('\n');
    }
    fs.writeFileSync(fichier, avant + new Date().toISOString() + '  ' + texte + '\n');
  } catch (_erreur) {
    // Un journal impossible a ecrire ne doit jamais empecher de vendre.
  }
}

process.on('uncaughtException', (erreur) => {
  noterDemarrage('ERREUR NON RATTRAPEE : ' + (erreur?.stack || erreur?.message || erreur));
  try {
    dialog.showErrorBox(
      'Ivoire-Gestion n a pas pu demarrer',
      String(erreur?.message || erreur) + '\n\nDetail ecrit dans :\n' + cheminJournalDemarrage()
    );
  } catch (_erreur) {
    // Pas d'interface disponible : le journal suffira.
  }
  app.exit(1);
});

process.on('unhandledRejection', (raison) => {
  noterDemarrage('PROMESSE REJETEE : ' + (raison?.stack || raison));
});

function informationsBase() {
  baseActive = configurationBase.resoudreBase(app);
  return baseActive;
}

function consoliderBaseAvantCopie() {
  if (!bd) return;
  try {
    bd.pragma('wal_checkpoint(TRUNCATE)');
  } catch (_erreur) {
    // Une base en mode journal classique n'a rien a consolider.
  }
}

function copierBaseSiNecessaire(cible) {
  if (fs.existsSync(cible)) return false;
  if (!baseActive || !fs.existsSync(baseActive.chemin)) return false;
  consoliderBaseAvantCopie();
  fs.mkdirSync(path.dirname(cible), { recursive: true });
  fs.copyFileSync(baseActive.chemin, cible);
  return true;
}

function dossierSauvegardes() {
  return path.join(app.getPath('documents'), NOM_APPLICATION, 'sauvegardes');
}

function dossierSauvegardesAuto() {
  return path.join(app.getPath('documents'), NOM_APPLICATION, 'sauvegardes-automatiques');
}

function sauvegarderBaseVers(cible) {
  if (!baseActive || !fs.existsSync(baseActive.chemin)) {
    throw new Error('Base active introuvable.');
  }
  return sauvegardes.creerCopie(baseActive.chemin, cible, { consolider: consoliderBaseAvantCopie }).chemin;
}

function sauvegarderBaseAutomatiquement() {
  if (!baseActive || !fs.existsSync(baseActive.chemin)) return null;
  derniereSauvegardeAuto = sauvegardes.sauvegarderAutomatiquement({
    source: baseActive.chemin,
    dossier: dossierSauvegardesAuto(),
    consolider: consoliderBaseAvantCopie,
  });
  return derniereSauvegardeAuto;
}

function afficherFenetreSiPrete() {
  if (!fenetre || fenetre.isDestroyed() || fenetre.isVisible()) return;
  fenetre.show();
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: false,
    backgroundColor: '#0f1b2a',
    title: NOM_APPLICATION,
    webPreferences: {
      preload: path.join(__dirname, 'passerelle.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  fenetre.setMenuBarVisibility(true);
  fenetre.once('ready-to-show', afficherFenetreSiPrete);
  fenetre.webContents.once('did-finish-load', afficherFenetreSiPrete);
  fenetre.loadFile(path.join(__dirname, '..', 'rendu', 'index.html'))
    .catch((erreur) => {
      dialog.showErrorBox('Interface indisponible', "Ivoire-Gestion n'a pas pu afficher l'ecran :\n\n" + erreur.message);
      afficherFenetreSiPrete();
    });
  setTimeout(afficherFenetreSiPrete, 3000);

  // Rien de ce qui est externe ne s'ouvre dans l'application elle-meme.
  fenetre.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  fenetre.on('closed', () => {
    fenetre = null;
    // L'ecran client n'a ni cadre ni bouton de fermeture et ne figure pas dans
    // la barre des taches : laisse seul, il garde l'application vivante sans
    // que personne puisse la fermer, et la mise a jour refuse de s'installer.
    fenetreClient.fermer();
  });
}

function repondreIpc(nom, traitement, { exigeSession = true, permission = null } = {}) {
  ipcMain.handle(nom, async (_evenement, argument) => {
    try {
      if (exigeSession && !session.utilisateur) throw new Error('Aucune session ouverte.');
      if (permission) utilisateurs.exigerPermission(session.utilisateur, permission);
      return { ok: true, valeur: await traitement(argument) };
    } catch (erreur) {
      return { ok: false, erreur: erreur.message };
    }
  });
}

function canauxImpression() {
  const P = utilisateurs.PERMISSIONS;
  const repondre = (nom, traitement, permission = null) => repondreIpc(nom, traitement, { permission });

  repondre('ticket:imprimer', async ({ id }) => {
    const vente = ventes.lire(bd, id);
    if (!vente) throw new Error('Vente introuvable.');
    return impression.imprimer(vente, boutique(bd), lireParametres(bd));
  }, P.VENTE_LIRE);

  /* --- Papiers de la salle -------------------------------------------------
     L'addition se pose sur la table avant paiement ; les bons partent en
     cuisine et au bar. Ni l'un ni l'autre n'encaisse quoi que ce soit. */
  repondre('notes:addition', async ({ id }) => {
    const note = notes.lire(bd, id);
    if (!note) throw new Error('Note introuvable.');
    if (note.lignes.length === 0) throw new Error('Cette note est vide.');
    const lignes = serviceSalle.construireAddition({ boutique: boutique(bd), note });
    await impression.imprimerLignes(lignes, lireParametres(bd));
    /* Le papier est parti : on le note sur la note. Elle reste ouverte - rien
       n'est encaisse - mais la salle voit desormais qu'elle attend sa monnaie.
       On ne marque qu'apres une impression reussie : une addition perdue dans
       l'imprimante doit pouvoir repartir. */
    const aJour = notes.marquerAdditionRemise(bd, id);
    return {
      numero: note.numero,
      libelle: note.libelle,
      total: note.totalTtc,
      lignes: lignes.length,
      additionLe: aJour.additionLe,
      // Une addition deja remise qu'on reimprime : le serveur doit le savoir.
      reimpression: Boolean(note.additionImprimee),
    };
  }, P.VENTE_ENCAISSER);

  repondre('notes:envoyer', async ({ id }) => {
    const note = notes.lire(bd, id);
    if (!note) throw new Error('Note introuvable.');
    const aEnvoyer = notes.lignesAEnvoyer(bd, id);
    if (aEnvoyer.length === 0) throw new Error('Rien a envoyer au bar : tout est deja servi.');

    const parametres = lireParametres(bd);
    const bons = serviceSalle.construireBons({
      note, lignes: aEnvoyer, famillesBar: parametres['restaurant.familles_bar'],
    });
    for (const bon of bons) await impression.imprimerLignes(bon.lignes, parametres);
    // On ne marque qu'apres impression reussie : un bon perdu doit pouvoir repartir.
    notes.marquerEnvoyees(bd, id);
    return { postes: bons.map((b) => ({ poste: b.poste, articles: b.articles })) };
  }, P.VENTE_ENCAISSER);

  // Permet de regler l'imprimante sans devoir encaisser une vraie vente.
  repondre('ticket:test', async () =>
    impression.imprimer(ticketMetier.venteExemple(), boutique(bd), lireParametres(bd)),
  P.PARAMETRES_GERER);

  repondre('etiquettes:imprimer', async (demande) =>
    impression.imprimerEtiquettes({ ...demande, boutique: boutique(bd) }), P.ARTICLES_LIRE);

  repondre('etiquettes:pdf', async (demande) => {
    const dossier = path.join(app.getPath('documents'), NOM_APPLICATION, 'etiquettes');
    const resultat = await impression.exporterEtiquettesPdf(
      { ...demande, boutique: boutique(bd) }, dossier
    );
    shell.showItemInFolder(resultat.chemin);
    return resultat;
  }, P.ARTICLES_LIRE);

  repondre('ticket:pdf', async ({ id }) => {
    const vente = ventes.lire(bd, id);
    if (!vente) throw new Error('Vente introuvable.');
    const dossier = path.join(app.getPath('documents'), NOM_APPLICATION, 'tickets');
    const chemin = await impression.exporterPdf(vente, boutique(bd), dossier, lireParametres(bd));
    shell.showItemInFolder(chemin);
    return chemin;
  }, P.VENTE_LIRE);

  // Un clic sur « Facture A4 » doit sortir la facture, pas un fichier a
  // retrouver dans Documents.
  repondre('ticket:factureImprimer', async ({ id }) => {
    const vente = ventes.lire(bd, id);
    if (!vente) throw new Error('Vente introuvable.');
    return impression.imprimerFactureVente(vente, boutique(bd));
  }, P.VENTE_LIRE);

  repondre('ticket:facturePdf', async ({ id }) => {
    const vente = ventes.lire(bd, id);
    if (!vente) throw new Error('Vente introuvable.');
    const dossier = path.join(app.getPath('documents'), NOM_APPLICATION, 'factures-ventes');
    const chemin = await impression.exporterFactureVentePdf(vente, boutique(bd), dossier);
    shell.showItemInFolder(chemin);
    return chemin;
  }, P.VENTE_LIRE);
}

function canauxBaseDeDonnees() {
  const P = utilisateurs.PERMISSIONS;
  // Lisible avant connexion : le nom du fichier n'est pas un secret, et c'est
  // le seul indice quand on se trompe de base au demarrage.
  repondreIpc('base:infos', () => configurationBase.decrireBase(baseActive), { exigeSession: false });

  repondreIpc('base:testerReseau', async () => {
    const testDossier = configurationBase.testerDossierPartage(baseActive.dossier);
    const integrite = bd.pragma('quick_check', { simple: true });
    const journal = bd.pragma('journal_mode', { simple: true });
    const synchronous = bd.pragma('synchronous', { simple: true });
    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'test_reseau',
      entite: 'base',
      resume: 'Test acces base : ' + baseActive.dossier,
      details: { testDossier, integrite, journal, synchronous },
    });
    return { ...testDossier, integrite, journal, synchronous, reseau: baseActive.mode === 'reseau' };
  }, { permission: P.BASE_GERER });

  repondreIpc('base:choisirDossier', async () => {
    const choix = await dialog.showOpenDialog(fenetre, {
      title: 'Choisir le dossier partage Ivoire-Gestion',
      buttonLabel: 'Utiliser ce dossier',
      properties: ['openDirectory', 'createDirectory'],
      message: 'Choisissez un dossier partage du reseau local accessible par tous les postes.',
    });
    if (choix.canceled || choix.filePaths.length === 0) return { annule: true };

    const dossier = choix.filePaths[0];
    const testPartage = configurationBase.testerDossierPartage(dossier);
    const cible = testPartage.cheminBase;
    if (configurationBase.memeChemin(cible, baseActive.chemin)) {
      return { annule: false, dejaActive: true, ...configurationBase.decrireBase(baseActive) };
    }

    const dejaPresente = fs.existsSync(cible);
    const copieCreee = copierBaseSiNecessaire(cible);
    configurationBase.ecrireConfigurationDans(configurationBase.cheminConfiguration(app), {
      mode: 'reseau',
      cheminBase: cible,
      enregistreLe: new Date().toISOString(),
    });

    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'configuration',
      entite: 'base',
      resume: 'Activation base reseau local : ' + cible,
      details: { dossier, copieCreee, dejaPresente, testPartage },
    });

    return {
      annule: false,
      redemarrageNecessaire: true,
      copieCreee,
      dejaPresente,
      chemin: cible,
      dossier,
      mode: 'reseau',
    };
  }, { permission: P.BASE_GERER });

  repondreIpc('base:retablirLocale', async () => {
    configurationBase.supprimerConfiguration(configurationBase.cheminConfiguration(app));
    const chemin = configurationBase.cheminBaseLocale(app);
    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'configuration',
      entite: 'base',
      resume: 'Retour a la base locale : ' + chemin,
    });
    return {
      redemarrageNecessaire: true,
      chemin,
      mode: 'local',
    };
  }, { permission: P.BASE_GERER });

  repondreIpc('base:sauvegardes', () => ({
    automatique: derniereSauvegardeAuto,
    dossierAutomatique: dossierSauvegardesAuto(),
    dossierManuel: dossierSauvegardes(),
    fichiersAutomatiques: sauvegardes.lister(dossierSauvegardesAuto()),
    fichiersManuels: sauvegardes.lister(dossierSauvegardes()),
  }), { permission: P.BASE_GERER });

  repondreIpc('base:sauvegarder', async () => {
    const dossier = dossierSauvegardes();
    fs.mkdirSync(dossier, { recursive: true });
    const choix = await dialog.showSaveDialog(fenetre, {
      title: 'Sauvegarder la base Ivoire-Gestion',
      buttonLabel: 'Sauvegarder',
      defaultPath: path.join(dossier, 'ivoire-gestion-sauvegarde-' + sauvegardes.estampille() + '.db'),
      filters: [
        { name: 'Base SQLite', extensions: ['db'] },
        { name: 'Tous les fichiers', extensions: ['*'] },
      ],
    });
    if (choix.canceled || !choix.filePath) return { annule: true };
    const chemin = sauvegarderBaseVers(choix.filePath);
    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'sauvegarde',
      entite: 'base',
      resume: 'Sauvegarde manuelle : ' + chemin,
    });
    shell.showItemInFolder(chemin);
    return { annule: false, chemin, date: new Date().toISOString() };
  }, { permission: P.BASE_GERER });

  repondreIpc('exports:csv', async () => {
    const dossier = path.join(app.getPath('documents'), NOM_APPLICATION, 'exports');
    const resultat = exportsRapports.exporterCsv(bd, dossier);
    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'export',
      entite: 'rapports',
      resume: resultat.nombreFichiers + ' fichiers exportes : ' + resultat.dossier,
      details: { fichiers: resultat.fichiers },
    });
    shell.showItemInFolder(resultat.dossier);
    return resultat;
  }, { permission: P.RAPPORTS_EXPORTS });

  repondreIpc('base:restaurerSauvegarde', async ({ motif } = {}) => {
    const raison = exigerMotif(motif, 'La restauration de sauvegarde');
    const choix = await dialog.showOpenDialog(fenetre, {
      title: 'Restaurer une sauvegarde Ivoire-Gestion',
      buttonLabel: 'Restaurer cette sauvegarde',
      defaultPath: dossierSauvegardes(),
      filters: [
        { name: 'Bases SQLite', extensions: ['db', 'sqlite', 'sqlite3'] },
        { name: 'Tous les fichiers', extensions: ['*'] },
      ],
      properties: ['openFile'],
      message: 'La base actuelle sera sauvegardee avant restauration, puis Ivoire-Gestion redemarrera.',
    });
    if (choix.canceled || choix.filePaths.length === 0) return { annule: true };

    audit.enregistrer(bd, {
      utilisateur: session.utilisateur,
      action: 'restauration',
      entite: 'base',
      resume: 'Restauration demandee depuis : ' + choix.filePaths[0] + ' - ' + raison,
      details: { motif: raison, source: choix.filePaths[0] },
    });

    const resultat = sauvegardes.restaurerDepuis({
      source: choix.filePaths[0],
      cible: baseActive.chemin,
      dossierSecours: dossierSauvegardes(),
      avantCopie: consoliderBaseAvantCopie,
      fermerAvantRemplacement: () => {
        if (bd) {
          bd.close();
          bd = null;
        }
      },
    });
    app.relaunch();
    app.exit(0);
    return { annule: false, redemarrageNecessaire: true, ...resultat };
  }, { permission: P.BASE_GERER });

  repondreIpc('base:redemarrer', async () => {
    app.relaunch();
    app.exit(0);
    return true;
  }, { permission: P.BASE_GERER });
}

/* ---------------------------------------------------------------------------
   Plusieurs bases de donnees
   Une boutique peut en vouloir autant qu'elle le souhaite : un magasin et son
   depot, deux points de vente, un exercice archive, une base d'essai pour
   former un caissier. Chaque base est un fichier independant ; on passe de
   l'une a l'autre par le menu Fichier, et le logiciel redemarre pour que rien
   ne se melange entre deux bases.
   --------------------------------------------------------------------------- */

/** Dossier propose par defaut pour les bases creees par l'utilisateur. */
function dossierBases() {
  return path.join(app.getPath('documents'), NOM_APPLICATION, 'bases');
}

function cheminCatalogue() {
  return catalogueBases.cheminCatalogue(app);
}

/**
 * Le compte connecte a-t-il le droit de manipuler les bases ?
 *
 * Tant que personne n'est connecte, choisir le fichier de base reste permis :
 * c'est la seule sortie quand le logiciel demarre sur la mauvaise base. On
 * etait sinon enferme dehors — impossible d'ouvrir sa base faute d'etre
 * connecte, impossible de se connecter puisque la base ouverte n'etait pas la
 * bonne. Designer un fichier ne donne acces a aucune donnee : la base choisie
 * reclame ses propres identifiants au redemarrage.
 */
function exigerDroitBase() {
  if (!session.utilisateur) return;
  utilisateurs.exigerPermission(session.utilisateur, utilisateurs.PERMISSIONS.BASE_GERER);
}

/** L'audit n'a de sens que sur une base ouverte, et avec quelqu'un derriere. */
function tracerBase(action, resume, details) {
  if (!bd || !session.utilisateur) return;
  audit.enregistrer(bd, { utilisateur: session.utilisateur, action, entite: 'base', resume, details });
}

/**
 * Pointe la configuration vers une autre base puis redemarre.
 * Le redemarrage n'est pas une facilite : il garantit que les migrations, les
 * caches et la session repartent proprement sur la nouvelle base.
 */
function basculerVersBase({ chemin, nom }) {
  const cible = path.resolve(chemin);
  configurationBase.ecrireConfigurationDans(configurationBase.cheminConfiguration(app), {
    mode: configurationBase.estCheminReseauWindows(cible) ? 'reseau' : 'local',
    cheminBase: cible,
    enregistreLe: new Date().toISOString(),
  });
  catalogueBases.inscrire(cheminCatalogue(), { chemin: cible, nom });
  if (bd) {
    consoliderBaseAvantCopie();
    bd.close();
    bd = null;
  }
  app.relaunch();
  app.exit(0);
}

/** Cree un fichier de base vide, deja migre, pret a l'emploi. */
function creerBase(chemin) {
  fs.mkdirSync(path.dirname(chemin), { recursive: true });
  const neuve = ouvrir(chemin, { reseau: configurationBase.estCheminReseauWindows(chemin) });
  neuve.close();
}

async function actionNouvelleBase() {
  exigerDroitBase();
  const dossier = dossierBases();
  fs.mkdirSync(dossier, { recursive: true });
  const choix = await dialog.showSaveDialog(fenetre, {
    title: 'Nouvelle base de donnees',
    buttonLabel: 'Creer cette base',
    defaultPath: catalogueBases.nomFichierDisponible(dossier, 'nouvelle base'),
    filters: [{ name: 'Base Ivoire-Gestion', extensions: ['db'] }],
    message: 'La nouvelle base est vide : vous y creerez votre compte administrateur au demarrage.',
  });
  if (choix.canceled || !choix.filePath) return { annule: true };

  const cible = path.resolve(choix.filePath);
  if (configurationBase.memeChemin(cible, baseActive.chemin)) {
    throw new Error('Cette base est deja ouverte.');
  }
  if (fs.existsSync(cible)) {
    throw new Error('Un fichier porte deja ce nom. Choisissez un autre nom de base.');
  }

  creerBase(cible);
  tracerBase('creation', 'Creation d une nouvelle base : ' + cible, { chemin: cible });
  basculerVersBase({ chemin: cible, nom: catalogueBases.nomParDefaut(cible) });
  return { annule: false, chemin: cible, redemarrageNecessaire: true };
}

async function actionOuvrirBase() {
  exigerDroitBase();
  const choix = await dialog.showOpenDialog(fenetre, {
    title: 'Ouvrir une base existante',
    buttonLabel: 'Travailler dans cette base',
    defaultPath: fs.existsSync(dossierBases()) ? dossierBases() : path.dirname(baseActive.chemin),
    filters: [
      { name: 'Bases Ivoire-Gestion', extensions: ['db', 'sqlite', 'sqlite3'] },
      { name: 'Tous les fichiers', extensions: ['*'] },
    ],
    properties: ['openFile'],
    message: 'Ivoire-Gestion redemarrera sur cette base. La base actuelle reste intacte.',
  });
  if (choix.canceled || choix.filePaths.length === 0) return { annule: true };

  const cible = path.resolve(choix.filePaths[0]);
  if (configurationBase.memeChemin(cible, baseActive.chemin)) {
    throw new Error('Cette base est deja ouverte.');
  }
  // On verifie que le fichier s'ouvre vraiment avant de redemarrer dessus :
  // mieux vaut un message clair maintenant qu'une caisse bloquee au demarrage.
  try {
    const controle = ouvrir(cible, { reseau: configurationBase.estCheminReseauWindows(cible) });
    controle.close();
  } catch (erreur) {
    throw new Error("Ce fichier n'est pas une base Ivoire-Gestion exploitable : " + erreur.message);
  }

  tracerBase('configuration', 'Ouverture d une autre base : ' + cible, { chemin: cible });
  basculerVersBase({ chemin: cible, nom: catalogueBases.nomParDefaut(cible) });
  return { annule: false, chemin: cible, redemarrageNecessaire: true };
}

/** Une base recente choisie dans le menu. */
async function actionBaseRecente(base) {
  exigerDroitBase();
  if (!fs.existsSync(base.chemin)) {
    catalogueBases.oublier(cheminCatalogue(), base.chemin);
    construireMenu();
    throw new Error('Ce fichier de base a ete deplace ou supprime :\n' + base.chemin);
  }
  basculerVersBase({ chemin: base.chemin, nom: base.nom });
}

/** Signale proprement un refus plutot que de laisser le menu sans effet. */
function executerAction(traitement) {
  return () => {
    Promise.resolve()
      .then(traitement)
      .catch((erreur) => dialog.showMessageBox(fenetre, {
        type: 'warning',
        title: 'Base de donnees',
        message: erreur.message,
        buttons: ['Fermer'],
      }));
  };
}

function construireMenu() {
  const recentes = catalogueBases.lister(cheminCatalogue(), { cheminActif: baseActive?.chemin });
  const elementsRecents = recentes.length === 0
    ? [{ label: 'Aucune base enregistree', enabled: false }]
    : recentes.map((base) => ({
      label: (base.active ? '* ' : '') + base.nom + (base.existe ? '' : '  (introuvable)'),
      enabled: !base.active,
      toolTip: base.chemin,
      click: executerAction(() => actionBaseRecente(base)),
    }));

  const menu = Menu.buildFromTemplate([
    {
      label: 'Fichier',
      submenu: [
        {
          label: 'Nouvelle base...',
          accelerator: 'CmdOrCtrl+N',
          click: executerAction(actionNouvelleBase),
        },
        {
          label: 'Ouvrir une base...',
          accelerator: 'CmdOrCtrl+O',
          click: executerAction(actionOuvrirBase),
        },
        { type: 'separator' },
        { label: 'Bases recentes', submenu: elementsRecents },
        { type: 'separator' },
        {
          label: 'Base ouverte : ' + (baseActive ? path.basename(baseActive.chemin) : 'aucune'),
          enabled: false,
        },
        {
          label: 'Ouvrir le dossier de la base',
          click: executerAction(async () => {
            if (baseActive) await shell.openPath(path.dirname(baseActive.chemin));
          }),
        },
        { type: 'separator' },
        { label: 'Quitter', accelerator: 'CmdOrCtrl+Q', role: 'quit' },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { role: 'reload', label: 'Rafraichir' },
        { role: 'resetZoom', label: 'Taille normale' },
        { role: 'zoomIn', label: 'Agrandir' },
        { role: 'zoomOut', label: 'Reduire' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Plein ecran' },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
  if (fenetre) fenetre.setMenuBarVisibility(true);
}

/* ---------------------------------------------------------------------------
   Prise de commande en salle
   Le poste de caisse peut servir ses ecrans de salle aux telephones du
   service, sur le Wi-Fi du maquis. Eteint tant que le patron ne donne pas un
   port : une caisse qui n'en a pas l'usage ne doit ouvrir aucun reseau.
   --------------------------------------------------------------------------- */

let serveurSalle = null;
let infosServeurSalle = { actif: false, port: 0, adresses: [] };

function portSalle() {
  const brut = Number(lireParametres(bd)['salle.serveur_port'] ?? 0);
  if (!Number.isInteger(brut) || brut <= 0) return 0;
  // Sous 1024, Windows comme Linux demandent des droits qu'une caisse n'a pas.
  return brut < 1024 || brut > 65535 ? 0 : brut;
}

async function demarrerServeurSalle() {
  arreterServeurSalle();
  const port = portSalle();
  if (port === 0) {
    infosServeurSalle = { actif: false, port: 0, adresses: [] };
    return infosServeurSalle;
  }
  try {
    serveurSalle = creerServeurSalle({
      bd,
      parametres: () => lireParametres(bd),
      impression,
    });
    const ouvert = await serveurSalle.ecouter(port);
    // Sans regle de pare-feu, Windows laisse le serveur ecouter mais refuse
    // les telephones : la salle semblerait ouverte et ne marcherait pas.
    const passage = await parefeu.autoriserPort(ouvert.port);
    infosServeurSalle = {
      actif: true,
      ...ouvert,
      parefeu: passage.ouvert,
      avertissement: passage.ouvert ? null : passage.raison,
    };
    noterDemarrage('Serveur de salle en ecoute sur le port ' + ouvert.port);
  } catch (erreur) {
    serveurSalle = null;
    infosServeurSalle = { actif: false, port: 0, adresses: [], erreur: erreur.message };
    noterDemarrage('Serveur de salle impossible : ' + erreur.message);
  }
  return infosServeurSalle;
}

function arreterServeurSalle() {
  if (!serveurSalle) return;
  parefeu.refermer().catch(() => {
    // Une regle de pare-feu qui resiste n'empeche pas de fermer la caisse.
  });
  try {
    serveurSalle.fermer();
  } catch (_erreur) {
    // Un serveur deja tombe n'empeche pas de fermer l'application.
  }
  serveurSalle = null;
  infosServeurSalle = { actif: false, port: 0, adresses: [] };
}

function canauxSalle() {
  const P = utilisateurs.PERMISSIONS;
  repondreIpc('salle:infos', () => infosServeurSalle, { permission: P.PARAMETRES_GERER });
  repondreIpc('salle:appliquer', () => demarrerServeurSalle(), { permission: P.PARAMETRES_GERER });
}

/* ---------------------------------------------------------------------------
   Ecran client
   Les caisses a double ecran montrent a l'acheteur ce qu'il achete et la
   monnaie a lui rendre. Eteint tant que le patron ne l'allume pas.
   --------------------------------------------------------------------------- */

function ecranClientActif() {
  return metierEcranClient.ecranClientDemande(lireParametres(bd));
}

function appliquerEcranClient() {
  try {
    return fenetreClient.appliquer(ecranClientActif());
  } catch (erreur) {
    noterDemarrage('Ecran client impossible : ' + erreur.message);
    return { ouvert: false, ecrans: 0, deuxiemeEcran: false };
  }
}

function canauxEcranClient() {
  const P = utilisateurs.PERMISSIONS;
  repondreIpc('ecranClient:etat', () => ({ ...fenetreClient.etat(), actif: ecranClientActif() }));
  repondreIpc('ecranClient:appliquer', () => ({ ...appliquerEcranClient(), actif: ecranClientActif() }),
    { permission: P.PARAMETRES_GERER });

  // Envoye a chaque changement du panier : c'est le seul canal qui parle a
  // l'acheteur. On remet en forme ici, le rendu n'impose rien.
  repondreIpc('ecranClient:afficher', (vue = {}) => {
    if (!ecranClientActif()) return false;
    const parametres = lireParametres(bd);
    const etat = metierEcranClient.etatAffiche({ ...vue, boutique: parametres['boutique.nom'] ?? '' });
    etat.accueil = metierEcranClient.messageAccueil(parametres['boutique.nom'] ?? '');
    return fenetreClient.peindre(etat);
  });
}

/** Les memes actions, accessibles depuis l'interface et pas seulement du menu. */
function canauxCatalogueBases() {
  const P = utilisateurs.PERMISSIONS;
  repondreIpc('bases:lister', () => ({
    active: configurationBase.decrireBase(baseActive),
    dossier: dossierBases(),
    // Vrai quand le fichier attendu n'etait pas la au demarrage : l'ecran
    // doit alors proposer de retrouver la vraie base plutot que de laisser
    // le patron devant une caisse vide.
    baseManquanteAuDemarrage,
    bases: catalogueBases.lister(cheminCatalogue(), { cheminActif: baseActive.chemin }),
  }), { permission: P.BASE_GERER });

  repondreIpc('bases:nouvelle', () => actionNouvelleBase(), { permission: P.BASE_GERER });
  repondreIpc('bases:ouvrir', () => actionOuvrirBase(), { permission: P.BASE_GERER });

  repondreIpc('bases:basculer', ({ chemin, nom } = {}) => {
    const base = catalogueBases.lister(cheminCatalogue())
      .find((candidate) => catalogueBases.memeFichier(candidate.chemin, chemin));
    if (base) return actionBaseRecente({ ...base, nom: nom ?? base.nom });

    /* Une base retrouvee sur le disque n'est pas encore dans la liste : on
       ne va pas demander au patron de la rattacher d'abord pour pouvoir
       l'ouvrir ensuite. Si le fichier est la, on l'inscrit et on y va. */
    const cible = String(chemin ?? '').trim();
    if (!cible || !fs.existsSync(cible)) throw new Error('Base inconnue du catalogue.');
    const inscrit = {
      chemin: cible,
      nom: String(nom ?? '').trim() || catalogueBases.nomParDefaut(cible),
    };
    catalogueBases.inscrire(cheminCatalogue(), inscrit);
    return actionBaseRecente(inscrit);
  }, { permission: P.BASE_GERER });

  /**
   * « Ma base a disparu apres la mise a jour. »
   *
   * Elle est presque toujours encore sur le disque : dans le dossier de
   * l'ancienne version, dans Documents, sur le Bureau, ou dans OneDrive. On
   * va la chercher et on rend une liste ou le patron reconnait son enseigne,
   * avec ce qu'elle contient, pour qu'il choisisse en connaissance de cause.
   * Rien n'est ouvert ni modifie a ce stade.
   */
  repondreIpc('bases:rechercher', () => {
    const trouvees = rechercheBases.chercher(app);
    const connues = new Set(
      catalogueBases.lister(cheminCatalogue()).map((b) => String(b.chemin).toLowerCase())
    );
    return {
      active: configurationBase.decrireBase(baseActive),
      dossiers: rechercheBases.dossiersACouvrir(app),
      bases: trouvees.map((fiche) => ({
        ...fiche,
        libelle: rechercheBases.libelle(fiche),
        connue: connues.has(String(fiche.chemin).toLowerCase()),
        active: configurationBase.memeChemin(fiche.chemin, baseActive.chemin),
      })),
    };
  }, { permission: P.BASE_GERER });

  /** Remet une base trouvee dans la liste des bases connues, sans l'ouvrir. */
  repondreIpc('bases:rattacher', ({ chemin, nom } = {}) => {
    const cible = String(chemin ?? '').trim();
    if (!cible || !fs.existsSync(cible)) throw new Error('Ce fichier de base n existe plus.');
    catalogueBases.inscrire(cheminCatalogue(), {
      chemin: cible,
      nom: String(nom ?? '').trim() || catalogueBases.nomParDefaut(cible),
    });
    construireMenu();
    return { bases: catalogueBases.lister(cheminCatalogue(), { cheminActif: baseActive.chemin }) };
  }, { permission: P.BASE_GERER });

  /** Retirer de la liste ne supprime jamais le fichier de donnees. */
  repondreIpc('bases:oublier', ({ chemin } = {}) => {
    if (configurationBase.memeChemin(chemin, baseActive.chemin)) {
      throw new Error('On ne retire pas de la liste la base en cours d utilisation.');
    }
    const bases = catalogueBases.oublier(cheminCatalogue(), chemin);
    construireMenu();
    return { bases };
  }, { permission: P.BASE_GERER });
}

app.whenReady().then(() => {
  configurationBase.appliquerCheminUserDataStable(app);
  noterDemarrage(
    'Demarrage - version ' + app.getVersion() +
    ' - electron ' + process.versions.electron +
    ' - executable ' + process.execPath +
    (process.env.PORTABLE_EXECUTABLE_DIR ? ' - portable depuis ' + process.env.PORTABLE_EXECUTABLE_DIR : '')
  );

  try {
    const info = informationsBase();
    /* Le fichier attendu a disparu : dossier deplace, lecteur reseau absent,
       session Windows differente. SQLite en recreerait un vide sans rien
       dire, et le patron croirait ses ventes perdues. On ouvre quand meme -
       la caisse doit pouvoir servir - mais on le note, et l'ecran Fichier
       proposera de retrouver la vraie base sur le poste. */
    baseManquanteAuDemarrage = !fs.existsSync(info.chemin);
    if (baseManquanteAuDemarrage) {
      noterDemarrage('Base attendue absente : ' + info.chemin + ' (source ' + info.source + ')');
    }
    bd = ouvrir(info.chemin, { reseau: info.mode === 'reseau' });
    sauvegarderBaseAutomatiquement();
  } catch (erreur) {
    /* La base n'a pas pu s'ouvrir. Avant d'abandonner le patron devant un
       ecran d'erreur un matin de service, on tente la reparation du schema
       sur place : il manque presque toujours une table ou une colonne que
       le logiciel sait recreer sans toucher aux donnees. */
    noterDemarrage('Ouverture refusee : ' + erreur.message + ' - tentative de reparation');
    let repare = false;
    try {
      const info = baseActive ?? informationsBase();
      const { BaseSqlite } = require('../donnees/sqlite');
      const brute = new BaseSqlite(info.chemin);
      try {
        reparerSchema(brute);
      } finally {
        brute.close();
      }
      bd = ouvrir(info.chemin, { reseau: info.mode === 'reseau' });
      repare = true;
      noterDemarrage('Base reparee et ouverte : ' + info.chemin);
      sauvegarderBaseAutomatiquement();
    } catch (echec) {
      noterDemarrage('Reparation impossible : ' + (echec?.message ?? echec));
    }

    if (!repare) {
      dialog.showErrorBox(
        'Base de donnees inaccessible',
        "La caisse n'a pas pu ouvrir ses donnees :\n\n" + erreur.message
        + "\n\nVos donnees ne sont pas perdues. Detail ecrit dans :\n"
        + cheminJournalDemarrage()
      );
      app.quit();
      return;
    }
  }

  enregistrerCanaux(bd, session);
  canauxImpression();
  canauxBaseDeDonnees();
  canauxCatalogueBases();
  canauxSalle();
  canauxEcranClient();
  // La base en cours figure toujours dans les bases recentes : on la retrouve
  // meme apres etre passe sur une autre.
  try {
    catalogueBases.inscrire(cheminCatalogue(), {
      chemin: baseActive.chemin,
      nom: catalogueBases.nomParDefaut(baseActive.chemin),
    });
  } catch (_erreur) {
    // Un catalogue non inscriptible n'empeche pas de travailler.
  }
  creerFenetre();
  construireMenu();
  demarrerServeurSalle();
  appliquerEcranClient();
  noterDemarrage('Fenetre ouverte sur la base ' + baseActive.chemin);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) creerFenetre();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  arreterServeurSalle();
  fenetreClient.fermer();
  if (bd) bd.close();
});
