'use strict';

/**
 * Papiers de la salle : l'addition qu'on pose sur la table avant de payer, et
 * le bon qui part au bar.
 *
 * Fonctions pures : elles rendent des tableaux de lignes de texte pour une
 * imprimante thermique 58 mm (32 caracteres), donc verifiables sans
 * imprimante ni fenetre.
 */

const { formater } = require('./monnaie');
const { libelleUnite } = require('./conditionnement');
const { centrer, justifier, LARGEUR } = require('./ticket');

/** Familles servies au bar. Tout le reste part en cuisine. */
const FAMILLES_BAR_PAR_DEFAUT = [
  'bieres', 'biere', 'sucreries', 'sucrerie', 'boissons', 'boisson',
  'eaux', 'eau', 'vins', 'vin', 'alcools', 'alcool', 'cocktails', 'bar',
];

function separateur(caractere = '-') {
  return caractere.repeat(LARGEUR);
}

function dateLisible(iso) {
  const d = new Date(iso);
  const deux = (n) => String(n).padStart(2, '0');
  return deux(d.getDate()) + '/' + deux(d.getMonth() + 1) + '/' + d.getFullYear() +
    ' ' + deux(d.getHours()) + ':' + deux(d.getMinutes());
}

function listeFamilles(valeur) {
  const brut = String(valeur ?? '').trim();
  const source = brut ? brut.split(',') : FAMILLES_BAR_PAR_DEFAUT;
  return source.map((f) => String(f).trim().toLowerCase()).filter(Boolean);
}

/** Ou doit partir cette ligne : au bar ou en cuisine ? */
function destinationLigne(ligne, famillesBar) {
  const famille = String(ligne.categorie ?? '').trim().toLowerCase();
  return famille && famillesBar.includes(famille) ? 'bar' : 'cuisine';
}

/**
 * Addition provisoire. Ce n'est pas un recu : rien n'a encore ete encaisse,
 * et le papier le dit en toutes lettres pour qu'on ne le confonde jamais avec
 * le ticket de caisse.
 */
function construireAddition({ boutique, note }) {
  const lignes = [];
  const pousser = (t) => lignes.push(t);

  pousser(centrer(String(boutique?.nom ?? '').toUpperCase()));
  if (boutique?.adresse) pousser(centrer(boutique.adresse));
  if (boutique?.telephone) pousser(centrer('Tel. ' + boutique.telephone));
  pousser(separateur('='));
  pousser(centrer('ADDITION'));
  pousser(separateur('='));

  pousser(justifier(note.libelle, note.numero));
  pousser(justifier(dateLisible(note.ouverteLe), note.ouverteParNom ?? ''));
  pousser(separateur());

  for (const l of note.lignes) {
    // « Brochette (Cabri) » : le client doit retrouver ce qu'il a commande.
    pousser(String(nomServi(l)).slice(0, LARGEUR));
    const unite = l.uniteVente && l.uniteVente !== 'piece'
      ? ' ' + libelleUnite(l.uniteVente, l.quantite)
      : '';
    const detail = l.quantite + unite + ' x ' + formater(l.prixUnitaire);
    const total = Math.round(l.prixUnitaire * l.quantite * (1 - (l.remisePourcent ?? 0) / 100));
    pousser(justifier('  ' + detail, formater(total)));
    if (l.remisePourcent > 0) pousser('  remise ' + l.remisePourcent + ' %');
  }

  pousser(separateur());
  pousser(justifier('A PAYER', formater(note.totalTtc)));
  pousser('');
  pousser(centrer('Addition provisoire'));
  pousser(centrer('Ne fait pas office de recu'));

  return lignes;
}

/**
 * Le nom tel qu'il doit etre lu : avec la matiere retenue quand le plat en
 * proposait plusieurs.
 */
function nomServi(ligne) {
  if (ligne?.designationServie) return ligne.designationServie;
  if (ligne?.matiere) return ligne.designation + ' (' + ligne.matiere + ')';
  return ligne?.designation ?? '';
}

/**
 * Bon de bar. Seulement ce qui vient d'etre commande, sans aucun prix : le
 * barman n'a pas a connaitre l'addition.
 *
 * Il n'y a plus de bon de cuisine : le patron a juge que le trajet jusqu'a
 * la cuisine faisait perdre trop de temps au serveur. La cuisine est
 * prevenue de vive voix ; la caisse, elle, decompte deja la matiere des que
 * la commande est saisie, donc rien n'est perdu cote comptage. Le bar, lui,
 * est a cote de la caisse : son bon ne coute aucun deplacement et reste.
 */
function construireBons({ note, lignes, famillesBar } = {}) {
  const aEnvoyer = (lignes ?? []).filter((l) => l.quantite > 0);
  if (aEnvoyer.length === 0) return [];

  const familles = listeFamilles(famillesBar);
  const parPoste = new Map();
  for (const ligne of aEnvoyer) {
    const poste = destinationLigne(ligne, familles);
    if (!parPoste.has(poste)) parPoste.set(poste, []);
    parPoste.get(poste).push(ligne);
  }

  const bons = [];
  for (const poste of ['bar']) {
    const duPoste = parPoste.get(poste);
    if (!duPoste) continue;
    const texte = [];
    texte.push(centrer('BON DE BAR'));
    texte.push(separateur('='));
    texte.push(justifier(note.libelle, note.numero));
    texte.push(justifier(dateLisible(new Date().toISOString()), note.ouverteParNom ?? ''));
    texte.push(separateur());
    for (const l of duPoste) {
      const unite = l.uniteVente && l.uniteVente !== 'piece'
        ? ' ' + libelleUnite(l.uniteVente, l.quantite)
        : '';
      texte.push(justifier(String(nomServi(l)).slice(0, LARGEUR - 6), l.quantite + unite));
    }
    texte.push(separateur());
    texte.push(centrer('A servir'));
    bons.push({ poste, lignes: texte, articles: duPoste.length });
  }
  return bons;
}

module.exports = {
  construireAddition,
  construireBons,
  nomServi,
  destinationLigne,
  listeFamilles,
  FAMILLES_BAR_PAR_DEFAUT,
};
