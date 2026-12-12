'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const graphiques = require('../src/metier/graphiques');
const { ouvrir } = require('../src/donnees/base');
const tableauDeBord = require('../src/donnees/tableau-de-bord');

test('une serie vide ne trace rien et se signale', () => {
  const trace = graphiques.courbe([]);
  assert.equal(trace.vide, true);
  assert.equal(trace.trace, '');
});

test('la courbe place la plus grande valeur en haut et la plus petite en bas', () => {
  const trace = graphiques.courbe([
    { etiquette: 'lun', valeur: 0 },
    { etiquette: 'mar', valeur: 5000 },
    { etiquette: 'mer', valeur: 2500 },
  ]);

  assert.equal(trace.vide, false);
  assert.equal(trace.points.length, 3);
  assert.ok(trace.points[1].y < trace.points[2].y, 'la plus forte journee doit etre plus haut');
  assert.ok(trace.points[0].y > trace.points[2].y, 'la journee a zero doit etre la plus basse');
  assert.ok(trace.trace.startsWith('M'));
  assert.ok(trace.aire.endsWith('Z'));
});

test('tous les points restent dans le cadre du dessin', () => {
  const trace = graphiques.courbe([
    { etiquette: 'a', valeur: 12 }, { etiquette: 'b', valeur: 980000 }, { etiquette: 'c', valeur: 4 },
  ]);
  for (const point of trace.points) {
    assert.ok(point.x >= trace.cadre.gauche);
    assert.ok(point.x <= trace.cadre.largeur - trace.cadre.droite);
    assert.ok(point.y >= trace.cadre.haut);
    assert.ok(point.y <= trace.cadre.hauteur - trace.cadre.bas);
  }
});

test('une serie entierement a zero ne divise jamais par zero', () => {
  const trace = graphiques.courbe([{ etiquette: 'a', valeur: 0 }, { etiquette: 'b', valeur: 0 }]);
  assert.equal(trace.sommet, 1);
  for (const point of trace.points) assert.ok(Number.isFinite(point.y));
});

test('les barres sont proportionnelles et jamais invisibles', () => {
  const trace = graphiques.barres([
    { etiquette: 'Riz', valeur: 10000 },
    { etiquette: 'Eau', valeur: 5000 },
    { etiquette: 'Pain', valeur: 1 },
  ]);

  assert.equal(trace.barres.length, 3);
  assert.ok(trace.barres[0].largeur > trace.barres[1].largeur);
  assert.ok(Math.abs(trace.barres[1].largeur / trace.barres[0].largeur - 0.5) < 0.05);
  assert.ok(trace.barres[2].largeur >= 2, 'une toute petite valeur reste visible');
});

test('les etiquettes de jour sont raccourcies pour l axe', () => {
  assert.equal(graphiques.jourCourt('2026-09-21'), '21/09');
  assert.equal(graphiques.jourCourt(''), '');
});

test('la serie des ventes comble les journees sans vente', () => {
  const bd = ouvrir(':memory:');
  const serie = tableauDeBord.ventesParJour(bd, { date: '2026-09-21', jours: 7 });

  assert.equal(serie.length, 7);
  assert.equal(serie[0].date, '2026-09-15');
  assert.equal(serie[6].date, '2026-09-21');
  for (const point of serie) assert.equal(point.total, 0);
  bd.close();
});

test('le tableau de bord expose la serie prete a tracer', () => {
  const bd = ouvrir(':memory:');
  const donnees = tableauDeBord.lire(bd, { date: '2026-09-21' });
  assert.ok(Array.isArray(donnees.serieVentes));
  assert.equal(donnees.serieVentes.length, 14);
  bd.close();
});
