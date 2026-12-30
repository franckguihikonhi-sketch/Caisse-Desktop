'use strict';

/* Defilement des boites de dialogue.
   Panne signalee par un client sur « Nouvelle boisson » : les formulaires
   longs etaient coupes en bas. Une regle de finition posait
   « overflow: hidden » sur .boite et annulait le defilement declare plus
   haut ; sur un petit ecran, le bouton Enregistrer devenait inatteignable. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const css = fs
  .readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8')
  .replace(/\r\n/g, '\n');

/**
 * Derniere valeur d'une propriete pour un selecteur donne : a specificite
 * egale, c'est la regle la plus basse dans le fichier qui l'emporte, donc
 * c'est elle qui decide de ce que voit le commercant.
 *
 * On enleve d'abord les commentaires : un bloc precede d'une explication ne
 * doit pas echapper a la verification.
 */
const cssNu = css.replace(/\/\*[\s\S]*?\*\//g, '');

function blocs(selecteur) {
  const trouves = [];
  let reste = cssNu;
  let position = 0;
  while (true) {
    const accolade = reste.indexOf('{', position);
    if (accolade === -1) break;
    const fin = reste.indexOf('}', accolade);
    if (fin === -1) break;
    const debut = Math.max(
      reste.lastIndexOf('}', accolade),
      reste.lastIndexOf('{', accolade - 1),
      reste.lastIndexOf(';', accolade)
    );
    const tete = reste.slice(debut + 1, accolade).trim();
    if (tete.split(',').map((part) => part.trim()).includes(selecteur)) {
      trouves.push(reste.slice(accolade + 1, fin));
    }
    position = fin + 1;
  }
  return trouves;
}

function valeurFinale(selecteur, propriete) {
  let valeur = null;
  for (const corps of blocs(selecteur)) {
    for (const decl of corps.matchAll(new RegExp('(?:^|;)\\s*' + propriete + '\\s*:\\s*([^;]+)', 'g'))) {
      valeur = decl[1].trim();
    }
  }
  return valeur;
}

test('une boite trop haute defile au lieu d etre coupee', () => {
  // Le piege : « overflow: hidden » ecrit plus bas gagnait sur
  // « overflow-y: auto » ecrit plus haut, a specificite egale.
  assert.equal(valeurFinale('.boite', 'overflow'), null,
    'aucune regle ne doit reposer « overflow » en bloc sur .boite');
  assert.equal(valeurFinale('.boite', 'overflow-y'), 'auto');
  // Horizontalement aussi : « hidden » a coupe la liste des matieres a la
  // commande et la derniere colonne de l'historique de cuisine, sans rien
  // laisser au caissier pour aller les chercher.
  assert.equal(valeurFinale('.boite', 'overflow-x'), 'auto');
});

test('la boite garde une hauteur maximale, sinon rien ne defile', () => {
  assert.match(valeurFinale('.boite', 'max-height') ?? '', /vh/);
});

test('les panneaux ordinaires gardent leur rognage', () => {
  // La correction ne doit pas transformer les panneaux de la page en zones
  // defilantes : seules les boites sont concernees.
  const depart = cssNu.indexOf('.panneau,\n.clients-panneau,');
  const groupe = cssNu.slice(depart, cssNu.indexOf('}', depart));
  assert.match(groupe, /overflow:\s*hidden/);
  assert.equal(groupe.includes('.boite'), false,
    '.boite ne doit plus faire partie du groupe rogne');
});

test('les boutons restent visibles pendant qu on remplit le formulaire', () => {
  assert.equal(valeurFinale('.boite .actions', 'position'), 'sticky');
  assert.equal(valeurFinale('.boite .actions', 'bottom'), '0');
  // Sans fond opaque, les champs defileraient en transparence sous les boutons.
  assert.match(valeurFinale('.boite .actions', 'background') ?? '', /fond-panneau/);
  assert.match(valeurFinale('.boite .actions', 'border-top') ?? '', /var\(--bord\)/);
});

test('le titre reste en haut pendant qu on descend dans le formulaire', () => {
  assert.equal(valeurFinale('.boite h3', 'position'), 'sticky');
  assert.equal(valeurFinale('.boite h3', 'top'), '0');
});

test('un ascenseur attrapable au doigt, sur un ecran de comptoir', () => {
  // « thin » donnait deux pixels : impossible a attraper au comptoir.
  assert.equal(valeurFinale('.boite', 'scrollbar-width'), 'auto');
  assert.match(cssNu, /\.boite::-webkit-scrollbar \{[^}]*width:\s*12px/);
  assert.match(cssNu, /\.boite::-webkit-scrollbar-thumb \{/);
});

test('les formulaires longs cites par le client sont bien des boites', () => {
  const sources = ['stock.js', 'achats.js', 'vente.js']
    .map((fichier) => fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', fichier), 'utf8'))
    .join('\n')
    .replace(/\r\n/g, '\n');
  // « Nouvelle boisson » et « Nouvel achat » passent par la meme fabrique de
  // boites : corriger .boite les corrige tous les deux.
  assert.match(sources, /Nouvel achat|Nouvelle depense|Nouvel article/);
  assert.match(sources, /ouvrirBoite|afficherBoite|boite\(/);
});
