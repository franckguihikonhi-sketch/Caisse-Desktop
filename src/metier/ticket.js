'use strict';

/**
 * Mise en forme du ticket de caisse pour une imprimante thermique 58 mm,
 * soit 32 caracteres par ligne. Fonction pure : elle rend un tableau de lignes
 * de texte, ce qui la rend verifiable sans imprimante ni fenetre.
 */

const { formater } = require('./monnaie');
const { libelleUnite } = require('./conditionnement');

const LARGEUR = 32;

function centrer(texte, largeur = LARGEUR) {
  const t = texte.slice(0, largeur);
  const marge = Math.max(0, Math.floor((largeur - t.length) / 2));
  return ' '.repeat(marge) + t;
}

function justifier(gauche, droite, largeur = LARGEUR) {
  const g = String(gauche);
  const d = String(droite);
  if (g.length + d.length + 1 > largeur) {
    return (g.slice(0, largeur - d.length - 1) + ' ' + d).slice(0, largeur);
  }
  return g + ' '.repeat(largeur - g.length - d.length) + d;
}

function separateur(caractere = '-') {
  return caractere.repeat(LARGEUR);
}

function dateLisible(iso) {
  const d = new Date(iso);
  const deuxChiffres = (n) => String(n).padStart(2, '0');
  return (
    deuxChiffres(d.getDate()) + '/' + deuxChiffres(d.getMonth() + 1) + '/' + d.getFullYear() +
    ' ' + deuxChiffres(d.getHours()) + ':' + deuxChiffres(d.getMinutes())
  );
}

/** Le mode de paiement, ecrit comme le client le comprend. */
const LIBELLES_PAIEMENT = {
  especes: 'Especes',
  wave: 'Wave',
  mtn: 'MTN Money',
  orange: 'Orange Money',
  mobile: 'Mobile money',
  carte: 'Carte bancaire',
  credit: 'A credit',
  cheque: 'Cheque',
  virement: 'Virement',
};

function libellePaiement(mode) {
  const code = String(mode ?? '').trim().toLowerCase();
  if (!code) return 'Paiement';
  return LIBELLES_PAIEMENT[code] ?? (code.charAt(0).toUpperCase() + code.slice(1));
}

function construireTicket({ boutique, vente }) {
  const lignes = [];
  const pousser = (t) => lignes.push(t);

  pousser(centrer(boutique.nom.toUpperCase()));
  if (boutique.adresse) pousser(centrer(boutique.adresse));
  if (boutique.telephone) pousser(centrer('Tel. ' + boutique.telephone));
  if (boutique.numeroContribuable) pousser(centrer('NCC ' + boutique.numeroContribuable));
  pousser(separateur('='));

  pousser(justifier('Ticket', vente.numero));
  pousser(justifier(dateLisible(vente.date), vente.caissier));
  if (vente.client) pousser(justifier('Client', vente.client.nom));
  pousser(separateur());

  for (const l of vente.panier.lignes) {
    pousser(l.designation.slice(0, LARGEUR));
    const unite = l.uniteVente && l.uniteVente !== 'piece'
      ? ' ' + libelleUnite(l.uniteVente, l.quantite)
      : '';
    const detail = l.quantite + unite + ' x ' + formater(l.prixUnitaire);
    pousser(justifier('  ' + detail, formater(l.totalTtc)));
    if (l.remisePourcent > 0) {
      pousser('  remise ' + l.remisePourcent + ' %');
    }
  }

  pousser(separateur());
  if (vente.panier.remise > 0) {
    pousser(justifier('Sous-total', formater(vente.panier.totalBrut)));
    pousser(justifier('Remise', '-' + formater(vente.panier.remise)));
  }
  pousser(justifier('TOTAL', formater(vente.panier.totalTtc)));

  /* Comment on a paye, et la monnaie rendue. Sans ces trois lignes, le client
     ne peut pas verifier sa monnaie et le caissier n'a aucune preuve de ce
     qu'il a rendu : c'est la premiere source de dispute au comptoir. */
  const paiement = vente.paiement ?? {};
  pousser(separateur());
  pousser(justifier('Regle en', libellePaiement(paiement.mode)));

  const recu = Number(paiement.montantRecu);
  if (Number.isFinite(recu) && recu > 0) {
    const du = Number(vente.montantNet ?? vente.panier.totalTtc) || 0;
    // On recalcule la monnaie plutot que de croire l'ecran : un ticket qui
    // ment sur le rendu est pire qu'un ticket muet.
    const rendu = Number.isFinite(Number(paiement.rendu))
      ? Number(paiement.rendu)
      : Math.max(0, recu - du);
    pousser(justifier('Montant remis', formater(recu)));
    pousser(justifier('Monnaie rendue', formater(rendu)));
  }

  const facturesCredit = vente.creditClient?.factures ?? [];
  if (facturesCredit.length > 0) {
    pousser(separateur());
    pousser('Factures a credit');
    for (const facture of facturesCredit) {
      pousser(justifier(facture.numero, formater(facture.solde)));
    }
    const totalCredit = vente.creditClient?.totalSolde ?? facturesCredit.reduce((s, f) => s + f.solde, 0);
    pousser(justifier('Dette totale', formater(totalCredit)));
  }
  pousser('');

  pousser(centrer('Merci de votre visite'));
  pousser(centrer('A bientot'));

  return lignes;
}

/** Vente factice servant au bouton « Imprimer un ticket de test » des reglages. */
function venteExemple() {
  return {
    numero: 'TEST-0001',
    date: new Date().toISOString(),
    caissier: 'Test',
    client: null,
    panier: {
      lignes: [
        {
          designation: 'Article de test', reference: 'TEST-1', uniteVente: 'piece',
          quantite: 2, prixUnitaire: 500, remisePourcent: 0, totalTtc: 1000,
        },
        {
          designation: 'Deuxieme article', reference: 'TEST-2', uniteVente: 'piece',
          quantite: 1, prixUnitaire: 1500, remisePourcent: 0, totalTtc: 1500,
        },
      ],
      totalBrut: 2500, remise: 0, totalHt: 2119, totalTva: 381, totalTtc: 2500,
    },
    paiement: { mode: 'especes', montantRecu: 5000, rendu: 2500 },
    montantNet: 2500,
  };
}

module.exports = { construireTicket, venteExemple, centrer, justifier, libellePaiement, LARGEUR };
