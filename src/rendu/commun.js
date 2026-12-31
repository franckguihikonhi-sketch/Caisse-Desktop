'use strict';

/* Outils partages par les quatre ecrans. Aucun acces au disque ni a la base :
   tout passe par window.caisse, le pont expose par le processus principal. */

const App = {
  utilisateur: null,
  logiciel: {
    nom: 'Ivoire-Gestion', version: '0.1.0',
    concepteur: 'Franck KONHI', titreConcepteur: 'Specialiste systeme de gestion, consultant SAGE',
  },
  boutique: null,
  parametres: {},
  roles: [],
  peut(permission) {
    return Boolean(this.utilisateur?.permissions?.includes(permission));
  },
  peutUn(permissions) {
    return permissions.some((permission) => this.peut(permission));
  },
};

const $ = (selecteur) => document.querySelector(selecteur);
const $$ = (selecteur) => [...document.querySelectorAll(selecteur)];

const formater = (montant) => window.caisse.calcul.formater(montant);

/* --- Vocabulaire selon le type d'activite -----------------------------------
   Dans un maquis on ne sert pas des « pieces », on sert des plats. Le mot
   change partout a l'ecran ; les donnees, elles, ne bougent pas d'un octet :
   l'unite reste « piece » en base, et revenir en mode boutique remet le
   vocabulaire d'avant. */

function estRestaurant() {
  return (typeof App !== 'undefined' ? App.parametres?.['activite.mode'] : null) === 'restaurant';
}

/** Le mot pour une unite vendue : « piece » en boutique, « plat » au maquis. */
function motPiece(quantite = 1, { majuscule = false } = {}) {
  const pluriel = Math.abs(Number(quantite) || 0) > 1;
  const racine = estRestaurant() ? 'plat' : 'piece';
  const mot = pluriel ? racine + 's' : racine;
  return majuscule ? mot[0].toUpperCase() + mot.slice(1) : mot;
}

/** Variante « piece(s) » utilisee dans les resumes chiffres. */
function motPieces() {
  return estRestaurant() ? 'plat(s)' : 'piece(s)';
}

/*
 * Au maquis, « piece » devient « plat » partout... sauf pour ce qui entre en
 * stock, qui est toujours une boisson. Un casier de 24 ne contient pas
 * 24 plats. Quand l'article est connu et que c'est une boisson, on compte donc
 * en bouteilles et en casiers.
 */
function libelleUnite(unite, quantite = 1, article = null) {
  // estBoisson vit dans app.js : en test unitaire, commun.js se charge seul.
  const boisson = article != null && estRestaurant()
    && typeof estBoisson === 'function' && estBoisson(article);
  if (unite === 'carton') {
    if (boisson) return Math.abs(quantite) > 1 ? 'casiers' : 'casier';
    return Math.abs(quantite) > 1 ? 'cartons' : 'carton';
  }
  if (boisson) return Math.abs(quantite) > 1 ? 'bouteilles' : 'bouteille';
  return motPiece(quantite);
}

function piecesParCarton(article) {
  const n = Number(article?.piecesParCarton ?? 1);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function facteurUnite(article, unite = 'piece') {
  return unite === 'carton' ? piecesParCarton(article) : 1;
}

function prixUnite(article, unite = 'piece') {
  if (unite === 'carton') {
    return article.prixCarton ?? (article.prixUnitaire * piecesParCarton(article));
  }
  return article.prixUnitaire;
}

function formaterStock(stockPieces, article) {
  const stock = Number(stockPieces ?? 0);
  const parCarton = piecesParCarton(article);
  if (parCarton <= 1) return stock + ' ' + libelleUnite('piece', Math.abs(stock), article);
  const cartons = Math.floor(Math.abs(stock) / parCarton);
  const pieces = Math.abs(stock) % parCarton;
  const morceaux = [];
  if (cartons > 0) morceaux.push(cartons + ' ' + libelleUnite('carton', cartons, article));
  if (pieces > 0 || morceaux.length === 0) morceaux.push(pieces + ' ' + libelleUnite('piece', pieces, article));
  return (stock < 0 ? '-' : '') + morceaux.join(' + ');
}

/**
 * Deroule une reponse {ok, valeur|erreur} des canaux. Une erreur metier remonte
 * comme une exception porteuse du message affichable.
 */
async function appeler(promesse) {
  const reponse = await promesse;
  if (!reponse.ok) throw new Error(reponse.erreur);
  return reponse.valeur;
}

function afficherMessage(element, texte, type = 'erreur') {
  element.textContent = texte;
  element.className = 'message ' + type + (texte ? ' visible' : '');
}

/** Construit un element sans passer par innerHTML : rien d'injectable. */
function creer(balise, options = {}, enfants = []) {
  const element = document.createElement(balise);
  if (options.classe) element.className = options.classe;
  if (options.texte !== undefined) element.textContent = options.texte;
  for (const [cle, valeur] of Object.entries(options.attributs ?? {})) {
    element.setAttribute(cle, valeur);
  }
  for (const [evenement, traitement] of Object.entries(options.sur ?? {})) {
    element.addEventListener(evenement, traitement);
  }
  for (const enfant of enfants) element.append(enfant);
  return element;
}

/**
 * Un portrait de compte : la photo importee si le compte en a une, sinon le
 * dessin choisi, sinon les initiales.
 *
 * La photo passe par une balise image et jamais par innerHTML : une base
 * copiee d'un autre poste ne doit pas pouvoir faire executer quoi que ce soit
 * a la caisse.
 */
function portraitDeCompte(compte, modeles = []) {
  const boite = creer('div', { classe: 'portrait' });
  const valeur = compte?.avatar;

  if (typeof valeur === 'string' && valeur.startsWith('data:image/')) {
    boite.classList.add('portrait-photo');
    boite.append(creer('img', {
      attributs: {
        src: valeur,
        alt: 'Photo de ' + (compte.nom ?? 'ce compte'),
        draggable: 'false',
      },
    }));
    return boite;
  }

  const modele = modeles.find((dessin) => dessin.id === valeur);
  if (modele) {
    boite.innerHTML = modele.svg;
    return boite;
  }

  boite.classList.add('sans-dessin');
  boite.append(creer('span', { texte: compte?.initiales || '?' }));
  return boite;
}

function vider(element) {
  while (element.firstChild) element.firstChild.remove();
}

/** Boite modale. Rend une promesse resolue a la fermeture. */
/**
 * Signale qu'il reste du contenu a lire en dessous, et le retire quand on
 * arrive en bas. Sans ce repere, un formulaire long passe pour fini.
 */
function marquerBoiteDefilante(boite) {
  const evaluer = () => {
    const reste = boite.scrollHeight - boite.clientHeight - boite.scrollTop;
    boite.classList.toggle('a-defiler', reste > 12);
    boite.classList.toggle('defilee', boite.scrollTop > 8);
  };
  boite.addEventListener('scroll', evaluer, { passive: true });
  // Le contenu peut grandir apres coup (photo chargee, champ ajoute).
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(evaluer).observe(boite);
  }
  requestAnimationFrame(evaluer);
}

function ouvrirBoite(construire, { fermeturePossible = true } = {}) {
  const voile = $('#voile');
  const boite = $('#boite');
  vider(boite);

  return new Promise((resoudre) => {
    const fermer = (valeur) => {
      voile.classList.remove('visible');
      document.removeEventListener('keydown', surEchappement);
      resoudre(valeur);
    };
    const surEchappement = (evenement) => {
      if (evenement.key === 'Escape' && fermeturePossible) fermer(null);
    };

    boite.append(construire(fermer));
    voile.classList.add('visible');
    document.addEventListener('keydown', surEchappement);

    // Un formulaire long se remplit en defilant : on repart toujours du haut,
    // et un champ refuse par le navigateur est ramene sous les yeux plutot
    // que signale hors de l'ecran.
    boite.scrollTop = 0;
    boite.addEventListener('invalid', (evenement) => {
      const champ = evenement.target;
      if (typeof champ.scrollIntoView === 'function') {
        champ.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, true);

    marquerBoiteDefilante(boite);

    const premier = boite.querySelector('input, select, button');
    if (premier) premier.focus();
  });
}

function confirmer(titre, texte, libelle = 'Confirmer') {
  return ouvrirBoite((fermer) =>
    creer('div', {}, [
      creer('h3', { texte: titre }),
      creer('p', { texte }),
      creer('div', { classe: 'actions' }, [
        creer('button', {
          classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(false) },
        }),
        creer('button', {
          classe: 'bouton danger', texte: libelle, sur: { click: () => fermer(true) },
        }),
      ]),
    ])
  );
}

/**
 * Annonce breve en haut de l'ecran de vente. Le caissier qui scanne regarde ses
 * articles, pas l'ecran : il lui faut un retour qui s'impose et s'efface seul.
 */
let effacementAnnonce = null;

function annoncer(texte, type = 'succes') {
  const zone = $('#annonce');
  if (!zone) return;
  clearTimeout(effacementAnnonce);
  zone.textContent = texte;
  zone.className = 'annonce ' + type + ' visible';
  effacementAnnonce = setTimeout(() => zone.classList.remove('visible'), 3500);
}

function heureDe(horodatage) {
  return String(horodatage).slice(11, 16);
}

/* Les libelles viennent du module metier : la caisse, le ticket et le
   journal doivent nommer Wave « Wave » exactement pareil. */
const LIBELLES_PAIEMENT = new Proxy({}, {
  get: (_, code) => (typeof code === 'string'
    ? (globalThis.Paiements?.libelle(code) ?? code)
    : undefined),
  has: () => true,
});
