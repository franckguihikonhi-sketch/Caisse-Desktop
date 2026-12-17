'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculer } = require('../src/metier/panier');
const ticket = require('../src/metier/ticket');
const { construireTicket, justifier, LARGEUR } = ticket;

const BOUTIQUE = { nom: 'Chez Awa', adresse: 'Abidjan', telephone: '07 00 00 00 00' };

function ticketExemple(paiement = { mode: 'especes', montantRecu: 6000, rendu: 975 }) {
  const panier = calculer([
    { reference: 'SAV', designation: 'Savon de Marseille', prixUnitaire: 325, quantite: 3, tauxTva: 18 },
    { reference: 'RIZ', designation: 'Riz 5 kg', prixUnitaire: 4500, quantite: 1, tauxTva: 18, remisePourcent: 10 },
  ]);
  return construireTicket({
    boutique: BOUTIQUE,
    vente: { numero: 'V-20260828-0007', date: '2026-08-28T14:32:00', caissier: 'Awa', panier, paiement },
  });
}

test('aucune ligne ne depasse la largeur du rouleau', () => {
  for (const ligne of ticketExemple()) {
    assert.ok(ligne.length <= LARGEUR, 'ligne trop longue : ' + JSON.stringify(ligne));
  }
});

test('une designation trop longue est coupee, pas renvoyee a la ligne', () => {
  const long = justifier('x'.repeat(60), '1 000 F');
  assert.equal(long.length, LARGEUR);
  assert.ok(long.endsWith('1 000 F'));
});

test('le ticket porte le total et la remise, sans detail de taxes', () => {
  const texte = ticketExemple().join('\n');
  assert.match(texte, /TOTAL {2,}5 025 F/);
  assert.match(texte, /Remise {2,}-450 F/);
  // Le detail des taxes n'a rien a faire sur un ticket de maquis.
  assert.doesNotMatch(texte, /HT 18 %/);
  assert.doesNotMatch(texte, /TVA 18 %/);
  // Le reglement, lui, doit figurer : c'est ce qui permet de verifier sa monnaie.
  assert.match(texte, /Regle en {2,}Especes/);
  assert.match(texte, /Montant remis {2,}6 000 F/);
  assert.match(texte, /Monnaie rendue {2,}975 F/);
});

test('un reglement sans especes dit son mode, sans ligne de monnaie', () => {
  const carte = ticketExemple({ mode: 'carte' }).join('\n');
  assert.match(carte, /Regle en {2,}Carte bancaire/);
  assert.doesNotMatch(carte, /Monnaie rendue/, 'on ne rend pas de monnaie sur une carte');
  assert.doesNotMatch(carte, /Montant remis/);
});

test('le ticket credit porte les factures ouvertes du debiteur', () => {
  const panier = calculer([
    { reference: 'EAU', designation: 'Eau minerale', prixUnitaire: 300, quantite: 2, tauxTva: 0 },
  ]);
  const texte = construireTicket({
    boutique: BOUTIQUE,
    vente: {
      numero: 'V-20260922-0003',
      date: '2026-09-22T10:00:00',
      caissier: 'Awa',
      client: { nom: 'Client Pro' },
      panier,
      paiement: { mode: 'credit' },
      creditClient: {
        factures: [
          { numero: 'V-20260920-0001', solde: 1200 },
          { numero: 'V-20260922-0003', solde: 600 },
        ],
        totalSolde: 1800,
      },
    },
  }).join('\n');

  assert.match(texte, /Factures a credit/);
  assert.match(texte, /V-20260920-0001 {2,}1 200 F/);
  assert.match(texte, /V-20260922-0003 {2,}600 F/);
  assert.match(texte, /Dette totale {2,}1 800 F/);
});

test('le ticket dit comment on a paye, ce qui a ete remis et la monnaie rendue', () => {
  const vente = ticket.venteExemple();
  vente.paiement = { mode: 'especes', montantRecu: 5000, rendu: 2500 };
  const lignes = ticket.construireTicket({ boutique: { nom: 'Chez Kelly' }, vente });
  const texte = lignes.join('\n');

  assert.match(texte, /Regle en\s+Especes/);
  assert.match(texte, /Montant remis\s+5 000 F/);
  assert.match(texte, /Monnaie rendue\s+2 500 F/);
  // Les trois lignes arrivent apres le total, jamais avant.
  assert.ok(texte.indexOf('TOTAL') < texte.indexOf('Montant remis'));
});

test('la monnaie du ticket est recalculee, jamais recopiee de l ecran', () => {
  const vente = ticket.venteExemple();
  // L'ecran annonce un rendu absurde : le papier ne doit pas le relayer.
  vente.paiement = { mode: 'especes', montantRecu: 3000, rendu: undefined };
  const texte = ticket.construireTicket({ boutique: { nom: 'Chez Kelly' }, vente }).join('\n');
  assert.match(texte, /Monnaie rendue\s+500 F/, '3 000 F remis pour 2 500 F dus font 500 F');
});

test('un paiement sans especes affiche son mode sans parler de monnaie', () => {
  for (const [mode, attendu] of [['mobile', 'Mobile money'], ['carte', 'Carte bancaire'], ['credit', 'A credit']]) {
    const vente = ticket.venteExemple();
    vente.paiement = { mode };
    const texte = ticket.construireTicket({ boutique: { nom: 'Chez Kelly' }, vente }).join('\n');
    assert.ok(texte.includes(attendu), 'mode absent du ticket : ' + attendu);
    assert.ok(!texte.includes('Monnaie rendue'), 'pas de monnaie a rendre en ' + mode);
  }
});

test('la facture A4 porte aussi le remis et le rendu', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'principal', 'impression.js'), 'utf8');
  assert.match(source, /Montant remis/);
  assert.match(source, /Monnaie rendue/);
  assert.match(source, /libellePaiement\(vente\.paiement\?\.mode\)/);
});
