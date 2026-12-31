'use strict';

/* Le tableau de bord lit tout le reste : les ventes, la caisse, le stock, la
   cuisine, les credits. Il doit donc se remettre a jour tout seul - une
   caissiere qui encaisse dans l'onglet d'a cote, une fermeture de caisse, un
   marche saisi en cuisine : rien de cela ne doit le laisser sur de vieux
   chiffres. On le rafraichit a l'ouverture, puis regulierement tant qu'il est
   a l'ecran, et des que la fenetre revient au premier plan. */
const RAFRAICHISSEMENT_MS = 15000;

const TableauBord = {
  minuterie: null,
  surRetour: null,
  chargementEnCours: false,

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(
      creer('button', { classe: 'bouton discret', texte: 'Actualiser', sur: { click: () => this.charger() } }),
      creer('button', { classe: 'bouton espace-gauche', texte: 'Aller a la vente', sur: { click: () => ouvrirVue('vente') } })
    );
    await this.charger();
    this.suivreLesAutresEcrans();
  },

  /** Reste a l'ecoute tant que le tableau de bord est affiche. */
  suivreLesAutresEcrans() {
    this.arreterLeSuivi();

    this.minuterie = setInterval(() => {
      if (!this.estAffiche()) return this.arreterLeSuivi();
      // Inutile de travailler quand la fenetre est en arriere-plan.
      if (document.hidden) return;
      this.charger().catch(() => {});
    }, RAFRAICHISSEMENT_MS);

    this.surRetour = () => {
      if (!this.estAffiche() || document.hidden) return;
      this.charger().catch(() => {});
    };
    window.addEventListener('focus', this.surRetour);
    document.addEventListener('visibilitychange', this.surRetour);
  },

  arreterLeSuivi() {
    if (this.minuterie) { clearInterval(this.minuterie); this.minuterie = null; }
    if (this.surRetour) {
      window.removeEventListener('focus', this.surRetour);
      document.removeEventListener('visibilitychange', this.surRetour);
      this.surRetour = null;
    }
  },

  /** Le tableau de bord est-il l'ecran visible ? */
  estAffiche() {
    const vue = document.getElementById('vue-tableauBord');
    return Boolean(vue && vue.classList.contains('actif'));
  },

  async charger() {
    // Deux rafraichissements qui se chevauchent redessineraient l'ecran sous
    // les doigts du patron : un seul a la fois.
    if (this.chargementEnCours) return;
    this.chargementEnCours = true;
    try {
      const donnees = await appeler(window.caisse.tableauDeBord.lire());
      this.afficher(donnees);
    } finally {
      this.chargementEnCours = false;
    }
  },

  /** Petit atelier SVG : on construit les noeuds, jamais de HTML injecte. */
  svg(balise, attributs = {}) {
    const noeud = document.createElementNS('http://www.w3.org/2000/svg', balise);
    for (const [cle, valeur] of Object.entries(attributs)) noeud.setAttribute(cle, String(valeur));
    return noeud;
  },

  graphiques(d) {
    const zone = creer('div', { classe: 'graphiques-tableau-bord' });
    zone.append(this.panneauCourbe(d), this.panneauBarres(d));
    return zone;
  },

  panneauCourbe(d) {
    const serie = (d.serieVentes ?? []).map((point) => ({
      etiquette: window.caisse.calcul.jourCourt(point.date),
      valeur: point.total,
    }));
    const panneau = creer('div', { classe: 'panneau panneau-dashboard panneau-graphique' }, [
      creer('h3', { texte: 'Ventes des 14 derniers jours' }),
      creer('p', { classe: 'aide', texte: 'Chiffre d affaires encaisse et a credit, par journee.' }),
    ]);

    const trace = window.caisse.calcul.courbe(serie);
    if (trace.vide || trace.sommet <= 1) {
      panneau.append(creer('p', { classe: 'graphique-vide', texte: 'Pas encore assez de ventes pour tracer la courbe.' }));
      return panneau;
    }

    const c = trace.cadre;
    const dessin = this.svg('svg', {
      class: 'graphique', viewBox: '0 0 ' + c.largeur + ' ' + c.hauteur,
      preserveAspectRatio: 'none', role: 'img',
      'aria-label': 'Courbe des ventes des 14 derniers jours',
    });

    const defs = this.svg('defs');
    const degrade = this.svg('linearGradient', { id: 'degrade-courbe', x1: 0, y1: 0, x2: 0, y2: 1 });
    degrade.append(
      this.svg('stop', { offset: '0%', 'stop-color': '#17c3b2', 'stop-opacity': '0.45' }),
      this.svg('stop', { offset: '100%', 'stop-color': '#17c3b2', 'stop-opacity': '0' })
    );
    defs.append(degrade);
    dessin.append(defs);

    for (let i = 0; i <= 3; i += 1) {
      const y = c.haut + ((c.hauteur - c.haut - c.bas) / 3) * i;
      dessin.append(this.svg('line', { class: 'grille-fond', x1: c.gauche, y1: y, x2: c.largeur - c.droite, y2: y }));
    }

    dessin.append(this.svg('path', { class: 'aire-courbe', d: trace.aire }));
    dessin.append(this.svg('path', { class: 'trace-courbe', d: trace.trace }));

    trace.points.forEach((point, index) => {
      if (index === trace.points.length - 1 || index % 3 === 0) {
        dessin.append(this.svg('circle', { class: 'point-courbe', cx: point.x, cy: point.y, r: 3.5 }));
        const etiquette = this.svg('text', {
          x: point.x, y: c.hauteur - 8, 'text-anchor': 'middle',
        });
        etiquette.textContent = point.etiquette;
        dessin.append(etiquette);
      }
    });

    const sommet = this.svg('text', { x: c.gauche, y: 11, class: 'valeur-graphique' });
    sommet.textContent = 'max ' + formater(trace.sommet);
    dessin.append(sommet);

    panneau.append(dessin);
    return panneau;
  },

  panneauBarres(d) {
    const serie = (d.topArticles ?? []).map((article) => ({
      etiquette: article.designation,
      valeur: article.total,
    }));
    const panneau = creer('div', { classe: 'panneau panneau-dashboard panneau-graphique' }, [
      creer('h3', { texte: 'Palmares du jour' }),
      creer('p', { classe: 'aide', texte: 'Les cinq articles qui ont rapporte le plus aujourd hui.' }),
    ]);

    const trace = window.caisse.calcul.barres(serie);
    if (trace.vide) {
      panneau.append(creer('p', { classe: 'graphique-vide', texte: 'Aucune vente enregistree aujourd hui.' }));
      return panneau;
    }

    const c = trace.cadre;
    const dessin = this.svg('svg', {
      class: 'graphique', viewBox: '0 0 ' + c.largeur + ' ' + c.hauteur, role: 'img',
      'aria-label': 'Palmares des articles du jour',
    });

    for (const barre of trace.barres) {
      const nom = this.svg('text', { x: c.gauche, y: barre.y - 4 });
      nom.textContent = barre.etiquette.slice(0, 34);
      const valeur = this.svg('text', { x: c.largeur - c.droite, y: barre.y - 4, 'text-anchor': 'end', class: 'valeur-graphique' });
      valeur.textContent = formater(barre.valeur);
      dessin.append(
        nom,
        valeur,
        this.svg('rect', {
          class: 'barre' + (barre.pair ? ' pair' : ''),
          x: c.gauche, y: barre.y, width: barre.largeur, height: barre.hauteur,
        })
      );
    }

    panneau.append(dessin);
    return panneau;
  },

  /** Le compte du patron, pose a plat : d'ou vient l'argent, ou il part. */
  panneauResultat(jour, mois) {
    const ligne = (texte, montant, classe = '') => creer('div', { classe: 'ligne-cloture ' + classe }, [
      creer('span', { texte }),
      creer('span', { classe: 'montant', texte: formater(montant) }),
    ]);
    const panneau = creer('div', { classe: 'panneau panneau-dashboard panneau-resultat' }, [
      creer('h3', { texte: 'Resultat du jour' }),
      creer('p', {
        classe: 'aide',
        texte: 'Ce qui entre, moins ce qui sort. Les plats n ont pas de prix d achat article par article : '
          + 'c est le marche du jour qui les paie.',
      }),
      ligne('Chiffre d affaires', jour.chiffreAffaires),
      ligne('Achat des boissons vendues', -jour.coutMarchandises),
      ligne('Depenses de marche', -jour.depenses.total),
      creer('div', { classe: 'ligne-cloture detail-resultat' }, [
        creer('span', { texte: 'dont matiere (vivres, viande, condiments, boissons)' }),
        creer('span', { classe: 'montant', texte: formater(jour.depenses.matiere) }),
      ]),
      creer('div', { classe: 'ligne-cloture detail-resultat' }, [
        creer('span', { texte: 'dont fonctionnement (gaz, emballages, transport...)' }),
        creer('span', { classe: 'montant', texte: formater(jour.depenses.fonctionnement) }),
      ]),
      ligne('Resultat', jour.resultat, jour.resultat < 0 ? 'total alerte' : 'total'),
    ]);
    if (mois) {
      panneau.append(ligne('Resultat depuis le 1er du mois', mois.resultat,
        mois.resultat < 0 ? 'alerte' : ''));
    }
    /* La marchandise saisie deux fois est l'erreur qui fausse le plus le
       benefice : on l'annonce avant de conclure que la journee est mauvaise. */
    const doublons = jour.doublonsMatiere ?? [];
    if (doublons.length > 0) {
      panneau.append(creer('p', {
        classe: 'aide alerte',
        texte: 'Attention : ' + formater(jour.montantDoublons) + ' semblent comptes deux fois. '
          + 'Une depense de matiere tombe le meme jour et pour le meme montant qu un achat. '
          + 'Le resultat ci-dessus est donc trop bas de ' + formater(jour.montantDoublons) + '.',
      }));
      for (const doublon of doublons) {
        panneau.append(creer('p', {
          classe: 'aide',
          texte: '— depense ' + doublon.depense + ' et achat ' + doublon.achat
            + ' : ' + formater(doublon.montant) + '. Gardez l un des deux.',
        }));
      }
    }
    /* La matiere des plats payee deux fois : une fois par le prix d achat
       saisi dans Appro plats, une fois par les depenses du marche. */
    if (jour.matiereDeuxFois) {
      panneau.append(creer('p', {
        classe: 'aide alerte',
        texte: 'Attention : la matiere de la cuisine est comptee deux fois. '
          + formater(jour.matiereDeuxFois.coutPlats) + ' viennent du prix d achat des plats vendus, '
          + 'et ' + formater(jour.matiereDeuxFois.depensesMatiere) + ' des depenses de marche. '
          + 'Les vivres sont payes une seule fois : gardez une seule des deux methodes.',
      }));
      panneau.append(creer('p', {
        classe: 'aide',
        texte: 'Soit vous remplissez les fiches de plat dans Cuisine et vous ne '
          + 'passez plus le marche en depense matiere, soit l inverse. Le resultat ci-dessus '
          + 'est trop bas de ' + formater(Math.min(jour.matiereDeuxFois.coutPlats, jour.matiereDeuxFois.depensesMatiere)) + '.',
      }));
    }
    if (doublons.length === 0 && !jour.matiereDeuxFois && jour.resultat < 0) {
      panneau.append(creer('p', {
        classe: 'aide alerte',
        texte: 'La journee coute plus qu elle ne rapporte : verifiez les achats du marche et les prix de vente.',
      }));
    }
    return panneau;
  },

  /**
   * Ce que voit une caissiere : ses ventes du jour.
   *
   * Pas de benefice, pas de resultat, pas de chiffre du mois, pas de valeur
   * de magasin - ces montants ne lui sont d'ailleurs pas envoyes. Elle garde
   * ce dont elle a besoin a son poste : l'etat de sa caisse, ce qu'elle a
   * encaisse, comment les clients ont paye, et ce qui part le plus.
   */
  afficherVentesDuJour(d, zone) {
    const service = d.ventes.service
      ?? { ouverte: false, nombre: 0, total: 0, encaisse: 0, credit: 0 };

    const carte = (titre, valeur, detail, classe = '', icone = '•') =>
      creer('div', { classe: 'carte-indicateur carte-tableau ' + classe }, [
        creer('div', { classe: 'carte-tableau-entete' }, [
          creer('span', { classe: 'libelle-doux', texte: titre }),
          creer('span', { classe: 'icone-carte', texte: icone }),
        ]),
        creer('strong', { texte: valeur }),
        creer('small', { texte: detail ?? '' }),
      ]);

    zone.append(creer('div', { classe: 'grille-indicateurs grille-tableau-bord' }, [
      carte('Caisse', d.caisse.ouverte ? 'Ouverte' : 'Fermee',
        d.caisse.ouverte
          ? 'Fond ' + formater(d.caisse.session.fondOuverture)
          : 'Ouvrir avant les encaissements',
        d.caisse.ouverte ? 'succes carte-caisse' : 'alerte carte-caisse', '₣'),
      carte(service.ouverte ? 'Ventes du service' : 'Ventes du service (caisse fermee)',
        formater(service.total), service.nombre + ' ticket(s)', 'carte-ventes', 'V'),
      carte('Encaisse', formater(service.encaisse), 'Hors ventes a credit', 'carte-encaisse', 'E'),
      carte('Ventes du jour', formater(d.ventes.total),
        d.ventes.nombre + ' ticket(s) depuis ce matin', 'carte-mois', 'J'),
    ]));

    const panneaux = creer('div', { classe: 'deux-colonnes tableau-bord-panneaux panneaux-tableau-bord' });

    const modes = creer('div', { classe: 'panneau panneau-dashboard' }, [
      creer('h3', { texte: 'Ventes par moyen de paiement' }),
    ]);
    const parMode = globalThis.Paiements?.classer
      ? globalThis.Paiements.classer(d.ventes.parMode)
      : d.ventes.parMode.map((p) => ({ ...p, libelle: LIBELLES_PAIEMENT[p.mode] }));
    if (parMode.length === 0) {
      modes.append(creer('p', { classe: 'vide compacte', texte: 'Aucune vente aujourd hui.' }));
    }
    for (const p of parMode) {
      modes.append(creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: p.libelle + ' (' + p.nombre + ')' }),
        creer('span', { classe: 'montant', texte: formater(p.total) }),
      ]));
    }

    const top = creer('div', { classe: 'panneau panneau-dashboard' }, [
      creer('h3', { texte: 'Meilleures sorties du jour' }),
    ]);
    if (d.topArticles.length === 0) {
      top.append(creer('p', { classe: 'vide compacte', texte: 'Pas encore de ventes.' }));
    }
    for (const a of d.topArticles) {
      top.append(creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: a.designation + ' x ' + a.quantite }),
        creer('span', { classe: 'montant', texte: formater(a.total) }),
      ]));
    }

    panneaux.append(modes, top);
    zone.append(panneaux);
  },

  afficher(d) {
    const zone = $('#contenu-tableau-bord');
    vider(zone);
    // Tableau de bord de la caissiere : les ventes du jour, rien d'autre.
    if (d.complet === false) return this.afficherVentesDuJour(d, zone);
    const pourcentage = (valeur) =>
      new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(Number(valeur) || 0) + ' %';

    const carte = (titre, valeur, detail, classe = '', icone = '•') => creer('div', { classe: 'carte-indicateur carte-tableau ' + classe }, [
      creer('div', { classe: 'carte-tableau-entete' }, [
        creer('span', { classe: 'libelle-doux', texte: titre }),
        creer('span', { classe: 'icone-carte', texte: icone }),
      ]),
      creer('strong', { texte: valeur }),
      creer('small', { texte: detail ?? '' }),
    ]);

    const etatCaisse = d.caisse.ouverte ? 'Ouverte' : 'Fermee';
    const detailCaisse = d.caisse.ouverte
      ? 'Fond ' + formater(d.caisse.session.fondOuverture) + ' - theorique ' + formater(d.caisse.resume.totalTheorique)
      : 'Ouvrir avant les encaissements';

    const proprietaire = d.proprietaire ?? { mois: {}, stock: {} };
    // Au maquis, la marge d'un plat n'existe pas : la cuisine achete au marche,
    // pas article par article. C'est le resultat (ventes moins achats moins
    // depenses) qui dit ce qui reste a la maison.
    const restaurant = modeActivite() === 'restaurant';
    // Caisse fermee : plus de service, donc tout est a zero de ce cote-la.
    const service = d.ventes.service
      ?? { ouverte: false, nombre: 0, total: 0, encaisse: 0, credit: 0 };
    const cuisine = d.cuisine ?? { matieres: 0, epuisees: 0, bientot: 0, valeurStock: 0 };
    const resultatJour = d.resultat ?? null;
    const resultatMois = proprietaire.resultatMois ?? null;

    const carteBenefice = (titre, valeurs, detail, icone) => carte(
      titre, formater(valeurs ?? 0), detail, (valeurs ?? 0) < 0 ? 'alerte carte-marge' : 'carte-marge', icone
    );

    zone.append(creer('div', { classe: 'grille-indicateurs grille-tableau-bord' }, [
      carte('Caisse', etatCaisse, detailCaisse, d.caisse.ouverte ? 'succes carte-caisse' : 'alerte carte-caisse', '₣'),
      // Le chiffre en gros est celui du SERVICE en cours : c'est ce que la
      // caissiere doit retrouver dans son tiroir, et il repart de zero a
      // chaque fermeture de caisse. Le cumul de la journee, toutes
      // caissieres confondues, reste juste en dessous pour la patronne.
      carte(
        service.ouverte ? 'Ventes du service' : 'Ventes du service (caisse fermee)',
        formater(service.total),
        service.nombre + ' ticket(s)  -  journee entiere : '
          + formater(d.ventes.total) + ' (' + d.ventes.nombre + ')',
        'carte-ventes', 'V'
      ),
      restaurant
        ? carteBenefice('Resultat du jour', resultatJour?.resultat ?? 0,
          'Ventes moins achats et depenses - ' + pourcentage(resultatJour?.taux ?? 0), 'R')
        : carteBenefice('Marge du jour', d.rentabilite?.margeNette ?? 0,
          'Taux ' + pourcentage(d.rentabilite?.tauxMarge ?? 0), 'M'),
      carte('Encaisse', formater(service.encaisse),
        'Hors ventes a credit  -  journee entiere : ' + formater(d.ventes.encaisse),
        'carte-encaisse', 'E'),
      carte('Ventes du mois', formater(proprietaire.mois?.ventes ?? 0),
        (proprietaire.mois?.tickets ?? 0) + ' ticket(s) depuis le 1er', 'carte-mois', 'Σ'),
      restaurant
        ? carteBenefice('Resultat du mois', resultatMois?.resultat ?? 0,
          'Depenses de marche deduites - ' + pourcentage(resultatMois?.taux ?? 0), 'B')
        : carteBenefice('Benefice du mois', proprietaire.mois?.margeNette ?? 0,
          'Taux ' + pourcentage(proprietaire.mois?.tauxMarge ?? 0), 'B'),
      carte('Valeur achat stock', formater(proprietaire.stock?.valeurAchat ?? 0),
        (proprietaire.stock?.unitesStock ?? 0) + ' ' + motPieces() + ' en stock', 'carte-stock-valeur', '▣'),
      carte('Net credits', formater(proprietaire.netCredits ?? 0),
        'Clients - fournisseurs', (proprietaire.netCredits ?? 0) < 0 ? 'warning carte-net' : 'carte-net', 'N'),
      carte('Achats du jour', formater(d.achats?.total ?? 0), (d.achats?.nombre ?? 0) + ' reception(s)', 'carte-achats', 'A'),
      carte('Credit clients', formater(d.clients.solde), d.clients.nombre + ' creance(s)', 'carte-credit', 'C'),
      carte('A payer fournisseurs', formater(d.fournisseurs.solde), d.fournisseurs.nombre + ' dette(s)', 'carte-dettes', 'F'),
      carte('Stock en alerte', String(d.stock.alertes.length), d.stock.rupture + ' rupture(s)', d.stock.alertes.length ? 'warning carte-stock' : 'carte-stock', 'S'),
      // La reserve de la cuisine : elle ne s'affiche que si la maison s'en
      // sert, pour ne pas encombrer l'ecran d'une boutique.
      cuisine.matieres > 0
        ? carte('Reserve cuisine', formater(cuisine.valeurStock),
          cuisine.matieres + ' matiere(s)  -  ' + cuisine.epuisees + ' finie(s), '
            + cuisine.bientot + ' bientot',
          cuisine.epuisees > 0 ? 'warning carte-stock' : 'carte-stock', 'K')
        : creer('span'),
    ]));

    const panneaux = creer('div', { classe: 'deux-colonnes tableau-bord-panneaux panneaux-tableau-bord' });
    const syntheseProprietaire = creer('div', { classe: 'panneau panneau-dashboard panneau-proprietaire' }, [
      creer('h3', { texte: 'Synthese proprietaire' }),
      creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: 'CA mois courant' }),
        creer('span', { classe: 'montant', texte: formater(proprietaire.mois?.ventes ?? 0) }),
      ]),
      creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: 'Benefice mois courant' }),
        creer('span', { classe: 'montant', texte: formater(proprietaire.mois?.margeNette ?? 0) }),
      ]),
      creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: 'Stock au prix de vente' }),
        creer('span', { classe: 'montant', texte: formater(proprietaire.stock?.valeurVente ?? 0) }),
      ]),
      creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: 'Marge potentielle stock' }),
        creer('span', { classe: 'montant', texte: formater(proprietaire.stock?.margePotentielle ?? 0) }),
      ]),
    ]);

    const ventes = creer('div', { classe: 'panneau panneau-dashboard' }, [creer('h3', { texte: 'Ventes par mode' })]);
    if (d.ventes.parMode.length === 0) ventes.append(creer('p', { classe: 'vide compacte', texte: 'Aucune vente aujourd hui.' }));
    for (const p of d.ventes.parMode) {
      ventes.append(creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: LIBELLES_PAIEMENT[p.mode] + ' (' + p.nombre + ')' }),
        creer('span', { classe: 'montant', texte: formater(p.total) }),
      ]));
    }

    const stock = creer('div', { classe: 'panneau panneau-dashboard' }, [creer('h3', { texte: 'Articles a surveiller' })]);
    if (d.stock.alertes.length === 0) stock.append(creer('p', { classe: 'vide compacte', texte: 'Aucune alerte de stock.' }));
    for (const a of d.stock.alertes) {
      stock.append(creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: a.designation + ' (' + a.reference + ')' }),
        creer('span', { classe: 'montant', texte: a.stock + ' / seuil ' + a.seuilAlerte }),
      ]));
    }

    const top = creer('div', { classe: 'panneau panneau-dashboard' }, [creer('h3', { texte: 'Meilleures sorties du jour' })]);
    if (d.topArticles.length === 0) top.append(creer('p', { classe: 'vide compacte', texte: 'Pas encore de ventes.' }));
    for (const a of d.topArticles) {
      top.append(creer('div', { classe: 'ligne-cloture' }, [
        creer('span', { texte: a.designation + ' x ' + a.quantite }),
        creer('span', { classe: 'montant', texte: formater(a.total) }),
      ]));
    }

    panneaux.append(syntheseProprietaire, ventes, stock, top);
    if (restaurant && resultatJour) panneaux.prepend(this.panneauResultat(resultatJour, resultatMois));
    zone.append(this.graphiques(d), panneaux);
  },
};
