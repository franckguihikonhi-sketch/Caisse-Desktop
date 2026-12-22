'use strict';

/* Reglages : identite de la boutique (elle figure sur chaque ticket) et comptes.
   Ecran reserve a l'administrateur. */

const Reglages = {
  roles: [],

  async activer() {
    vider($('#actions-vue'));
    App.parametres = await appeler(window.caisse.parametres.lire());

    const formulaire = $('#formulaire-boutique');
    formulaire.hidden = !App.peut('parametres:gerer');
    for (const champ of formulaire.querySelectorAll('input[name], select[name]')) {
      champ.value = App.parametres[champ.name] ?? '';
    }
    this.brancherActivite();

    this.chargerImpression();
    this.chargerSecurite();
    await this.chargerSalle();
    await this.chargerEcranClient();

    // Les comptes ont leur propre onglet ; ici on ne garde qu'un raccourci.
    const panneauComptes = $('#bouton-aller-utilisateurs').closest('.panneau');
    panneauComptes.hidden = !App.peut('utilisateurs:gerer');
    if (App.peut('utilisateurs:gerer') && this.roles.length === 0) {
      this.roles = await appeler(window.caisse.utilisateurs.roles());
    }

    await this.chargerBase();
  },

  chargerImpression() {
    const formulaire = $('#formulaire-impression');
    formulaire.hidden = !App.peut('parametres:gerer');
    if (formulaire.hidden) return;

    const defauts = {
      'impression.largeur_mm': '58',
      'impression.taille_police': '12',
      'impression.mode': 'texte',
      'impression.silencieuse': 'oui',
    };
    for (const champ of formulaire.querySelectorAll('[name]')) {
      champ.value = App.parametres[champ.name] ?? defauts[champ.name] ?? '';
    }
  },

  chargerSecurite() {
    const formulaire = $('#formulaire-securite');
    formulaire.hidden = !App.peut('parametres:gerer');
    if (formulaire.hidden) return;
    const champ = formulaire.querySelector('[name="securite.verrouillage_minutes"]');
    champ.value = App.parametres['securite.verrouillage_minutes'] ?? '10';
    if (!champ.value) champ.value = '10';
  },

  async enregistrerSecurite(evenement) {
    evenement.preventDefault();
    const valeurs = {};
    for (const champ of evenement.target.querySelectorAll('[name]')) valeurs[champ.name] = champ.value;
    try {
      App.parametres = await appeler(window.caisse.parametres.ecrire(valeurs));
      const minutes = Number(valeurs['securite.verrouillage_minutes']) || 0;
      Verrouillage.minutes = minutes;
      Verrouillage.relancer();
      afficherMessage(
        $('#message-securite'),
        minutes ? 'Verrouillage automatique apres ' + minutes + ' minutes.' : 'Verrouillage automatique desactive.',
        'succes'
      );
    } catch (erreur) {
      afficherMessage($('#message-securite'), erreur.message, 'erreur');
    }
  },

  async enregistrerImpression(evenement) {
    evenement.preventDefault();
    const valeurs = {};
    for (const champ of evenement.target.querySelectorAll('[name]')) valeurs[champ.name] = champ.value;
    try {
      App.parametres = await appeler(window.caisse.parametres.ecrire(valeurs));
      afficherMessage($('#message-impression'), 'Reglages d impression enregistres.', 'succes');
    } catch (erreur) {
      afficherMessage($('#message-impression'), erreur.message, 'erreur');
    }
  },

  /* --- Ecran client ---------------------------------------------------------
     Les caisses a double ecran montrent a l'acheteur ce qu'il achete et la
     monnaie a lui rendre. On dit aussi combien d'ecrans sont branches : c'est
     la premiere chose a verifier quand « rien ne s'affiche ». */

  async chargerEcranClient() {
    const formulaire = $('#formulaire-ecran-client');
    if (!formulaire) return;
    formulaire.hidden = !App.peut('parametres:gerer');
    if (formulaire.hidden) return;
    const case_ = formulaire.querySelector('[name="affichage.ecran_client"]');
    case_.checked = String(App.parametres['affichage.ecran_client'] ?? '0') === '1';
    await this.afficherEtatEcranClient();
  },

  async afficherEtatEcranClient(etat = null) {
    const zone = $('#etat-ecran-client');
    if (!zone) return;
    vider(zone);
    let infos = etat;
    if (!infos) {
      try {
        infos = await appeler(window.caisse.ecranClient.etat());
      } catch (_probleme) {
        return;
      }
    }

    zone.append(creer('p', {
      classe: 'aide',
      texte: 'Ecrans branches sur ce poste : ' + infos.ecrans + '.',
    }));

    if (!infos.actif) {
      zone.append(creer('p', { classe: 'aide', texte: 'Ecran client eteint.' }));
      return;
    }
    if (!infos.deuxiemeEcran) {
      // Le cas le plus frequent : cable debranche, ou Windows en mode
      // « Dupliquer » qui ne presente qu'un seul ecran aux programmes.
      const alerte = creer('p', {
        classe: 'message erreur',
        texte: 'Un seul ecran detecte. Branchez le deuxieme ecran, puis mettez Windows '
          + 'en mode « Etendre » (touche Windows + P). En mode « Dupliquer », '
          + "l'acheteur verrait l'ecran du caissier.",
      });
      alerte.hidden = false;
      zone.append(alerte);
      return;
    }
    zone.append(creer('p', {
      classe: 'base-active',
      texte: infos.ouvert
        ? 'Ecran client allume sur le deuxieme ecran.'
        : 'Deuxieme ecran detecte. Enregistrez pour l allumer.',
    }));
  },

  async enregistrerEcranClient(evenement) {
    evenement.preventDefault();
    const case_ = evenement.target.querySelector('[name="affichage.ecran_client"]');
    const valeur = case_.checked ? '1' : '0';
    try {
      App.parametres = await appeler(window.caisse.parametres.ecrire({ 'affichage.ecran_client': valeur }));
      const infos = await appeler(window.caisse.ecranClient.appliquer());
      await this.afficherEtatEcranClient(infos);
      afficherMessage($('#message-ecran-client'),
        !infos.actif
          ? 'Ecran client eteint.'
          : infos.ouvert
            ? 'Ecran client allume sur le deuxieme ecran.'
            : 'Reglage enregistre, mais aucun deuxieme ecran n est detecte pour l instant.',
        infos.actif && !infos.ouvert ? 'erreur' : 'succes');
    } catch (erreur) {
      afficherMessage($('#message-ecran-client'), erreur.message, 'erreur');
    }
  },

  /* --- Prise de commande en salle -----------------------------------------
     Le patron allume le serveur et lit l'adresse a taper sur les telephones.
     Tant que le port vaut 0, aucun reseau n'est ouvert. */

  async chargerSalle() {
    const formulaire = $('#formulaire-salle');
    formulaire.hidden = !App.peut('parametres:gerer');
    if (formulaire.hidden) return;
    formulaire.querySelector('[name="salle.serveur_port"]').value =
      App.parametres['salle.serveur_port'] ?? '0';
    await this.afficherAdressesSalle();
  },

  async afficherAdressesSalle() {
    const zone = $('#adresses-salle');
    if (!zone) return;
    vider(zone);
    let infos;
    try {
      infos = await appeler(window.caisse.salle.infos());
    } catch (_probleme) {
      return;
    }
    if (!infos.actif) {
      zone.append(creer('p', {
        classe: 'aide',
        texte: infos.erreur
          ? 'Serveur de salle arrete : ' + infos.erreur
          : 'Serveur de salle eteint. Mettez un port, par exemple 8787, pour l allumer.',
      }));
      return;
    }
    zone.append(creer('p', { classe: 'aide', texte: 'Adresse a taper sur le telephone :' }));
    for (const adresse of infos.adresses.length > 0 ? infos.adresses : ['(aucune carte reseau detectee)']) {
      zone.append(creer('p', { classe: 'base-active', texte: adresse }));
    }
    zone.append(creer('p', {
      classe: 'aide',
      texte: 'Le telephone doit etre sur le meme Wi-Fi que ce poste, et non en 4G. '
        + 'Dans l application Android, le bouton « Chercher la caisse toute seule » '
        + 'trouve cette adresse sans que personne ait a la taper. '
        + 'Un serveur de salle se connecte avec son propre compte de caisse.',
    }));
    if (infos.avertissement) {
      // Le pare-feu est la panne la plus frequente : le serveur ecoute, et
      // Windows refuse quand meme les telephones.
      const alerte = creer('p', { classe: 'message erreur', texte: infos.avertissement });
      alerte.hidden = false;
      zone.append(alerte);
    }
  },

  async enregistrerSalle(evenement) {
    evenement.preventDefault();
    const champ = evenement.target.querySelector('[name="salle.serveur_port"]');
    const port = Number(champ.value);
    if (!Number.isInteger(port) || port < 0 || port > 65535 || (port > 0 && port < 1024)) {
      return afficherMessage($('#message-salle'),
        'Choisissez 0 pour eteindre, ou un port entre 1024 et 65535 (par exemple 8787).', 'erreur');
    }
    try {
      App.parametres = await appeler(window.caisse.parametres.ecrire({ 'salle.serveur_port': String(port) }));
      const infos = await appeler(window.caisse.salle.appliquer());
      await this.afficherAdressesSalle();
      afficherMessage($('#message-salle'),
        infos.actif
          ? 'Salle ouverte sur le port ' + infos.port + '.'
          : (infos.erreur ? 'Impossible d ouvrir le port : ' + infos.erreur : 'Salle eteinte.'),
        infos.erreur ? 'erreur' : 'succes');
    } catch (erreur) {
      afficherMessage($('#message-salle'), erreur.message, 'erreur');
    }
  },

  async testerImpression() {
    try {
      afficherMessage($('#message-impression'), 'Envoi du ticket de test...', 'succes');
      const resultat = await appeler(window.caisse.ticket.test());
      afficherMessage(
        $('#message-impression'),
        resultat.imprime
          ? 'Ticket de test envoye (mode ' + resultat.mode + '). Si la feuille sort blanche, choisissez le mode Image puis recommencez.'
          : 'Impression annulee.',
        'succes'
      );
    } catch (erreur) {
      afficherMessage($('#message-impression'), erreur.message, 'erreur');
    }
  },

  async chargerBase() {
    const panneau = $('.panneau-base-reseau');
    const peutBase = App.peut('base:gerer');
    const peutExport = App.peut('rapports:exports');
    panneau.hidden = !peutBase && !peutExport;
    if (panneau.hidden) return;

    $('#bouton-sauvegarder-base').hidden = !peutBase;
    $('#bouton-restaurer-base').hidden = !peutBase;
    $('#bouton-tester-base-reseau').hidden = !peutBase;
    $('#bouton-choisir-base-reseau').hidden = !peutBase;
    $('#bouton-base-locale').hidden = !peutBase;
    $('#bouton-exporter-csv').hidden = !peutExport;

    const infos = await appeler(window.caisse.base.infos());
    const bloc = $('#infos-base-donnees');
    vider(bloc);
    bloc.append(
      creer('div', { classe: 'ligne-info-base' }, [
        creer('span', { texte: 'Mode' }),
        creer('strong', { texte: infos.reseau ? 'Reseau local partage' : 'Local sur ce poste' }),
      ]),
      creer('div', { classe: 'ligne-info-base' }, [
        creer('span', { texte: 'Fichier' }),
        creer('strong', { texte: infos.chemin }),
      ])
    );

    if (peutBase) {
      const sauvegardes = await appeler(window.caisse.base.sauvegardes());
      this.afficherSauvegardes(sauvegardes);
    } else {
      const blocSauvegardes = $('#infos-sauvegardes');
      vider(blocSauvegardes);
      blocSauvegardes.append(creer('p', {
        classe: 'aide',
        texte: 'Votre role autorise les exports, pas la sauvegarde/restauration de la base.',
      }));
    }
  },

  afficherSauvegardes(donnees) {
    const bloc = $('#infos-sauvegardes');
    vider(bloc);
    const derniereAuto = donnees.fichiersAutomatiques?.[0];
    const derniereManuelle = donnees.fichiersManuels?.[0];
    bloc.append(
      creer('div', { classe: 'ligne-info-base' }, [
        creer('span', { texte: 'Sauvegarde auto' }),
        creer('strong', { texte: derniereAuto ? this.formatDateFichier(derniereAuto) : 'Aucune encore' }),
      ]),
      creer('div', { classe: 'ligne-info-base' }, [
        creer('span', { texte: 'Sauvegarde manuelle' }),
        creer('strong', { texte: derniereManuelle ? this.formatDateFichier(derniereManuelle) : 'Aucune encore' }),
      ]),
      creer('div', { classe: 'ligne-info-base' }, [
        creer('span', { texte: 'Dossier auto' }),
        creer('strong', { texte: donnees.dossierAutomatique }),
      ])
    );
  },

  formatDateFichier(fichier) {
    const date = new Date(fichier.date);
    const dateLisible = Number.isNaN(date.getTime()) ? fichier.date : date.toLocaleString('fr-FR');
    return dateLisible + ' — ' + fichier.nom;
  },

  async testerBaseReseau() {
    try {
      const resultat = await appeler(window.caisse.base.testerReseau());
      afficherMessage(
        $('#message-base-reseau'),
        'Test OK : ecriture/lecture du dossier en ' + resultat.latenceMs + ' ms, integrite SQLite ' + resultat.integrite + ', journal ' + resultat.journal + '.',
        'succes'
      );
    } catch (erreur) {
      afficherMessage($('#message-base-reseau'), erreur.message, 'erreur');
    }
  },

  async choisirBaseReseau() {
    const confirme = await confirmer(
      'Utiliser une base partagee ?',
      "Choisissez un dossier partage du reseau local. Si le fichier caisse.db n'existe pas, la base actuelle y sera copiee. Si le fichier existe deja, ce poste utilisera cette base apres redemarrage.",
      'Choisir le dossier'
    );
    if (!confirme) return;

    try {
      const resultat = await appeler(window.caisse.base.choisirDossier());
      if (resultat.annule) return;
      if (resultat.dejaActive) {
        afficherMessage($('#message-base-reseau'), 'Ce dossier est deja la base active.', 'succes');
        return;
      }
      $('#bouton-redemarrer-base').hidden = false;
      const detail = resultat.copieCreee
        ? 'La base actuelle a ete copiee dans le dossier partage.'
        : (resultat.dejaPresente
            ? 'Une base existante a ete detectee dans ce dossier.'
            : 'Le dossier partage est configure.');
      afficherMessage(
        $('#message-base-reseau'),
        detail + ' Redemarrez Ivoire-Gestion pour l utiliser.',
        'succes'
      );
    } catch (erreur) {
      afficherMessage($('#message-base-reseau'), erreur.message, 'erreur');
    }
  },

  async retablirBaseLocale() {
    const confirme = await confirmer(
      'Revenir a la base locale ?',
      'Ce poste reviendra a sa base locale apres redemarrage. La base partagee ne sera pas supprimee.',
      'Revenir en local'
    );
    if (!confirme) return;

    try {
      await appeler(window.caisse.base.retablirLocale());
      $('#bouton-redemarrer-base').hidden = false;
      afficherMessage($('#message-base-reseau'), 'Configuration locale enregistree. Redemarrez Ivoire-Gestion.', 'succes');
    } catch (erreur) {
      afficherMessage($('#message-base-reseau'), erreur.message, 'erreur');
    }
  },

  async sauvegarderBase() {
    try {
      const resultat = await appeler(window.caisse.base.sauvegarder());
      if (resultat.annule) return;
      afficherMessage(
        $('#message-base-reseau'),
        'Sauvegarde creee : ' + resultat.chemin,
        'succes'
      );
      await this.chargerBase();
    } catch (erreur) {
      afficherMessage($('#message-base-reseau'), erreur.message, 'erreur');
    }
  },

  async restaurerBase() {
    const confirme = await confirmer(
      'Restaurer une sauvegarde ?',
      "La base actuelle sera d'abord sauvegardee par securite, puis remplacee par le fichier choisi. Ivoire-Gestion redemarrera automatiquement.",
      'Choisir une sauvegarde'
    );
    if (!confirme) return;
    const motif = await ouvrirBoite((fermer) => {
      const champ = creer('input', { attributs: { type: 'text', placeholder: 'raison de la restauration', required: 'required' } });
      const erreur = creer('p', { classe: 'message erreur' });
      return creer('form', { sur: { submit: (e) => {
        e.preventDefault();
        if (!champ.value.trim()) return afficherMessage(erreur, 'Le motif est obligatoire pour l historique.');
        fermer(champ.value.trim());
      } } }, [
        creer('h3', { texte: 'Motif de restauration' }),
        creer('p', { classe: 'aide', texte: 'Cette action critique sera inscrite dans le journal audit.' }),
        erreur,
        creer('label', { texte: 'Motif obligatoire' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Abandonner', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton danger', texte: 'Continuer', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (!motif) return;
    try {
      const resultat = await appeler(window.caisse.base.restaurerSauvegarde({ motif }));
      if (resultat.annule) return;
      afficherMessage($('#message-base-reseau'), 'Sauvegarde restauree. Redemarrage en cours...', 'succes');
    } catch (erreur) {
      afficherMessage($('#message-base-reseau'), erreur.message, 'erreur');
    }
  },

  async exporterCsv() {
    try {
      const resultat = await appeler(window.caisse.exports.csv());
      afficherMessage(
        $('#message-base-reseau'),
        resultat.nombreFichiers + ' fichiers exportes dans : ' + resultat.dossier,
        'succes'
      );
    } catch (erreur) {
      afficherMessage($('#message-base-reseau'), erreur.message, 'erreur');
    }
  },

  async redemarrerApplication() {
    await appeler(window.caisse.base.redemarrer());
  },

  /* Le type d'activite ne transforme aucune donnee : il adapte le vocabulaire,
     les ecrans visibles et les valeurs par defaut. On peut revenir en arriere
     a tout moment, rien n'est perdu. */
  brancherActivite() {
    const choix = $('#choix-activite');
    if (!choix) return;
    const decrire = () => {
      const aide = $('#aide-activite');
      if (!aide) return;
      aide.textContent = choix.value === 'restaurant'
        ? 'Restaurant : la carte s affiche en familles avec photos, les plats peuvent se vendre sans stock, '
          + 'la douchette et les etiquettes code-barres sont masquees.'
        : 'Boutique : tout article a un stock, la douchette et les etiquettes code-barres sont disponibles.';
    };
    if (!choix.dataset.branche) {
      choix.dataset.branche = '1';
      choix.addEventListener('change', decrire);
    }
    decrire();
  },

  async enregistrerBoutique(evenement) {
    evenement.preventDefault();
    const formulaire = evenement.target;
    const valeurs = {};
    for (const champ of formulaire.querySelectorAll('input[name], select[name]')) valeurs[champ.name] = champ.value;

    try {
      App.parametres = await appeler(window.caisse.parametres.ecrire(valeurs));
      App.boutique = {
        nom: App.parametres['boutique.nom'],
        adresse: App.parametres['boutique.adresse'],
        telephone: App.parametres['boutique.telephone'],
        numeroContribuable: App.parametres['boutique.numeroContribuable'],
      };
      $('#nom-boutique').textContent = App.boutique.nom;
      appliquerActivite();
      afficherMessage($('#message-boutique'), 'Enregistre.', 'succes');
    } catch (erreur) {
      afficherMessage($('#message-boutique'), erreur.message, 'erreur');
    }
  },

  /** Le tableau des comptes vit desormais dans l'onglet Utilisateurs. */
  async chargerComptes() {
    if (typeof Utilisateurs !== 'undefined' && $('#contenu-utilisateurs')) {
      await Utilisateurs.charger();
    }
  },

  /** Petit portrait affiche dans la liste des comptes. */
  portraitDe(compte) {
    const boite = creer('span', { classe: 'portrait-ligne' });
    const modele = (this.portraits ?? []).find((p) => p.id === compte.avatar);
    if (modele) boite.innerHTML = modele.svg;
    else boite.textContent = compte.initiales ?? '';
    return boite;
  },

  /** Chacun choisit son visage : c'est ce qu'on verra a la connexion. */
  /**
   * Reduit une photo avant de l'enregistrer.
   *
   * Un telephone photographie en plusieurs megaoctets. Range tel quel dans la
   * base, le fichier de caisse grossirait a vue d'oeil et les sauvegardes
   * deviendraient penibles. On recadre donc au centre, en carre, et on sort
   * un JPEG de 256 pixels : largement assez pour une vignette ronde.
   */
  reduirePhoto(fichier) {
    const COTE = 256;
    return new Promise((resoudre, rejeter) => {
      if (!fichier.type.startsWith('image/')) {
        return rejeter(new Error('Choisissez une image : photo JPEG ou PNG.'));
      }
      // Une image vectorielle peut porter du code : on ne l'accepte pas.
      if (fichier.type === 'image/svg+xml') {
        return rejeter(new Error('Les images SVG ne sont pas acceptees. Prenez une photo JPEG ou PNG.'));
      }
      const lecteur = new FileReader();
      lecteur.onerror = () => rejeter(new Error('Lecture de l image impossible.'));
      lecteur.onload = () => {
        const image = new Image();
        image.onerror = () => rejeter(new Error('Ce fichier n est pas une image lisible.'));
        image.onload = () => {
          const cote = Math.min(image.width, image.height);
          const toile = document.createElement('canvas');
          toile.width = COTE;
          toile.height = COTE;
          const pinceau = toile.getContext('2d');
          pinceau.drawImage(
            image,
            (image.width - cote) / 2, (image.height - cote) / 2, cote, cote,
            0, 0, COTE, COTE
          );
          // On baisse la qualite jusqu'a tenir dans la limite de la base.
          let resultat = toile.toDataURL('image/jpeg', 0.82);
          for (const qualite of [0.7, 0.6, 0.5, 0.4]) {
            if (resultat.length <= 400 * 1024) break;
            resultat = toile.toDataURL('image/jpeg', qualite);
          }
          if (resultat.length > 400 * 1024) {
            return rejeter(new Error('Cette image reste trop lourde. Prenez une photo plus petite.'));
          }
          resoudre(resultat);
        };
        image.src = lecteur.result;
      };
      lecteur.readAsDataURL(fichier);
    });
  },

  async choisirPortrait(compte) {
    if (!this.portraits || this.portraits.length === 0) {
      const etat = await appeler(window.caisse.session.comptes());
      this.portraits = etat.portraits ?? [];
    }
    const retenu = await ouvrirBoite((fermer) => {
      let selection = compte.avatar;
      const erreur = creer('p', { classe: 'message erreur' });
      const cartes = new Map();

      /* La photo importee s'affiche en tete, avant les dessins : c'est elle
         que le patron vient de choisir, il doit la voir tout de suite. */
      const apercu = creer('div', { classe: 'portrait-apercu' });
      const dessinerApercu = () => {
        vider(apercu);
        apercu.append(portraitDeCompte({ ...compte, avatar: selection }, this.portraits));
      };

      const marquerSelection = () => {
        for (const [id, element] of cartes) element.classList.toggle('retenu', id === selection);
        dessinerApercu();
      };

      const fichier = creer('input', {
        classe: 'champ-photo-cachee',
        attributs: { type: 'file', accept: 'image/jpeg,image/png,image/webp' },
        sur: { change: async (evenement) => {
          const choisi = evenement.target.value && evenement.target.files[0];
          evenement.target.value = '';
          if (!choisi) return;
          try {
            afficherMessage(erreur, '');
            selection = await this.reduirePhoto(choisi);
            marquerSelection();
          } catch (probleme) {
            afficherMessage(erreur, probleme.message);
          }
        } },
      });

      const boutonPhoto = creer('button', {
        classe: 'bouton', texte: 'Importer une photo...',
        attributs: { type: 'button' },
        sur: { click: () => fichier.click() },
      });

      const grille = creer('div', { classe: 'grille-portraits' });
      for (const modele of this.portraits) {
        const carte = creer('button', {
          classe: 'portrait-choix' + (modele.id === selection ? ' retenu' : ''),
          attributs: { type: 'button', title: modele.id },
          sur: { click: () => { selection = modele.id; marquerSelection(); } },
        });
        carte.innerHTML = modele.svg;
        cartes.set(modele.id, carte);
        grille.append(carte);
      }
      dessinerApercu();

      return creer('form', { sur: { submit: async (e) => {
        e.preventDefault();
        try {
          fermer(await appeler(window.caisse.utilisateurs.avatar({ id: compte.id, avatar: selection })));
        } catch (probleme) { afficherMessage(erreur, probleme.message); }
      } } }, [
        creer('h3', { texte: 'Portrait de ' + compte.nom }),
        creer('p', { classe: 'aide', texte: 'Ce portrait apparait sur l ecran de connexion. Il ne donne aucun acces : le mot de passe reste exige.' }),
        erreur,
        creer('div', { classe: 'portrait-import' }, [apercu, boutonPhoto, fichier]),
        creer('p', { classe: 'aide', texte: 'La photo est rangee dans la base, reduite en vignette : elle suit la base si vous la copiez sur un autre poste. Vous pouvez aussi garder un dessin ci-dessous.' }),
        grille,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Retenir ce portrait', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (retenu) await this.chargerComptes();
  },

  async nouveauCompte() {
    const cree = await ouvrirBoite((fermer) => {
      const nom = creer('input', { attributs: { type: 'text', required: 'required' } });
      const identifiant = creer('input', { attributs: { type: 'text', required: 'required', autocomplete: 'off' } });
      const motDePasse = creer('input', { attributs: { type: 'password', required: 'required', autocomplete: 'new-password' } });
      const role = creer('select', {}, this.roles.map((r) =>
        creer('option', { texte: r.libelle, attributs: { value: r.code } })
      ));
      const erreur = creer('p', { classe: 'message erreur' });

      return creer('form', {
        sur: {
          submit: async (e) => {
            e.preventDefault();
            try {
              fermer(await appeler(window.caisse.utilisateurs.creer({
                nom: nom.value, identifiant: identifiant.value,
                motDePasse: motDePasse.value, role: role.value,
              })));
            } catch (probleme) {
              afficherMessage(erreur, probleme.message);
            }
          },
        },
      }, [
        creer('h3', { texte: 'Nouveau compte' }),
        erreur,
        creer('label', { texte: 'Nom complet' }, [nom]),
        creer('label', { texte: 'Identifiant' }, [identifiant]),
        creer('label', { texte: 'Mot de passe (3 caracteres minimum)' }, [motDePasse]),
        creer('label', { texte: 'Role' }, [role]),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Annuler',
            attributs: { type: 'button' }, sur: { click: () => fermer(null) },
          }),
          creer('button', { classe: 'bouton', texte: 'Creer', attributs: { type: 'submit' } }),
        ]),
      ]);
    });

    if (cree) await this.chargerComptes();
  },

  /** Barre de force : le compte voit tout de suite si son mot de passe tient. */
  jaugeMotDePasse(champ, contexte, aide, jauge) {
    const mettreAJour = () => {
      const valeur = champ.value;
      if (!valeur) {
        aide.textContent = 'Au moins ' + window.caisse.motDePasse.longueurMin + ' caracteres, avec une lettre et un chiffre.';
        jauge.className = 'jauge-mot-de-passe';
        return;
      }
      const soucis = window.caisse.motDePasse.problemes(valeur, contexte);
      if (soucis.length > 0) {
        aide.textContent = soucis[0];
        jauge.className = 'jauge-mot-de-passe faible';
        return;
      }
      const force = window.caisse.motDePasse.force(valeur, contexte);
      aide.textContent = 'Mot de passe ' + force.niveau + '.';
      jauge.className = 'jauge-mot-de-passe ' + force.niveau;
    };
    champ.addEventListener('input', mettreAJour);
    mettreAJour();
  },

  async changerMotDePasse(compte, { obligatoire = false } = {}) {
    return ouvrirBoite((fermer) => {
      const motDePasse = creer('input', { attributs: { type: 'password', required: 'required', autocomplete: 'new-password' } });
      const confirmation = creer('input', { attributs: { type: 'password', required: 'required', autocomplete: 'new-password' } });
      const erreur = creer('p', { classe: 'message erreur' });
      const aide = creer('small', { classe: 'aide' });
      const jauge = creer('div', { classe: 'jauge-mot-de-passe' }, [creer('span')]);
      this.jaugeMotDePasse(motDePasse, { identifiant: compte.identifiant, nom: compte.nom }, aide, jauge);

      const actions = [];
      if (!obligatoire) {
        actions.push(creer('button', {
          classe: 'bouton discret', texte: 'Annuler',
          attributs: { type: 'button' }, sur: { click: () => fermer(null) },
        }));
      }
      actions.push(creer('button', { classe: 'bouton', texte: 'Changer', attributs: { type: 'submit' } }));

      return creer('form', {
        sur: {
          submit: async (e) => {
            e.preventDefault();
            if (motDePasse.value !== confirmation.value) {
              return afficherMessage(erreur, 'Les deux mots de passe ne sont pas identiques.');
            }
            try {
              await appeler(window.caisse.utilisateurs.motDePasse({
                id: compte.id, motDePasse: motDePasse.value,
              }));
              fermer(true);
            } catch (probleme) {
              afficherMessage(erreur, probleme.message);
            }
          },
        },
      }, [
        creer('h3', { texte: obligatoire ? 'Changement obligatoire du mot de passe' : 'Mot de passe de ' + compte.nom }),
        obligatoire
          ? creer('p', { classe: 'aide', texte: 'Ce compte utilise encore le mot de passe livre avec le logiciel. Choisissez-en un nouveau pour ouvrir la caisse.' })
          : creer('span'),
        erreur,
        creer('label', { texte: 'Nouveau mot de passe' }, [motDePasse]),
        jauge,
        aide,
        creer('label', { texte: 'Confirmer le mot de passe' }, [confirmation]),
        creer('div', { classe: 'actions' }, actions),
      ]);
    }, { fermeturePossible: !obligatoire });
  },

  async activerCompte(compte) {
    if (compte.actif) {
      const confirme = await confirmer(
        'Desactiver ' + compte.nom + ' ?',
        'Ce compte ne pourra plus ouvrir la caisse. Ses ventes passees restent au journal.',
        'Desactiver'
      );
      if (!confirme) return;
    }
    await appeler(window.caisse.utilisateurs.activer({ id: compte.id, actif: !compte.actif }));
    await this.chargerComptes();
  },
};
