'use strict';

/* Prise de commande en salle depuis un telephone.
   Le poste de caisse reste le maitre : la salle ouvre une table, pose des
   plats et envoie les bons. Elle ne touche jamais ni la caisse ni le stock. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ouvrir: ouvrirBase } = require('../src/donnees/base');
const articles = require('../src/donnees/articles');
const utilisateurs = require('../src/donnees/utilisateurs');
const notes = require('../src/donnees/notes');
const { creerServeurSalle } = require('../src/principal/serveur-salle');

/** Un maquis minimal : un serveur, un plat, une biere. */
function maquis(reglages = {}) {
  const bd = ouvrirBase(':memory:');
  utilisateurs.creer(bd, {
    identifiant: 'awa', nom: 'Awa', motDePasse: 'MotDePasse1', role: 'caissier',
  });
  articles.creer(bd, {
    reference: 'POULET', designation: 'Poulet braise', prixUnitaire: 3000,
    tauxTva: 18, suiviStock: false,
  });
  articles.creer(bd, {
    reference: 'FLAG', designation: 'Flag', prixUnitaire: 1000, prixAchatPiece: 600,
    stock: 12, tauxTva: 18, categorie: 'Bieres',
  });
  const bons = [];
  const serveur = creerServeurSalle({
    bd,
    parametres: () => ({
      'restaurant.tables': 'Table 1-4',
      'restaurant.familles_bar': reglages.familiesBar ?? '',
    }),
    impression: {
      imprimerLignes: async (lignes) => {
        if (reglages.impressionCassee) throw new Error('Imprimante injoignable.');
        bons.push(lignes);
      },
    },
  });
  return { bd, serveur, bons };
}

/** Lance le serveur sur un port libre et rend de quoi l'interroger. */
async function enService(contexte) {
  const { port } = await contexte.serveur.ecouter(0);
  const appel = async (chemin, corps, jeton) => {
    const reponse = await fetch('http://127.0.0.1:' + port + chemin, {
      method: corps ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}),
      },
      body: corps ? JSON.stringify(corps) : undefined,
    });
    return { statut: reponse.status, entetes: reponse.headers, corps: await reponse.json() };
  };
  const entrer = async () => {
    const reponse = await appel('/api/connexion', { identifiant: 'awa', motDePasse: 'MotDePasse1' });
    return reponse.corps.valeur.jeton;
  };
  return { port, appel, entrer };
}

test('sans jeton valable, la salle ne voit rien', async () => {
  const contexte = maquis();
  const { appel } = await enService(contexte);
  try {
    const nu = await appel('/api/tables');
    assert.equal(nu.corps.ok, false);
    assert.match(nu.corps.erreur, /Session/i);

    const invente = await appel('/api/tables', null, 'jeton-invente');
    assert.equal(invente.corps.ok, false);
  } finally {
    await contexte.serveur.fermer();
  }
});

test('un mot de passe faux est refuse et laisse une trace', async () => {
  const contexte = maquis();
  const { appel } = await enService(contexte);
  try {
    const rate = await appel('/api/connexion', { identifiant: 'awa', motDePasse: 'faux' });
    assert.equal(rate.corps.ok, false);
    assert.equal(rate.statut, 200, 'les reponses suivent le meme format que les canaux');

    const traces = contexte.bd
      .prepare("SELECT COUNT(*) AS n FROM journal_audit WHERE action = 'connexion_refusee'")
      .get();
    assert.equal(traces.n >= 1, true);
  } finally {
    await contexte.serveur.fermer();
  }
});

test('le service ouvre une table, pose des plats et envoie le bon du bar', async () => {
  const contexte = maquis();
  const { appel, entrer } = await enService(contexte);
  try {
    const jeton = await entrer();

    const tables = await appel('/api/tables', null, jeton);
    assert.deepEqual(tables.corps.valeur.places.map((p) => p.libelle),
      ['Table 1', 'Table 2', 'Table 3', 'Table 4']);
    assert.equal(tables.corps.valeur.places.every((p) => !p.occupee), true);

    const note = (await appel('/api/table', { libelle: 'Table 2' }, jeton)).corps.valeur;
    assert.equal(note.libelle, 'Table 2');

    await appel('/api/note/' + note.id + '/ligne', { reference: 'POULET', quantite: 2 }, jeton);
    const garnie = (await appel('/api/note/' + note.id + '/ligne',
      { reference: 'FLAG', quantite: 3 }, jeton)).corps.valeur;
    assert.equal(garnie.totalTtc, 9000);
    // Seules les 3 bieres attendent un bon : il n'y a plus de bon de
    // cuisine, le serveur ne traverse plus la salle pour le poulet.
    assert.equal(garnie.aEnvoyer, 3, 'seules les boissons attendent le bon');

    const envoi = await appel('/api/note/' + note.id + '/envoyer', {}, jeton);
    assert.equal(envoi.corps.ok, true);
    assert.equal(contexte.bons.length, 1, 'un seul bon : celui du bar');

    const apres = (await appel('/api/note/' + note.id, null, jeton)).corps.valeur;
    assert.equal(apres.aEnvoyer, 0, 'rien ne part deux fois en cuisine');
  } finally {
    await contexte.serveur.fermer();
  }
});

test('les boissons partent au bar, les plats ne partent nulle part', async () => {
  const contexte = maquis({ familiesBar: 'Bieres' });
  const { appel, entrer } = await enService(contexte);
  try {
    const jeton = await entrer();
    const note = (await appel('/api/table', { libelle: 'Table 1' }, jeton)).corps.valeur;
    await appel('/api/note/' + note.id + '/ligne', { reference: 'POULET', quantite: 1 }, jeton);
    await appel('/api/note/' + note.id + '/ligne', { reference: 'FLAG', quantite: 1 }, jeton);
    await appel('/api/note/' + note.id + '/envoyer', {}, jeton);
    // Le poulet est deja decompte en matiere a la saisie : aucun papier
    // n'est necessaire, et le serveur reste en salle.
    assert.equal(contexte.bons.length, 1, 'un seul bon, celui du bar');
  } finally {
    await contexte.serveur.fermer();
  }
});

test('si l imprimante refuse, le bon du bar reste a envoyer', async () => {
  const contexte = maquis({ impressionCassee: true });
  const { appel, entrer } = await enService(contexte);
  try {
    const jeton = await entrer();
    const note = (await appel('/api/table', { libelle: 'Table 3' }, jeton)).corps.valeur;
    // Une boisson : c'est le seul cas ou un bon s'imprime encore.
    await appel('/api/note/' + note.id + '/ligne', { reference: 'FLAG', quantite: 1 }, jeton);

    const envoi = await appel('/api/note/' + note.id + '/envoyer', {}, jeton);
    assert.equal(envoi.corps.ok, false);

    const apres = (await appel('/api/note/' + note.id, null, jeton)).corps.valeur;
    assert.equal(apres.aEnvoyer, 1, 'un bon non imprime doit pouvoir repartir');
  } finally {
    await contexte.serveur.fermer();
  }
});

test('la salle ne touche ni la caisse ni le stock', async () => {
  const contexte = maquis();
  const { appel, entrer } = await enService(contexte);
  try {
    const jeton = await entrer();
    const note = (await appel('/api/table', { libelle: 'Table 4' }, jeton)).corps.valeur;
    await appel('/api/note/' + note.id + '/ligne', { reference: 'FLAG', quantite: 4 }, jeton);
    await appel('/api/note/' + note.id + '/envoyer', {}, jeton);

    assert.equal(articles.lireParReference(contexte.bd, 'FLAG').stock, 12,
      'le stock ne bouge qu a l encaissement, sur le poste de caisse');

    for (const route of ['/api/caisse/fermer', '/api/note/' + note.id + '/encaisser', '/api/stock']) {
      const refus = await appel(route, {}, jeton);
      assert.equal(refus.corps.ok, false, route + ' ne doit pas exister');
    }
  } finally {
    await contexte.serveur.fermer();
  }
});

test('deux appareils peuvent servir la meme table', async () => {
  const contexte = maquis();
  const { appel, entrer } = await enService(contexte);
  try {
    const premier = await entrer();
    const second = await entrer();
    assert.notEqual(premier, second, 'chaque appareil a son propre jeton');

    const note = (await appel('/api/table', { libelle: 'Table 1' }, premier)).corps.valeur;
    const reprise = (await appel('/api/table', { libelle: 'Table 1' }, second)).corps.valeur;
    assert.equal(reprise.id, note.id, 'on retrouve la note deja ouverte au lieu d en creer une autre');
  } finally {
    await contexte.serveur.fermer();
  }
});

test('le telephone recoit la carte et la page de salle', async () => {
  const contexte = maquis();
  const { port, appel, entrer } = await enService(contexte);
  try {
    const jeton = await entrer();
    const carte = (await appel('/api/catalogue', null, jeton)).corps.valeur;
    assert.equal(carte.some((a) => a.reference === 'POULET'), true);
    assert.equal(carte.some((a) => a.designation === 'Flag'), true);

    const page = await fetch('http://127.0.0.1:' + port + '/');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');

    const horsDossier = await fetch('http://127.0.0.1:' + port + '/../package.json');
    assert.notEqual(horsDossier.status, 200, 'rien hors du dossier de salle ne doit sortir');
  } finally {
    await contexte.serveur.fermer();
  }
});

test('le poste annonce son identite pour etre trouve par le telephone', async () => {
  const contexte = maquis();
  const { port, appel } = await enService(contexte);
  try {
    // Sans jeton : c'est ce qui permet a l'application Android de reconnaitre
    // la caisse parmi les machines du Wi-Fi.
    const sante = await appel('/api/sante');
    assert.equal(sante.corps.ok, true);
    assert.equal(sante.corps.valeur.application, 'ivoire-gestion-salle');

    // Mais elle ne doit rien reveler de l'entreprise ni des comptes.
    const texte = JSON.stringify(sante.corps);
    for (const secret of ['awa', 'POULET', 'jeton', 'motDePasse']) {
      assert.equal(texte.includes(secret), false, 'fuite dans /api/sante : ' + secret);
    }
    assert.equal(typeof port, 'number');
  } finally {
    await contexte.serveur.fermer();
  }
});

test('le serveur de salle ne depend d aucun paquet exterieur', () => {
  const source = fs
    .readFileSync(path.join(__dirname, '..', 'src', 'principal', 'serveur-salle.js'), 'utf8')
    .replace(/\r\n/g, '\n');
  for (const appel of source.match(/require\('([^']+)'\)/g) ?? []) {
    const cible = appel.slice(9, -2);
    assert.equal(cible.startsWith('node:') || cible.startsWith('.'), true,
      'dependance exterieure interdite : ' + cible);
  }
});

test('une note de salle reste une ardoise pour la caisse', async () => {
  const contexte = maquis();
  const { appel, entrer } = await enService(contexte);
  try {
    const jeton = await entrer();
    const note = (await appel('/api/table', { libelle: 'Table 2' }, jeton)).corps.valeur;
    await appel('/api/note/' + note.id + '/ligne', { reference: 'POULET', quantite: 1 }, jeton);

    const vues = notes.lister(contexte.bd);
    assert.equal(vues.some((n) => n.id === note.id), true,
      'le poste de caisse voit la table ouverte par le telephone');
  } finally {
    await contexte.serveur.fermer();
  }
});
