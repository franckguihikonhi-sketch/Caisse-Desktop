'use strict';

const GUIDE_UTILISATEUR = [
  {
    id: 'premier-demarrage',
    titre: 'Premier demarrage',
    resume: 'Ouvrir Ivoire-Gestion avec le compte standard, renseigner la boutique et creer les vrais utilisateurs.',
    motsCles: ['connexion', 'CIV', 'mot de passe', 'boutique', 'utilisateurs'],
    etapes: [
      'Connectez-vous avec l identifiant CIV et le mot de passe CIV lors de la premiere installation.',
      'Ouvrez Reglages, renseignez le nom, l adresse et le telephone de la boutique.',
      'Changez le mot de passe CIV, puis creez un compte pour chaque personne qui utilisera la caisse.',
      'Attribuez le bon role : administrateur, gerant, caissier, stock/achats ou comptable.',
    ],
    vigilance: [
      'Le compte CIV est seulement l acces de depart : chaque entreprise doit ensuite choisir son propre mot de passe.',
      'Ne partagez pas un compte entre plusieurs personnes si vous voulez un audit precis.',
    ],
    actions: [{ libelle: 'Ouvrir Reglages', vue: 'reglages', permissionAny: ['parametres:gerer', 'utilisateurs:gerer'] }],
  },
  {
    id: 'vente-caisse',
    titre: 'Vendre comme en caisse supermarket',
    resume: 'Ouvrir la caisse, scanner ou rechercher les articles, choisir piece/carton et encaisser sans stock negatif.',
    motsCles: ['vente', 'ticket', 'scanner', 'piece', 'carton', 'stock', 'caisse', 'clavier', 'tactile', 'chiffres', 'lettres'],
    etapes: [
      'Ouvrez la caisse du jour depuis l ecran Caisse si elle est fermee.',
      'Dans Vente, scannez un code-barres ou tapez une reference/designation.',
      'Choisissez l unite piece ou carton ; pour un article mixte, ajoutez une ligne carton et une ligne piece.',
      'Verifiez le panier, le client si vente a credit, puis validez le paiement.',
      'Imprimez le ticket ou sortez la facture PDF selon le besoin du client.',
      'Sur un ecran tactile sans clavier, les deux pastilles 123 et ABC au bord droit de l ecran ouvrent un pave de chiffres et un pave de lettres : touchez d abord la case a remplir, puis tapez. Ils fonctionnent dans tous les onglets et jusque dans les boites de saisie.',
    ],
    vigilance: [
      'Ivoire-Gestion relit les prix et le stock dans la base au moment de valider : aucun stock inexistant ne peut etre vendu.',
      'Une vente est refusee si la caisse journaliere est fermee.',
    ],
    actions: [
      { libelle: 'Aller a Vente', vue: 'vente', permission: 'vente:encaisser' },
      { libelle: 'Ouvrir Caisse', vue: 'journal', permission: 'caisse:journal' },
    ],
  },
  {
    id: 'articles-achats-stock',
    titre: 'Articles, achats et stock parfait',
    resume: 'Creer les articles, receptionner les achats fournisseur et garder le stock coherent en pieces et cartons.',
    motsCles: ['articles', 'achats', 'fournisseurs', 'stock', 'inventaire', 'carton', 'carte', 'format', 'plusieurs prix'],
    etapes: [
      'Creez d abord les articles avec reference, prix d achat, prix de vente, pieces par carton et seuil d alerte.',
      'Dans Achats, saisissez chaque facture fournisseur avec les lignes en pieces ou cartons.',
      'Le stock augmente automatiquement et la dette fournisseur est creee si l achat est a credit.',
      'Consultez Stock pour voir le restant par article et lancer un inventaire physique si necessaire.',
      'Pour une correction manuelle, indiquez toujours un motif clair : casse, comptage, erreur de reception.',
      'Un produit servi en plusieurs formats (APF petit, moyen, grand) se cree en une fiche par format, nommees APF - Petit, APF - Moyen, APF - Grand : chacune garde son prix et son stock, et la vente les regroupe sur une seule carte qui demande le format.',
    ],
    vigilance: [
      'Le stock interne est toujours tenu en pieces, meme si l achat ou la vente est en carton.',
      'Les corrections et inventaires sont historises pour retrouver qui a modifie le stock et pourquoi.',
      'Ne mettez jamais deux prix dans une seule fiche : le stock, le ticket et le benefice ne sauraient plus lequel compter. Une fiche par format, c est la regle.',
    ],
    actions: [
      { libelle: 'Articles', vue: 'articles', permission: 'articles:lire' },
      { libelle: 'Achats', vue: 'achats', permission: 'achats:lire' },
      { libelle: 'Stock', vue: 'stock', permission: 'stock:lire' },
    ],
  },
  {
    id: 'tables-salle',
    titre: 'Tables de la salle : occuper et liberer',
    resume: 'Voir toute la salle, ouvrir une table d un clic, et la liberer en encaissant.',
    motsCles: ['table', 'salle', 'note', 'addition', 'maquis', 'restaurant', 'liberer', 'occupee', 'partager'],
    etapes: [
      'Dans Reglages, ecrivez les tables de la salle : Table 1-12, Terrasse 1-4, Bar.',
      'Dans Vente, toutes les tables s affichent : vertes quand elles sont libres, rouges avec le montant quand elles sont occupees.',
      'Cliquez une table verte pour l ouvrir, ajoutez les plats et les boissons, puis envoyez le bon du bar. La cuisine, elle, est prevenue de vive voix : plus de papier, plus de trajet.',
      'Un client seul a une grande table n empeche personne de s asseoir : cliquez le petit + sur la table pour ouvrir une deuxieme addition, independante de la premiere.',
      'Une table partagee affiche le nombre de clients et le total de toutes leurs additions ; un clic dessus demande de quelle addition il s agit avant d ajouter la tournee.',
      'Quand les clients partent, ouvrez leur table et encaissez : la table repasse au vert quand la derniere addition est payee.',
      'S ils sont partis sans payer, utilisez Abandonner et donnez le motif : la table se libere sans rien vendre.',
    ],
    vigilance: [
      'Une table ne se libere que par l encaissement ou par un abandon motive : on ne peut pas la vider en douce.',
      'Plusieurs groupes peuvent partager une table, mais deux additions ne portent jamais le meme nom : la deuxieme devient Table 4 - Client 2, pour qu on sache a qui l apporter.',
      'Chaque groupe paie separement : encaisser l un ne libere pas la table de l autre.',
      'La pastille orange sur une table compte les boissons qui attendent encore de partir au bar.',
      'Laissez le reglage des tables vide si vous preferez ouvrir chaque table en tapant son nom.',
    ],
    actions: [
      { libelle: 'Vente', vue: 'vente', permission: 'vente:encaisser' },
      { libelle: 'Reglages', vue: 'reglages', permission: 'parametres:gerer' },
    ],
  },
  {
    id: 'credits-clients-fournisseurs',
    titre: 'Credits clients et dettes fournisseurs',
    resume: 'Suivre les creances clients, les plafonds de credit, les reglements et les dettes fournisseur.',
    motsCles: ['client', 'credit', 'creance', 'fournisseur', 'dette', 'reglement'],
    etapes: [
      'Creez une fiche client avant de vendre a credit et fixez son plafond autorise.',
      'Les ventes a credit alimentent automatiquement les creances ouvertes du client.',
      'Enregistrez les reglements clients depuis Clients & credits pour reduire les soldes.',
      'Les achats fournisseur a credit alimentent automatiquement les dettes fournisseur.',
      'Reglez les fournisseurs depuis l onglet Fournisseurs afin de garder les soldes justes.',
    ],
    vigilance: [
      'Une vente a credit est refusee si le plafond client est depasse.',
      'Les tickets de credit affichent les factures ouvertes du debiteur pour faciliter le suivi.',
    ],
    actions: [
      { libelle: 'Clients', vue: 'clients', permission: 'clients:lire' },
      { libelle: 'Fournisseurs', vue: 'fournisseurs', permission: 'fournisseurs:lire' },
    ],
  },
  {
    id: 'tableau-benefices',
    titre: 'Piloter le benefice proprietaire',
    resume: 'Lire le tableau de bord, les marges du jour/mois, la valeur du stock et le benefice par facture d achat.',
    motsCles: ['dashboard', 'tableau de bord', 'benefice', 'marge', 'profit', 'rentabilite'],
    etapes: [
      'Consultez le Tableau de bord pour voir ventes du jour, ventes du mois, benefice et encaisse.',
      'Surveillez le net credits : creances clients moins dettes fournisseurs.',
      'Controlez la valeur du stock au prix d achat, au prix de vente et la marge potentielle en rayon.',
      'Ouvrez Benefices pour choisir une facture d achat et voir le profit obtenu seulement sur les articles deja vendus.',
    ],
    vigilance: [
      'La marge utilise le prix d achat enregistre au moment de la vente pour garder un resultat coherent.',
      'Un article achete mais pas encore vendu ne cree pas de benefice dans le rapport par facture.',
    ],
    actions: [
      { libelle: 'Tableau de bord', vue: 'tableauBord', permission: 'dashboard:lire' },
      { libelle: 'Benefices', vue: 'benefices', permission: 'rapports:benefices' },
    ],
  },
  {
    id: 'cuisine-matieres',
    titre: 'Cuisine : les matieres, pas les plats',
    resume: 'Compter les poissons, les pondeuses, le cabri ; dire sur la fiche ce qu une portion consomme ; laisser la caisse decompter.',
    motsCles: ['cuisine', 'matiere', 'poisson', 'pondeuse', 'escargot', 'cabri', 'poulet', 'attieke', 'fiche', 'recette', 'choix', 'brochette', 'maquis', 'restaurant'],
    etapes: [
      'Un plat ne se stocke pas : ce qui se compte, ce sont les matieres achetees au marche.',
      'Onglet Cuisine, volet Matieres : cliquez Nouvelle matiere et creez poisson, pondeuse, escargot, cabri, attieke... en choisissant l unite (piece pour les poissons, kilo pour le cabri).',
      'Chaque matin, bouton Marche du jour : la quantite rentree et le prix paye. Le prix saisi devient la reference.',
      'Volet Fiches des plats : pour chaque plat, dites ce qu UNE portion consomme (1 poisson + 0,25 kg d attieke).',
      'Si un plat peut se faire avec plusieurs viandes - une brochette au cabri, au poulet ou au poisson - cochez « au choix » devant chacune. A la commande, la caisse demandera au serveur laquelle, et l addition precisera « Brochette (Cabri) ».',
      'A partir de la, la matiere sort de la reserve des que le serveur pose le plat sur l addition, et la colonne Gain affiche la vraie marge.',
      'Le soir, bouton Compter pour remettre le compteur sur ce qui reste vraiment, et Perte pour ce qui est avarie.',
    ],
    vigilance: [
      'Les plats restent toujours vendables : la caisse ne refuse jamais une commande parce que la matiere manque, car la cuisine se depanne souvent en cours de soiree.',
      'Une matiere affichee en Manquant veut dire qu il en est sorti plus qu il n en est entre : un achat n a pas ete saisi. Corrigez avec Compter.',
      'Un plat sans fiche ne retire rien du magasin : l ecran les signale en haut, ce sont eux a remplir en premier.',
      'Des que la fiche d un plat est remplie, la caisse lui retire tout stock : il n apparait plus dans l ecran Stock, il ne declenche plus d alerte de rupture, et il reste vendable en permanence. L ecran Stock ne compte plus que les boissons.',
      'Ne faites pas les deux a la fois : si vous remplissez les fiches, ne repassez pas le marche en depense matiere, sinon les vivres sont comptes deux fois.',
      'La matiere part a la COMMANDE, pas a l encaissement : le cuisinier prend le poisson quand le bon arrive. Retirer un plat de l addition, ou abandonner l addition, remet la viande en reserve.',
      'Pour un plat a plusieurs viandes, le cout matiere affiche est celui de la viande la plus chere : la marge annoncee est donc la plus prudente.',
      'Une sortie provoquee par une vente ne s annule pas dans Cuisine : on annule la vente.',
      'Les boissons ne sont pas ici : elles gardent Achats et Stock.',
    ],
    actions: [
      { libelle: 'Ouvrir Cuisine', vue: 'approPlats', permission: 'stock:lire' },
      { libelle: 'Ouvrir Articles', vue: 'articles', permission: 'articles:gerer' },
    ],
  },
  {
    id: 'depenses-marche',
    titre: 'Depenses de marche au maquis',
    resume: 'Suivre l argent remis pour le marche, le repartir par poste et surveiller le ratio matiere.',
    motsCles: ['depense', 'marche', 'vivres', 'ratio', 'matiere', 'ventilation', 'restaurant', 'maquis', 'syscohada'],
    etapes: [
      'Activez le mode restaurant dans Reglages : l onglet Depenses apparait alors dans la barre de gauche.',
      'Au depart du marche, cliquez sur Nouvelle depense et saisissez le montant remis.',
      'Ecrivez deux mots sur ce qui a ete achete : le logiciel repartit tout seul entre les postes.',
      'Corrigez la repartition si besoin, puis enregistrez : l argent sort de la caisse du jour.',
      'Le soir, regardez le ratio matiere : il dit si la cuisine coute trop cher.',
    ],
    vigilance: [
      'Les vivres n entrent pas en stock : ils partent en charge, car personne ne compte les tomates chaque soir.',
      'Une depense en especes exige une caisse ouverte, sinon le fond du soir ne tomberait pas juste.',
      'Un ratio matiere au-dessus de 45 % signale un achat trop cher, des portions trop larges ou une fuite.',
      'Une depense ne s efface pas : elle s annule avec un motif, et la trace reste.',
    ],
    actions: [
      { libelle: 'Ouvrir Depenses', vue: 'depenses', permission: 'achats:lire' },
      { libelle: 'Ouvrir Reglages', vue: 'reglages', permissionAny: ['parametres:gerer'] },
    ],
  },
  {
    id: 'securite-audit',
    titre: 'Securite, audit et actions critiques',
    resume: 'Comprendre les permissions, les motifs obligatoires et l historique complet des operations sensibles.',
    motsCles: ['audit', 'historique', 'roles', 'permissions', 'annulation', 'motif', 'securite'],
    etapes: [
      'Attribuez a chaque utilisateur uniquement le role dont il a besoin.',
      'Les annulations, retours, restaurations et corrections de stock demandent un motif obligatoire.',
      'Ouvrez Audit pour filtrer par action, utilisateur, periode ou mot-cle.',
      'Verifiez regulierement les annulations, changements de stock, sauvegardes/restaurations et connexions refusees.',
    ],
    vigilance: [
      'Masquer un bouton ne suffit pas : le processus principal refuse aussi toute action sans permission.',
      'Un motif court mais clair protege le proprietaire en cas de controle ou de litige.',
    ],
    actions: [{ libelle: 'Audit', vue: 'audit', permission: 'audit:lire' }],
  },
  {
    id: 'sauvegarde-reseau',
    titre: 'Sauvegarde, restauration et reseau local',
    resume: 'Sauvegarder la base, restaurer prudemment et utiliser un dossier partage pour plusieurs postes sans Internet.',
    motsCles: ['sauvegarde', 'restauration', 'reseau', 'partage', 'base', 'sqlite'],
    etapes: [
      'Dans Reglages, utilisez Sauvegarder la base avant une mise a jour ou un changement de poste.',
      'Pour restaurer, choisissez une sauvegarde et renseignez le motif obligatoire de restauration.',
      'Pour plusieurs postes dans la meme boutique, placez caisse.db dans un dossier partage Windows ou NAS.',
      'Utilisez Tester acces reseau pour verifier l ecriture, la lecture et l integrite SQLite du dossier partage.',
      'Si chaque entreprise est independante, gardez la base locale par defaut sur chaque poste.',
    ],
    vigilance: [
      'Le mode reseau local ne demande pas Internet mais exige que tous les postes voient le meme partage.',
      'Si le poste qui partage la base est eteint, les autres postes ne peuvent pas acceder a cette base partagee.',
    ],
    actions: [{ libelle: 'Reglages base', vue: 'reglages', permission: 'base:gerer' }],
  },
];

function texteSection(section) {
  return [
    section.titre,
    section.resume,
    ...(section.motsCles || []),
    ...(section.etapes || []),
    ...(section.vigilance || []),
  ].join(' ').toLowerCase();
}

function rechercherGuide(sections = GUIDE_UTILISATEUR, recherche = '') {
  const termes = String(recherche ?? '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (termes.length === 0) return sections;
  return sections.filter((section) => {
    const texte = texteSection(section);
    return termes.every((terme) => texte.includes(terme));
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GUIDE_UTILISATEUR, rechercherGuide };
}

if (typeof globalThis !== 'undefined') {
  globalThis.GUIDE_UTILISATEUR = GUIDE_UTILISATEUR;
  globalThis.rechercherGuideUtilisateur = rechercherGuide;
}
