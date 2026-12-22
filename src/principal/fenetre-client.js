'use strict';

/*
 * Fenetre de l'ecran client, pour les caisses a double ecran.
 *
 * Elle s'ouvre en plein ecran sur le moniteur tourne vers l'acheteur, sans
 * cadre ni menu. Si un seul ecran est branche, elle ne s'ouvre pas : il ne
 * faut jamais recouvrir l'ecran du caissier.
 *
 * Debrancher ou rebrancher le deuxieme ecran en pleine journee est traite :
 * la fenetre suit, sans que personne ait a redemarrer la caisse.
 */

const path = require('node:path');
const { BrowserWindow, screen } = require('electron');

const metier = require('../metier/ecran-client');

let fenetre = null;
let dernierEtat = null;
let brancheEcoute = false;

function ouverte() {
  return Boolean(fenetre && !fenetre.isDestroyed());
}

/** Les ecrans branches, sous une forme que le metier sait trier. */
function ecransDisponibles() {
  try {
    return screen.getAllDisplays().map((e) => ({ id: e.id, bounds: e.bounds, taille: e.size }));
  } catch (_erreur) {
    return [];
  }
}

function ecranPrincipalId() {
  try {
    return screen.getPrimaryDisplay().id;
  } catch (_erreur) {
    return null;
  }
}

/** Ouvre, deplace ou ferme la fenetre selon les ecrans et le reglage. */
function appliquer(actif) {
  if (!actif) {
    fermer();
    return etat();
  }

  const cible = metier.choisirEcranClient(ecransDisponibles(), ecranPrincipalId());
  if (!cible) {
    // Un seul ecran : on attend qu'un deuxieme soit branche.
    fermer();
    return etat();
  }

  if (ouverte()) {
    poser(cible);
    return etat();
  }

  fenetre = new BrowserWindow({
    x: cible.bounds.x,
    y: cible.bounds.y,
    width: cible.bounds.width,
    height: cible.bounds.height,
    frame: false,
    fullscreen: true,
    skipTaskbar: true,
    focusable: false,          // un clic de l'acheteur ne vole pas la saisie
    // Blanc comme la page : sans cela l'ecran clignote en sombre a l'ouverture.
    backgroundColor: '#ffffff',
    title: 'Ecran client',
    webPreferences: {
      preload: path.join(__dirname, 'passerelle-client.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  fenetre.setMenuBarVisibility(false);
  // Rien ne s'ouvre depuis cette page, jamais.
  fenetre.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  fenetre.on('closed', () => { fenetre = null; });
  fenetre.webContents.once('did-finish-load', () => {
    if (dernierEtat) peindre(dernierEtat);
  });
  fenetre.loadFile(path.join(__dirname, '..', 'rendu', 'ecran-client.html')).catch(() => {
    fermer();
  });

  surveillerEcrans();
  return etat();
}

function poser(cible) {
  if (!ouverte()) return;
  try {
    fenetre.setFullScreen(false);
    fenetre.setBounds(cible.bounds);
    fenetre.setFullScreen(true);
  } catch (_erreur) {
    // Un ecran qui disparait pendant le deplacement : la surveillance repassera.
  }
}

/* Branche / debranche un ecran en pleine journee : la fenetre suit toute
   seule. On n'ecoute qu'une fois, meme si le reglage est bascule souvent. */
function surveillerEcrans() {
  if (brancheEcoute) return;
  brancheEcoute = true;
  const reagir = () => { if (ouverte() || dernierEtat) appliquer(true); };
  try {
    screen.on('display-added', reagir);
    screen.on('display-removed', () => { fermer(); reagir(); });
    screen.on('display-metrics-changed', reagir);
  } catch (_erreur) {
    brancheEcoute = false;
  }
}

/** Envoie a l'acheteur ce qu'il doit voir. Sans fenetre, on retient l'etat. */
function peindre(etatAffiche) {
  dernierEtat = etatAffiche;
  if (!ouverte()) return false;
  try {
    fenetre.webContents.send('ecranClient:peindre', etatAffiche);
    return true;
  } catch (_erreur) {
    return false;
  }
}

function fermer() {
  if (ouverte()) fenetre.destroy();
  fenetre = null;
}

function etat() {
  const ecrans = ecransDisponibles();
  return {
    ouvert: ouverte(),
    ecrans: ecrans.length,
    deuxiemeEcran: Boolean(metier.choisirEcranClient(ecrans, ecranPrincipalId())),
  };
}

module.exports = { appliquer, peindre, fermer, etat, ecransDisponibles };
