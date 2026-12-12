'use strict';

/* Ecran de connexion par portraits.
   On se reconnait d'un coup d'oeil, on clique, on tape son mot de passe.
   Le portrait n'ouvre aucune porte : il ne fait que remplir l'identifiant.
   C'est le mot de passe, et lui seul, qui donne l'acces. */

const Connexion = {
  comptes: [],
  portraits: [],
  choisi: null,

  async charger() {
    try {
      const etat = await appeler(window.caisse.session.comptes());
      this.comptes = etat.comptes ?? [];
      this.portraits = etat.portraits ?? [];
    } catch (_probleme) {
      // Si la liste ne vient pas, la saisie manuelle reste disponible.
      this.comptes = [];
      this.portraits = [];
    }
    this.afficher();
    this.afficherBaseOuverte();
  },

  /* Quand le mot de passe est refuse, la premiere question est souvent
     « sur quelle base suis-je ? ». On y repond sans rien demander, et on
     rappelle par ou en changer. */
  async afficherBaseOuverte() {
    const ligne = $('#base-connexion');
    if (!ligne) return;
    try {
      const base = await appeler(window.caisse.base.infos());
      vider(ligne);
      ligne.append(
        creer('span', {}, [
          document.createTextNode('Base ouverte : '),
          creer('b', { texte: base.fichier }),
        ]),
        creer('span', {
          texte: 'Mauvaise base ? Menu Fichier > Ouvrir une base (Ctrl+O), sans etre connecte.',
        })
      );
      ligne.hidden = false;
    } catch (_probleme) {
      ligne.hidden = true;
    }
  },

  /** Le dessin du portrait, ou les initiales si le modele est inconnu. */
  dessin(compte) {
    const portrait = this.portraits.find((modele) => modele.id === compte.avatar);
    const boite = creer('div', { classe: 'portrait' });
    if (portrait) {
      boite.innerHTML = portrait.svg;
    } else {
      boite.classList.add('sans-dessin');
      boite.append(creer('span', { texte: compte.initiales || '?' }));
    }
    return boite;
  },

  afficher() {
    const grille = $('#grille-comptes');
    vider(grille);

    if (this.comptes.length === 0) {
      grille.hidden = true;
      this.choisi = null;
      this.rafraichirFormulaire();
      return;
    }
    grille.hidden = false;

    for (const compte of this.comptes) {
      const carte = creer('button', {
        classe: 'carte-compte',
        attributs: { type: 'button', role: 'listitem', title: compte.nom },
        sur: { click: () => this.choisir(compte) },
      }, [
        this.dessin(compte),
        creer('span', { classe: 'compte-prenom', texte: compte.prenom || compte.nom }),
        creer('span', { classe: 'compte-fonction', texte: compte.roleLibelle }),
      ]);
      grille.append(carte);
    }

    // Un compte peut ne pas etre dans la liste (compte desactive puis reactive,
    // poste partage) : on garde toujours une porte de saisie manuelle.
    grille.append(creer('button', {
      classe: 'carte-compte autre',
      attributs: { type: 'button', role: 'listitem' },
      sur: { click: () => this.choisir(null) },
    }, [
      creer('div', { classe: 'portrait sans-dessin' }, [creer('span', { texte: '+' })]),
      creer('span', { classe: 'compte-prenom', texte: 'Autre compte' }),
      creer('span', { classe: 'compte-fonction', texte: 'Saisir l identifiant' }),
    ]));

    this.rafraichirFormulaire();
  },

  choisir(compte) {
    this.choisi = compte;
    afficherMessage($('#erreur-connexion'), '');
    this.rafraichirFormulaire();
  },

  rafraichirFormulaire() {
    const formulaire = $('#formulaire-connexion');
    const entete = $('#compte-choisi');
    const champIdentifiant = $('#champ-identifiant');
    const saisieIdentifiant = champIdentifiant.querySelector('input');
    const motDePasse = formulaire.querySelector('input[name="motDePasse"]');
    const retour = $('#bouton-changer-compte');
    const grille = $('#grille-comptes');
    const aDesComptes = this.comptes.length > 0;

    vider(entete);

    if (this.choisi) {
      // Compte choisi : on cache la grille et l'identifiant, on ne demande
      // plus que le mot de passe.
      entete.hidden = false;
      entete.append(
        this.dessin(this.choisi),
        creer('div', {}, [
          creer('strong', { texte: this.choisi.nom }),
          creer('span', { classe: 'compte-fonction', texte: this.choisi.roleLibelle }),
        ])
      );
      saisieIdentifiant.value = this.choisi.identifiant;
      champIdentifiant.hidden = true;
      grille.hidden = true;
      retour.hidden = !aDesComptes;
      $('#sous-titre-connexion').textContent = 'Saisissez le mot de passe de ' + (this.choisi.prenom || this.choisi.nom) + '.';
      motDePasse.focus();
      return;
    }

    entete.hidden = true;
    saisieIdentifiant.value = '';
    champIdentifiant.hidden = false;
    grille.hidden = !aDesComptes;
    retour.hidden = true;
    $('#sous-titre-connexion').textContent = aDesComptes
      ? 'Choisissez votre compte, puis saisissez votre mot de passe.'
      : 'Acces standard : CIV / CIV. Changez le mot de passe apres connexion.';
    if (aDesComptes) saisieIdentifiant.focus();
  },

  /** Apres une deconnexion on revient a la grille, pas au dernier compte. */
  reinitialiser() {
    this.choisi = null;
    const formulaire = $('#formulaire-connexion');
    if (formulaire) formulaire.reset();
    this.charger();
  },
};
