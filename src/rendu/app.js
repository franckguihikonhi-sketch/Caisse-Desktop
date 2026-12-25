'use strict';

/* Point d'entree du rendu : etat de session, aiguillage entre les ecrans. */

const VUES = {
  tableauBord: { titre: 'Tableau de bord', module: () => TableauBord },
  vente: { titre: 'Vente', module: () => Vente },
  achats: { titre: 'Achats marchandises', module: () => Achats },
  depenses: { titre: 'Depenses de marche', module: () => Depenses },
  approPlats: { titre: 'Appro plats - stock de la cuisine', module: () => ApproPlats },
  benefices: { titre: 'Benefices par facture d achat', module: () => Benefices },
  clotures: { titre: 'Cloture de periode', module: () => Clotures },
  stock: { titre: 'Stock restant', module: () => Stock },
  articles: { titre: 'Articles', module: () => Articles },
  clients: { titre: 'Clients et credits', module: () => Clients },
  fournisseurs: { titre: 'Fournisseurs', module: () => Fournisseurs },
  journal: { titre: 'Caisse et journal', module: () => Journal },
  audit: { titre: 'Historique et audit', module: () => Audit },
  utilisateurs: { titre: 'Utilisateurs et droits d acces', module: () => Utilisateurs },
  fichier: { titre: 'Fichier - bases de donnees', module: () => Fichier },
  reglages: { titre: 'Reglages', module: () => Reglages },
};

/* --- Type d'activite ---------------------------------------------------------
   Un maquis et une boutique ne tiennent pas la meme caisse. Le mode choisi
   dans les reglages adapte le vocabulaire et les ecrans, sans jamais toucher
   aux donnees : revenir en arriere remet tout comme avant. */
function modeActivite() {
  return App.parametres['activite.mode'] === 'restaurant' ? 'restaurant' : 'boutique';
}

/* Familles servies au bar : ce sont les seules marchandises qui passent par le
   stock dans un maquis. Tout le reste (vivres, condiments, gaz) part en
   depense de marche. La liste est reglable dans Reglages. */
function famillesBar() {
  return String(App.parametres['restaurant.familles_bar'] ?? '')
    .split(',')
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);
}

/* La comparaison exacte faisait echouer des cas evidents : une « Biere »
   rangee au singulier, des « Boissons » avec accent ou un espace en trop ne
   retrouvaient pas leur famille, et la boisson disparaissait de l ecran
   d achat sans explication. On compare donc sur une forme reduite : sans
   accents, sans ponctuation, et sans le « s » du pluriel. */
function reduireFamille(nom) {
  const brut = String(nom ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return brut.endsWith('s') ? brut.slice(0, -1) : brut;
}

function estBoisson(article) {
  const famille = reduireFamille(article?.categorie);
  if (!famille) return false;
  return famillesBar().some((f) => reduireFamille(f) === famille);
}

function appliquerActivite() {
  const mode = modeActivite();
  document.body.dataset.activite = mode;
  const restaurant = mode === 'restaurant';
  const titre = $('.navigation button[data-vue="articles"] .libelle-menu');
  if (titre) titre.textContent = restaurant ? 'Carte' : 'Articles';
  VUES.articles.titre = restaurant ? 'Carte et produits' : 'Articles';
  // Au maquis on ne « vend » pas, on prend une commande : l'onglet le dit.
  const titreVente = $('.navigation button[data-vue="vente"] .libelle-menu');
  if (titreVente) titreVente.textContent = restaurant ? 'Commande' : 'Vente';
  VUES.vente.titre = restaurant ? 'Prise de commande' : 'Vente';
  // Au maquis, seules les boissons passent par le stock : l'onglet dit ce
  // qu'il contient vraiment.
  const titreAchats = $('.navigation button[data-vue="achats"] .libelle-menu');
  if (titreAchats) titreAchats.textContent = restaurant ? 'Boissons' : 'Achats';
  VUES.achats.titre = restaurant ? 'Boissons - achats et stock' : 'Achats marchandises';
  const recherche = $('#champ-recherche');
  if (recherche) {
    recherche.placeholder = restaurant
      ? 'Chercher un plat, une boisson, une famille'
      : 'Scanner un code-barres ou taper une reference';
  }
  // Libelles fixes du HTML : « piece » en boutique, « plat » au maquis.
  for (const marque of $$('[data-mot]')) {
    const pluriel = marque.dataset.mot.startsWith('pieces');
    const majuscule = marque.dataset.mot.endsWith('-maj');
    marque.textContent = motPiece(pluriel ? 2 : 1, { majuscule });
  }

  // Ecrans propres a un metier : les depenses de marche et l'appro des plats
  // n'ont de sens qu'au maquis. On masque l'onglet plutot que de le montrer
  // vide a une boutique.
  appliquerVisibiliteOnglets();
  for (const bouton of $$('.navigation button[data-restaurant="oui"]')) {
    if (!restaurant && bouton.classList.contains('actif')) ouvrirVue('tableauBord');
  }

  const enTete = $('#titre-vue');
  const actif = $('.navigation button.actif');
  if (enTete && actif && VUES[actif.dataset.vue]) enTete.textContent = VUES[actif.dataset.vue].titre;
}

function montrerEcran(nom) {
  for (const ecran of $$('.ecran')) ecran.classList.toggle('actif', ecran.id === 'ecran-' + nom);
}

/**
 * Un onglet s'affiche quand les DEUX conditions sont remplies : le role y
 * donne droit, et le metier le concerne.
 *
 * Les deux regles vivaient a deux endroits et s'ecrasaient l'une l'autre selon
 * l'ordre d'appel : un onglet de maquis apparaissait dans une boutique, et
 * l'appro des plats restait invisible au maquis. Une seule fonction, donc.
 */
function ongletVisible(bouton) {
  if (!vueAutorisee(bouton)) return false;
  if (bouton.dataset.restaurant === 'oui' && modeActivite() !== 'restaurant') return false;
  return true;
}

function appliquerVisibiliteOnglets() {
  for (const bouton of $$('.navigation button')) {
    bouton.hidden = !ongletVisible(bouton);
  }
}

function vueAutorisee(bouton) {
  const requis = (bouton.dataset.permission || '').split(',').map((p) => p.trim()).filter(Boolean);
  const unParmi = (bouton.dataset.permissionAny || '').split(',').map((p) => p.trim()).filter(Boolean);
  return (requis.length === 0 || requis.every((p) => App.peut(p))) &&
    (unParmi.length === 0 || App.peutUn(unParmi));
}

async function ouvrirVue(nom) {
  const boutonVue = $('.navigation button[data-vue="' + nom + '"]');
  if (boutonVue && !vueAutorisee(boutonVue)) {
    await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: 'Acces refuse' }),
      creer('p', { texte: "Votre role ne donne pas acces a cet ecran." }),
      creer('div', { classe: 'actions' }, [
        creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
      ]),
    ]));
    return;
  }

  for (const bouton of $$('.navigation button')) {
    bouton.classList.toggle('actif', bouton.dataset.vue === nom);
  }
  for (const vue of $$('.vue')) vue.classList.toggle('actif', vue.id === 'vue-' + nom);
  $('#titre-vue').textContent = VUES[nom].titre;
  vider($('#actions-vue'));
  // Le plan de salle vit dans l'entete, a cote du titre : il doit disparaitre
  // des qu'on quitte la prise de commande.
  const planEntete = $('#plan-salle-entete');
  if (planEntete) { vider(planEntete); planEntete.hidden = true; }

  try {
    await VUES[nom].module().activer();
  } catch (erreur) {
    await ouvrirBoite((fermer) =>
      creer('div', {}, [
        creer('h3', { texte: 'Ecran indisponible' }),
        creer('p', { texte: erreur.message }),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
        ]),
      ])
    );
  }
}

async function entrerDansApplication(utilisateur) {
  App.utilisateur = utilisateur;
  App.parametres = await appeler(window.caisse.parametres.lire());
  App.boutique = {
    nom: App.parametres['boutique.nom'],
    adresse: App.parametres['boutique.adresse'],
    telephone: App.parametres['boutique.telephone'],
    numeroContribuable: App.parametres['boutique.numeroContribuable'],
  };

  App.roles = App.roles.length ? App.roles : [];

  appliquerActivite();
  $('#nom-boutique').textContent = App.boutique.nom;
  $('#nom-utilisateur').textContent = utilisateur.nom;
  $('#role-utilisateur').textContent = utilisateur.roleLibelle || utilisateur.role;

  appliquerVisibiliteOnglets();

  montrerEcran('application');
  Vente.reinitialiser();
  await Verrouillage.preparer();
  const premiere = $$('.navigation button:not([hidden])')[0]?.dataset.vue || 'tableauBord';
  await ouvrirVue(premiere);
}

/* --- Verrouillage automatique -----------------------------------------------
   Une caisse laissee sans surveillance est une caisse ouverte a tous. Apres le
   delai regle, la session se ferme d'elle-meme et il faut ressaisir le mot de
   passe. Le compte a rebours repart au moindre geste. */
const Verrouillage = {
  minutes: 0,
  minuterie: null,

  async preparer() {
    try {
      const reglage = await appeler(window.caisse.session.verrouillage());
      this.minutes = Number(reglage.minutes) || 0;
    } catch (_erreur) {
      this.minutes = 0;
    }
    this.brancher();
    this.relancer();
  },

  brancher() {
    if (this.branche) return;
    this.branche = true;
    for (const evenement of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
      document.addEventListener(evenement, () => this.relancer(), { passive: true });
    }
  },

  relancer() {
    clearTimeout(this.minuterie);
    if (!this.minutes || !App.utilisateur) return;
    this.minuterie = setTimeout(() => this.verrouiller(), this.minutes * 60000);
  },

  arreter() {
    clearTimeout(this.minuterie);
    this.minuterie = null;
  },

  async verrouiller() {
    if (!App.utilisateur) return;
    this.arreter();
    try {
      await appeler(window.caisse.session.verrouiller());
    } catch (_erreur) {
      // Une session deja fermee n'a pas besoin d'etre verrouillee.
    }
    App.utilisateur = null;
    Vente.reinitialiser();
    montrerEcran('connexion');
    Connexion.reinitialiser();
    afficherMessage($('#erreur-connexion'), 'Session verrouillee apres ' + this.minutes + ' minutes sans activite.');
  },
};

async function demarrer() {
  // La caisse est un ecran tactile : les deux claviers doivent etre la des la
  // connexion, sinon on ne peut meme pas taper son mot de passe.
  if (typeof ClavierEcran !== 'undefined') ClavierEcran.installer();
  const etat = await appeler(window.caisse.session.etat());
  App.boutique = etat.boutique;
  App.roles = etat.roles ?? [];
  if (etat.logiciel) App.logiciel = etat.logiciel;
  for (const signature of $$('.signature-concepteur')) {
    vider(signature);
    signature.append(
      document.createTextNode('Concu et developpe par '),
      creer('b', { texte: App.logiciel.concepteur }),
      creer('span', { texte: App.logiciel.titreConcepteur }),
      creer('small', { texte: App.logiciel.nom + ' ' + App.logiciel.version })
    );
  }

  if (etat.premiereOuverture) {
    montrerEcran('accueil');
    return;
  }
  $('#titre-connexion').textContent = 'Ivoire-Gestion';
  montrerEcran('connexion');
  await Connexion.charger();
}

// --- Branchements ----------------------------------------------------------

$('#formulaire-administrateur').addEventListener('submit', async (evenement) => {
  evenement.preventDefault();
  const donnees = Object.fromEntries(new FormData(evenement.target));
  const erreur = $('#erreur-administrateur');

  if (donnees.motDePasse !== donnees.confirmation) {
    return afficherMessage(erreur, 'Les deux mots de passe ne sont pas identiques.');
  }
  try {
    const cree = await appeler(window.caisse.session.creerAdministrateur({
      nom: donnees.nom, identifiant: donnees.identifiant, motDePasse: donnees.motDePasse,
    }));
    await entrerDansApplication(cree);
  } catch (probleme) {
    afficherMessage(erreur, probleme.message);
  }
});

$('#formulaire-connexion').addEventListener('submit', async (evenement) => {
  evenement.preventDefault();
  const donnees = Object.fromEntries(new FormData(evenement.target));
  try {
    let utilisateur = await appeler(window.caisse.session.connexion(donnees));
    afficherMessage($('#erreur-connexion'), '');
    evenement.target.reset();
    Connexion.choisi = null;

    // Mot de passe livre avec le logiciel : on ne laisse pas entrer avant qu'il
    // soit remplace. La boite ne peut pas etre fermee sans changer.
    while (utilisateur.doitChangerMotDePasse) {
      const change = await Reglages.changerMotDePasse(utilisateur, { obligatoire: true });
      if (change) utilisateur = { ...utilisateur, doitChangerMotDePasse: false };
    }

    await entrerDansApplication(utilisateur);
  } catch (probleme) {
    afficherMessage($('#erreur-connexion'), probleme.message);
  }
});

$('#bouton-changer-compte').addEventListener('click', () => {
  Connexion.choisir(null);
});

$('#bouton-changer-mot-de-passe').addEventListener('click', () => {
  if (App.utilisateur) Reglages.changerMotDePasse(App.utilisateur);
});

$('#bouton-deconnexion').addEventListener('click', async () => {
  Verrouillage.arreter();
  await appeler(window.caisse.session.deconnexion());
  App.utilisateur = null;
  Vente.reinitialiser();
  montrerEcran('connexion');
  Connexion.reinitialiser();
});

for (const bouton of $$('.navigation button')) {
  bouton.addEventListener('click', () => ouvrirVue(bouton.dataset.vue));
  // Menu reduit : le libelle disparait, l'infobulle prend le relais.
  const libelle = bouton.querySelector('.libelle-menu');
  if (libelle && !bouton.title) bouton.title = libelle.textContent;
}

/* --- Menu principal repliable -----------------------------------------------
   Sur un petit ecran de caisse, la liste des ecrans mange la largeur utile.
   Le menu se reduit a ses icones et le choix est retenu d'une session a
   l'autre. */
const CLE_MENU_REDUIT = 'ivoire-gestion.menu-reduit';

function appliquerMenuReduit(reduit) {
  document.body.classList.toggle('menu-reduit', reduit);
  const bascule = $('#bouton-reduire-menu');
  if (!bascule) return;
  bascule.setAttribute('aria-expanded', reduit ? 'false' : 'true');
  bascule.title = reduit ? 'Afficher le menu' : 'Masquer le menu';
  bascule.setAttribute('aria-label', bascule.title);
}

function basculerMenu() {
  const reduit = !document.body.classList.contains('menu-reduit');
  appliquerMenuReduit(reduit);
  try {
    localStorage.setItem(CLE_MENU_REDUIT, reduit ? '1' : '0');
  } catch (_erreur) {
    // Un stockage indisponible ne doit pas empecher de replier le menu.
  }
}

$('#bouton-reduire-menu')?.addEventListener('click', basculerMenu);

// Ctrl+M : la main reste sur le clavier pendant l'encaissement.
document.addEventListener('keydown', (evenement) => {
  if (evenement.ctrlKey && !evenement.shiftKey && !evenement.altKey && evenement.key.toLowerCase() === 'm') {
    evenement.preventDefault();
    basculerMenu();
  }
});

try {
  appliquerMenuReduit(localStorage.getItem(CLE_MENU_REDUIT) === '1');
} catch (_erreur) {
  appliquerMenuReduit(false);
}

$('#formulaire-boutique').addEventListener('submit', (e) => Reglages.enregistrerBoutique(e));
$('#formulaire-impression').addEventListener('submit', (e) => Reglages.enregistrerImpression(e));
$('#formulaire-securite').addEventListener('submit', (e) => Reglages.enregistrerSecurite(e));
$('#formulaire-salle').addEventListener('submit', (e) => Reglages.enregistrerSalle(e));
$('#formulaire-ecran-client').addEventListener('submit', (e) => Reglages.enregistrerEcranClient(e));
$('#recherche-appro').addEventListener('input', (e) => {
  ApproPlats.filtre = e.target.value;
  ApproPlats.afficherTable();
});
$('#bouton-tester-impression').addEventListener('click', () => Reglages.testerImpression());
$('#bouton-aller-utilisateurs').addEventListener('click', () => ouvrirVue('utilisateurs'));
$('#bouton-tester-base-reseau').addEventListener('click', () => Reglages.testerBaseReseau());
$('#bouton-choisir-base-reseau').addEventListener('click', () => Reglages.choisirBaseReseau());
$('#bouton-base-locale').addEventListener('click', () => Reglages.retablirBaseLocale());
$('#bouton-sauvegarder-base').addEventListener('click', () => Reglages.sauvegarderBase());
$('#bouton-restaurer-base').addEventListener('click', () => Reglages.restaurerBase());
$('#bouton-exporter-csv').addEventListener('click', () => Reglages.exporterCsv());
$('#bouton-redemarrer-base').addEventListener('click', () => Reglages.redemarrerApplication());

Vente.initialiser();
demarrer();
