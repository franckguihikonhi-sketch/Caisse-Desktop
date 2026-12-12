'use strict';

/* L'apercu navigateur (npm run apercu) imite le logiciel sans Electron.
   Il a deja menti une fois : le bouton "Changer de table" ne faisait rien
   parce que le pont simule ignorait les notes, alors que le vrai logiciel
   marchait. Ce test interdit que cela se reproduise : tout ce que la
   passerelle annonce doit exister dans l'apercu, et les gestes de salle
   doivent reellement produire un resultat. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RACINE = path.join(__dirname, '..');
const SCRIPT = path.join(RACINE, 'scripts', 'apercu-navigateur.js');

/** Construit window.caisse exactement comme la page le recevrait. */
function montrerApercu() {
  // Le script rend son pont quand on le charge comme module : rien n'est servi,
  // rien n'ecoute, on evalue exactement le code que la page recevrait.
  const { pont } = require('../scripts/apercu-navigateur');

  const fenetre = {
    __avatars: require('../src/metier/avatars'),
    __graphiques: require('../src/metier/graphiques'),
    __politique: require('../src/metier/mot-de-passe'),
    __ventilation: require('../src/metier/ventilation'),
  };
  const bac = { window: fenetre, console, Intl, Date, Math, JSON, Promise };
  bac.globalThis = bac;
  vm.createContext(bac);
  vm.runInContext(pont, bac);
  assert.ok(fenetre.caisse, 'l apercu doit poser window.caisse');
  return fenetre.caisse;
}

/** Surface reellement annoncee a la page par la vraie passerelle. */
function surfacePasserelle() {
  const texte = fs.readFileSync(path.join(RACINE, 'src', 'principal', 'passerelle.js'), 'utf8');
  const surface = new Set();
  for (const famille of texte.matchAll(/^ {2}([a-zA-Z]+): \{([\s\S]*?)^ {2}\},/gm)) {
    for (const fonction of famille[2].matchAll(/^\s+([a-zA-Z]+):/gm)) {
      surface.add(famille[1] + '.' + fonction[1]);
    }
  }
  return surface;
}

const reussir = async (promesse, quoi) => {
  const reponse = await promesse;
  assert.equal(reponse.ok, true, quoi + ' a echoue : ' + reponse.erreur);
  return reponse.valeur;
};

test('l apercu expose tout ce que le logiciel annonce a l ecran', () => {
  const apercu = montrerApercu();
  const presentes = new Set();
  for (const [famille, fonctions] of Object.entries(apercu)) {
    for (const nom of Object.keys(fonctions)) presentes.add(famille + '.' + nom);
  }
  const manquantes = [...surfacePasserelle()].filter((nom) => !presentes.has(nom));
  assert.deepEqual(manquantes, [], 'Boutons morts dans l apercu : ' + manquantes.join(', '));
});

test('chaque fonction de l apercu repond, et repond comme le logiciel', async () => {
  const apercu = montrerApercu();
  // calcul et motDePasse sont des calculatrices pures, pas des canaux : elles
  // rendent une valeur et refusent une saisie absurde, comme dans le logiciel.
  for (const [famille, fonctions] of Object.entries(apercu)) {
    if (famille === 'calcul' || famille === 'motDePasse') continue;
    for (const [nom, fonction] of Object.entries(fonctions)) {
      if (typeof fonction !== 'function') continue;
      const reponse = await fonction({});
      if (reponse === undefined) continue; // calcul pur, pas un canal
      if (typeof reponse !== 'object' || reponse === null) continue;
      if (!('ok' in reponse)) continue;
      assert.equal(typeof reponse.ok, 'boolean', famille + '.' + nom + ' doit rendre ok booleen');
      if (reponse.ok === false) {
        assert.equal(typeof reponse.erreur, 'string',
          famille + '.' + nom + ' doit expliquer son refus en clair');
        assert.ok(reponse.erreur.length > 0);
      }
    }
  }
});

test('le service en salle fonctionne dans l apercu, changement de table compris', async () => {
  const { notes } = montrerApercu();
  const table = await reussir(notes.ouvrir({ libelle: 'Table 4' }), 'ouvrir une table');
  assert.equal(table.libelle, 'Table 4');

  const plats = await reussir(notes.lister({}), 'lister les tables');
  assert.ok(plats.some((n) => n.libelle === 'Table 4'));

  await reussir(notes.ajouterLigne({ id: table.id, reference: 'KED-POU', quantite: 2 }), 'ajouter un plat');
  await reussir(notes.ajouterLigne({ id: table.id, reference: 'BIE-33', quantite: 3 }), 'ajouter une boisson');
  const pleine = await reussir(notes.lire({ id: table.id }), 'relire la table');
  assert.equal(pleine.nombreArticles, 5);
  assert.ok(pleine.totalTtc > 0);

  // Le geste signale par l'exploitant.
  const deplacee = await reussir(notes.renommer({ id: table.id, libelle: 'Terrasse 2' }), 'changer de table');
  assert.equal(deplacee.libelle, 'Terrasse 2');
  assert.equal((await reussir(notes.lire({ id: table.id }), 'relire')).libelle, 'Terrasse 2');
  // Renommer vers son propre nom ne doit pas bloquer le serveur.
  await reussir(notes.renommer({ id: table.id, libelle: 'Terrasse 2' }), 'renommer a l identique');

  // Deux tables ne peuvent pas porter le meme nom.
  const voisine = await reussir(notes.ouvrir({ libelle: 'Table 9' }), 'ouvrir une seconde table');
  const collision = await notes.renommer({ id: voisine.id, libelle: 'Terrasse 2' });
  assert.equal(collision.ok, false);
  assert.match(collision.erreur, /deja/i);

  // Envoi en cuisine et au bar, puis encaissement.
  const envoi = await reussir(notes.envoyer({ id: table.id }), 'envoyer en cuisine');
  const postes = Object.fromEntries(envoi.postes.map((p) => [p.poste, p.articles]));
  assert.equal(postes.cuisine, 2);
  assert.equal(postes.bar, 3);
  assert.equal((await reussir(notes.lire({ id: table.id }), 'relire')).aEnvoyer, 0);

  const addition = await reussir(notes.addition({ id: table.id }), 'imprimer l addition');
  assert.ok(addition);
  const encaissee = await reussir(
    notes.encaisser({ id: table.id, paiement: { mode: 'especes', montantRecu: 50000 } }),
    'encaisser la table'
  );
  assert.ok(encaissee.vente);
});

test('les depenses de marche fonctionnent dans l apercu', async () => {
  const { depenses } = montrerApercu();
  const postes = await reussir(depenses.postes({}), 'lister les postes');
  assert.ok(postes.some((p) => p.code === 'vivres' && p.compte === '6022'));

  const surLibelle = await reussir(depenses.proposer({ montant: 12000, libelle: 'tomates et gombo' }), 'proposer');
  assert.equal(surLibelle.origine, 'libelle');
  assert.equal(surLibelle.lignes[0].poste, 'vivres');
  assert.equal(surLibelle.lignes.reduce((s, l) => s + l.montant, 0), 12000);

  const surHabitudes = await reussir(depenses.proposer({ montant: 10000, libelle: 'marche' }), 'proposer');
  assert.equal(surHabitudes.origine, 'habitudes');
  assert.equal(surHabitudes.lignes.reduce((s, l) => s + l.montant, 0), 10000);

  const fiche = await reussir(depenses.enregistrer({
    montant: 7000, libelle: 'charbon', lignes: [{ poste: 'energie', montant: 7000 }],
  }), 'enregistrer une depense');
  assert.equal(fiche.montant, 7000);

  const faux = await depenses.enregistrer({ montant: 5000, lignes: [{ poste: 'vivres', montant: 4000 }] });
  assert.equal(faux.ok, false, 'une ventilation qui ne tombe pas juste doit etre refusee');
  assert.match(faux.erreur, /tombe pas juste/);

  const ratio = await reussir(depenses.ratio({}), 'ratio matiere');
  assert.ok(ratio.ratio > 0);
  assert.ok(ratio.appreciation.length > 0);
  assert.ok((await reussir(depenses.parPoste({}), 'par poste')).total > 0);
  assert.equal((await depenses.annuler({ id: 'DEP-0001' })).ok, false, 'un motif reste obligatoire');
});

test('l apercu refuse clairement ce qu il ne peut pas faire sans Electron', async () => {
  const { bases } = montrerApercu();
  for (const geste of ['nouvelle', 'ouvrir', 'basculer']) {
    const reponse = await bases[geste]({});
    assert.equal(reponse.ok, false, 'bases.' + geste + ' ne doit pas faire semblant de reussir');
    assert.match(reponse.erreur, /install/i, 'le refus doit renvoyer vers le logiciel installe');
  }
});

test('l apercu est un serveur local sans dependance ni acces hors du dossier', () => {
  const source = fs.readFileSync(SCRIPT, 'utf8');
  const requis = [...source.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
  const externes = requis.filter((m) => !m.startsWith('node:') && !m.startsWith('.'));
  assert.deepEqual(externes, [], 'l apercu doit rester sans dependance : ' + externes.join(', '));
  // Seule adresse distante toleree : l'espace de noms SVG, qui n'est jamais appele.
  const adresses = [...source.matchAll(/https?:\/\/[^"'` )]+/g)].map((m) => m[0])
    .filter((a) => !a.startsWith('http://www.w3.org/') && !a.includes('localhost') && !a.includes('127.0.0.1'));
  assert.deepEqual(adresses, [], 'aucun appel a un service distant dans l apercu : ' + adresses.join(', '));
});
