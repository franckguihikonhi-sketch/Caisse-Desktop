'use strict';

/* Ecran « Fichier » : gerer autant de bases de donnees qu'on veut.
   Un magasin et son depot, deux points de vente, un exercice archive, une
   base d'essai pour former un caissier : chaque base est un fichier a part,
   et on passe de l'une a l'autre ici. */

const Fichier = {
  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(
      creer('button', {
        classe: 'bouton',
        texte: 'Nouvelle base',
        sur: { click: () => this.nouvelleBase() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche',
        texte: 'Ouvrir une base',
        sur: { click: () => this.ouvrirBase() },
      })
    );
    await this.charger();
  },

  async charger() {
    const zone = $('#contenu-fichier');
    vider(zone);
    let etat;
    try {
      etat = await appeler(window.caisse.bases.lister());
    } catch (probleme) {
      zone.append(creer('p', { classe: 'message erreur', texte: probleme.message }));
      return;
    }

    zone.append(
      creer('section', { classe: 'panneau' }, [
        creer('h3', { texte: 'Base ouverte en ce moment' }),
        creer('p', { classe: 'base-active', texte: etat.active.fichier }),
        creer('p', { classe: 'aide', texte: etat.active.chemin }),
        creer('p', {
          classe: 'aide',
          texte: etat.active.reseau
            ? 'Cette base est partagee sur le reseau local.'
            : 'Cette base est sur ce poste.',
        }),
      ]),
      creer('section', { classe: 'panneau' }, [
        creer('h3', { texte: 'Creer ou ouvrir' }),
        creer('p', {
          classe: 'aide',
          texte: 'Une nouvelle base part vide : vous y creez son propre compte administrateur, '
            + 'ses articles et ses prix. Rien n est copie depuis la base actuelle.',
        }),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton',
            texte: 'Nouvelle base...',
            attributs: { type: 'button' },
            sur: { click: () => this.nouvelleBase() },
          }),
          creer('button', {
            classe: 'bouton discret',
            texte: 'Ouvrir une base...',
            attributs: { type: 'button' },
            sur: { click: () => this.ouvrirBase() },
          }),
        ]),
        creer('p', { classe: 'aide', texte: 'Vos bases sont rangees dans : ' + etat.dossier }),
      ]),
      this.panneauListe(etat.bases)
    );
  },

  panneauListe(bases) {
    const panneau = creer('section', { classe: 'panneau' }, [
      creer('h3', { texte: 'Bases connues' }),
    ]);

    if (!bases || bases.length === 0) {
      panneau.append(creer('p', { classe: 'vide', texte: 'Aucune autre base pour le moment.' }));
      return panneau;
    }

    const liste = creer('div', { classe: 'liste-bases' });
    for (const base of bases) {
      const etiquettes = creer('div', { classe: 'base-etats' });
      if (base.active) etiquettes.append(creer('span', { classe: 'pastille', texte: 'Ouverte' }));
      if (!base.existe) etiquettes.append(creer('span', { classe: 'pastille alerte', texte: 'Fichier introuvable' }));

      const boutons = creer('div', { classe: 'base-actions' });
      if (!base.active) {
        boutons.append(creer('button', {
          classe: 'bouton',
          texte: 'Travailler dans cette base',
          attributs: { type: 'button' },
          sur: { click: () => this.basculer(base) },
        }));
        boutons.append(creer('button', {
          classe: 'bouton discret',
          texte: 'Retirer de la liste',
          attributs: { type: 'button', title: 'Le fichier de donnees n est pas supprime' },
          sur: { click: () => this.oublier(base) },
        }));
      }

      liste.append(creer('article', { classe: 'base-carte' + (base.active ? ' active' : '') }, [
        creer('div', { classe: 'base-identite' }, [
          creer('strong', { texte: base.nom }),
          creer('span', { classe: 'aide', texte: base.chemin }),
          etiquettes,
        ]),
        boutons,
      ]));
    }
    panneau.append(liste);
    panneau.append(creer('p', {
      classe: 'aide',
      texte: 'Retirer une base de la liste ne supprime jamais son fichier de donnees.',
    }));
    return panneau;
  },

  /** Un refus ou une base illisible se dit en clair, en haut de l'ecran. */
  signaler(message) {
    const zone = $('#contenu-fichier');
    const existant = zone.querySelector('.message.erreur');
    if (existant) existant.remove();
    zone.prepend(creer('p', { classe: 'message erreur', texte: message }));
  },

  async nouvelleBase() {
    if (!await confirmer(
      'Creer une nouvelle base ?',
      'Ivoire-Gestion va redemarrer sur une base vide. La base actuelle reste intacte, '
      + 'vous pourrez y revenir par Fichier.'
    )) return;
    try {
      const resultat = await appeler(window.caisse.bases.nouvelle());
      if (resultat?.annule) return;
    } catch (probleme) {
      this.signaler(probleme.message);
    }
  },

  async ouvrirBase() {
    try {
      const resultat = await appeler(window.caisse.bases.ouvrir());
      if (resultat?.annule) return;
    } catch (probleme) {
      this.signaler(probleme.message);
    }
  },

  async basculer(base) {
    if (!await confirmer(
      'Ouvrir « ' + base.nom + ' » ?',
      'Ivoire-Gestion va redemarrer et vous demandera de vous reconnecter sur cette base.'
    )) return;
    try {
      await appeler(window.caisse.bases.basculer({ chemin: base.chemin, nom: base.nom }));
    } catch (probleme) {
      await this.charger();
      this.signaler(probleme.message);
    }
  },

  async oublier(base) {
    if (!await confirmer(
      'Retirer « ' + base.nom + ' » de la liste ?',
      'Le fichier de donnees n est pas supprime : vous pourrez le rouvrir par Fichier > Ouvrir une base.'
    )) return;
    try {
      await appeler(window.caisse.bases.oublier({ chemin: base.chemin }));
    } catch (probleme) {
      await this.charger();
      this.signaler(probleme.message);
      return;
    }
    await this.charger();
  },
};
