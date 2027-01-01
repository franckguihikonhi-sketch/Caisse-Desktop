'use strict';

/* Ecran de vente. Le panier vit ici, en memoire ; les totaux affiches viennent
   du meme calcul que celui du processus principal, mais l'enregistrement, lui,
   recalcule tout a partir de la base : l'ecran ne fait jamais foi. */

const Vente = {
  panier: [],
  mode: 'especes',
  clientCredit: null,
  caisseOuverte: false,
  articlesTrouves: [],
  familleActive: null,
  totaux: null,
  // Notes de table : null = vente directe au comptoir.
  noteActive: null,
  notesOuvertes: [],

  initialiser() {
    $('#champ-recherche').addEventListener('input', (e) => this.rechercher(e.target.value));
    $('#champ-recherche').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.articlesTrouves.length > 0) {
        e.preventDefault();
        this.choisirQuantites(this.articlesTrouves[0]);
      }
    });

    $('#remise-globale').addEventListener('input', () => this.rafraichirTotaux());
    $('#montant-recu').addEventListener('input', () => {
      this.rafraichirRendu();
      // L'acheteur doit voir sa monnaie se calculer pendant qu'on tape.
      this.envoyerEcranClient();
    });
    $('#bouton-choisir-client').addEventListener('click', () => this.choisirClientCredit());
    $('#bouton-encaisser').addEventListener('click', () => this.encaisser());

    for (const bouton of $$('#modes-paiement button')) {
      bouton.addEventListener('click', () => this.choisirMode(bouton.dataset.mode));
    }

    Douchette.ecouter(
      (code) => this.surCodeLu(code),
      () => $('#vue-vente').classList.contains('actif') &&
        !$('#voile').classList.contains('visible')
    );

    document.addEventListener('keydown', (evenement) => {
      const enVente = $('#vue-vente').classList.contains('actif');
      if (!enVente || $('#voile').classList.contains('visible')) return;
      if (evenement.key === 'F2') {
        evenement.preventDefault();
        this.encaisser();
      }
      if (evenement.key === 'F3') {
        evenement.preventDefault();
        $('#champ-recherche').focus();
        $('#champ-recherche').select();
      }
    });
  },

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    await this.actualiserCaisse();
    actions.append(creer('button', {
      classe: this.caisseOuverte ? 'bouton discret' : 'bouton',
      texte: this.caisseOuverte ? 'Caisse ouverte' : 'Ouvrir la caisse',
      sur: { click: () => this.ouvrirCaisseRapide() },
    }));
    if (this.caisseOuverte) $('#champ-recherche').focus();
    await this.chargerNotes();
    await this.rechercher('');
  },

  /* --- Notes de table -------------------------------------------------------
     Une note est une ardoise ouverte au nom d'une table. Chaque ajout part
     aussitot en base : si le poste s'eteint, la table n'est pas perdue, et un
     autre poste du reseau voit la meme commande. Rien n'est vendu ni sorti du
     stock avant l'encaissement. */

  modeRestaurant() {
    return document.body.dataset.activite === 'restaurant';
  },

  /* En boutique, la meme ardoise sert a mettre un ticket de cote : le client
     est parti chercher de l'argent, on encaisse le suivant, on le rappelle a
     son retour. Seul le vocabulaire change. */
  motNote(forme) {
    const restaurant = this.modeRestaurant();
    return {
      nouvelle: restaurant ? '+ Table' : 'Mettre en attente',
      titreNouvelle: restaurant ? 'Ouvrir une table' : 'Mettre ce ticket en attente',
      champ: restaurant ? 'Nom de la table' : 'Nom du ticket',
      exemple: restaurant ? 'Table 4, Terrasse 2, A emporter...' : 'Mme Konan, chemise bleue, moto...',
      renommer: restaurant ? 'Changer de table' : 'Renommer le ticket',
      vide: restaurant ? 'la table' : 'le ticket',
    }[forme];
  },

  async chargerNotes() {
    const bandeau = $('#bandeau-notes');
    if (!bandeau) return;
    bandeau.hidden = false;
    if (!this.modeRestaurant()) this.masquerPlanDeSalle();
    try {
      this.notesOuvertes = await appeler(window.caisse.notes.lister({ statut: 'ouverte' }));
    } catch (_erreur) {
      this.notesOuvertes = [];
    }
    if (this.noteActive) {
      const encore = this.notesOuvertes.find((n) => n.id === this.noteActive.id);
      if (encore) this.noteActive = encore;
      else this.quitterNote({ silencieux: true });
    }
    this.afficherBandeauNotes();
  },

  afficherBandeauNotes() {
    const bandeau = $('#bandeau-notes');
    if (!bandeau || bandeau.hidden) return;
    vider(bandeau);

    const onglets = creer('div', { classe: 'onglets-notes' });
    onglets.append(creer('button', {
      classe: 'onglet-note' + (this.noteActive ? '' : ' actif'),
      texte: 'Comptoir',
      attributs: { type: 'button', title: 'Vente directe, payee tout de suite' },
      sur: { click: () => this.quitterNote() },
    }));
    const places = this.planDeSalle();
    // Sans plan declare, on garde les onglets : seules les tables occupees
    // s'affichent, et on ouvre une table en tapant son nom.
    if (places.length === 0) {
      for (const note of this.notesOuvertes) {
        onglets.append(creer('button', {
          classe: 'onglet-note' + (this.noteActive?.id === note.id ? ' actif' : '')
            + (note.additionImprimee ? ' addition-remise' : ''),
          attributs: {
            type: 'button',
            title: note.additionImprimee
              ? 'Addition deja remise : ce ticket attend son reglement'
              : 'Rappeler ce ticket',
          },
          sur: { click: () => this.ouvrirNote(note.id) },
        }, [
          creer('span', { classe: 'nom-note', texte: note.libelle }),
          creer('span', { classe: 'total-note', texte: formater(note.totalTtc) }),
          // Le papier est parti : la table attend sa monnaie, pas une tournee.
          ...(note.additionImprimee
            ? [creer('span', { classe: 'pastille-addition', texte: 'Addition remise' })]
            : []),
        ]));
      }
    }
    onglets.append(creer('button', {
      classe: 'onglet-note ajout', texte: this.motNote('nouvelle'),
      attributs: {
        type: 'button',
        title: this.modeRestaurant()
          ? 'Ouvrir une table au nom libre'
          : 'Ranger le ticket en cours et servir le client suivant',
      },
      sur: { click: () => this.nouvelleNote() },
    }));
    bandeau.append(onglets);
    this.afficherPlanDeSalle(places);

    if (this.noteActive) {
      const actions = [
        creer('span', { classe: 'repere-note', texte: this.noteActive.numero + ' - ' + this.noteActive.libelle }),
      ];
      if (this.modeRestaurant()) {
        actions.push(creer('button', {
          classe: 'mini-action' + (this.noteActive.aEnvoyer > 0 ? ' en-attente' : ''),
          texte: this.noteActive.aEnvoyer > 0
            ? 'Envoyer au bar (' + this.noteActive.aEnvoyer + ')'
            : 'Rien a envoyer au bar',
          attributs: { type: 'button', ...(this.noteActive.aEnvoyer > 0 ? {} : { disabled: 'disabled' }) },
          sur: { click: () => this.envoyerEnPreparation() },
        }));
      }
      actions.push(
        creer('button', {
          classe: 'mini-action' + (this.noteActive.additionImprimee ? ' addition-remise' : ''),
          texte: this.noteActive.additionImprimee
            ? 'Reimprimer l addition'
            : (this.modeRestaurant() ? 'Imprimer l addition' : 'Imprimer le detail'),
          attributs: {
            type: 'button',
            title: 'Imprimer l addition et mettre ce ticket en attente de reglement',
          },
          sur: { click: () => this.imprimerAddition() },
        }),
        creer('button', { classe: 'mini-action', texte: this.motNote('renommer'), attributs: { type: 'button' }, sur: { click: () => this.deplacerNote() } }),
        creer('button', { classe: 'mini-action', texte: 'Separer l addition', attributs: { type: 'button' }, sur: { click: () => this.separerNote() } }),
        creer('button', { classe: 'mini-action danger', texte: 'Abandonner', attributs: { type: 'button' }, sur: { click: () => this.abandonnerNote() } })
      );
      bandeau.append(creer('div', { classe: 'actions-note' }, actions));
      return;
    }

    /* Rien n'est encore rattache, mais la commande est deja tapee : c'est le
       geste de tous les soirs au maquis. On prend la commande au comptoir,
       puis on dit a quelle table elle appartient. Le chemin doit etre sous les
       yeux, pas cache dans le plan de salle. */
    const libres = this.lignesHorsNote();
    if (libres.length === 0) return;
    const articles = libres.reduce((total, ligne) => total + ligne.quantite, 0);
    bandeau.append(creer('div', { classe: 'actions-note' }, [
      creer('span', {
        classe: 'repere-note',
        texte: articles + ' article(s) au comptoir',
      }),
      creer('button', {
        classe: 'mini-action en-attente',
        texte: this.modeRestaurant() ? 'Envoyer sur une table' : 'Mettre ce ticket en attente',
        attributs: { type: 'button' },
        sur: { click: () => (this.modeRestaurant() ? this.choisirTable() : this.nouvelleNote()) },
      }),
      /* Le client demande son addition avant meme d'etre installe quelque
         part : un seul bouton imprime le papier et range le ticket. */
      creer('button', {
        classe: 'mini-action',
        texte: this.modeRestaurant() ? 'Imprimer l addition' : 'Imprimer le detail',
        attributs: {
          type: 'button',
          title: 'Imprimer l addition et mettre ce ticket en attente de reglement',
        },
        sur: { click: () => this.imprimerAddition() },
      }),
    ]));
  },

  /**
   * Demande sur quelle table poser la commande en cours.
   *
   * Les tables libres sont proposees en premier, les occupees ensuite : y
   * ajouter une tournee est courant, mais c'est un choix delibere. Hors plan,
   * on tape le nom.
   */
  async choisirTable() {
    const places = this.planDeSalle();
    const libelle = await ouvrirBoite((fermer) => {
      const erreur = creer('p', { classe: 'message erreur' });
      const champ = creer('input', {
        attributs: { type: 'text', maxlength: '40', placeholder: this.motNote('exemple') },
      });

      const grille = creer('div', { classe: 'grille-tables choix-table' });
      for (const place of [...places].sort((a, b) => Number(a.occupee) - Number(b.occupee))) {
        grille.append(creer('button', {
          classe: 'table-salle ' + (place.occupee ? 'occupee' : 'libre'),
          attributs: { type: 'button' },
          sur: { click: () => fermer(place.libelle) },
        }, [
          creer('span', { classe: 'nom-table', texte: place.libelle }),
          creer('span', {
            classe: 'etat-table',
            texte: place.occupee ? formater(place.total) : 'Libre',
          }),
          // Une table deja partagee le dit : on sait qu'on devra designer
          // l'addition avant de poser la commande.
          ...(place.partagee
            ? [creer('span', { classe: 'part-table', texte: place.nombreGroupes + ' clients' })]
            : []),
        ]));
      }

      return creer('form', { sur: { submit: (e) => {
        e.preventDefault();
        const valeur = champ.value.trim();
        if (!valeur) return afficherMessage(erreur, 'Choisissez une table, ou tapez son nom.');
        fermer(valeur);
      } } }, [
        creer('h3', { texte: 'Sur quelle table ?' }),
        erreur,
        creer('p', {
          classe: 'aide',
          texte: 'Une table occupee peut recevoir un client de plus : il aura sa propre addition.',
        }),
        ...(places.length > 0 ? [grille] : []),
        creer('label', { texte: 'Ou un nom libre' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Valider', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (!libelle) return;
    await this.ouvrirTable(libelle);
  },

  /* --- Plan de salle --------------------------------------------------------
     Les tables sont un simple reglage ("Table 1-12"), pas une donnee de la
     base. Une table dont le nom porte une note ouverte est occupee ; toutes
     les autres sont libres. Encaisser la note libere donc la table d'un seul
     geste, et il n'existe aucun moyen de rendre une table libre sans que
     l'argent soit passe en caisse. */

  planDeSalle() {
    if (!this.modeRestaurant()) return [];
    if (typeof PlanSalle === 'undefined') return [];
    const tables = PlanSalle.listerTables(App.parametres?.['restaurant.tables']);
    if (tables.length === 0) return [];
    return PlanSalle.construirePlan({ tables, notes: this.notesOuvertes });
  },

  masquerPlanDeSalle() {
    const hote = $('#plan-salle-entete');
    if (!hote) return;
    vider(hote);
    hote.hidden = true;
  },

  /* Le plan s'affiche dans l'entete, sur la ligne du titre : la colonne du
     panier garde ainsi toute sa hauteur pour les plats commandes. */
  afficherPlanDeSalle(places) {
    const hote = $('#plan-salle-entete');
    if (!hote) return;
    vider(hote);
    if (!places || places.length === 0) {
      hote.hidden = true;
      return;
    }
    hote.hidden = false;
    hote.append(this.construirePlanDeSalle(places));
  },

  construirePlanDeSalle(places) {
    const resume = PlanSalle.resumerPlan(places);
    const plan = creer('div', { classe: 'plan-salle' });

    plan.append(creer('div', { classe: 'resume-salle' }, [
      creer('span', {
        classe: 'etat-salle',
        texte: resume.libres + '/' + resume.total + ' libres',
      }),
      creer('span', {
        classe: 'encours-salle',
        texte: resume.occupees > 0 ? formater(resume.encaisse) : 'Salle vide',
      }),
    ]));

    const grille = creer('div', { classe: 'grille-tables' });
    for (const place of places) grille.append(this.construireCaseTable(place));
    plan.append(grille);
    return plan;
  },

  /**
   * Une case du plan. Une table peut porter plusieurs additions : le petit
   * "+" en installe une de plus sans deranger les clients deja assis.
   */
  construireCaseTable(place) {
    const classes = ['table-salle', place.occupee ? 'occupee' : 'libre'];
    if (!place.auPlan) classes.push('hors-plan');
    if (place.occupee && place.groupes?.some((g) => g.noteId === this.noteActive?.id)) {
      classes.push('actif');
    }
    if (place.aEnvoyer > 0) classes.push('en-attente');
    if (place.partagee) classes.push('partagee');
    // Addition deja remise : cette table attend sa monnaie, on ne lui
    // repasse pas une commande sans s'en rendre compte.
    if (place.additionRemise) classes.push('addition-remise');

    const tuile = creer('button', {
      classe: classes.join(' '),
      attributs: {
        type: 'button',
        title: this.resumerPlace(place),
      },
      sur: { click: () => this.toucherTable(place) },
    }, [
      creer('span', { classe: 'nom-table', texte: place.libelle }),
      creer('span', {
        classe: 'etat-table',
        texte: place.occupee ? formater(place.total) : 'Libre',
      }),
      ...(place.partagee
        ? [creer('span', { classe: 'part-table', texte: place.nombreGroupes + ' clients' })]
        : []),
      ...(place.aEnvoyer > 0
        ? [creer('span', { classe: 'pastille-table', texte: String(place.aEnvoyer) })]
        : []),
      ...(place.additionRemise
        ? [creer('span', { classe: 'pastille-addition', texte: 'Addition remise' })]
        : []),
    ]);

    if (!place.occupee) return tuile;

    // Table occupee : on peut toujours y asseoir quelqu un d autre.
    return creer('div', { classe: 'case-table' }, [
      tuile,
      creer('button', {
        classe: 'ajout-groupe',
        texte: '+',
        attributs: {
          type: 'button',
          title: 'Asseoir un autre client sur ' + place.libelle
            + ' (addition separee). La table peut servir plusieurs groupes.',
          'aria-label': 'Nouveau client sur ' + place.libelle,
        },
        sur: { click: () => this.nouveauGroupe(place.libelle) },
      }),
    ]);
  },

  /** Le texte de survol d une table, selon qu'elle est libre, prise ou partagee. */
  resumerPlace(place) {
    if (!place.occupee) {
      return place.libelle + ' est libre. Cliquez pour ouvrir la table.';
    }
    if (place.partagee) {
      return place.libelle + ' : ' + place.nombreGroupes + ' clients separes, '
        + formater(place.total) + ' en tout. Cliquez pour choisir l addition.';
    }
    return place.libelle + ' : ' + place.nombreArticles + ' article(s), '
      + formater(place.total) + '. Encaissez pour liberer la table.';
  },

  /**
   * Clic sur une table. Un seul client : on ouvre son addition tout de suite,
   * comme avant. Plusieurs : on demande de qui il s'agit, sinon la tournee
   * tomberait sur la mauvaise addition.
   */
  async toucherTable(place) {
    if (!place.occupee) return this.ouvrirTable(place.libelle);
    if (!place.partagee) return this.ouvrirNote(place.noteId);
    return this.choisirGroupe(place);
  },

  /**
   * Demande a qui appartient la commande, parmi les groupes assis a la table.
   */
  async choisirGroupe(place) {
    const choix = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: place.libelle + ' : quelle addition ?' }),
      creer('p', {
        classe: 'aide',
        texte: place.nombreGroupes + ' clients separes partagent cette table. '
          + 'Chacun paie la sienne.',
      }),
      creer('div', { classe: 'liste-choix' }, place.groupes.map((groupe) => creer('button', {
        classe: 'choix-ligne' + (this.noteActive?.id === groupe.noteId ? ' actif' : ''),
        attributs: { type: 'button' },
        sur: { click: () => fermer({ noteId: groupe.noteId }) },
      }, [
        creer('span', { texte: groupe.libelle }),
        creer('span', {
          texte: formater(groupe.total)
            + (groupe.aEnvoyer > 0 ? '  -  ' + groupe.aEnvoyer + ' a envoyer' : ''),
        }),
      ]))),
      creer('div', { classe: 'actions' }, [
        creer('button', {
          classe: 'bouton discret', texte: 'Annuler',
          attributs: { type: 'button' }, sur: { click: () => fermer(null) },
        }),
        creer('button', {
          classe: 'bouton', texte: 'Nouveau client sur cette table',
          attributs: { type: 'button' }, sur: { click: () => fermer({ nouveau: true }) },
        }),
      ]),
    ]));
    if (!choix) return;
    if (choix.nouveau) return this.nouveauGroupe(place.libelle);
    return this.ouvrirNote(choix.noteId);
  },

  /**
   * Installe un client de plus sur une table deja occupee.
   *
   * C'est le cas du client seul a une table de huit : personne ne bouge, on
   * ouvre simplement une deuxieme addition a cote. Si une commande est deja
   * tapee au comptoir, elle part sur cette nouvelle addition.
   */
  async nouveauGroupe(table) {
    const aReporter = this.noteActive ? [] : this.lignesHorsNote();
    try {
      let note = await appeler(window.caisse.notes.ouvrirSurTable({ table }));
      if (aReporter.length > 0) note = await this.reporterPanierSur(note, aReporter);

      this.noteActive = note;
      this.clientCredit = null;
      await this.chargerNotes();
      this.chargerPanierDepuisNote();
      this.afficherBandeauNotes();
      annoncer(
        note.libelle + ' ouverte sur ' + table + ' : addition separee.',
        'succes'
      );
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  /**
   * Ouvre une table dont le nom est deja connu, et y verse la commande en
   * cours. Ici on ne demande rien : designer la table EST la reponse. Une
   * table deja ouverte recoit la tournee supplementaire plutot que de refuser
   * le nom.
   */
  async ouvrirTable(libelle) {
    /* La table peut deja porter plusieurs additions : on ne devine pas a
       laquelle ajouter la tournee, on demande. */
    const partagee = this.planDeSalle().find(
      (p) => p.partagee && String(p.libelle).trim().toLowerCase() === String(libelle).trim().toLowerCase()
    );
    if (partagee) return this.choisirGroupe(partagee);

    const aReporter = this.noteActive ? [] : this.lignesHorsNote();
    try {
      const place = (n) => String(n.table ?? n.libelle).trim().toLowerCase();
      const deja = this.notesOuvertes.find((n) => place(n) === String(libelle).trim().toLowerCase());
      let note = deja
        ? await appeler(window.caisse.notes.lire({ id: deja.id }))
        : await appeler(window.caisse.notes.ouvrir({ libelle }));
      if (aReporter.length > 0) note = await this.reporterPanierSur(note, aReporter);

      this.noteActive = note;
      this.clientCredit = null;
      await this.chargerNotes();
      this.chargerPanierDepuisNote();
      this.afficherBandeauNotes();
      annoncer(
        aReporter.length > 0
          ? aReporter.length + ' ligne(s) posees sur ' + note.libelle + '.'
          : note.libelle + (deja ? ' rappelee.' : ' ouverte.'),
        'succes'
      );
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  /** Demande un nom de table et rend la saisie, ou null. */
  demanderLibelle(titre, valeurInitiale = '') {
    return ouvrirBoite((fermer) => {
      const champ = creer('input', {
        attributs: { type: 'text', maxlength: '40', placeholder: this.motNote('exemple'), value: valeurInitiale },
      });
      const erreur = creer('p', { classe: 'message erreur' });
      const valider = () => {
        const valeur = champ.value.trim();
        if (!valeur) return afficherMessage(erreur, 'Donnez un nom a la note.');
        fermer(valeur);
      };
      const formulaire = creer('form', { sur: { submit: (e) => { e.preventDefault(); valider(); } } }, [
        creer('h3', { texte: titre }),
        erreur,
        creer('label', { texte: this.motNote('champ') }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Valider', attributs: { type: 'submit' } }),
        ]),
      ]);
      return formulaire;
    });
  },

  /** Les lignes libres du panier, celles qui ne vivent encore qu'a l'ecran. */
  lignesHorsNote() {
    return this.panier.filter((l) => !l.ligneNoteId && l.quantite > 0);
  },

  /** Recopie en base les lignes tapees au comptoir. Rend la note a jour. */
  async reporterPanierSur(note, lignes) {
    let aJour = note;
    for (const ligne of lignes) {
      try {
        aJour = await appeler(window.caisse.notes.ajouterLigne({
          id: note.id,
          reference: ligne.reference,
          quantite: ligne.quantite,
          uniteVente: ligne.uniteVente,
          remisePourcent: ligne.remisePourcent ?? 0,
          matiereId: ligne.matiereId ?? null,
        }));
      } catch (erreur) {
        annoncer(ligne.designation + ' : ' + erreur.message, 'erreur');
      }
    }
    return aJour;
  },

  async nouvelleNote() {
    const enAttente = this.noteActive ? [] : this.lignesHorsNote();
    // En boutique, mettre en attente sans rien dans le panier n'a pas de sens.
    if (!this.modeRestaurant() && enAttente.length === 0) {
      return annoncer('Saisissez d abord les articles, puis mettez le ticket en attente.', 'avertissement');
    }
    const libelle = await this.demanderLibelle(this.motNote('titreNouvelle'));
    if (!libelle) return;
    try {
      let note = await appeler(window.caisse.notes.ouvrir({ libelle }));
      if (enAttente.length > 0) note = await this.reporterPanierSur(note, enAttente);
      await this.chargerNotes();

      if (this.modeRestaurant()) {
        await this.ouvrirNote(note.id);
        annoncer(note.libelle + ' ouverte.', 'succes');
        return;
      }
      // Le ticket est range : le comptoir se libere pour le client suivant.
      this.quitterNote();
      annoncer(note.libelle + ' mis en attente. Cliquez son onglet pour le rappeler.', 'succes');
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  async ouvrirNote(id) {
    /* Une commande tapee hors note ne vit qu'en memoire. Ouvrir une table
       remplacait le panier par celui de la note : tout ce qui venait d'etre
       saisi disparaissait, sans un mot. On le propose donc au report. Une
       note deja active, elle, est deja enregistree en base : rien a sauver. */
    const enAttente = this.noteActive ? [] : this.lignesHorsNote();

    let note;
    try {
      note = await appeler(window.caisse.notes.lire({ id }));
    } catch (erreur) {
      return annoncer(erreur.message, 'erreur');
    }
    this.noteActive = note;
    this.clientCredit = null;

    if (enAttente.length > 0) {
      const reporter = await confirmer(
        'Commande en cours',
        enAttente.length + ' ligne(s) ont ete saisies hors note. Les reporter sur '
          + note.libelle + ' ? Sinon elles seront abandonnees.',
        'Reporter sur la note'
      );
      if (reporter) {
        this.noteActive = await this.reporterPanierSur(note, enAttente);
        await this.chargerNotes();
      }
    }

    this.chargerPanierDepuisNote();
    this.afficherBandeauNotes();
    $('#champ-recherche').focus();
  },

  quitterNote({ silencieux = false } = {}) {
    this.noteActive = null;
    this.panier = [];
    this.afficherPanier();
    this.afficherBandeauNotes();
    if (!silencieux) $('#champ-recherche').focus();
  },

  /** Le panier affiche n'est que le reflet de la note rangee en base. */
  chargerPanierDepuisNote() {
    this.panier = (this.noteActive?.lignes ?? []).map((l) => ({
      cle: 'note-' + l.id,
      ligneNoteId: l.id,
      reference: l.reference,
      designation: (l.demi ? '1/2 ' : '') + l.designation,
      prixUnitaire: l.prixUnitaire,
      prixCatalogue: l.prixCatalogue ?? l.prixUnitaire,
      prixModifie: Boolean(l.prixModifie),
      demi: Boolean(l.demi),
      composition: l.composition ?? null,
      tauxTva: l.tauxTva,
      quantite: l.quantite,
      uniteVente: l.uniteVente,
      facteurStock: l.facteurStock,
      piecesParCarton: l.facteurStock,
      remisePourcent: l.remisePourcent,
      // Le stock reel est verifie en base a l'encaissement.
      stock: Number.MAX_SAFE_INTEGER,
    }));
    this.afficherPanier();
  },

  async rafraichirNote() {
    if (!this.noteActive) return;
    this.noteActive = await appeler(window.caisse.notes.lire({ id: this.noteActive.id }));
    this.chargerPanierDepuisNote();
    await this.chargerNotes();
  },

  /**
   * Le bon part au bar. Rien n'est encaisse.
   *
   * Il n'y a plus de bon de cuisine : le trajet jusqu'a la cuisine faisait
   * perdre trop de temps au serveur. La cuisine est prevenue de vive voix,
   * et la matiere est deja decomptee des la saisie de la commande.
   */
  async envoyerEnPreparation() {
    if (!this.noteActive) return;
    try {
      const resultat = await appeler(window.caisse.notes.envoyer({ id: this.noteActive.id }));
      await this.rafraichirNote();
      const articles = resultat.postes.reduce((s, p) => s + p.articles, 0);
      annoncer(articles > 0
        ? 'Bon de bar imprime : ' + articles + ' ligne(s).'
        : 'Rien a envoyer au bar.', 'succes');
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  /**
   * Un nom de mise en attente encore libre : « Attente 1 », « Attente 2 »...
   *
   * Le client demande son addition au comptoir, la caissiere n'a pas le
   * temps de taper un nom : la caisse en trouve un, et le numero imprime
   * en haut du papier suffit a retrouver le ticket.
   */
  nomAttenteLibre() {
    const pris = new Set((this.notesOuvertes ?? [])
      .map((n) => String(n.libelle ?? '').trim().toLowerCase()));
    for (let rang = 1; rang <= 99; rang += 1) {
      const nom = 'Attente ' + rang;
      if (!pris.has(nom.toLowerCase())) return nom;
    }
    return 'Attente ' + Date.now();
  },

  /**
   * L'addition du client, imprimee quand on le veut - et le ticket se range.
   *
   * C'est le geste de tous les soirs : le client demande l'addition, on la
   * lui pose sur la table, et la caisse doit redevenir libre tout de suite
   * pour le client suivant. Rien n'est encaisse : l'argent n'est pas encore
   * la, la note reste ouverte et se rappelle d'un clic sur son onglet ou sur
   * sa table.
   *
   * Une commande tapee au comptoir, qui ne vit encore qu'a l'ecran, est
   * d'abord rangee sur une note : sans cela il n'y aurait rien a rappeler
   * apres l'impression, et l'addition partirait dans le vide.
   */
  async imprimerAddition() {
    if (!this.noteActive) {
      const enAttente = this.lignesHorsNote();
      if (enAttente.length === 0) {
        return annoncer('Rien a imprimer : commencez par saisir la commande.', 'avertissement');
      }
      try {
        const note = await appeler(window.caisse.notes.ouvrir({ libelle: this.nomAttenteLibre() }));
        this.noteActive = await this.reporterPanierSur(note, enAttente);
        this.clientCredit = null;
        await this.chargerNotes();
        this.chargerPanierDepuisNote();
      } catch (erreur) {
        return annoncer(erreur.message, 'erreur');
      }
    }

    const range = this.noteActive;
    try {
      const resultat = await appeler(window.caisse.notes.addition({ id: range.id }));
      // Le papier est sur la table : le comptoir se libere pour le suivant.
      this.quitterNote();
      await this.chargerNotes();
      annoncer(
        (resultat.reimpression ? 'Addition reimprimee pour ' : 'Addition remise a ')
          + resultat.libelle + ' : ' + formater(resultat.total)
          + '. Le ticket attend son reglement - cliquez ' + resultat.libelle + ' pour l encaisser.',
        'succes'
      );
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  async deplacerNote() {
    if (!this.noteActive) return;
    const libelle = await this.demanderLibelle('Changer de table', this.noteActive.libelle);
    if (!libelle) return;
    try {
      await appeler(window.caisse.notes.renommer({ id: this.noteActive.id, libelle }));
      await this.rafraichirNote();
      annoncer('Note deplacee vers ' + libelle + '.', 'succes');
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  async separerNote() {
    if (!this.noteActive || this.noteActive.lignes.length === 0) {
      return annoncer('Cette note est vide.', 'avertissement');
    }
    const note = this.noteActive;
    const choix = await ouvrirBoite((fermer) => {
      const erreur = creer('p', { classe: 'message erreur' });
      const nom = creer('input', { attributs: { type: 'text', maxlength: '40', value: note.libelle + ' bis' } });
      const champs = new Map();
      const lignes = note.lignes.map((l) => {
        const entree = creer('input', {
          attributs: { type: 'number', min: '0', step: '1', max: String(l.quantite), value: '0' },
        });
        champs.set(l.id, entree);
        return creer('div', { classe: 'ligne-separation' }, [
          creer('span', { texte: l.designation + '  (' + l.quantite + ')' }),
          entree,
        ]);
      });
      return creer('form', { sur: { submit: (e) => {
        e.preventDefault();
        const parts = [...champs.entries()]
          .map(([ligneId, entree]) => ({ ligneId, quantite: Number(entree.value) || 0 }))
          .filter((p) => p.quantite > 0);
        if (parts.length === 0) return afficherMessage(erreur, 'Choisissez au moins un article a separer.');
        if (!nom.value.trim()) return afficherMessage(erreur, 'Donnez un nom a la nouvelle note.');
        fermer({ libelle: nom.value.trim(), parts });
      } } }, [
        creer('h3', { texte: 'Separer l addition de ' + note.libelle }),
        erreur,
        creer('p', { classe: 'aide', texte: 'Indiquez ce qui part sur la nouvelle note. Le reste demeure sur la table.' }),
        creer('label', { texte: 'Nom de la nouvelle note' }, [nom]),
        ...lignes,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Separer', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (!choix) return;
    try {
      const resultat = await appeler(window.caisse.notes.scinder({ id: note.id, ...choix }));
      await this.chargerNotes();
      await this.ouvrirNote(resultat.nouvelle.id);
      annoncer(resultat.nouvelle.libelle + ' : ' + formater(resultat.nouvelle.totalTtc) + ' a encaisser.', 'succes');
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  async abandonnerNote() {
    if (!this.noteActive) return;
    const note = this.noteActive;
    const motif = await ouvrirBoite((fermer) => {
      const champ = creer('input', { attributs: { type: 'text', placeholder: 'Client parti, erreur de saisie...' } });
      const erreur = creer('p', { classe: 'message erreur' });
      return creer('form', { sur: { submit: (e) => {
        e.preventDefault();
        if (!champ.value.trim()) return afficherMessage(erreur, 'Le motif est obligatoire : il reste a l historique.');
        fermer(champ.value.trim());
      } } }, [
        creer('h3', { texte: 'Abandonner ' + note.libelle + ' ?' }),
        erreur,
        creer('p', { texte: 'La note est conservee a l historique avec son motif. Rien n a ete vendu.' }),
        creer('label', { texte: 'Motif' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Revenir', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton danger', texte: 'Abandonner', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (!motif) return;
    try {
      await appeler(window.caisse.notes.annuler({ id: note.id, motif }));
      this.quitterNote({ silencieux: true });
      await this.chargerNotes();
      annoncer(note.libelle + ' abandonnee.', 'succes');
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  async actualiserCaisse() {
    try {
      const etat = await appeler(window.caisse.caisseJournee.etat());
      this.caisseOuverte = Boolean(etat.ouverte);
      this.appliquerEtatCaisse();
      this.rafraichirTotaux();
      return etat;
    } catch (_erreur) {
      this.caisseOuverte = false;
      this.appliquerEtatCaisse();
      this.rafraichirTotaux();
      return null;
    }
  },

  appliquerEtatCaisse() {
    const fermee = !this.caisseOuverte;
    $('#vue-vente')?.classList.toggle('caisse-fermee', fermee);
    const statut = $('#statut-caisse-vente');
    if (statut) {
      statut.textContent = fermee ? 'Caisse fermee' : 'Caisse ouverte';
      statut.className = 'pos-statut ' + (fermee ? 'fermee' : 'ouverte');
    }
    const recherche = $('#champ-recherche');
    if (recherche) recherche.disabled = fermee;
    const remise = $('#remise-globale');
    if (remise) remise.disabled = fermee;
    const recu = $('#montant-recu');
    if (recu) recu.disabled = fermee;
    const client = $('#bouton-choisir-client');
    if (client) client.disabled = fermee;
    for (const bouton of $$('#modes-paiement button')) bouton.disabled = fermee;
  },

  mettreAJourAfficheur() {
    const quantite = this.panier.reduce((somme, ligne) => somme + ligne.quantite, 0);
    const compteur = $('#compteur-panier');
    if (compteur) {
      compteur.textContent = quantite + ' article' + (quantite > 1 ? 's' : '');
      compteur.classList.toggle('actif', quantite > 0);
    }
    const afficheur = $('#afficheur-total-vente');
    if (afficheur) afficheur.textContent = formater(this.totaux?.totalTtc ?? 0);
    this.envoyerEcranClient();
  },

  /* Caisses a double ecran : l'acheteur suit ce qui passe et voit sa monnaie.
     Appel volontairement silencieux -- un ecran client en panne ne doit
     jamais bloquer un encaissement. */
  envoyerEcranClient() {
    if (!window.caisse?.ecranClient) return;
    // Les lignes calculees portent le nom ET le total remise comprise. Le
    // panier brut ne sert que si le calcul a echoue : sans cela l'acheteur
    // voyait « x1 » sans nom et sans prix.
    const source = this.totaux?.lignes ?? this.panier;
    window.caisse.ecranClient.afficher({
      panier: source.map((ligne) => ({
        libelle: ligne.designation,
        quantite: ligne.quantite,
        totalTtc: ligne.totalTtc ?? (ligne.prixUnitaire ?? 0) * (ligne.quantite ?? 0),
      })),
      totaux: this.totaux ? { totalTtc: this.totaux.totalTtc } : null,
      mode: this.mode,
      recu: Number($('#montant-recu')?.value) || 0,
    }).catch(() => {});
  },

  async ouvrirCaisseRapide() {
    const etat = await this.actualiserCaisse();
    if (etat?.ouverte) {
      annoncer('Caisse ouverte depuis ' + heureDe(etat.session.ouverteLe) + '.', 'succes');
      return;
    }
    const ouverte = await Journal.ouvrirCaisse();
    if (ouverte) {
      await this.actualiserCaisse();
      await this.activer();
      annoncer('Caisse ouverte. Vous pouvez encaisser.', 'succes');
    }
  },

  async rechercher(texte) {
    if (!this.caisseOuverte) {
      this.articlesTrouves = [];
      this.afficherResultats();
      return;
    }
    try {
      this.articlesTrouves = await appeler(window.caisse.articles.chercher({ texte }));
    } catch (erreur) {
      this.articlesTrouves = [];
    }
    this.afficherResultats();
  },

  /** Onglets de familles : un serveur choisit dans la carte, il ne scanne pas. */
  afficherFamilles(articles) {
    const zone = $('#familles-vente');
    if (!zone) return;
    vider(zone);
    const familles = [...new Set(articles.map((a) => a.categorie).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'fr'));
    zone.hidden = familles.length === 0;
    if (zone.hidden) {
      this.familleActive = null;
      return;
    }
    if (this.familleActive && !familles.includes(this.familleActive)) this.familleActive = null;

    const onglet = (libelle, valeur) => creer('button', {
      classe: 'onglet-famille' + (this.familleActive === valeur ? ' actif' : ''),
      texte: libelle,
      attributs: { type: 'button' },
      sur: {
        click: () => {
          this.familleActive = valeur;
          this.afficherResultats();
        },
      },
    });
    zone.append(onglet('Tout', null));
    for (const famille of familles) zone.append(onglet(famille, famille));
  },

  afficherResultats() {
    const zone = $('#resultats-articles');
    vider(zone);

    if (!this.caisseOuverte) {
      zone.append(creer('div', { classe: 'verrou-caisse' }, [
        creer('strong', { texte: 'Caisse fermee' }),
        creer('p', { texte: "Aucune vente ne peut etre preparee ni encaissee tant que la caisse journaliere n'est pas ouverte." }),
        creer('button', { classe: 'bouton', texte: 'Ouvrir la caisse', sur: { click: () => this.ouvrirCaisseRapide() } }),
      ]));
      return;
    }

    this.afficherFamilles(this.articlesTrouves);
    const visibles = this.familleActive
      ? this.articlesTrouves.filter((a) => a.categorie === this.familleActive)
      : this.articlesTrouves;

    if (visibles.length === 0) {
      zone.append(creer('p', { classe: 'vide', texte: 'Aucun article ne correspond.' }));
      return;
    }

    /* Un produit vendu en plusieurs formats (APF petit, moyen, grand) occupe
       une seule carte : on demande le format au moment de servir. */
    const entrees = typeof Declinaisons === 'undefined'
      ? visibles.map((article) => ({ groupe: false, article }))
      : Declinaisons.grouper(visibles);

    for (const entree of entrees) {
      if (entree.groupe) {
        zone.append(this.carteDeclinaisons(entree));
        continue;
      }
      const article = entree.article;
      const suitStock = article.suiviStock !== false;
      const restant = this.restantStock(article);
      const epuise = suitStock && restant <= 0;
      const boutonChoisir = article.venteCarton && article.piecesParCarton > 1
        ? creer('button', {
          classe: 'mini-action',
          texte: 'Choisir carton / ' + motPiece(),
          attributs: { type: 'button', title: 'Vendre en cartons, en ' + motPiece(2) + ', ou les deux' },
          sur: { click: (e) => { e.stopPropagation(); this.choisirQuantites(article); } },
        })
        : null;
      if (boutonChoisir && epuise) boutonChoisir.disabled = true;

      zone.append(creer('div', {
        classe: 'article fiche' + (epuise ? ' epuise' : '') + (article.venteCarton ? ' conditionne' : ''),
        sur: { click: () => (epuise ? null : this.choisirQuantites(article)) },
      }, [
        // Modele de fiche produit : la photo tient toute la hauteur a gauche,
        // le nom coiffe la fiche en bandeau, les chiffres se lisent dessous.
        this.vignetteArticle(article),
        creer('div', { classe: 'article-corps' }, [
          creer('div', { classe: 'article-entete' }, [
            creer('div', { classe: 'designation', texte: article.designation, attributs: { title: article.designation } }),
          ]),
          creer('div', { classe: 'article-chiffres' }, [
            creer('div', { classe: 'ligne-vente' }, [
              creer('div', { classe: 'prix montant prix-principal' }, [
                creer('strong', { texte: formater(article.prixUnitaire) }),
                creer('em', { texte: '/ ' + motPiece() }),
              ]),
              ...(article.venteCarton ? [creer('div', {
                classe: 'prix-carton montant',
                texte: formater(prixUnite(article, 'carton')) + ' / carton',
              })] : []),
            ]),
            this.affichagePrixAchat(article),
            creer('div', { classe: 'ligne-etat' }, [
              ...this.etiquettesArticle(article),
              suitStock
                ? creer('div', {
                  classe: 'stock' + (epuise ? ' epuise' : (restant > 0 && restant <= article.seuilAlerte ? ' bas' : '')),
                  texte: epuise ? 'Epuise' : formaterStock(restant, article),
                })
                : creer('div', { classe: 'stock sans-stock', texte: 'a la demande' }),
            ]),
            ...(boutonChoisir ? [boutonChoisir] : []),
          ]),
        ]),
      ]));
    }
  },

  /**
   * Carte d'un produit vendu en plusieurs formats.
   *
   * Elle montre la fourchette de prix et le nombre de formats ; le prix exact
   * se fixe au clic, quand le serveur dit lequel le client a commande.
   */
  carteDeclinaisons(entree) {
    const disponibles = entree.formats.filter((f) => {
      const article = f.article;
      return article.suiviStock === false || this.restantStock(article) > 0;
    });
    const epuise = disponibles.length === 0;

    return creer('div', {
      classe: 'article fiche declinee' + (epuise ? ' epuise' : ''),
      attributs: {
        title: entree.produit + ' : ' + entree.formats.length + ' formats. '
          + 'Cliquez pour choisir celui que le client a commande.',
      },
      sur: { click: () => (epuise ? null : this.choisirFormat(entree)) },
    }, [
      creer('div', { classe: 'article-vignette', texte: this.initialesArticle({ designation: entree.produit }) }),
      creer('div', { classe: 'article-corps' }, [
        creer('div', { classe: 'article-entete' }, [
          creer('div', { classe: 'designation', texte: entree.produit, attributs: { title: entree.produit } }),
        ]),
        creer('div', { classe: 'article-chiffres' }, [
          creer('div', { classe: 'ligne-vente' }, [
            creer('div', { classe: 'prix montant prix-principal' }, [
              creer('strong', { texte: Declinaisons.fourchette(entree, formater) }),
            ]),
          ]),
          creer('div', { classe: 'ligne-etat' }, [
            creer('div', {
              classe: 'etiquette-format',
              texte: entree.formats.length + ' formats',
            }),
            epuise
              ? creer('div', { classe: 'stock epuise', texte: 'Epuise' })
              : creer('div', { classe: 'stock sans-stock', texte: 'au choix' }),
          ]),
        ]),
      ]),
    ]);
  },

  /** Demande quel format du produit le client a commande. */
  async choisirFormat(entree) {
    const choix = await ouvrirBoite((fermer) => creer('div', {}, [
      creer('h3', { texte: entree.produit + ' : quel format ?' }),
      creer('p', {
        classe: 'aide',
        texte: 'Chaque format a son prix et son stock. Celui que vous choisissez '
          + 'est celui qui part sur le ticket.',
      }),
      creer('div', { classe: 'liste-choix' }, entree.formats.map((format) => {
        const article = format.article;
        const suitStock = article.suiviStock !== false;
        const restant = this.restantStock(article);
        const epuise = suitStock && restant <= 0;
        const bouton = creer('button', {
          classe: 'choix-ligne',
          attributs: { type: 'button' },
          sur: { click: () => fermer(epuise ? null : article) },
        }, [
          creer('span', { texte: format.libelle }),
          creer('span', {
            texte: formater(article.prixUnitaire)
              + (epuise ? '  -  epuise' : (suitStock ? '  -  ' + restant + ' en stock' : '')),
          }),
        ]);
        if (epuise) bouton.disabled = true;
        return bouton;
      })),
      creer('div', { classe: 'actions' }, [
        creer('button', {
          classe: 'bouton discret', texte: 'Annuler',
          attributs: { type: 'button' }, sur: { click: () => fermer(null) },
        }),
      ]),
    ]));
    if (!choix) return;
    return this.choisirQuantites(choix);
  },

  /** Photo de l'article si la boutique en a mis une, initiales sinon. */
  vignetteArticle(article) {
    if (article.image) {
      return creer('div', { classe: 'article-vignette avec-photo' }, [
        creer('img', {
          classe: 'photo-article',
          attributs: { src: article.image, alt: article.designation, loading: 'lazy', draggable: 'false' },
        }),
      ]);
    }
    return creer('div', { classe: 'article-vignette', texte: this.initialesArticle(article) });
  },

  /** Une seule etiquette de conditionnement : deux libelles identiques ne
      disent rien de plus et font grossir la carte pour rien. */
  etiquettesArticle(article) {
    const parCarton = piecesParCarton(article);
    const vendCarton = article.venteCarton && parCarton > 1;
    // « Vente a la plat » ne se dit pas : au maquis on vend a l'assiette.
    const seul = estRestaurant() ? 'Vente a l assiette' : 'Vente a la piece';
    const libelle = vendCarton ? '1 carton = ' + parCarton + ' ' + motPiece(parCarton) : seul;
    return [creer('span', { classe: 'conditionnement-vente' + (vendCarton ? ' ratio' : ''), texte: libelle })];
  },

  initialesArticle(article) {
    const mots = String(article?.designation ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (mots.length === 0) return 'IG';
    if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
    return (mots[0][0] + mots[1][0]).toUpperCase();
  },

  affichagePrixAchat(article) {
    const lignes = [];
    if (article.prixAchatPiece !== null && article.prixAchatPiece !== undefined) {
      lignes.push(creer('div', { classe: 'prix-achat montant', texte: 'Achat piece : ' + formater(article.prixAchatPiece) }));
    }
    if (piecesParCarton(article) > 1 && article.prixAchatCarton !== null && article.prixAchatCarton !== undefined) {
      lignes.push(creer('div', { classe: 'prix-achat carton montant', texte: 'Achat carton : ' + formater(article.prixAchatCarton) }));
    }
    if (lignes.length === 0) {
      return creer('div', { classe: 'prix-achat indisponible', texte: 'Achat : non renseigne' });
    }
    return creer('div', { classe: 'prix-achats' }, lignes);
  },

  /** Une empreinte courte de la composition, pour comparer deux assiettes. */
  empreinteComposition(composition) {
    if (!Array.isArray(composition) || composition.length === 0) return '';
    return '|c' + composition
      .filter((l) => l.retenue !== false && Number(l.quantite) > 0)
      .map((l) => l.matiereId + ':' + l.quantite)
      .sort()
      .join(',');
  },

  clePanier(reference, unite, matiereId = null, demi = false, composition = null, part = 1) {
    // La matiere fait partie de la cle : une brochette de cabri et une de
    // poulet sont deux lignes, sinon le cuisinier ne saurait pas quoi faire.
    // La demi-assiette aussi : elle n'a ni le meme prix ni la meme part.
    // Deux assiettes composees differemment restent deux lignes : le
    // cuisinier doit lire laquelle est sans attieke.
    return reference + '|' + (unite ?? 'piece')
      + (matiereId ? '|m' + matiereId : '') + (demi ? '|demi' : '')
      // Une assiette double n'est pas la meme ligne qu'une assiette simple :
      // elles n'ont ni le meme prix ni la meme part.
      + (Number(part) && Math.abs(Number(part) - 1) >= 0.001 ? '|p' + part : '')
      + this.empreinteComposition(composition);
  },

  stockReserve(article) {
    return this.panier
      .filter((l) => l.reference === article.reference)
      .reduce((s, l) => s + l.quantite * l.facteurStock, 0);
  },

  restantStock(article) {
    // Sans suivi de stock, rien ne limite la vente : le plat se prepare.
    if (article.suiviStock === false) return Number.MAX_SAFE_INTEGER;
    return article.stock - this.stockReserve(article);
  },

  /**
   * Un code lu par la douchette. L'article part directement au panier : c'est
   * tout l'interet, le caissier n'a ni a chercher ni a viser.
   */
  async surCodeLu(code) {
    $('#champ-recherche').value = '';
    const etat = await this.actualiserCaisse();
    if (!etat?.ouverte) {
      this.afficherResultats();
      return annoncer('Caisse fermee : ouvrez la caisse avant de scanner des articles.', 'erreur');
    }

    let article = null;
    try {
      article = await appeler(window.caisse.articles.parCodeBarres({ code }));
    } catch (erreur) {
      return annoncer(erreur.message, 'erreur');
    }

    if (article) {
      await this.ajouter(article, article.uniteScannee ?? 'piece');
      await this.rechercher('');
      return;
    }

    // Code inconnu : seuls les profils autorises a gerer les articles peuvent creer la fiche.
    if (!App.peut('articles:gerer')) {
      return annoncer('Code-barres inconnu : ' + code, 'erreur');
    }

    const creer = await confirmer(
      'Code-barres inconnu',
      'Aucun article ne porte le code ' + code + '. Voulez-vous creer cet article ?',
      "Creer l'article"
    );
    if (!creer) return;

    const nouvel = await Articles.editer(null, { codeBarres: code });
    if (nouvel) {
      await this.ajouter(nouvel);
      await this.rechercher('');
    }
  },

  async choisirQuantites(article) {
    if (!this.caisseOuverte) {
      return annoncer('Caisse fermee : ouvrez la caisse avant de vendre.', 'erreur');
    }
    if (!article.venteCarton || article.piecesParCarton <= 1) {
      return this.ajouter(article, article.ventePiece === false ? 'carton' : 'piece');
    }

    const restant = this.restantStock(article);
    if (restant <= 0) return annoncer(article.designation + ' est en rupture de stock.', 'avertissement');

    const choix = await ouvrirBoite((fermer) => {
      const parCarton = piecesParCarton(article);
      const ventePiece = article.ventePiece !== false;
      const cartonsMax = Math.floor(restant / parCarton);
      const piecesMax = ventePiece ? restant : 0;
      const champCartons = creer('input', {
        attributs: { type: 'number', min: '0', max: String(cartonsMax), step: '1', value: '0' },
      });
      const attributsPieces = { type: 'number', min: '0', max: String(piecesMax), step: '1', value: '0' };
      if (!ventePiece) attributsPieces.disabled = 'disabled';
      const champPieces = creer('input', { attributs: attributsPieces });
      const message = creer('p', { classe: 'message erreur' });
      const resume = creer('div', { classe: 'resume-conditionnement' });

      const lire = () => ({
        cartons: Math.max(0, Number(champCartons.value) || 0),
        pieces: Math.max(0, Number(champPieces.value) || 0),
      });
      const redessiner = () => {
        const v = lire();
        const piecesStock = v.cartons * parCarton + v.pieces;
        const montant = v.cartons * prixUnite(article, 'carton') + v.pieces * prixUnite(article, 'piece');
        resume.textContent =
          'Sortie prevue : ' + formaterStock(piecesStock, article) +
          ' / total brut ' + formater(montant) +
          ' / stock apres ' + formaterStock(restant - piecesStock, article);
        resume.className = 'resume-conditionnement' + (piecesStock > restant ? ' mauvais' : '');
      };
      const valider = () => {
        const v = lire();
        if (!Number.isInteger(v.cartons) || !Number.isInteger(v.pieces)) {
          return afficherMessage(message, 'Les quantites doivent etre des entiers.');
        }
        if (!ventePiece && v.pieces > 0) {
          return afficherMessage(message, 'Cet article ne se vend pas a l unite.');
        }
        if (v.cartons === 0 && v.pieces === 0) {
          return afficherMessage(message, 'Choisissez au moins une quantite.');
        }
        if (v.cartons * parCarton + v.pieces > restant) {
          return afficherMessage(message, 'Stock insuffisant : il reste ' + formaterStock(restant, article) + '.');
        }
        fermer(v);
      };
      champCartons.addEventListener('input', redessiner);
      champPieces.addEventListener('input', redessiner);
      for (const champ of [champCartons, champPieces]) {
        champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') valider(); });
      }

      const boutonUnCarton = creer('button', {
        classe: 'bouton discret', texte: '+1 carton', attributs: { type: 'button' },
        sur: { click: () => { champCartons.value = String((Number(champCartons.value) || 0) + 1); redessiner(); } },
      });
      const boutonUnePiece = creer('button', {
        classe: 'bouton discret', texte: '+1 ' + motPiece(), attributs: { type: 'button' },
        sur: { click: () => { champPieces.value = String((Number(champPieces.value) || 0) + 1); redessiner(); } },
      });
      const boutonMaxCartons = creer('button', {
        classe: 'bouton discret', texte: 'Max cartons', attributs: { type: 'button' },
        sur: { click: () => { champCartons.value = String(cartonsMax); champPieces.value = '0'; redessiner(); } },
      });
      if (cartonsMax <= 0) boutonUnCarton.disabled = true;
      if (!ventePiece) boutonUnePiece.disabled = true;
      const boutonsRapides = creer('div', { classe: 'choix-rapides' }, [
        boutonUnCarton,
        boutonUnePiece,
        boutonMaxCartons,
      ]);

      const boite = creer('div', { classe: 'boite-conditionnement' }, [
        creer('h3', { texte: 'Vendre ' + article.designation }),
        creer('p', {
          classe: 'aide',
          texte: 'Stock disponible : ' + formaterStock(restant, article) +
            ' — 1 carton = ' + parCarton + ' ' + motPiece(parCarton) + '.',
        }),
        message,
        creer('div', { classe: 'grille-conditionnement' }, [
          creer('label', { texte: 'Cartons' }, [champCartons]),
          creer('label', { texte: motPiece(2, { majuscule: true }) + (ventePiece ? '' : ' (non vendues)') }, [champPieces]),
        ]),
        creer('div', { classe: 'prix-conditionnement' }, [
          creer('span', { texte: 'Prix carton : ' + formater(prixUnite(article, 'carton')) }),
          creer('span', { texte: 'Prix piece : ' + formater(prixUnite(article, 'piece')) }),
        ]),
        boutonsRapides,
        resume,
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' }, sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Ajouter au panier', attributs: { type: 'button' }, sur: { click: valider } }),
        ]),
      ]);
      redessiner();
      return boite;
    });

    if (!choix) return null;
    return this.ajouterConditionnement(article, choix);
  },

  async ajouterConditionnement(article, { cartons = 0, pieces = 0 }) {
    if (!this.caisseOuverte) {
      return annoncer('Caisse fermee : vente refusee.', 'erreur');
    }
    const nbCartons = Number(cartons) || 0;
    const nbPieces = Number(pieces) || 0;
    if (!Number.isInteger(nbCartons) || !Number.isInteger(nbPieces) || nbCartons < 0 || nbPieces < 0) {
      return annoncer('Quantites invalides.', 'erreur');
    }
    if (nbCartons > 0 && (!article.venteCarton || article.piecesParCarton <= 1)) {
      return annoncer(article.designation + ' ne se vend pas en carton.', 'avertissement');
    }
    if (nbPieces > 0 && article.ventePiece === false) {
      return annoncer(article.designation + ' ne se vend pas a l unite.', 'avertissement');
    }
    const sortie = nbCartons * facteurUnite(article, 'carton') + nbPieces;
    if (sortie <= 0) return null;
    if (sortie > this.restantStock(article)) {
      return annoncer('Stock insuffisant : il reste ' + formaterStock(this.restantStock(article), article) + '.', 'avertissement');
    }
    // Les deux ajouts s'enchainent : sans attendre, la question « avec quelle
    // viande ? » s'ouvrirait deux fois l'une par-dessus l'autre.
    if (nbCartons > 0) await this.ajouter(article, 'carton', nbCartons, { silencieux: true });
    if (nbPieces > 0) await this.ajouter(article, 'piece', nbPieces, { silencieux: true });
    annoncer(article.designation + ' : ' + nbCartons + ' carton(s) + ' + nbPieces + ' ' + motPieces() + ' ajoutes.');
    this.afficherPanier();
    this.afficherResultats();
    return true;
  },

  /**
   * Demande avec quelle matiere le plat est prepare, quand sa fiche en
   * propose plusieurs : une brochette au cabri, au poulet ou au poisson.
   *
   * Rend `{ annule: true }` si le serveur ferme la boite, `{ matiereId }`
   * sinon. Un plat sans choix a faire ne declenche aucune question.
   */
  async demanderLaMatiere(article) {
    let choix;
    try {
      choix = await appeler(window.caisse.cuisine.choixPourPlat({ articleId: article.id }));
    } catch (_erreur) {
      // Pas de cuisine configuree, ou droit manquant : la commande passe.
      return { matiereId: null };
    }

    const fiche = Array.isArray(choix?.composition) ? choix.composition : [];
    const reste = Array.isArray(choix?.reserve) ? choix.reserve : [];

    /* Quand faut-il poser la question ?

       Tout ce qui part en cuisine se compose : la fenetre s'ouvre pour chaque
       plat commande, qu'il ait une fiche ou non. Ce qui part au bar - les
       familles declarees dans les reglages - ne passe jamais par la cuisine :
       une biere se prend au casier.

       Reste le cas des maquis qui rangent tout dans une seule famille, les
       boissons avec les plats. On les separe alors sur ce que la caisse sait
       deja : une boisson a un stock qu'on reapprovisionne, un plat non. Une
       boisson en rupture n'arrive jamais ici, la vente est refusee avant. */
    const regle = globalThis.CompositionCommande;
    const aComposer = regle
      ? regle.fautDemanderLaComposition({
        estPlat: choix?.estPlat, article, fiche, reserve: reste,
      })
      : fiche.length > 0;
    if (!aComposer) return { matiereId: null };

    // L'etat de travail : la fiche d'abord, cochee, puis toute la cuisine,
    // decochee. Le caissier coche ce qui entre vraiment dans le plat.
    const lignes = [
      // « reference » est ce que demande une portion entiere : c'est a elle
      // qu'on compare pour savoir si le caissier sert une demi-assiette.
      ...fiche.map((l) => ({ ...l, reference: l.quantite, deLaFiche: true })),
      ...reste.map((m) => ({
        matiereId: m.matiereId, matiere: m.matiere, unite: m.unite,
        quantite: 1, reference: 1, stock: m.stock, stockLibelle: m.stockLibelle,
        choix: false, retenue: false, epuisee: m.stock < 1, deLaFiche: false,
      })),
    ];
    const auChoix = lignes.filter((l) => l.choix);

    const retenu = await ouvrirBoite((fermer) => {
      const liste = creer('div', { classe: 'liste-preparation' });
      const avertissement = creer('p', { classe: 'aide avertissement-preparation', texte: '' });
      const resume = creer('p', { classe: 'resume-preparation', texte: '' });
      let filtre = '';

      const valider = () => {
        // Une brochette doit dire si elle est au cabri ou au poulet.
        if (auChoix.length > 0 && !auChoix.some((l) => l.retenue)) {
          avertissement.textContent = 'Dites avec quelle matiere ce plat est prepare.';
          return;
        }
        fermer({
          matiereId: lignes.find((l) => l.choix && l.retenue)?.matiereId
            ?? lignes.find((l) => l.retenue && !l.deLaFiche)?.matiereId
            ?? null,
          // Moitie de matiere, moitie de prix - et double matiere, double
          // prix : la caisse le deduit de ce que le caissier a servi, sans
          // qu'il ait a le redire ailleurs.
          demi: Boolean(regle?.estDemiPortion(lignes)),
          part: Number(regle?.partServie(lignes) ?? 1) || 1,
          composition: lignes.map((l) => ({
            matiereId: l.matiereId, quantite: l.quantite, retenue: l.retenue,
          })),
        });
      };

      const majResume = () => {
        const prises = lignes.filter((l) => l.retenue);
        const part = Number(regle?.partServie(lignes) ?? 1) || 1;
        const demi = Boolean(regle?.estDemiPortion(lignes));
        boutonDemi.classList.toggle('actif', demi);
        boutonDemi.textContent = demi ? 'Portion entiere' : 'Demi-portion';

        if (prises.length === 0) {
          resume.textContent = 'Aucune matiere retenue : rien ne sortira de la reserve.';
          return;
        }

        /* Le prix annonce suit la part servie, quelle qu'elle soit : une
           demi-assiette, mais aussi une assiette double ou triple. Le
           caissier lit tout de suite ce que le client va payer. */
        const carte = prixUnite(article, 'piece');
        const part1 = regle?.memePart ? regle.memePart(part, 1) : Math.abs(part - 1) < 0.001;
        const annonce = part1
          ? ''
          : '  ' + (demi ? 'Demi-portion' : 'Portion ' + (regle?.libellePart(part) ?? ''))
            + ' : ' + formater(regle?.prixDeLaPart(carte, part) ?? carte)
            + ' au lieu de ' + formater(carte) + '.';
        resume.textContent = 'Entrent dans le plat : ' + prises.map((l) => l.matiere).join(', ')
          + '.' + annonce;
      };

      /* La moitie de la preparation, c'est la moitie du prix. Le bouton fait
         le geste d'un coup - diviser chaque quantite par deux - mais le
         caissier peut aussi taper les quantites a la main : la caisse
         reconnait la demi-assiette dans les deux cas. */
      const boutonDemi = creer('button', {
        classe: 'bouton discret bouton-demi-portion',
        texte: 'Demi-portion',
        attributs: { type: 'button', title: 'Moitie de matiere, moitie du prix' },
        sur: {
          click: () => {
            const versDemi = !regle?.estDemiPortion(lignes);
            for (const l of lignes) {
              if (!l.retenue || !(l.reference > 0)) continue;
              l.quantite = versDemi
                ? Math.round((l.reference / 2) * 1000) / 1000
                : l.reference;
            }
            dessiner();
          },
        },
      });

      const dessiner = () => {
        vider(liste);
        const visibles = lignes.filter((l) =>
          !filtre || l.matiere.toLowerCase().includes(filtre));

        if (visibles.length === 0) {
          liste.append(creer('p', { classe: 'vide', texte: 'Aucune matiere a ce nom.' }));
        }

        let titreAutres = false;
        for (const l of visibles) {
          if (!l.deLaFiche && !titreAutres && lignes.some((x) => x.deLaFiche)) {
            titreAutres = true;
            liste.append(creer('p', {
              classe: 'intertitre-preparation', texte: 'Autres matieres de la cuisine',
            }));
          }

          const coche = creer('input', { attributs: { type: 'checkbox' } });
          coche.checked = Boolean(l.retenue);
          coche.addEventListener('change', () => {
            l.retenue = coche.checked;
            avertissement.textContent = '';
            dessiner();
          });

          const quantite = creer('input', {
            classe: 'quantite-preparation',
            attributs: {
              type: 'number', min: '0', step: '0.05', value: String(l.quantite),
              inputmode: 'decimal', 'aria-label': 'Quantite de ' + l.matiere,
            },
          });
          quantite.addEventListener('change', () => {
            const valeur = Number(quantite.value);
            l.quantite = Number.isFinite(valeur) && valeur >= 0 ? valeur : l.quantite;
            quantite.value = String(l.quantite);
            // Toucher la quantite, c'est vouloir cette matiere.
            if (l.quantite > 0 && !l.retenue) { l.retenue = true; dessiner(); }
          });

          liste.append(creer('label', {
            classe: 'ligne-preparation'
              + (l.retenue ? ' retenue' : '')
              + (l.epuisee ? ' epuise' : ''),
          }, [
            coche,
            creer('span', { classe: 'nom-matiere' }, [
              creer('strong', {
                texte: l.matiere
                  + (l.choix ? '  (au choix)' : '')
                  + (l.deLaFiche && !l.choix ? '  (fiche)' : ''),
              }),
              creer('span', {
                classe: 'etat-matiere',
                texte: l.epuisee
                  ? 'plus en reserve'
                  : 'reste ' + (l.stockLibelle ?? l.stock),
              }),
            ]),
            quantite,
            creer('span', {
              classe: 'unite-matiere',
              texte: l.unite === 'piece' ? 'par part' : l.unite + ' / part',
            }),
          ]));
        }
        majResume();
      };

      const recherche = creer('input', {
        classe: 'recherche-preparation',
        attributs: { type: 'search', placeholder: 'Chercher une matiere...', 'aria-label': 'Chercher une matiere' },
      });
      recherche.addEventListener('input', () => {
        filtre = recherche.value.trim().toLowerCase();
        dessiner();
      });

      dessiner();

      return creer('div', { classe: 'boite-preparation' }, [
        creer('h3', { texte: article.designation + ' : qu est-ce qui entre dedans ?' }),
        creer('p', {
          classe: 'aide',
          texte: 'Cochez les matieres que la cuisine met dans ce plat, corrigez les '
            + 'quantites si besoin. La reserve baissera exactement de ce qui est coche.',
        }),
        reste.length > 6 ? recherche : creer('span'),
        liste,
        creer('div', { classe: 'actions-preparation' }, [boutonDemi]),
        resume,
        avertissement,
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Annuler',
            sur: { click: () => fermer({ annule: true }) },
          }),
          creer('button', { classe: 'bouton', texte: 'Commander', sur: { click: valider } }),
        ]),
      ]);
    });

    return retenu ?? { annule: true };
  },

  async ajouter(article, unite = 'piece', quantite = 1, options = {}) {
    if (!this.caisseOuverte) {
      return annoncer('Caisse fermee : vente refusee.', 'erreur');
    }
    const uniteVente = unite === 'carton' ? 'carton' : 'piece';
    const facteurStock = facteurUnite(article, uniteVente);
    if (uniteVente === 'carton' && (!article.venteCarton || article.piecesParCarton <= 1)) {
      return annoncer(article.designation + ' ne se vend pas en carton.', 'avertissement');
    }
    if (uniteVente === 'piece' && article.ventePiece === false) {
      return annoncer(article.designation + ' ne se vend pas a l unite.', 'avertissement');
    }
    const qte = Number(quantite) || 1;
    if (!Number.isInteger(qte) || qte <= 0) return annoncer('Quantite invalide.', 'erreur');
    if (this.restantStock(article) < facteurStock * qte) {
      return annoncer(
        article.designation + ' : stock insuffisant (' + formaterStock(this.restantStock(article), article) + ').',
        'avertissement'
      );
    }

    // Quelle viande ? La question se pose avant tout le reste : elle decide
    // de la ligne, du bon de cuisine et de la matiere qui va sortir.
    const choisi = await this.demanderLaMatiere(article);
    if (choisi.annule) return;
    const matiereId = choisi.matiereId ?? null;
    const composition = choisi.composition ?? null;
    const regleCompo = globalThis.CompositionCommande;
    /* La part servie commande le prix.

       Servir la moitie de la preparation, c'est servir une demi-assiette -
       c'etait deja le cas. Mais le caissier peut aussi taper 2 ou 3 : deux
       poissons, trois parts d'attieke dans le meme plat. Le prix doit suivre
       la meme proportion, sinon le patron vend trois poissons au prix d'un.
       Le logiciel ne posait la question que pour la moitie. */
    const part = Number(choisi.part) || 1;
    const demi = Boolean(options.demi) || Boolean(choisi.demi);
    const entiere = Math.abs(part - 1) < 0.001;
    const catalogue = prixUnite(article, uniteVente);
    // La demi-portion garde son chemin a elle : elle rend aussi la moitie de
    // la matiere a la reserve. Les autres parts passent par le prix de ligne,
    // la composition portant deja les quantites exactes.
    const prixDeLaPart = !demi && !entiere && regleCompo
      ? regleCompo.prixDeLaPart(catalogue, part)
      : null;
    const marquePart = !demi && !entiere && regleCompo ? regleCompo.libellePart(part) : '';

    // Table ouverte : la commande part en base tout de suite, et la matiere
    // sort de la reserve dans le meme geste.
    if (this.noteActive) {
      await this.ajouterSurNote(article, uniteVente, qte, {
        ...options, matiereId, composition, demi,
        prixUnitaire: prixDeLaPart ?? options.prixUnitaire ?? null,
      });
      return;
    }

    const cle = this.clePanier(article.reference, uniteVente, matiereId, demi, composition, part);
    const ligne = this.panier.find((l) => l.cle === cle);
    if (ligne) {
      ligne.quantite += qte;
      if (!options.silencieux) annoncer(article.designation + ' ' + ligne.quantite + ' ' + libelleUnite(uniteVente, ligne.quantite));
    } else {
      this.panier.push({
        cle,
        reference: article.reference,
        designation: demi
          ? '1/2 ' + article.designation
          : (marquePart ? marquePart + ' ' + article.designation : article.designation),
        // La viande retenue voyage avec la ligne jusqu'a l'encaissement.
        matiereId,
        // Et la composition exacte de l'assiette avec elle.
        composition,
        // Demi-assiette : moitie du prix, moitie de la matiere.
        demi,
        // La part servie, quand elle n'est ni entiere ni une moitie : une
        // assiette double se lit « x2 » et coute deux fois le prix carte.
        part: demi ? 0.5 : part,
        prixCatalogue: catalogue,
        prixUnitaire: demi ? Math.ceil(catalogue / 2) : (prixDeLaPart ?? catalogue),
        tauxTva: article.tauxTva,
        quantite: qte,
        uniteVente,
        facteurStock,
        piecesParCarton: piecesParCarton(article),
        remisePourcent: 0,
        stock: article.stock,
      });
      if (!options.silencieux) {
        annoncer(article.designation + '  ' + qte + ' ' + libelleUnite(uniteVente, qte) +
          ' a ' + formater(prixUnite(article, uniteVente)) + ' / ' + libelleUnite(uniteVente));
      }
    }
    if (!options.silencieux) {
      this.afficherPanier();
      this.afficherResultats();
    }
  },

  async ajouterSurNote(article, uniteVente, quantite, options = {}) {
    try {
      this.noteActive = await appeler(window.caisse.notes.ajouterLigne({
        id: this.noteActive.id,
        reference: article.reference,
        quantite,
        uniteVente,
        matiereId: options.matiereId ?? null,
        composition: options.composition ?? null,
        demi: Boolean(options.demi),
        // Le prix de la part servie, quand elle n'est pas une assiette entiere.
        prixUnitaire: options.prixUnitaire ?? null,
      }));
      this.chargerPanierDepuisNote();
      await this.chargerNotes();
      if (!options.silencieux) {
        annoncer(article.designation + '  ' + quantite + ' ' + libelleUnite(uniteVente, quantite) +
          ' sur ' + this.noteActive.libelle);
      }
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  async changerQuantiteNote(ligne, nouvelle) {
    try {
      this.noteActive = await appeler(window.caisse.notes.changerQuantite({
        id: this.noteActive.id,
        ligneId: ligne.ligneNoteId,
        quantite: Math.max(0, nouvelle),
      }));
      this.chargerPanierDepuisNote();
      await this.chargerNotes();
    } catch (erreur) {
      annoncer(erreur.message, 'erreur');
    }
  },

  changerQuantite(cle, ecart) {
    const ligne = this.panier.find((l) => l.cle === cle);
    if (!ligne) return;
    if (this.noteActive) return this.changerQuantiteNote(ligne, ligne.quantite + ecart);
    const nouvelle = ligne.quantite + ecart;
    if (nouvelle <= 0) return this.retirer(cle);
    const reserveAutres = this.panier
      .filter((l) => l.reference === ligne.reference && l.cle !== cle)
      .reduce((s, l) => s + l.quantite * l.facteurStock, 0);
    if (reserveAutres + nouvelle * ligne.facteurStock > ligne.stock) {
      return annoncer('Stock insuffisant pour ' + ligne.designation + '.', 'avertissement');
    }
    ligne.quantite = nouvelle;
    this.afficherPanier();
    this.afficherResultats();
  },

  retirer(cle) {
    if (this.noteActive) {
      const ligne = this.panier.find((l) => l.cle === cle);
      if (ligne) this.changerQuantiteNote(ligne, 0);
      return;
    }
    this.panier = this.panier.filter((l) => l.cle !== cle);
    this.afficherPanier();
    this.afficherResultats();
  },

  /**
   * Change le prix d'une ligne.
   *
   * Le prix de la carte n'est pas toujours celui qu'on encaisse : geste
   * commercial a un habitue, prix du jour negocie, arrangement de fin de
   * soiree. La caissiere tape le montant, la caisse obeit - et garde le prix
   * de la carte a cote pour que l'historique dise de combien on s'en est
   * ecarte.
   */
  async definirPrixLigne(ligne) {
    const catalogue = ligne.prixCatalogue ?? ligne.prixUnitaire;
    const valeur = await ouvrirBoite((fermer) => {
      const champ = creer('input', {
        attributs: {
          type: 'number', min: '0', step: '5', value: String(ligne.prixUnitaire),
          inputmode: 'numeric', 'aria-label': 'Nouveau prix',
        },
      });
      const valider = () => fermer(Number(champ.value));
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') valider(); });
      setTimeout(() => { champ.focus(); champ.select(); }, 30);
      return creer('div', {}, [
        creer('h3', { texte: 'Prix de ' + ligne.designation }),
        creer('p', { classe: 'aide', texte: 'Prix de la carte : ' + formater(catalogue) + '.' }),
        creer('label', { texte: 'Prix a encaisser (F)' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
          creer('button', {
            classe: 'bouton discret', texte: 'Prix de la carte',
            sur: { click: () => fermer(catalogue) },
          }),
          creer('button', { classe: 'bouton', texte: 'Appliquer', sur: { click: valider } }),
        ]),
      ]);
    });

    if (valeur === null || !Number.isFinite(valeur) || valeur < 0) return;
    const prix = Math.round(valeur);

    if (this.noteActive && ligne.ligneNoteId) {
      try {
        this.noteActive = await appeler(window.caisse.notes.changerPrix({
          id: this.noteActive.id, ligneId: ligne.ligneNoteId, prixUnitaire: prix,
        }));
        this.chargerPanierDepuisNote();
        await this.chargerNotes();
      } catch (erreur) {
        return annoncer(erreur.message, 'erreur');
      }
    } else {
      ligne.prixUnitaire = prix;
      ligne.prixModifie = prix !== catalogue;
    }
    annoncer(ligne.designation + ' : prix mis a ' + formater(prix) + '.');
    this.afficherPanier();
    this.afficherResultats();
  },

  /**
   * Bascule une ligne en demi-portion, ou la ramene en assiette entiere.
   * Un enfant mange une demi-part : moitie du prix, moitie de la matiere
   * prise a la reserve.
   */
  async basculerDemi(ligne) {
    const demi = !ligne.demi;

    if (this.noteActive && ligne.ligneNoteId) {
      try {
        this.noteActive = await appeler(window.caisse.notes.changerDemi({
          id: this.noteActive.id, ligneId: ligne.ligneNoteId, demi,
        }));
        this.chargerPanierDepuisNote();
        await this.chargerNotes();
      } catch (erreur) {
        return annoncer(erreur.message, 'erreur');
      }
    } else {
      const nom = ligne.designation.replace(/^1\/2 /, '');
      const catalogue = ligne.prixCatalogue ?? ligne.prixUnitaire;
      ligne.demi = demi;
      ligne.designation = demi ? '1/2 ' + nom : nom;
      ligne.prixUnitaire = demi ? Math.ceil(catalogue / 2) : catalogue;
      ligne.prixModifie = false;
      ligne.cle = this.clePanier(ligne.reference, ligne.uniteVente, ligne.matiereId ?? null, demi, ligne.composition ?? null);
    }
    annoncer(demi ? 'Demi-portion : ' + ligne.designation : 'Portion entiere : ' + ligne.designation);
    this.afficherPanier();
    this.afficherResultats();
  },

  async definirRemiseLigne(ligne) {
    const valeur = await ouvrirBoite((fermer) => {
      const champ = creer('input', {
        attributs: { type: 'number', min: '0', max: '100', step: '1', value: String(ligne.remisePourcent) },
      });
      const valider = () => fermer(Number(champ.value));
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') valider(); });
      return creer('div', {}, [
        creer('h3', { texte: 'Remise sur ' + ligne.designation }),
        creer('label', { texte: 'Remise (%)' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton discret', texte: 'Annuler', sur: { click: () => fermer(null) } }),
          creer('button', { classe: 'bouton', texte: 'Appliquer', sur: { click: valider } }),
        ]),
      ]);
    });

    if (valeur !== null && Number.isFinite(valeur) && valeur >= 0 && valeur <= 100) {
      ligne.remisePourcent = valeur;
      this.afficherPanier();
    }
  },

  afficherPanier() {
    // Le bandeau annonce « N article(s) au comptoir » : il suit le panier.
    this.afficherBandeauNotes();
    const zone = $('#lignes-panier');
    vider(zone);

    if (this.panier.length === 0) {
      zone.append(creer('p', { classe: 'vide', texte: 'Panier vide. Scannez un article, ou cherchez-le a gauche (F3).' }));
    }

    for (const ligne of this.panier) {
      const unite = ligne.uniteVente === 'carton'
        ? ' ' + libelleUnite('carton', ligne.quantite) + ' (' + ligne.facteurStock + ' pieces/carton)'
        : ' ' + libelleUnite('piece', ligne.quantite);
      const catalogue = ligne.prixCatalogue ?? ligne.prixUnitaire;
      /* « (carte : 3 000) » signale un prix touche a la main. Une part
         servie - demi-assiette, assiette double - n'est pas une retouche :
         le prix y est deja celui de la carte, a la bonne proportion. */
      const partLigne = Number(ligne.part) || 1;
      const prixDeLaPart = globalThis.CompositionCommande?.prixDeLaPart(catalogue, partLigne)
        ?? catalogue;
      const prixRetouche = Boolean(ligne.prixModifie)
        || (!ligne.demi && prixDeLaPart !== ligne.prixUnitaire);
      const detail = ligne.quantite + unite + ' x ' + formater(ligne.prixUnitaire) +
        (prixRetouche ? ' (carte : ' + formater(catalogue) + ')' : '') +
        (ligne.remisePourcent > 0 ? '  -' + ligne.remisePourcent + ' %' : '');

      zone.append(creer('div', { classe: 'ligne-panier' }, [
        creer('div', {}, [
          creer('div', { classe: 'designation', texte: ligne.designation }),
          creer('div', {
            classe: 'detail' + (prixRetouche ? ' prix-retouche' : ''), texte: detail,
            attributs: { title: 'Cliquer pour une remise sur cette ligne' },
            sur: { click: () => this.definirRemiseLigne(ligne) },
          }),
        ]),
        // Deux gestes demandes par la salle : changer le prix d'une ligne, et
        // servir une demi-assiette.
        creer('div', { classe: 'actions-ligne' }, [
          creer('button', {
            classe: 'bouton-ligne prix',
            texte: 'Prix',
            attributs: { type: 'button', title: 'Changer le prix de cette ligne' },
            sur: { click: () => this.definirPrixLigne(ligne) },
          }),
          creer('button', {
            classe: 'bouton-ligne demi' + (ligne.demi ? ' actif' : ''),
            texte: '1/2',
            attributs: {
              type: 'button',
              title: ligne.demi ? 'Revenir a une portion entiere' : 'Servir une demi-portion',
              'aria-pressed': ligne.demi ? 'true' : 'false',
            },
            sur: { click: () => this.basculerDemi(ligne) },
          }),
        ]),
        creer('div', { classe: 'quantite' }, [
          creer('button', { texte: '-', sur: { click: () => this.changerQuantite(ligne.cle, -1) } }),
          creer('span', { texte: String(ligne.quantite) }),
          creer('button', { texte: '+', sur: { click: () => this.changerQuantite(ligne.cle, 1) } }),
        ]),
        creer('div', {
          classe: 'total montant',
          texte: formater(Math.round(ligne.prixUnitaire * ligne.quantite * (1 - ligne.remisePourcent / 100))),
        }),
        creer('button', {
          classe: 'retirer', texte: 'x',
          attributs: { title: 'Retirer du panier' },
          sur: { click: () => this.retirer(ligne.cle) },
        }),
      ]));
    }

    this.rafraichirTotaux();
  },

  rafraichirTotaux() {
    const remiseGlobale = Number($('#remise-globale').value) || 0;
    try {
      this.totaux = window.caisse.calcul.panier(this.panier, { remiseGlobalePourcent: remiseGlobale });
    } catch (erreur) {
      this.totaux = null;
    }

    const total = this.totaux?.totalTtc ?? 0;
    $('#total-brut').textContent = formater(this.totaux?.totalBrut ?? 0);
    $('#total-tva').textContent = formater(this.totaux?.totalTva ?? 0);
    $('#total-ttc').textContent = formater(total);
    this.mettreAJourAfficheur();
    const manqueClient = this.mode === 'credit' && !this.clientCredit;
    $('#bouton-encaisser').disabled = this.panier.length === 0 || !this.caisseOuverte || manqueClient;
    $('#bouton-encaisser').textContent = this.panier.length === 0
      ? 'Encaisser'
      : !this.caisseOuverte
        ? 'Ouvrir la caisse avant encaissement'
        : manqueClient
          ? 'Choisir le client credit'
          : (this.noteActive ? 'Encaisser ' + this.noteActive.libelle + ' : ' : 'Encaisser ') +
            formater(total) + '  (F2)';
    this.rafraichirRendu();
  },

  choisirMode(mode) {
    this.mode = mode;
    for (const bouton of $$('#modes-paiement button')) {
      bouton.classList.toggle('actif', bouton.dataset.mode === mode);
    }
    $('#zone-especes').hidden = mode !== 'especes';
    $('#bloc-client-credit').hidden = mode !== 'credit';
    if (mode === 'especes') $('#montant-recu').focus();
    if (mode === 'credit' && !this.clientCredit) this.choisirClientCredit();
    this.rafraichirTotaux();
  },

  async choisirClientCredit() {
    const client = await Clients.choisir();
    if (client) {
      this.clientCredit = client;
      $('#client-credit-nom').textContent = client.nom + ' - solde ' + formater(client.solde);
      this.rafraichirTotaux();
    }
  },

  rafraichirRendu() {
    const du = window.caisse.calcul.arrondirEspeces(this.totaux?.totalTtc ?? 0);
    const recu = Number($('#montant-recu').value);
    const zone = $('#monnaie-rendue');

    if (!recu || recu < du) {
      zone.textContent = recu && recu < du ? 'manque ' + formater(du - recu) : '0 F';
      return;
    }
    zone.textContent = formater(window.caisse.calcul.rendreMonnaie(du, recu).rendu);
  },

  async encaisser() {
    if (this.panier.length === 0) return;
    const etat = await this.actualiserCaisse();
    if (!etat?.ouverte) {
      const ouvrir = await confirmer(
        'Caisse fermee',
        "Ouvrez la caisse avant d'enregistrer une vente.",
        'Ouvrir maintenant'
      );
      if (ouvrir) await this.ouvrirCaisseRapide();
      return;
    }
    if (this.mode === 'credit' && !this.clientCredit) {
      await this.choisirClientCredit();
      if (!this.clientCredit) return;
    }
    const bouton = $('#bouton-encaisser');
    bouton.disabled = true;

    try {
      const commande = {
        remiseGlobalePourcent: Number($('#remise-globale').value) || 0,
        clientId: this.mode === 'credit' ? this.clientCredit.id : null,
        paiement: {
          mode: this.mode,
          montantRecu: this.mode === 'especes' ? Number($('#montant-recu').value) || undefined : undefined,
        },
      };

      // Une table se solde par le meme chemin qu'une vente directe : c'est ici
      // seulement que le stock sort et que la caisse encaisse.
      const vente = this.noteActive
        ? (await appeler(window.caisse.notes.encaisser({ id: this.noteActive.id, ...commande }))).vente
        : await appeler(window.caisse.ventes.enregistrer({
          ...commande,
          lignes: this.panier.map((l) => ({
            reference: l.reference,
            quantite: l.quantite,
            uniteVente: l.uniteVente,
            remisePourcent: l.remisePourcent,
            matiereId: l.matiereId ?? null,
            composition: l.composition ?? null,
            // Le prix affiche est celui que la caissiere a sous les yeux :
            // c'est lui qui doit etre encaisse, meme s'il a ete retouche.
            prixUnitaire: l.prixUnitaire,
            demi: Boolean(l.demi),
          })),
        }));

      // La table se libere par l'encaissement, et seulement par la : on le dit
      // a haute voix pour que la salle sache qu'elle peut y asseoir du monde.
      const tableLiberee = this.noteActive?.libelle ?? null;
      this.noteActive = null;
      this.reinitialiser();
      await this.chargerNotes();
      if (tableLiberee) annoncer(tableLiberee + ' est encaissee et de nouveau libre.', 'succes');
      await this.rechercher($('#champ-recherche').value);
      await this.afficherTicket(vente);
    } catch (erreur) {
      await ouvrirBoite((fermer) =>
        creer('div', {}, [
          creer('h3', { texte: "L'encaissement n'a pas eu lieu" }),
          creer('p', { texte: erreur.message }),
          creer('div', { classe: 'actions' }, [
            creer('button', { classe: 'bouton', texte: "J'ai compris", sur: { click: () => fermer(null) } }),
          ]),
        ])
      );
    } finally {
      this.rafraichirTotaux();
    }
  },

  reinitialiser() {
    this.panier = [];
    this.clientCredit = null;
    this.mode = 'especes';
    for (const bouton of $$('#modes-paiement button')) {
      bouton.classList.toggle('actif', bouton.dataset.mode === 'especes');
    }
    $('#bloc-client-credit').hidden = true;
    $('#zone-especes').hidden = false;
    $('#client-credit-nom').textContent = 'Aucun client choisi';
    $('#remise-globale').value = '0';
    $('#montant-recu').value = '';
    this.afficherPanier();
  },

  async afficherTicket(vente) {
    await ouvrirBoite((fermer) => {
      const lignes = [
        creer('h3', { texte: 'Vente ' + vente.numero + ' enregistree' }),
        creer('pre', { classe: 'ticket', texte: apercuTicket(vente) }),
      ];

      const actions = creer('div', { classe: 'actions' }, [
        creer('button', {
          classe: 'bouton discret', texte: 'Imprimer',
          sur: {
            click: async (e) => {
              e.target.disabled = true;
              try { await appeler(window.caisse.ticket.imprimer({ id: vente.id })); }
              catch (erreur) { e.target.textContent = erreur.message; }
              finally { e.target.disabled = false; }
            },
          },
        }),
        creer('button', {
          classe: 'bouton discret', texte: 'Ticket PDF',
          sur: {
            click: async (e) => {
              e.target.disabled = true;
              try { await appeler(window.caisse.ticket.pdf({ id: vente.id })); }
              catch (erreur) { e.target.textContent = erreur.message; }
              finally { e.target.disabled = false; }
            },
          },
        }),
        /* « Facture A4 » imprime. Le PDF reste disponible a cote, pour
           envoyer la facture par message plutot que sur papier. */
        creer('button', {
          classe: 'bouton discret', texte: 'Facture A4',
          sur: {
            click: async (e) => {
              e.target.disabled = true;
              try { await appeler(window.caisse.ticket.factureImprimer({ id: vente.id })); }
              catch (erreur) { e.target.textContent = erreur.message; }
              finally { e.target.disabled = false; }
            },
          },
        }),
        creer('button', {
          classe: 'bouton discret', texte: 'Facture PDF',
          sur: {
            click: async (e) => {
              e.target.disabled = true;
              try { await appeler(window.caisse.ticket.facturePdf({ id: vente.id })); }
              catch (erreur) { e.target.textContent = erreur.message; }
              finally { e.target.disabled = false; }
            },
          },
        }),
        /* Retour tout de suite apres l'encaissement : le client qui change
           d'avis est encore devant le comptoir. Meme traitement que depuis
           l'onglet Caisse -- une seule facon de faire un retour, donc une
           seule a verifier. */
        App.peut('vente:retour')
          ? creer('button', {
            classe: 'bouton discret', texte: 'Retour ticket',
            sur: {
              click: async () => {
                fermer(null);
                await Journal.retourner(vente);
                this.envoyerEcranClient();
              },
            },
          })
          : creer('span'),
        creer('button', { classe: 'bouton', texte: 'Vente suivante', sur: { click: () => fermer(null) } }),
      ]);

      return creer('div', {}, [...lignes, actions]);
    });

    $('#champ-recherche').focus();
  },
};

/**
 * Apercu du ticket. C'est exactement la fonction qui alimente l'imprimante,
 * exposee par le pont : l'apercu ne peut donc pas s'ecarter du ticket imprime.
 */
function apercuTicket(vente) {
  return window.caisse.calcul.ticket({ boutique: App.boutique, vente }).join('\n');
}
