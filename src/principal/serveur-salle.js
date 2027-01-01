'use strict';

/*
 * Serveur de salle : la prise de commande depuis un telephone.
 *
 * Le poste de caisse Windows reste le maitre. Il garde la base, l'imprimante
 * et la caisse. Les telephones du service ne font qu'une chose : ouvrir une
 * table, poser des articles dessus, envoyer le bon du bar. Rien n'est
 * encaisse depuis la salle, aucun stock ne sort : l'argent passe au comptoir,
 * comme avant.
 *
 * Volontairement petit : une poignee de routes JSON, aucune dependance, et le
 * serveur reste eteint tant que le patron ne l'allume pas dans les reglages.
 * Une caisse qui n'a pas besoin du reseau ne doit pas en ouvrir un.
 */

const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const utilisateurs = require('../donnees/utilisateurs');
const articlesDonnees = require('../donnees/articles');
const notesDonnees = require('../donnees/notes');
const audit = require('../donnees/audit');
const serviceSalle = require('../metier/service-salle');
const PlanSalle = require('../metier/plan-salle');

const P = utilisateurs.PERMISSIONS;

/** Une session de salle expire d'elle-meme : un telephone s'oublie sur une table. */
const DUREE_JETON_MS = 12 * 60 * 60 * 1000;
const TAILLE_CORPS_MAX = 64 * 1024;

function jsonReponse(reponse, code, valeur) {
  const corps = JSON.stringify(valeur);
  reponse.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(corps),
    'Cache-Control': 'no-store',
  });
  reponse.end(corps);
}

function lireCorps(requete) {
  return new Promise((resoudre, rejeter) => {
    let taille = 0;
    const morceaux = [];
    requete.on('data', (morceau) => {
      taille += morceau.length;
      // Un telephone n'envoie jamais un gros corps : au-dela, on coupe.
      if (taille > TAILLE_CORPS_MAX) {
        rejeter(new Error('Requete trop volumineuse.'));
        requete.destroy();
        return;
      }
      morceaux.push(morceau);
    });
    requete.on('end', () => {
      const texte = Buffer.concat(morceaux).toString('utf8').trim();
      if (!texte) return resoudre({});
      try {
        resoudre(JSON.parse(texte));
      } catch (_erreur) {
        rejeter(new Error('Donnees illisibles.'));
      }
    });
    requete.on('error', rejeter);
  });
}

/** Adresses sur lesquelles le telephone peut joindre ce poste. */
function adressesLocales(port) {
  const adresses = [];
  for (const cartes of Object.values(os.networkInterfaces())) {
    for (const carte of cartes ?? []) {
      if (carte.family === 'IPv4' && !carte.internal) {
        adresses.push('http://' + carte.address + ':' + port);
      }
    }
  }
  return adresses;
}

function creerServeurSalle({ bd, parametres = () => ({}), impression = null } = {}) {
  if (!bd) throw new Error('Le serveur de salle a besoin de la base.');

  const jetons = new Map();

  function oublierJetonsExpires() {
    const maintenant = Date.now();
    for (const [jeton, session] of jetons) {
      if (session.expireLe <= maintenant) jetons.delete(jeton);
    }
  }

  function connecter(identifiant, motDePasse) {
    const utilisateur = utilisateurs.authentifier(bd, identifiant, motDePasse);
    if (!utilisateur) {
      audit.enregistrer(bd, {
        action: 'connexion_refusee',
        entite: 'salle',
        resume: 'Telephone refuse pour ' + String(identifiant ?? '').trim(),
      });
      throw new Error('Identifiant ou mot de passe incorrect.');
    }
    // La salle prend des commandes : rien de plus, rien de moins.
    utilisateurs.exigerPermission(utilisateur, P.VENTE_ENCAISSER);
    if (utilisateur.doitChangerMotDePasse) {
      throw new Error('Changez d abord le mot de passe de ce compte sur le poste de caisse.');
    }
    const jeton = crypto.randomBytes(24).toString('hex');
    jetons.set(jeton, { utilisateur, expireLe: Date.now() + DUREE_JETON_MS });
    return { jeton, utilisateur: { id: utilisateur.id, nom: utilisateur.nom, role: utilisateur.role } };
  }

  function utilisateurDe(requete) {
    oublierJetonsExpires();
    const entete = String(requete.headers.authorization ?? '');
    const jeton = entete.startsWith('Bearer ') ? entete.slice(7).trim() : '';
    const session = jetons.get(jeton);
    if (!session) throw new Error('Session expiree. Reconnectez-vous.');
    session.expireLe = Date.now() + DUREE_JETON_MS;
    return session.utilisateur;
  }

  /** Le plan de salle, vu du telephone : tables libres et tables occupees. */
  function tables() {
    const ouvertes = notesDonnees.lister(bd, { statut: 'ouverte' });
    const declarees = PlanSalle.listerTables(parametres()['restaurant.tables']);
    return {
      places: PlanSalle.construirePlan({ tables: declarees, notes: ouvertes }),
      notes: ouvertes.map((n) => ({
        id: n.id, libelle: n.libelle, totalTtc: n.totalTtc,
        nombreArticles: n.nombreArticles, aEnvoyer: n.aEnvoyer,
      })),
    };
  }

  function catalogue() {
    return articlesDonnees.lister(bd, {})
      .filter((a) => a.actif !== false)
      .map((a) => ({
        reference: a.reference,
        designation: a.designation,
        prixUnitaire: a.prixUnitaire,
        categorie: a.categorie,
        suiviStock: a.suiviStock,
        stock: a.stock,
      }));
  }

  /** Les bons partent sur l'imprimante du poste de caisse, pas sur le telephone. */
  async function envoyerEnPreparation(id, utilisateur) {
    const note = notesDonnees.lire(bd, id);
    if (!note) throw new Error('Table introuvable.');
    const lignes = notesDonnees.lignesAEnvoyer(bd, id);
    if (lignes.length === 0) throw new Error('Rien a envoyer au bar : tout est deja servi.');

    const reglages = parametres();
    const bons = serviceSalle.construireBons({
      note, lignes, famillesBar: reglages['restaurant.familles_bar'],
    });
    if (impression) {
      for (const bon of bons) await impression.imprimerLignes(bon.lignes, reglages);
    }
    // Comme au comptoir : on ne marque qu'apres impression reussie, un bon
    // perdu doit pouvoir repartir.
    notesDonnees.marquerEnvoyees(bd, id);
    audit.enregistrer(bd, {
      utilisateur,
      action: 'envoi_preparation',
      entite: 'note_table',
      entiteId: id,
      resume: 'Envoi depuis la salle : ' + note.libelle,
    });
    return { postes: bons.map((b) => ({ poste: b.poste, articles: b.articles })) };
  }

  const routes = [
    // Carte d'identite du poste, sans jeton : c'est ce qui permet au telephone
    // de retrouver la caisse tout seul sur le Wi-Fi, sans qu'on tape une
    // adresse IP. Elle ne revele rien d'autre que le nom du logiciel.
    ['GET', /^\/api\/sante$/, async () => ({ application: 'ivoire-gestion-salle' })],
    ['POST', /^\/api\/connexion$/, async (_u, corps) => connecter(corps.identifiant, corps.motDePasse)],
    ['GET', /^\/api\/catalogue$/, async () => catalogue()],
    ['GET', /^\/api\/tables$/, async () => tables()],
    ['GET', /^\/api\/note\/(\d+)$/, async (_u, _c, [id]) => {
      const note = notesDonnees.lire(bd, Number(id));
      if (!note) throw new Error('Table introuvable.');
      return note;
    }],
    ['POST', /^\/api\/table$/, async (utilisateur, corps) => {
      const existante = notesDonnees.lister(bd, { statut: 'ouverte' }).find(
        (n) => String(n.libelle).trim().toLowerCase() === String(corps.libelle ?? '').trim().toLowerCase()
      );
      if (existante) return notesDonnees.lire(bd, existante.id);
      return notesDonnees.ouvrir(bd, { libelle: corps.libelle, utilisateurId: utilisateur.id });
    }],
    ['POST', /^\/api\/note\/(\d+)\/ligne$/, async (utilisateur, corps, [id]) =>
      notesDonnees.ajouterLigne(bd, Number(id), {
        reference: corps.reference,
        quantite: Number(corps.quantite) || 1,
        uniteVente: corps.uniteVente ?? 'piece',
        utilisateurId: utilisateur.id,
      })],
    ['POST', /^\/api\/note\/(\d+)\/envoyer$/, async (utilisateur, _c, [id]) =>
      envoyerEnPreparation(Number(id), utilisateur)],
  ];

  const serveur = http.createServer(async (requete, reponse) => {
    // Le telephone est sur le meme Wi-Fi : aucune page distante n'a d'affaire ici.
    reponse.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const chemin = new URL(requete.url, 'http://local').pathname;
      if (requete.method === 'GET' && (chemin === '/' || chemin === '/index.html')) {
        const page = fs.readFileSync(path.join(__dirname, '..', 'salle', 'index.html'));
        reponse.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return reponse.end(page);
      }
      if (requete.method === 'GET' && /^\/(salle\.js|salle\.css)$/.test(chemin)) {
        const fichier = fs.readFileSync(path.join(__dirname, '..', 'salle', chemin.slice(1)));
        reponse.writeHead(200, {
          'Content-Type': chemin.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
        });
        return reponse.end(fichier);
      }

      const route = routes.find(([methode, motif]) => methode === requete.method && motif.test(chemin));
      if (!route) return jsonReponse(reponse, 404, { ok: false, erreur: 'Route inconnue.' });

      const [, motif, traitement] = route;
      const parties = motif.exec(chemin).slice(1);
      const corps = requete.method === 'POST' ? await lireCorps(requete) : {};
      const libre = chemin === '/api/connexion' || chemin === '/api/sante';
      const utilisateur = libre ? null : utilisateurDe(requete);
      const valeur = await traitement(utilisateur, corps, parties);
      return jsonReponse(reponse, 200, { ok: true, valeur });
    } catch (erreur) {
      return jsonReponse(reponse, 200, { ok: false, erreur: erreur.message });
    }
  });

  return {
    serveur,
    jetons,
    connecter,
    tables,
    catalogue,
    envoyerEnPreparation,
    ecouter(port) {
      return new Promise((resoudre, rejeter) => {
        serveur.once('error', rejeter);
        serveur.listen(port, '0.0.0.0', () => {
          const reel = serveur.address().port;
          resoudre({ port: reel, adresses: adressesLocales(reel) });
        });
      });
    },
    fermer() {
      return new Promise((resoudre) => serveur.close(() => resoudre(true)));
    },
  };
}

module.exports = { creerServeurSalle, adressesLocales, DUREE_JETON_MS };
