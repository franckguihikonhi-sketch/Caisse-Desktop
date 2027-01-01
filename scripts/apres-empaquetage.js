'use strict';

/*
 * Verrouillage de l'executable Windows, juste apres l'empaquetage.
 *
 * Un binaire Electron non verrouille peut etre detourne : lance avec la
 * variable ELECTRON_RUN_AS_NODE, il devient un interpreteur Node complet sur le
 * poste du client, avec les droits de l'utilisateur. Les « fuses » sont des
 * interrupteurs graves dans le binaire lui-meme : une fois eteints, ils ne se
 * rallument pas en ligne de commande.
 *
 * Ce script est appele par electron-builder (champ build.afterPack).
 */

const path = require('node:path');
const fs = require('node:fs');

const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

function cheminExecutable(contexte) {
  const nom = contexte.packager.appInfo.productFilename;
  switch (contexte.electronPlatformName) {
    case 'darwin':
      return path.join(contexte.appOutDir, nom + '.app', 'Contents', 'MacOS', nom);
    case 'win32':
      return path.join(contexte.appOutDir, nom + '.exe');
    default:
      return path.join(contexte.appOutDir, nom);
  }
}

module.exports = async function apresEmpaquetage(contexte) {
  const executable = cheminExecutable(contexte);
  if (!fs.existsSync(executable)) {
    throw new Error('Executable introuvable pour le verrouillage : ' + executable);
  }

  await flipFuses(executable, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: contexte.electronPlatformName === 'darwin',

    // Interdit de relancer l'application comme un simple Node.js.
    [FuseV1Options.RunAsNode]: false,
    // Les cookies du navigateur embarque sont chiffres sur le disque.
    [FuseV1Options.EnableCookieEncryption]: true,
    // NODE_OPTIONS ne peut plus injecter de code au demarrage.
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    // Plus de debogueur attachable avec --inspect sur le poste du client.
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // L'application ne se charge que depuis son archive asar signee par le build.
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });

  console.log('Fuses Electron appliques sur ' + path.basename(executable));
};
