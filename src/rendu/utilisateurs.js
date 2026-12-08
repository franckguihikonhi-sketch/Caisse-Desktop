'use strict';

/* Onglet « Utilisateurs ».
   Reserve a l'administrateur : lui seul cree les comptes, change une fonction
   et interdit l'acces. Un caissier ne voit meme pas cet onglet. */

const Utilisateurs = {
  comptes: [],
  portraits: [],
  roles: [],

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(creer('button', {
      classe: 'bouton',
      texte: 'Nouveau compte',
      sur: { click: () => this.nouveauCompte() },
    }));
    await this.charger();
  },

  async charger() {
    const zone = $('#contenu-utilisateurs');
    vider(zone);
    try {
      this.comptes = await appeler(window.caisse.utilisateurs.lister());
      if (this.roles.length === 0) this.roles = await appeler(window.caisse.utilisateurs.roles());
      if (this.portraits.length === 0) {
        this.portraits = (await appeler(window.caisse.session.comptes())).portraits ?? [];
      }
    } catch (probleme) {
      zone.append(creer('p', { classe: 'message erreur', texte: probleme.message }));
      return;
    }

    const actifs = this.comptes.filter((compte) => compte.actif);
    const bloques = this.comptes.filter((compte) => !compte.actif);

    zone.append(creer('section', { classe: 'panneau' }, [
      creer('h3', { texte: 'Qui peut ouvrir la caisse' }),
      creer('p', {
        classe: 'aide',
        texte: 'Seul un administrateur cree un compte, change une fonction ou interdit un acces. '
          + 'Chaque compte a son propre mot de passe : on sait toujours qui a encaisse.',
      }),
      creer('div', { classe: 'compteur-comptes' }, [
        creer('span', { classe: 'pastille', texte: actifs.length + ' compte(s) autorise(s)' }),
        creer('span', { classe: 'pastille' + (bloques.length > 0 ? ' alerte' : ''), texte: bloques.length + ' acces interdit(s)' }),
      ]),
    ]));

    zone.append(this.panneauComptes('Acces autorise', actifs, 'Aucun compte actif.'));
    if (bloques.length > 0) {
      zone.append(this.panneauComptes('Acces interdit', bloques, ''));
    }
  },

  panneauComptes(titre, comptes, vide) {
    const panneau = creer('section', { classe: 'panneau' }, [creer('h3', { texte: titre })]);
    if (comptes.length === 0) {
      panneau.append(creer('p', { classe: 'vide', texte: vide }));
      return panneau;
    }
    const liste = creer('div', { classe: 'liste-comptes' });
    for (const compte of comptes) liste.append(this.carte(compte));
    panneau.append(liste);
    return panneau;
  },

  portraitDe(compte) {
    const boite = creer('div', { classe: 'portrait' });
    const modele = this.portraits.find((p) => p.id === compte.avatar);
    if (modele) boite.innerHTML = modele.svg;
    else {
      boite.classList.add('sans-dessin');
      boite.append(creer('span', { texte: compte.initiales ?? '?' }));
    }
    return boite;
  },

  carte(compte) {
    const soiMeme = compte.id === App.utilisateur.id;
    const etiquettes = creer('div', { classe: 'base-etats' }, [
      creer('span', { classe: 'pastille', texte: compte.roleLibelle || compte.role }),
    ]);
    if (soiMeme) etiquettes.append(creer('span', { classe: 'pastille', texte: 'Vous' }));
    if (!compte.actif) etiquettes.append(creer('span', { classe: 'pastille alerte', texte: 'Acces interdit' }));
    if (compte.doitChangerMotDePasse) {
      etiquettes.append(creer('span', { classe: 'pastille alerte', texte: 'Mot de passe a changer' }));
    }

    const boutons = creer('div', { classe: 'base-actions' }, [
      creer('button', {
        classe: 'bouton discret', texte: 'Mot de passe', attributs: { type: 'button' },
        sur: { click: () => this.changerMotDePasse(compte) },
      }),
      creer('button', {
        classe: 'bouton discret', texte: 'Portrait', attributs: { type: 'button' },
        sur: { click: () => this.choisirPortrait(compte) },
      }),
    ]);

    // On ne se retire pas soi-meme le droit d'entrer, et on ne change pas sa
    // propre fonction : c'est la protection la plus simple contre l'erreur.
    if (!soiMeme) {
      boutons.append(creer('button', {
        classe: 'bouton discret', texte: 'Changer la fonction', attributs: { type: 'button' },
        sur: { click: () => this.changerFonction(compte) },
      }));
      boutons.append(creer('button', {
        classe: compte.actif ? 'bouton danger' : 'bouton',
        texte: compte.actif ? 'Interdire l acces' : 'Redonner l acces',
        attributs: { type: 'button' },
        sur: { click: () => this.basculerAcces(compte) },
      }));
    }

    return creer('article', { classe: 'carte-utilisateur' + (compte.actif ? '' : ' bloque') }, [
      this.portraitDe(compte),
      creer('div', { classe: 'compte-identite' }, [
        creer('strong', { texte: compte.nom }),
        creer('span', { classe: 'aide', texte: 'Identifiant : ' + compte.identifiant }),
        etiquettes,
      ]),
      boutons,
    ]);
  },

  async nouveauCompte() {
    const cree = await ouvrirBoite((fermer) => {
      const nom = creer('input', { attributs: { type: 'text', required: 'required', placeholder: 'Prenom et nom' } });
      const identifiant = creer('input', { attributs: { type: 'text', required: 'required', autocomplete: 'off', placeholder: 'awa' } });
      const motDePasse = creer('input', { attributs: { type: 'password', required: 'required', autocomplete: 'new-password' } });
      const role = creer('select', {}, this.roles.map((r) =>
        creer('option', { texte: r.libelle, attributs: { value: r.code } })
      ));
      const description = creer('p', { classe: 'aide' });
      const montrerRole = () => {
        const choisi = this.roles.find((r) => r.code === role.value);
        description.textContent = choisi ? choisi.description : '';
      };
      role.addEventListener('change', montrerRole);
      montrerRole();
      const erreur = creer('p', { classe: 'message erreur' });

      return creer('form', { sur: { submit: async (e) => {
        e.preventDefault();
        try {
          fermer(await appeler(window.caisse.utilisateurs.creer({
            nom: nom.value, identifiant: identifiant.value,
            motDePasse: motDePasse.value, role: role.value,
          })));
        } catch (probleme) { afficherMessage(erreur, probleme.message); }
      } } }, [
        creer('h3', { texte: 'Nouveau compte' }),
        creer('p', {
          classe: 'aide',
          texte: 'Le compte pourra ensuite choisir son portrait. Son mot de passe n est connu que de lui.',
        }),
        erreur,
        creer('label', { texte: 'Nom complet' }, [nom]),
        creer('label', { texte: 'Identifiant de connexion' }, [identifiant]),
        creer('label', { texte: 'Mot de passe' }, [motDePasse]),
        creer('label', { texte: 'Fonction' }, [role]),
        description,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Creer le compte', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (cree) await this.charger();
  },

  async changerFonction(compte) {
    const change = await ouvrirBoite((fermer) => {
      const role = creer('select', {}, this.roles.map((r) =>
        creer('option', { texte: r.libelle, attributs: { value: r.code, ...(r.code === compte.role ? { selected: 'selected' } : {}) } })
      ));
      const description = creer('p', { classe: 'aide' });
      const montrerRole = () => {
        const choisi = this.roles.find((r) => r.code === role.value);
        description.textContent = choisi ? choisi.description : '';
      };
      role.addEventListener('change', montrerRole);
      montrerRole();
      const erreur = creer('p', { classe: 'message erreur' });

      return creer('form', { sur: { submit: async (e) => {
        e.preventDefault();
        try {
          fermer(await appeler(window.caisse.utilisateurs.role({ id: compte.id, role: role.value })));
        } catch (probleme) { afficherMessage(erreur, probleme.message); }
      } } }, [
        creer('h3', { texte: 'Fonction de ' + compte.nom }),
        erreur,
        creer('label', { texte: 'Fonction' }, [role]),
        description,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Enregistrer', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (change) await this.charger();
  },

  async basculerAcces(compte) {
    const interdire = compte.actif;
    const confirme = await confirmer(
      interdire ? 'Interdire l acces a ' + compte.nom + ' ?' : 'Redonner l acces a ' + compte.nom + ' ?',
      interdire
        ? 'Ce compte ne pourra plus ouvrir la caisse ni apparaitre a la connexion. '
          + 'Son historique de ventes est conserve : rien n est efface.'
        : 'Ce compte pourra de nouveau se connecter avec son mot de passe habituel.'
    );
    if (!confirme) return;
    try {
      await appeler(window.caisse.utilisateurs.activer({ id: compte.id, actif: !compte.actif }));
    } catch (probleme) {
      await this.charger();
      $('#contenu-utilisateurs').prepend(creer('p', { classe: 'message erreur', texte: probleme.message }));
      return;
    }
    await this.charger();
  },

  async changerMotDePasse(compte) {
    await Reglages.changerMotDePasse(compte);
    await this.charger();
  },

  async choisirPortrait(compte) {
    await Reglages.choisirPortrait(compte);
    await this.charger();
  },
};
