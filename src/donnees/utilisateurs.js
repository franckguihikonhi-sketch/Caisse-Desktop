'use strict';

const crypto = require('node:crypto');

/**
 * Les mots de passe ne sont jamais stockes : on garde un sel et l'empreinte
 * scrypt correspondante, et on compare en temps constant.
 */
const LONGUEUR_EMPREINTE = 64;
const politiqueMotDePasse = require('../metier/mot-de-passe');
const avatars = require('../metier/avatars');
const LONGUEUR_MIN_MOT_DE_PASSE = politiqueMotDePasse.LONGUEUR_MIN;

const PERMISSIONS = Object.freeze({
  DASHBOARD_LIRE: 'dashboard:lire',
  VENTE_ENCAISSER: 'vente:encaisser',
  VENTE_LIRE: 'vente:lire',
  VENTE_ANNULER: 'vente:annuler',
  VENTE_RETOUR: 'vente:retour',
  CAISSE_GERER: 'caisse:gerer',
  CAISSE_JOURNAL: 'caisse:journal',
  ARTICLES_LIRE: 'articles:lire',
  ARTICLES_GERER: 'articles:gerer',
  STOCK_LIRE: 'stock:lire',
  STOCK_MOUVEMENT: 'stock:mouvement',
  INVENTAIRE_GERER: 'inventaire:gerer',
  // Annuler un appro de cuisine refait le stock a l'envers : reserve au
  // patron, meme un gerant ne l'a pas.
  APPRO_ANNULER: 'appro:annuler',
  // Entrer la marchandise du marche en cuisine, et declarer une matiere
  // nouvelle : la caissiere le fait, c'est le travail du comptoir.
  CUISINE_ENTREE: 'cuisine:entree',
  // Rectifier un compteur de reserve - comptage, perte, correction. C'est
  // la seule ecriture qui peut faire DISPARAITRE de la marchandise sans
  // vente : le patron et le gestionnaire de stock, personne d'autre.
  CUISINE_CORRIGER: 'cuisine:corriger',
  CLIENTS_LIRE: 'clients:lire',
  CLIENTS_GERER: 'clients:gerer',
  CLIENTS_REGLER: 'clients:regler',
  FOURNISSEURS_LIRE: 'fournisseurs:lire',
  FOURNISSEURS_GERER: 'fournisseurs:gerer',
  FOURNISSEURS_REGLER: 'fournisseurs:regler',
  ACHATS_LIRE: 'achats:lire',
  ACHATS_GERER: 'achats:gerer',
  RAPPORTS_BENEFICES: 'rapports:benefices',
  RAPPORTS_EXPORTS: 'rapports:exports',
  AUDIT_LIRE: 'audit:lire',
  UTILISATEURS_GERER: 'utilisateurs:gerer',
  PARAMETRES_GERER: 'parametres:gerer',
  BASE_GERER: 'base:gerer',
});

const TOUTES_PERMISSIONS = Object.freeze(Object.values(PERMISSIONS));

const DEFINITIONS_ROLES = Object.freeze({
  administrateur: {
    code: 'administrateur',
    libelle: 'Administrateur',
    description: 'Acces total : donnees, comptes, sauvegardes, reseau, reglages et toutes les operations.',
    permissions: TOUTES_PERMISSIONS,
  },
  gerant: {
    code: 'gerant',
    libelle: 'Gerant',
    description: 'Pilote la boutique au quotidien : ventes, achats, stock, clients, fournisseurs, rapports et exports, sans comptes ni base systeme.',
    permissions: [
      PERMISSIONS.DASHBOARD_LIRE,
      PERMISSIONS.VENTE_ENCAISSER,
      PERMISSIONS.VENTE_LIRE,
      PERMISSIONS.VENTE_ANNULER,
      PERMISSIONS.VENTE_RETOUR,
      PERMISSIONS.CAISSE_GERER,
      PERMISSIONS.CAISSE_JOURNAL,
      PERMISSIONS.ARTICLES_LIRE,
      PERMISSIONS.ARTICLES_GERER,
      PERMISSIONS.STOCK_LIRE,
      PERMISSIONS.STOCK_MOUVEMENT,
      // Le gerant entre le marche, mais rectifier un compteur de reserve
      // reste au patron et au gestionnaire de stock, comme demande.
      PERMISSIONS.CUISINE_ENTREE,
      PERMISSIONS.INVENTAIRE_GERER,
      PERMISSIONS.CLIENTS_LIRE,
      PERMISSIONS.CLIENTS_GERER,
      PERMISSIONS.CLIENTS_REGLER,
      PERMISSIONS.FOURNISSEURS_LIRE,
      PERMISSIONS.FOURNISSEURS_GERER,
      PERMISSIONS.FOURNISSEURS_REGLER,
      PERMISSIONS.ACHATS_LIRE,
      PERMISSIONS.ACHATS_GERER,
      PERMISSIONS.RAPPORTS_BENEFICES,
      PERMISSIONS.RAPPORTS_EXPORTS,
      PERMISSIONS.AUDIT_LIRE,
    ],
  },
  caissier: {
    code: 'caissier',
    libelle: 'Caissier',
    description: 'Poste de caisse : vendre, ouvrir/fermer sa caisse, consulter le journal, creer/suivre les clients et encaisser les reglements clients.',
    permissions: [
      PERMISSIONS.DASHBOARD_LIRE,
      PERMISSIONS.VENTE_ENCAISSER,
      PERMISSIONS.VENTE_LIRE,
      PERMISSIONS.CAISSE_GERER,
      PERMISSIONS.CAISSE_JOURNAL,
      PERMISSIONS.ARTICLES_LIRE,
      PERMISSIONS.STOCK_LIRE,
      // Elle entre le marche du jour en cuisine et declare une matiere
      // nouvelle, mais elle ne rectifie jamais un compteur de reserve.
      PERMISSIONS.CUISINE_ENTREE,
      PERMISSIONS.CLIENTS_LIRE,
      PERMISSIONS.CLIENTS_GERER,
      PERMISSIONS.CLIENTS_REGLER,
    ],
  },
  stock: {
    code: 'stock',
    libelle: 'Stock / achats',
    description: 'Reception marchandise : articles, stock, fournisseurs, achats et retours fournisseur, sans encaissement client.',
    permissions: [
      PERMISSIONS.DASHBOARD_LIRE,
      PERMISSIONS.ARTICLES_LIRE,
      PERMISSIONS.ARTICLES_GERER,
      PERMISSIONS.STOCK_LIRE,
      PERMISSIONS.STOCK_MOUVEMENT,
      PERMISSIONS.CUISINE_ENTREE,
      PERMISSIONS.CUISINE_CORRIGER,
      PERMISSIONS.INVENTAIRE_GERER,
      PERMISSIONS.FOURNISSEURS_LIRE,
      PERMISSIONS.FOURNISSEURS_GERER,
      PERMISSIONS.ACHATS_LIRE,
      PERMISSIONS.ACHATS_GERER,
    ],
  },
  comptable: {
    code: 'comptable',
    libelle: 'Comptable',
    description: 'Suivi financier : journal, creances, dettes, reglements, benefices et exports, sans modifier le stock ni vendre.',
    permissions: [
      PERMISSIONS.DASHBOARD_LIRE,
      PERMISSIONS.VENTE_LIRE,
      PERMISSIONS.CAISSE_JOURNAL,
      PERMISSIONS.ARTICLES_LIRE,
      PERMISSIONS.STOCK_LIRE,
      PERMISSIONS.CLIENTS_LIRE,
      PERMISSIONS.CLIENTS_GERER,
      PERMISSIONS.CLIENTS_REGLER,
      PERMISSIONS.FOURNISSEURS_LIRE,
      PERMISSIONS.FOURNISSEURS_REGLER,
      PERMISSIONS.RAPPORTS_BENEFICES,
      PERMISSIONS.RAPPORTS_EXPORTS,
      PERMISSIONS.AUDIT_LIRE,
    ],
  },
});

const ORDRE_ROLES = Object.freeze(['administrateur', 'gerant', 'caissier', 'stock', 'comptable']);

const ACCES_STANDARD = Object.freeze({
  identifiant: 'CIV',
  motDePasse: 'CIV',
  nom: 'Administrateur',
  role: 'administrateur',
});

function empreinter(motDePasse, sel) {
  return crypto.scryptSync(motDePasse, sel, LONGUEUR_EMPREINTE).toString('hex');
}

function comparer(attendue, calculee) {
  const a = Buffer.from(attendue, 'hex');
  const b = Buffer.from(calculee, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function normaliserRole(role) {
  const r = String(role ?? '').trim().toLowerCase();
  if (!DEFINITIONS_ROLES[r]) throw new RangeError('Role inconnu.');
  return r;
}

function roleStocke(role) {
  return role === 'administrateur' ? 'administrateur' : 'caissier';
}

function permissionsDuRole(role) {
  return [...DEFINITIONS_ROLES[normaliserRole(role)].permissions];
}

function libelleRole(role) {
  return DEFINITIONS_ROLES[normaliserRole(role)].libelle;
}

function decorerUtilisateur(ligne) {
  if (!ligne) return null;
  const role = normaliserRole(ligne.profil ?? ligne.role);
  // Un compte cree avant les portraits en recoit un d'office, toujours le
  // meme : personne ne change de visage d'un demarrage a l'autre.
  const avatar = avatars.estPortraitValide(ligne.avatar)
    ? ligne.avatar
    : avatars.avatarParDefaut(ligne.identifiant ?? ligne.nom ?? String(ligne.id ?? ''));
  return {
    id: ligne.id,
    identifiant: ligne.identifiant,
    nom: ligne.nom,
    prenom: avatars.prenom(ligne.nom),
    avatar,
    initiales: avatars.initiales(ligne.nom),
    role,
    roleLibelle: libelleRole(role),
    permissions: permissionsDuRole(role),
    actif: ligne.actif === undefined ? undefined : Boolean(ligne.actif),
    doitChangerMotDePasse: Boolean(ligne.doit_changer_mot_de_passe),
  };
}

function rolesDisponibles() {
  return ORDRE_ROLES.map((code) => ({
    code,
    libelle: DEFINITIONS_ROLES[code].libelle,
    description: DEFINITIONS_ROLES[code].description,
    permissions: permissionsDuRole(code),
  }));
}

function aPermission(utilisateur, permission) {
  if (!utilisateur || !permission) return false;
  const role = normaliserRole(utilisateur.role ?? utilisateur.profil);
  return DEFINITIONS_ROLES[role].permissions.includes(permission);
}

function exigerPermission(utilisateur, permission) {
  if (!aPermission(utilisateur, permission)) {
    throw new Error('Permission refusee : ' + permission + '.');
  }
}

function aucunCompte(base) {
  return base.prepare('SELECT COUNT(*) AS n FROM utilisateurs').get().n === 0;
}

function creer(base, { identifiant, nom, role, motDePasse, doitChanger = false, politiqueAllegee = false }) {
  const id = String(identifiant ?? '').trim().toLowerCase();
  const profil = normaliserRole(role);
  if (id.length < 3) throw new RangeError("L'identifiant doit faire au moins 3 caracteres.");
  if (!nom || !String(nom).trim()) throw new RangeError('Le nom est obligatoire.');
  // Le compte livre CIV/CIV echappe a la politique : il est cree faible, mais
  // marque comme devant etre change des la premiere connexion.
  if (!politiqueAllegee) politiqueMotDePasse.exiger(motDePasse, { identifiant: id, nom });
  else if (typeof motDePasse !== 'string' || motDePasse.length === 0) {
    throw new RangeError('Le mot de passe est obligatoire.');
  }
  const sel = crypto.randomBytes(16).toString('hex');
  try {
    const r = base
      .prepare(
        'INSERT INTO utilisateurs (identifiant, nom, role, profil, empreinte, sel, cree_le, doit_changer_mot_de_passe) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        id,
        String(nom).trim(),
        roleStocke(profil),
        profil,
        empreinter(motDePasse, sel),
        sel,
        new Date().toISOString(),
        doitChanger ? 1 : 0
      );
    return decorerUtilisateur({
      id: r.lastInsertRowid, identifiant: id, nom: String(nom).trim(),
      role: roleStocke(profil), profil, doit_changer_mot_de_passe: doitChanger ? 1 : 0,
    });
  } catch (erreur) {
    if (String(erreur.message).includes('UNIQUE')) {
      throw new RangeError('Cet identifiant est deja pris.');
    }
    throw erreur;
  }
}

function authentifier(base, identifiant, motDePasse) {
  const ligne = base
    .prepare('SELECT id, identifiant, nom, role, profil, empreinte, sel, avatar, doit_changer_mot_de_passe FROM utilisateurs WHERE identifiant = ? AND actif = 1')
    .get(String(identifiant ?? '').trim().toLowerCase());
  if (!ligne) return null;
  if (!comparer(ligne.empreinte, empreinter(motDePasse ?? '', ligne.sel))) return null;
  return decorerUtilisateur(ligne);
}

function accesStandardExiste(base) {
  return Boolean(base.prepare('SELECT 1 FROM utilisateurs WHERE identifiant = ?').get('civ'));
}

function assurerAccesStandard(base) {
  // Une ancienne base peut deja contenir des utilisateurs crees avant
  // l'introduction de l'acces standard. Dans ce cas on ajoute CIV/CIV sans
  // toucher aux comptes existants. Si le compte CIV existe deja, on ne remet
  // jamais son mot de passe a CIV : cela respecte le changement fait par
  // l'entreprise apres la premiere connexion.
  if (accesStandardExiste(base)) return null;
  return creer(base, { ...ACCES_STANDARD, doitChanger: true, politiqueAllegee: true });
}

function lister(base) {
  return base
    .prepare('SELECT id, identifiant, nom, role, profil, actif, avatar, doit_changer_mot_de_passe FROM utilisateurs ORDER BY nom')
    .all()
    .map(decorerUtilisateur);
}

function changerMotDePasse(base, id, motDePasse) {
  const compte = base
    .prepare('SELECT identifiant, nom FROM utilisateurs WHERE id = ?')
    .get(id);
  if (!compte) throw new RangeError('Compte introuvable.');
  politiqueMotDePasse.exiger(motDePasse, { identifiant: compte.identifiant, nom: compte.nom });

  const sel = crypto.randomBytes(16).toString('hex');
  base
    .prepare(
      'UPDATE utilisateurs SET empreinte = ?, sel = ?, doit_changer_mot_de_passe = 0 WHERE id = ?'
    )
    .run(empreinter(motDePasse, sel), sel, id);
  return { id, doitChangerMotDePasse: false };
}

/** Un compte peut-il encore travailler, ou doit-il d'abord changer son mot de passe ? */
function doitChangerMotDePasse(base, id) {
  const ligne = base.prepare('SELECT doit_changer_mot_de_passe FROM utilisateurs WHERE id = ?').get(id);
  return Boolean(ligne && ligne.doit_changer_mot_de_passe);
}

/** Combien d'administrateurs peuvent encore ouvrir la caisse ? */
function administrateursActifs(base, { sauf = null } = {}) {
  return base
    .prepare("SELECT COUNT(*) AS n FROM utilisateurs WHERE actif = 1 AND COALESCE(profil, role) = 'administrateur' AND id <> ?")
    .get(sauf ?? -1).n;
}

/**
 * Interdire ou rendre l'acces. Une boutique ne doit jamais se retrouver sans
 * administrateur : on refuse le dernier verrou, sinon plus personne ne peut
 * creer de compte ni gerer la base.
 */
function activer(base, id, actif) {
  const compte = base.prepare('SELECT id, nom, role, profil, actif FROM utilisateurs WHERE id = ?').get(id);
  if (!compte) throw new RangeError('Compte introuvable.');
  if (!actif && normaliserRole(compte.profil ?? compte.role) === 'administrateur'
      && administrateursActifs(base, { sauf: id }) === 0) {
    throw new RangeError('Il doit rester au moins un administrateur actif.');
  }
  base.prepare('UPDATE utilisateurs SET actif = ? WHERE id = ?').run(actif ? 1 : 0, id);
  return { id, actif: Boolean(actif) };
}

/** Changer la fonction d'un compte, sans jamais perdre le dernier administrateur. */
function changerRole(base, id, role) {
  const profil = normaliserRole(role);
  const compte = base.prepare('SELECT id, role, profil, actif FROM utilisateurs WHERE id = ?').get(id);
  if (!compte) throw new RangeError('Compte introuvable.');
  const etaitAdministrateur = normaliserRole(compte.profil ?? compte.role) === 'administrateur';
  if (etaitAdministrateur && profil !== 'administrateur'
      && administrateursActifs(base, { sauf: id }) === 0) {
    throw new RangeError('Il doit rester au moins un administrateur actif.');
  }
  base.prepare('UPDATE utilisateurs SET role = ?, profil = ? WHERE id = ?')
    .run(roleStocke(profil), profil, id);
  return { id, role: profil, roleLibelle: libelleRole(profil) };
}

/**
 * Comptes proposes sur l'ecran de connexion : prenom, fonction et portrait.
 * Aucune donnee secrete n'en sort — ni empreinte, ni sel, ni indice de mot de
 * passe. Choisir un portrait ne donne aucun acces : le mot de passe reste
 * exige, et c'est lui seul qui ouvre la caisse.
 */
function comptesPourConnexion(base) {
  return base
    .prepare('SELECT id, identifiant, nom, role, profil, avatar FROM utilisateurs WHERE actif = 1 ORDER BY nom')
    .all()
    .map((ligne) => {
      const compte = decorerUtilisateur(ligne);
      return {
        identifiant: compte.identifiant,
        nom: compte.nom,
        prenom: compte.prenom,
        initiales: compte.initiales,
        avatar: compte.avatar,
        role: compte.role,
        roleLibelle: compte.roleLibelle,
      };
    });
}

/** Chacun choisit son portrait ; un identifiant inconnu est refuse. */
function definirAvatar(base, id, avatar) {
  // Un portrait est soit un des modeles dessines, soit une photo importee et
  // deja reduite. Tout le reste est refuse avant d'atteindre la base.
  if (!avatars.estPortraitValide(avatar)) {
    throw new RangeError(
      typeof avatar === 'string' && avatar.startsWith('data:')
        ? 'Cette image ne peut pas etre enregistree. Choisissez une photo JPEG ou PNG.'
        : 'Portrait inconnu.'
    );
  }
  const resultat = base.prepare('UPDATE utilisateurs SET avatar = ? WHERE id = ?').run(avatar, id);
  if (resultat.changes === 0) throw new RangeError('Compte introuvable.');
  return { id, avatar };
}

module.exports = {
  ACCES_STANDARD,
  administrateursActifs,
  changerRole,
  comptesPourConnexion,
  definirAvatar,
  avatars,
  doitChangerMotDePasse,
  politiqueMotDePasse,
  LONGUEUR_MIN_MOT_DE_PASSE,
  PERMISSIONS,
  TOUTES_PERMISSIONS,
  DEFINITIONS_ROLES,
  aucunCompte,
  accesStandardExiste,
  assurerAccesStandard,
  creer,
  authentifier,
  lister,
  changerMotDePasse,
  activer,
  rolesDisponibles,
  permissionsDuRole,
  aPermission,
  exigerPermission,
};
