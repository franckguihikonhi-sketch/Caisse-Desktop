'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/*
 * Pont de l'ecran client. Volontairement minuscule : la page tournee vers la
 * salle ne peut qu'ecouter ce que la caisse lui envoie. Elle n'a aucun moyen
 * de lire la base, d'imprimer, ni de rappeler le poste de caisse.
 */
contextBridge.exposeInMainWorld('ecranClient', {
  surEtat: (rappel) => {
    if (typeof rappel !== 'function') return;
    ipcRenderer.on('ecranClient:peindre', (_evenement, etat) => rappel(etat));
  },
});
