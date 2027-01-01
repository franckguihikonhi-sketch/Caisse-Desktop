'use strict';

/*
 * Affichage tourne vers l'acheteur.
 *
 * Cette page ne demande rien et n'envoie rien : elle recoit l'etat du panier
 * du poste de caisse et le redessine. Tout passe par textContent, jamais par
 * innerHTML : rien de ce qui vient d'un libelle d'article ne peut s'executer.
 */

const $ = (selecteur) => document.querySelector(selecteur);

/** Montants a l'ivoirienne : 12 500 et non 12500. */
function formater(montant) {
  const n = Number(montant);
  return (Number.isFinite(n) ? Math.round(n) : 0)
    .toLocaleString('fr-FR')
    .replace(/\u202f|\u00a0/g, ' ');
}

function creerLigne(ligne) {
  const element = document.createElement('div');
  element.className = 'ligne';
  for (const [classe, texte] of [
    ['qte', 'x' + ligne.quantite],
    ['nom', ligne.libelle],
    ['prix', formater(ligne.total)],
  ]) {
    const part = document.createElement('span');
    part.className = classe;
    part.textContent = texte;
    element.appendChild(part);
  }
  return element;
}

function peindre(etat) {
  if (!etat) return;

  $('#enseigne').textContent = etat.boutique || 'Ivoire-Gestion';
  $('#accueil-titre').textContent = etat.accueil || 'Bienvenue';

  const vide = etat.vide !== false && (etat.lignes ?? []).length === 0;
  $('#accueil').hidden = !vide;
  $('#lignes').hidden = vide;
  $('#pied').hidden = vide;
  $('#compteur').textContent = vide
    ? ''
    : etat.nombreArticles + ' article' + (etat.nombreArticles > 1 ? 's' : '');

  const zone = $('#lignes');
  while (zone.firstChild) zone.removeChild(zone.firstChild);
  for (const ligne of etat.lignes ?? []) zone.appendChild(creerLigne(ligne));

  const masquees = $('#masquees');
  masquees.hidden = !etat.lignesMasquees;
  if (etat.lignesMasquees) {
    masquees.textContent = '+ ' + etat.lignesMasquees + ' article(s) plus haut';
  }

  $('#total').textContent = formater(etat.total);
  $('#bloc-recu').hidden = !(etat.mode === 'especes' && etat.recu > 0);
  $('#recu').textContent = formater(etat.recu);
  $('#bloc-rendu').hidden = etat.rendu === null || etat.rendu === undefined;
  $('#rendu').textContent = formater(etat.rendu ?? 0);
}

if (window.ecranClient?.surEtat) window.ecranClient.surEtat(peindre);
