'use strict';

/*
 * Ouverture du port de salle dans le pare-feu de Windows.
 *
 * Le serveur de salle a beau ecouter, Windows refuse par defaut toute
 * connexion venant d'une autre machine : le telephone voit alors un poste
 * « injoignable » alors que tout fonctionne cote caisse. Personne dans un
 * maquis n'ira ecrire une regle de pare-feu a la main, donc le logiciel la
 * pose lui-meme au demarrage de la salle.
 *
 * La regle est volontairement etroite : ce port precis, en TCP, en entree,
 * et uniquement sur les reseaux prives (le Wi-Fi du maquis), jamais sur un
 * reseau public.
 */

const { execFile } = require('node:child_process');

const NOM_REGLE = 'Ivoire-Gestion - prise de commande en salle';

/** Lance une commande et rend son resultat sans jamais lever d'exception. */
function lancer(programme, arguments_) {
  return new Promise((resoudre) => {
    execFile(programme, arguments_, { windowsHide: true, timeout: 15000 }, (erreur, sortie) => {
      resoudre({ ok: !erreur, sortie: String(sortie ?? ''), erreur: erreur ? erreur.message : null });
    });
  });
}

/**
 * Pose la regle pour le port demande. Rend ce qu'il faut dire au patron :
 * - { applicable: false } ailleurs que sous Windows ;
 * - { ouvert: true } quand la regle est en place ;
 * - { ouvert: false, raison } quand il faudra l'autorisation de l'administrateur.
 */
async function autoriserPort(port, options = {}) {
  const plateforme = options.plateforme ?? process.platform;
  const executer = options.executer ?? lancer;
  if (plateforme !== 'win32') {
    return { applicable: false, ouvert: true };
  }
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    return { applicable: true, ouvert: false, raison: 'Port hors limites.' };
  }

  // On retire d'abord l'ancienne regle : sinon changer de port en laisse
  // trainer une qui ouvre un port dont plus personne ne se sert.
  await executer('netsh', ['advfirewall', 'firewall', 'delete', 'rule', 'name=' + NOM_REGLE]);

  const pose = await executer('netsh', [
    'advfirewall', 'firewall', 'add', 'rule',
    'name=' + NOM_REGLE,
    'dir=in',
    'action=allow',
    'protocol=TCP',
    'localport=' + port,
    'profile=private',
  ]);

  if (pose.ok) {
    return { applicable: true, ouvert: true };
  }
  return {
    applicable: true,
    ouvert: false,
    raison: "Windows a refuse d'ouvrir le port " + port + ' tout seul. '
      + 'Fermez Ivoire-Gestion, faites un clic droit sur son icone, choisissez '
      + "« Executer en tant qu'administrateur », puis reenregistrez le port. "
      + 'Si Windows affiche une fenetre « Autoriser Ivoire-Gestion a communiquer », '
      + 'cochez « Reseaux prives » et acceptez.',
  };
}

/** Retire la regle quand la salle est eteinte : rien ne reste ouvert pour rien. */
async function refermer(options = {}) {
  const plateforme = options.plateforme ?? process.platform;
  const executer = options.executer ?? lancer;
  if (plateforme !== 'win32') {
    return { applicable: false };
  }
  const retrait = await executer('netsh', [
    'advfirewall', 'firewall', 'delete', 'rule', 'name=' + NOM_REGLE,
  ]);
  return { applicable: true, retire: retrait.ok };
}

module.exports = { autoriserPort, refermer, NOM_REGLE };
