'use strict';

const { jour } = require('../metier/horodatage');
const caisse = require('./caisse');
const metierCuisine = require('../metier/cuisine');
const clients = require('./clients');
const fournisseurs = require('./fournisseurs');
const achats = require('./achats');
const articles = require('./articles');
const depenses = require('./depenses');
const { lireParametres } = require('./base');
const { listeFamilles, destinationLigne } = require('../metier/service-salle');

function ventesDuJour(base, date = jour()) {
  const totaux = base.prepare(
    'SELECT COUNT(*) AS nombre, COALESCE(SUM(total_ttc), 0) AS total, ' +
      'COALESCE(SUM(CASE WHEN paiement_credit = 1 THEN total_ttc ELSE 0 END), 0) AS credit, ' +
      'COALESCE(SUM(CASE WHEN paiement_credit = 0 THEN total_ttc ELSE 0 END), 0) AS encaisse FROM ventes ' +
      'WHERE date(date_vente) = ? AND annulee = 0'
  ).get(date);
  const parMode = base.prepare(
    'SELECT CASE WHEN paiement_credit = 1 THEN \'credit\' ELSE COALESCE(canal_paiement, mode_paiement) END AS mode, ' +
      'COUNT(*) AS nombre, COALESCE(SUM(total_ttc), 0) AS total FROM ventes ' +
      'WHERE date(date_vente) = ? AND annulee = 0 GROUP BY mode'
  ).all(date);
  /* Plusieurs caissieres se relaient dans la journee. Le cumul du jour reste
     la vraie mesure de l'activite, mais la caissiere en poste veut savoir ce
     que SON service a fait : c'est ce qu'elle doit retrouver dans le tiroir.
     Caisse fermee, le service vaut zero - c'est tout l'objet de la cloture. */
  const session = caisse.ouverte(base);
  const service = base.prepare(
    'SELECT COUNT(*) AS nombre, COALESCE(SUM(total_ttc), 0) AS total, ' +
      'COALESCE(SUM(CASE WHEN paiement_credit = 1 THEN total_ttc ELSE 0 END), 0) AS credit, ' +
      'COALESCE(SUM(CASE WHEN paiement_credit = 0 THEN total_ttc ELSE 0 END), 0) AS encaisse ' +
      'FROM ventes WHERE date(date_vente) = ? AND annulee = 0 AND caisse_id = ?'
  ).get(date, session ? session.id : -1);

  return {
    ...totaux,
    parMode,
    service: {
      ouverte: Boolean(session),
      nombre: service.nombre,
      total: service.total,
      encaisse: service.encaisse,
      credit: service.credit,
    },
  };
}

/**
 * Serie des ventes des derniers jours, trous compris : un jour sans vente doit
 * apparaitre a zero, sinon la courbe ment sur l'activite.
 */
/**
 * Ce que l'onglet Cuisine raconte, resume en trois nombres.
 *
 * Une cuisine vide - maquis qui ne s'en sert pas - rend des zeros : la carte
 * ne s'affichera pas, inutile d'encombrer l'ecran.
 */
function cuisineResume(base) {
  try {
    const cuisine = require('./cuisine');
    const matieres = cuisine.listerMatieres(base);
    const { sansFiche } = cuisine.listerPlats(base);
    const r = metierCuisine.resume(matieres);
    return {
      matieres: r.total,
      epuisees: r.epuisees,
      bientot: r.bientot,
      valeurStock: r.valeurStock,
      platsSansFiche: sansFiche,
    };
  } catch (_erreur) {
    // Base ancienne sans tables de cuisine : le reste du tableau de bord
    // doit s'afficher quand meme.
    return { matieres: 0, epuisees: 0, bientot: 0, valeurStock: 0, platsSansFiche: 0 };
  }
}

function ventesParJour(base, { date = jour(), jours = 14 } = {}) {
  const nombre = Math.min(60, Math.max(2, Number(jours) || 14));
  const fin = new Date(String(date).slice(0, 10) + 'T12:00:00Z');
  const serie = [];
  const dates = [];
  for (let i = nombre - 1; i >= 0; i -= 1) {
    const d = new Date(fin.getTime() - i * 86400000);
    dates.push(d.toISOString().slice(0, 10));
  }

  const lignes = base.prepare(
    'SELECT date(date_vente) AS jour, COALESCE(SUM(total_ttc), 0) AS total, COUNT(*) AS tickets ' +
      'FROM ventes WHERE annulee = 0 AND date(date_vente) BETWEEN ? AND ? GROUP BY jour'
  ).all(dates[0], dates[dates.length - 1]);
  const parJour = new Map(lignes.map((l) => [l.jour, l]));

  for (const d of dates) {
    const trouve = parJour.get(d);
    serie.push({ date: d, total: trouve ? trouve.total : 0, tickets: trouve ? trouve.tickets : 0 });
  }
  return serie;
}

function bornesMois(date) {
  const jourTexte = String(date || jour()).slice(0, 10);
  return { debut: jourTexte.slice(0, 7) + '-01', fin: jourTexte };
}

function ventesPeriode(base, debut, fin) {
  return base.prepare(
    'SELECT COUNT(*) AS nombre, COALESCE(SUM(total_ttc), 0) AS total, ' +
      'COALESCE(SUM(CASE WHEN paiement_credit = 0 THEN total_ttc ELSE 0 END), 0) AS encaisse, ' +
      'COALESCE(SUM(CASE WHEN paiement_credit = 1 THEN total_ttc ELSE 0 END), 0) AS credit ' +
      'FROM ventes WHERE date(date_vente) BETWEEN ? AND ? AND annulee = 0'
  ).get(debut, fin);
}

function rentabilitePeriode(base, debut, fin) {
  const ventes = base.prepare(
    'SELECT COALESCE(SUM(lignes_vente.total_ttc), 0) AS chiffreAffaires, ' +
      'COALESCE(SUM(lignes_vente.prix_achat_unitaire * lignes_vente.quantite), 0) AS coutRevient, ' +
      'COALESCE(SUM(lignes_vente.marge_totale), 0) AS margeBrute FROM lignes_vente ' +
      'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      'WHERE date(ventes.date_vente) BETWEEN ? AND ? AND ventes.annulee = 0'
  ).get(debut, fin);

  const retours = base.prepare(
    'SELECT COALESCE(SUM(lignes_retour_client.total_ttc), 0) AS chiffreAffaires, ' +
      // Le cout d'achat des marchandises revenues doit sortir du cout, sinon
      // un retour fait baisser le chiffre d'affaires sans rendre sa mise.
      'COALESCE(SUM(CAST(ROUND(1.0 * COALESCE(lignes_vente.prix_achat_unitaire, 0) ' +
        '* lignes_retour_client.quantite) AS INTEGER)), 0) AS cout, ' +
      'COALESCE(SUM(CASE WHEN lignes_vente.quantite > 0 THEN ' +
        'CAST(ROUND(1.0 * lignes_vente.marge_totale * lignes_retour_client.quantite / lignes_vente.quantite) AS INTEGER) ' +
        'ELSE 0 END), 0) AS marge FROM lignes_retour_client ' +
      'JOIN retours_clients ON retours_clients.id = lignes_retour_client.retour_id ' +
      'JOIN lignes_vente ON lignes_vente.id = lignes_retour_client.ligne_vente_id ' +
      'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      "WHERE date(ventes.date_vente) BETWEEN ? AND ? AND ventes.annulee = 0 AND retours_clients.statut = 'valide'"
  ).get(debut, fin);

  const chiffreAffairesNet = Math.max(0, ventes.chiffreAffaires - retours.chiffreAffaires);
  const margeNette = ventes.margeBrute - retours.marge;
  const coutRevientNet = Math.max(0, ventes.coutRevient - retours.cout);
  const tauxMarge = chiffreAffairesNet > 0 ? Math.round((margeNette / chiffreAffairesNet) * 1000) / 10 : 0;
  return {
    chiffreAffaires: ventes.chiffreAffaires,
    chiffreAffairesNet,
    coutRevient: ventes.coutRevient,
    coutRevientNet,
    coutRetours: retours.cout,
    margeBrute: ventes.margeBrute,
    margeRetours: retours.marge,
    margeNette,
    tauxMarge,
  };
}

function valorisationStock(base) {
  const dernierPrixPiece = "(SELECT lignes_achat.prix_achat_unitaire FROM lignes_achat " +
    "JOIN achats ON achats.id = lignes_achat.achat_id " +
    "WHERE lignes_achat.article_id = articles.id AND lignes_achat.unite_achat = 'piece' " +
      "AND achats.statut = 'valide' " +
    "ORDER BY achats.date_achat DESC, achats.id DESC, lignes_achat.id DESC LIMIT 1)";
  const dernierPrixCarton = "(SELECT lignes_achat.prix_achat_unitaire FROM lignes_achat " +
    "JOIN achats ON achats.id = lignes_achat.achat_id " +
    "WHERE lignes_achat.article_id = articles.id AND lignes_achat.unite_achat = 'carton' " +
      "AND achats.statut = 'valide' " +
    "ORDER BY achats.date_achat DESC, achats.id DESC, lignes_achat.id DESC LIMIT 1)";
  const coutCarton = 'COALESCE(prix_achat_carton, ' + dernierPrixCarton + ')';
  const coutPiece = 'COALESCE(prix_achat_piece, ' + dernierPrixPiece + ', ' +
    'CASE WHEN ' + coutCarton + ' IS NOT NULL AND pieces_par_carton > 0 ' +
    'THEN CAST(ROUND(1.0 * ' + coutCarton + ' / pieces_par_carton) AS INTEGER) ELSE 0 END, 0)';
  const ligne = base.prepare(
    'SELECT COUNT(*) AS articlesActifs, COALESCE(SUM(stock), 0) AS unitesStock, ' +
      'COALESCE(SUM(stock * (' + coutPiece + ')), 0) AS valeurAchat, ' +
      'COALESCE(SUM(stock * prix_unitaire), 0) AS valeurVente, ' +
      'COALESCE(SUM(CASE WHEN COALESCE(suivi_stock, 1) = 1 AND seuil_alerte > 0 ' +
        'AND stock <= seuil_alerte THEN 1 ELSE 0 END), 0) AS articlesSousSeuil ' +
      // Un plat prepare a la demande n'a pas de rayon : son stock vaut 0 en
      // permanence. Le compter manquant afficherait « 5 articles en rupture »
      // sur une carte de maquis parfaitement servie.
      'FROM articles WHERE actif = 1'
  ).get();
  const margePotentielle = ligne.valeurVente - ligne.valeurAchat;
  const tauxPotentiel = ligne.valeurVente > 0
    ? Math.round((margePotentielle / ligne.valeurVente) * 1000) / 10
    : 0;
  return { ...ligne, margePotentielle, tauxPotentiel };
}

function rentabiliteDuJour(base, date = jour()) {
  const ventes = base.prepare(
    'SELECT COALESCE(SUM(lignes_vente.total_ttc), 0) AS chiffreAffaires, ' +
      'COALESCE(SUM(lignes_vente.prix_achat_unitaire * lignes_vente.quantite), 0) AS coutRevient, ' +
      'COALESCE(SUM(lignes_vente.marge_totale), 0) AS margeBrute FROM lignes_vente ' +
      'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      'WHERE date(ventes.date_vente) = ? AND ventes.annulee = 0'
  ).get(date);

  const retours = base.prepare(
    'SELECT COALESCE(SUM(lignes_retour_client.total_ttc), 0) AS chiffreAffaires, ' +
      'COALESCE(SUM(CASE WHEN lignes_vente.quantite > 0 THEN ' +
        'CAST(ROUND(1.0 * lignes_vente.marge_totale * lignes_retour_client.quantite / lignes_vente.quantite) AS INTEGER) ' +
        'ELSE 0 END), 0) AS marge FROM lignes_retour_client ' +
      'JOIN retours_clients ON retours_clients.id = lignes_retour_client.retour_id ' +
      'JOIN lignes_vente ON lignes_vente.id = lignes_retour_client.ligne_vente_id ' +
      'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      "WHERE date(ventes.date_vente) = ? AND ventes.annulee = 0 AND retours_clients.statut = 'valide'"
  ).get(date);

  const chiffreAffairesNet = Math.max(0, ventes.chiffreAffaires - retours.chiffreAffaires);
  const margeNette = ventes.margeBrute - retours.marge;
  const tauxMarge = chiffreAffairesNet > 0 ? Math.round((margeNette / chiffreAffairesNet) * 1000) / 10 : 0;

  return {
    chiffreAffaires: ventes.chiffreAffaires,
    chiffreAffairesNet,
    coutRevient: ventes.coutRevient,
    margeBrute: ventes.margeBrute,
    margeRetours: retours.marge,
    margeNette,
    tauxMarge,
  };
}

/* --- Resultat reel d'une periode --------------------------------------------
   La marge classique compare le prix de vente au prix d'achat de l'article.
   Elle ne vaut que pour ce qui passe par le stock : une biere achetee 650 et
   vendue 1000 laisse 350. Un plat, lui, n'a pas de prix d'achat : la cuisine
   achete des vivres au marche, en vrac, pour la journee entiere. Compter la
   totalite du prix du plat comme un benefice est donc faux.

   Le resultat se calcule autrement :
       chiffre d'affaires net
     - cout d'achat des marchandises vendues (les boissons sorties du stock)
     - depenses de marche de la periode (les neuf postes)
     = ce qui reste reellement a la maison.
*/
function partSansCoutAchat(base, debut, fin) {
  return base.prepare(
    'SELECT COALESCE(SUM(lignes_vente.total_ttc), 0) AS total FROM lignes_vente ' +
      'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      'WHERE date(ventes.date_vente) BETWEEN ? AND ? AND ventes.annulee = 0 ' +
      'AND COALESCE(lignes_vente.prix_achat_unitaire, 0) <= 0'
  ).get(debut, fin).total;
}

/**
 * Ce que la matiere des PLATS a coute, vu depuis les fiches de plat saisies
 * dans Cuisine : tant de poisson, tant d'attieke par portion.
 *
 * Ce montant et les depenses de marche paient la meme chose : les vivres. Les
 * retirer tous les deux du chiffre d'affaires ferait disparaitre le benefice
 * sans que personne comprenne pourquoi. On ne corrige rien ici, on mesure,
 * pour pouvoir prevenir.
 */
function coutMatierePlats(base, debut, fin) {
  const familles = listeFamilles(lireParametres(base)['restaurant.familles_bar']);
  const lignes = base.prepare(
    "SELECT COALESCE(articles.categorie, '') AS categorie, " +
      'COALESCE(SUM(lignes_vente.prix_achat_unitaire * lignes_vente.quantite), 0) AS cout ' +
      'FROM lignes_vente ' +
      'JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      'JOIN articles ON articles.id = lignes_vente.article_id ' +
      'WHERE date(ventes.date_vente) BETWEEN ? AND ? AND ventes.annulee = 0 ' +
      'AND COALESCE(lignes_vente.prix_achat_unitaire, 0) > 0 ' +
      'GROUP BY articles.categorie'
  ).all(debut, fin);

  return lignes
    .filter((l) => destinationLigne({ categorie: l.categorie }, familles) === 'cuisine')
    .reduce((somme, l) => somme + l.cout, 0);
}

function resultatPeriode(base, { du = jour(), au = null } = {}) {
  const debut = String(du).slice(0, 10);
  const fin = String(au ?? du).slice(0, 10);
  const rentabilite = rentabilitePeriode(base, debut, fin);
  const ventilation = depenses.parPoste(base, { du: debut, au: fin });
  const sansCout = partSansCoutAchat(base, debut, fin);

  // Les deux termes se lisent apres retours : sinon la bouteille rendue
  // disparait des recettes mais pese encore dans les achats.
  const chiffreAffaires = rentabilite.chiffreAffairesNet;
  const coutMarchandises = rentabilite.coutRevientNet;
  const resultat = chiffreAffaires - coutMarchandises - ventilation.total;
  const taux = chiffreAffaires > 0 ? Math.round((resultat / chiffreAffaires) * 1000) / 10 : 0;
  // Une marchandise saisie en achat ET en depense matiere est retiree deux
  // fois : le benefice affiche serait trop bas sans qu'on sache pourquoi.
  const doublons = depenses.doublonsMatiere(base, { du: debut, au: fin });
  // Meme piege, autre porte : la matiere des plats chiffree par les fiches de
  // Cuisine ET passee au marche. Les deux sortent du resultat, la cuisine est
  // payee deux fois.
  const coutPlats = coutMatierePlats(base, debut, fin);
  const matiereDeuxFois = coutPlats > 0 && ventilation.matiere > 0
    ? { coutPlats, depensesMatiere: ventilation.matiere }
    : null;

  return {
    du: debut,
    au: fin,
    chiffreAffaires,
    coutMarchandises,
    ventesSansCoutAchat: sansCout,
    doublonsMatiere: doublons.lignes,
    montantDoublons: doublons.montant,
    matiereDeuxFois,
    depenses: {
      total: ventilation.total,
      matiere: ventilation.matiere,
      fonctionnement: ventilation.autres,
      lignes: ventilation.lignes,
    },
    resultat,
    taux,
  };
}

/**
 * Le tableau de bord.
 *
 * `complet` dit si celui qui regarde a le droit de voir l'argent du
 * proprietaire. Une caissiere ne voit que les ventes du jour : son service,
 * la journee, les modes de paiement, les meilleures sorties. Le benefice, le
 * resultat, le mois et la valeur du magasin ne lui sont pas envoyes du tout -
 * on ne se contente pas de les cacher a l'ecran.
 */
function lire(base, { date = jour(), complet = true } = {}) {
  const ventesJour = ventesDuJour(base, date);
  const topArticles = base.prepare(
    'SELECT lignes_vente.designation, SUM(lignes_vente.quantite) AS quantite, SUM(lignes_vente.total_ttc) AS total ' +
      'FROM lignes_vente JOIN ventes ON ventes.id = lignes_vente.vente_id ' +
      'WHERE date(ventes.date_vente) = ? AND ventes.annulee = 0 ' +
      'GROUP BY lignes_vente.reference, lignes_vente.designation ORDER BY quantite DESC, total DESC LIMIT 5'
  ).all(date);

  if (!complet) {
    return {
      date,
      complet: false,
      // Elle doit pouvoir ouvrir et fermer sa caisse : cet etat-la reste.
      caisse: caisse.etat(base),
      ventes: ventesJour,
      topArticles,
    };
  }

  const stockBas = articles.sousLeSeuil(base).slice(0, 8);
  const rupture = base.prepare(
    'SELECT COUNT(*) AS n FROM articles WHERE actif = 1 AND stock <= 0 ' +
    'AND COALESCE(suivi_stock, 1) = 1'
  ).get().n;
  const clientsResume = clients.synthese(base);
  const fournisseursResume = fournisseurs.synthese(base);
  const mois = bornesMois(date);
  const ventesMois = ventesPeriode(base, mois.debut, mois.fin);
  const rentabiliteMois = rentabilitePeriode(base, mois.debut, mois.fin);
  const stockValorise = valorisationStock(base);

  return {
    date,
    complet: true,
    caisse: caisse.etat(base),
    ventes: ventesJour,
    rentabilite: rentabiliteDuJour(base, date),
    resultat: resultatPeriode(base, { du: date }),
    clients: clientsResume,
    fournisseurs: fournisseursResume,
    achats: achats.synthese(base, { date }),
    stock: { alertes: stockBas, rupture, valorisation: stockValorise },
    // L'onglet Cuisine tient la reserve de matieres : le tableau de bord doit
    // la refleter, sinon le patron croit son magasin plein alors que le
    // cuisinier n'a plus de poisson.
    cuisine: cuisineResume(base),
    proprietaire: {
      mois: {
        debut: mois.debut,
        fin: mois.fin,
        ventes: ventesMois.total,
        tickets: ventesMois.nombre,
        encaisse: ventesMois.encaisse,
        credit: ventesMois.credit,
        margeNette: rentabiliteMois.margeNette,
        tauxMarge: rentabiliteMois.tauxMarge,
      },
      resultatMois: resultatPeriode(base, { du: mois.debut, au: mois.fin }),
      stock: stockValorise,
      netCredits: clientsResume.solde - fournisseursResume.solde,
    },
    topArticles,
    serieVentes: ventesParJour(base, { date }),
  };
}

module.exports = {
  lire, ventesParJour, bornesMois, ventesPeriode, rentabilitePeriode, resultatPeriode, valorisationStock,
  coutMatierePlats,
};
