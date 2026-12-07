'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');

const { ouvrir, boutique, lireParametres } = require('../donnees/base');
const utilisateurs = require('../donnees/utilisateurs');
const audit = require('../donnees/audit');
const ventes = require('../donnees/ventes');
const { enregistrerCanaux } = require('./canaux');
const impression = require('./impression');
const configurationBase = require('./configuration-base');
const sauvegardes = require('./sauvegardes');
const exportsRapports = require('./exports');
const { exigerMotif } = require('../metier/motif-obligatoire');
const ticketMetier = require('../metier/ticket');
const notes = require('../donnees/notes');
const serviceSalle = require('../metier/service-salle');

// L'utilisateur connecte est tenu ici, dans le processus principal. Le rendu ne
// fait que l'afficher : il ne peut ni le fabriquer ni s'attribuer un role.
const NOM_APPLICATION = 'Ivoire-Gestion';
const session = { utilisateur: null };

let fenetre = null;
let bd = null;
let baseActive = null;
let derniereSauvegardeAuto = null;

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
    autoHideMenuBar: true,
    backgroundColor: '#0f1b2a',
    title: NOM_APPLICATION,
    webPreferences: {
      preload: path.join(__dirname, 'passerelle.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  fenetre.setMenuBarVisibility(false);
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
  fenetre.on('closed', () => { fenetre = null; });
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
    return { numero: note.numero, libelle: note.libelle, total: note.totalTtc, lignes: lignes.length };
  }, P.VENTE_ENCAISSER);

  repondre('notes:envoyer', async ({ id }) => {
    const note = notes.lire(bd, id);
    if (!note) throw new Error('Note introuvable.');
    const aEnvoyer = notes.lignesAEnvoyer(bd, id);
    if (aEnvoyer.length === 0) throw new Error('Tout est deja parti en preparation.');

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
  repondreIpc('base:infos', () => configurationBase.decrireBase(baseActive));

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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  configurationBase.appliquerCheminUserDataStable(app);

  try {
    const info = informationsBase();
    bd = ouvrir(info.chemin, { reseau: info.mode === 'reseau' });
    sauvegarderBaseAutomatiquement();
  } catch (erreur) {
    dialog.showErrorBox(
      'Base de donnees inaccessible',
      "La caisse n'a pas pu ouvrir ses donnees :\n\n" + erreur.message
    );
    app.quit();
    return;
  }

  enregistrerCanaux(bd, session);
  canauxImpression();
  canauxBaseDeDonnees();
  creerFenetre();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) creerFenetre();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (bd) bd.close();
});
