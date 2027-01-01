'use strict';

/* Rien ne doit sortir de l'ecran sans moyen d'y revenir.
   Deux pannes d'usage reelles sont a l'origine de ces regles : le bouton
   « Enregistrer » d'une fiche article hors de vue, puis les derniers onglets
   de la barre de gauche (« Fichier », « Reglages ») passes sous le bord bas
   sur un petit ecran. A chaque fois la reponse est la meme : la zone trop
   longue coulisse chez elle, les reperes fixes ne bougent pas. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'index.html'), 'utf8');

/** Dernier bloc de declarations pour un selecteur : c'est lui qui gagne. */
function reglesDe(selecteur) {
  const motif = new RegExp(
    '(?:^|\\n)[^\\n{}]*?' + selecteur.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
      '[^\\n{}]*\\{([^}]*)\\}', 'g');
  const trouves = [...CSS.matchAll(motif)].map((m) => m[1]);
  assert.ok(trouves.length > 0, 'aucune regle pour ' + selecteur);
  return trouves;
}

/** Le selecteur declare-t-il quelque part cette propriete avec cette valeur ? */
function declare(selecteur, propriete, valeur) {
  return reglesDe(selecteur).some((bloc) => {
    const ligne = new RegExp(propriete + '\\s*:\\s*([^;]+)');
    const trouve = bloc.match(ligne);
    return trouve && trouve[1].trim().startsWith(valeur);
  });
}

test('la barre de gauche coulisse, entete et pied restent en place', () => {
  // La barre elle-meme ne depasse pas la fenetre.
  assert.ok(declare('.barre-laterale', 'height', '100%'));
  assert.ok(declare('.barre-laterale', 'max-height', '100vh'));
  assert.ok(declare('.barre-laterale', 'overflow', 'hidden'));

  // Seule la liste des onglets coulisse.
  assert.ok(declare('.navigation', 'overflow-y', 'auto'),
    'la liste des onglets doit pouvoir coulisser');
  assert.ok(declare('.navigation', 'min-height', '0'),
    'sans min-height nul, une colonne flex refuse de coulisser');
  assert.ok(declare('.navigation', 'overscroll-behavior', 'contain'),
    'le defilement ne doit pas deborder sur la page');

  // Le compte connecte et la fermeture de session restent toujours visibles.
  assert.ok(declare('.pied-laterale', 'flex', '0 0 auto'),
    'le pied de la barre ne doit jamais partir au defilement');
  assert.ok(declare('.marque', 'flex', '0 0 auto'));
});

test('tous les onglets de la barre sont atteignables', () => {
  const barre = HTML.slice(HTML.indexOf('<nav class="navigation">'), HTML.indexOf('</nav>'));
  const onglets = [...barre.matchAll(/data-vue="([a-zA-Z]+)"/g)].map((m) => m[1]);
  assert.ok(onglets.length >= 13, 'la barre doit porter tous les onglets');
  // Les deux derniers sont ceux qui tombaient sous le bord de l'ecran.
  assert.ok(onglets.includes('fichier'), 'l onglet Fichier doit rester dans la barre');
  assert.ok(onglets.includes('reglages'));
  assert.ok(onglets.includes('utilisateurs'));
  for (const vue of onglets) {
    assert.ok(HTML.includes('id="vue-' + vue + '"'), 'ecran manquant pour l onglet ' + vue);
  }
});

test('le poste de vente garde son panneau d encaissement sous les yeux', () => {
  assert.ok(declare('.resultats', 'overflow-y', 'auto'),
    'la liste des plats coulisse');
  assert.ok(declare('.lignes-panier', 'overflow-y', 'auto'),
    'la note en cours coulisse');
  assert.ok(/#bouton-encaisser[^{]*\{[^}]*position:\s*sticky/.test(CSS),
    'le bouton d encaissement doit rester colle en bas');
  // La commande passe avant le pave de paiement : elle garde un plancher de
  // lignes visibles, sinon on ne relit plus ce qui a ete envoye en cuisine.
  assert.ok(/#vue-vente \.lignes-panier\s*\{[^}]*min-height:\s*1\d\dpx/.test(CSS),
    'la liste des plats commandes doit garder une hauteur minimale');
});

test('une fiche de saisie longue coulisse sans perdre ses boutons', () => {
  // Boite de dialogue : titre colle en haut, boutons colles en bas.
  assert.ok(declare('.boite', 'overflow-y', 'auto'));
  assert.ok(/\.boite h3\s*\{[^}]*position:\s*sticky/.test(CSS), 'le titre doit rester en haut');
  assert.ok(/\.boite \.actions\s*\{[^}]*position:\s*sticky/.test(CSS),
    'Enregistrer ne doit jamais sortir de l ecran');

  assert.ok(declare('.boite', 'touch-action', 'pan-y'),
    'un doigt doit pouvoir faire glisser la fiche');
});

test('une fiche ne contient pas de second ascenseur qui piege le doigt', () => {
  // Deux zones defilantes imbriquees : la molette restait prisonniere de la
  // liste des postes et on n'atteignait plus « Enregistrer ».
  assert.ok(declare('.ventilation', 'overflow', 'visible'),
    'la liste des postes ne doit pas defiler chez elle');
  assert.ok(!declare('.ventilation', 'max-height', 'min('),
    'elle n a plus de hauteur maximale : c est la fiche entiere qui coulisse');
  assert.ok(!declare('.ventilation', 'overscroll-behavior', 'contain'),
    'le defilement doit pouvoir passer a la fiche');
});

test('les panneaux d un ecran ne se laissent pas comprimer', () => {
  // Dans une colonne flex qui defile, un panneau retrecit par defaut et rogne
  // son contenu : les boutons de periode passaient sous le bord du panneau.
  assert.ok(/\.depenses-page > \*\s*\{[^}]*flex:\s*0 0 auto/.test(CSS),
    'chaque panneau doit garder sa hauteur naturelle');
  assert.ok(declare('.depenses-entete', 'overflow', 'visible'));
});

test('la repartition d une depense annonce ce qu elle attend', () => {
  // Une zone grise vide fait croire a un champ casse : elle doit porter un
  // texte et garder une hauteur minimale.
  const rendu = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'depenses.js'), 'utf8');
  assert.match(rendu, /vide-ventilation/, 'la zone vide doit afficher une explication');
  assert.match(rendu, /Tapez le montant remis/);
  assert.ok(/\.formulaire-depense \.ventilation\s*\{[^}]*min-height/.test(CSS),
    'la zone de repartition garde une hauteur minimale');
  assert.ok(/\.formulaire-depense \.ventilation > \*\s*\{[^}]*flex:\s*0 0 auto/.test(CSS),
    'aucune ligne ne doit etre ecrasee dans le cadre');
});

test('la fiche de depense est batie comme l ecran de vente', () => {
  // Cadre fixe, une seule zone qui coulisse au milieu, boutons toujours en bas.
  const rendu = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'depenses.js'), 'utf8');
  assert.match(rendu, /classe: 'corps-depense'/, 'les champs vivent dans une zone defilante');
  assert.ok(/\.boite:has\(\.formulaire-depense\)\s*\{[^}]*overflow:\s*hidden/.test(CSS),
    'le cadre lui-meme ne doit pas defiler');
  assert.ok(declare('.corps-depense', 'overflow-y', 'auto'));
  assert.ok(declare('.corps-depense', 'min-height', '0'),
    'sans min-height: 0 une colonne flex ne donne jamais d ascenseur');
  assert.ok(/\.formulaire-depense h3,\s*\.formulaire-depense \.actions\s*\{[^}]*flex:\s*0 0 auto/.test(CSS),
    'titre et boutons gardent leur place');
});

test('aucun ecran ne depasse la fenetre sans ascenseur', () => {
  assert.ok(/#ecran-application\s*\{[^}]*height:\s*100vh/.test(CSS));
  assert.ok(/body\s*\{\s*overflow:\s*hidden/.test(CSS));
  // Chaque vue qui n'organise pas elle-meme son defilement doit en recevoir un.
  const vues = [...HTML.matchAll(/id="vue-([a-zA-Z]+)"/g)].map((m) => m[1]);
  const servies = new Set([...CSS.matchAll(/#vue-([a-zA-Z]+)\.actif/g)].map((m) => m[1]));
  const oubliees = vues.filter((v) => v !== 'vente' && !servies.has(v));
  assert.deepEqual(oubliees, [], 'Ecrans sans defilement : ' + oubliees.join(', '));
});

test('une page qui defile n est pas comprimee a la hauteur de la fenetre', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  // Sur Windows le depot peut etre en CRLF : on compare sans les retours.
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8')
    .replace(/\s+/g, ' ');

  // .vue.actif est un flex en ligne : sans ces regles, les blocs de la page
  // retrecissent et leur contenu deborde derriere les cartes du haut.
  assert.ok(css.includes('#vue-stock.actif > .stock-page, #vue-achats.actif > .achats-page, '
    + '#vue-clients.actif > .clients-page { align-self: flex-start; }'));
  assert.ok(css.includes('.stock-page > *, .achats-page > *, .clients-page > * { flex: 0 0 auto; }'));

  // Les cartes de resume passent a la ligne au lieu d etre coupees.
  assert.ok(css.includes('.achats-entete { flex-wrap: wrap; }'));
});

test('le stock affiche un seul vocabulaire par ligne', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'stock.js'), 'utf8');

  // « 50 pieces » face a « 10 plats » sur la meme ligne : le libelle calcule
  // ailleurs ne doit plus court-circuiter le formatage local.
  assert.ok(!ecran.includes('article.stockLibelle ?? formaterStock(article.stock, article) }),'));
  assert.match(
    ecran.replace(/\s+/g, ' '),
    /classe: 'nombre montant stock-restant', texte: article\.suiviStock === false \? 'non suivi' : formaterStock\(article\.stock, article\)/
  );
  // Au maquis, l'ecran ne compte plus que des bouteilles : les plats n'ont
  // aucun stock, ce sont leurs matieres qui se comptent dans l'onglet Cuisine.
  assert.match(ecran, /estRestaurant\(\) \? 'Bouteilles en stock' : 'Pieces en stock'/);
});

test('les colonnes chiffrees du stock ne se coupent pas sur la pastille d etat', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'style.css'), 'utf8')
    .replace(/\s+/g, ' ');
  const ecran = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'stock.js'), 'utf8');

  // « 10 bouteilles » passait a la ligne et chevauchait « STOCK OK ».
  assert.ok(ecran.includes("classe: 'nombre seuil-stock'"));
  assert.ok(css.includes('.table-stock td.stock-restant, .table-stock td.seuil-stock, '
    + '.table-stock th:nth-child(4), .table-stock th:nth-child(5) { white-space: nowrap; }'));
  assert.ok(css.includes('.stock-tableau table { min-width: 980px; }'));
});

test('un plat sans suivi de stock n est jamais annonce en rupture', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'rendu', 'stock.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  // On n execute que les fonctions de classement : le reste du fichier parle au DOM.
  const tranche = source.slice(source.indexOf('  statut(article)'), source.indexOf('  afficher()'));
  const contexte = vm.createContext({});
  vm.runInContext(
    'globalThis.Stock = { recherche: "", filtre: "tous", articles: [],\n' + tranche + '\n};',
    contexte
  );
  const Stock = contexte.Stock;
  Stock.articles = [
    { reference: 'POULET', designation: 'Poulet braise', stock: 0, seuilAlerte: 0, suiviStock: false },
    { reference: 'FLAG', designation: 'Flag', stock: 0, seuilAlerte: 5, suiviStock: true },
    { reference: 'COCA', designation: 'Coca', stock: 3, seuilAlerte: 5, suiviStock: true },
    { reference: 'EAU', designation: 'Eau', stock: 40, seuilAlerte: 5, suiviStock: true },
  ];

  assert.equal(Stock.statut(Stock.articles[0]), 'nonSuivi');
  assert.equal(Stock.libelleStatut('nonSuivi'), 'Sans stock');
  assert.equal(Stock.statut(Stock.articles[1]), 'rupture');
  assert.equal(Stock.statut(Stock.articles[2]), 'alerte');
  assert.equal(Stock.statut(Stock.articles[3]), 'ok');

  // Le plat ne doit plus gonfler le compteur de ruptures.
  Stock.filtre = 'rupture';
  assert.deepEqual(Stock.articlesFiltres().map((a) => a.reference), ['FLAG']);
  Stock.filtre = 'nonSuivi';
  assert.deepEqual(Stock.articlesFiltres().map((a) => a.reference), ['POULET']);
});
