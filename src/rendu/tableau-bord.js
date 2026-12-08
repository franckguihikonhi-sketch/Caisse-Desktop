'use strict';

const TableauBord = {
  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(
      creer('button', { classe: 'bouton discret', texte: 'Actualiser', sur: { click: () => this.charger() } }),
      creer('button', { classe: 'bouton espace-gauche', texte: 'Aller a la vente', sur: { click: () => ouvrirVue('vente') } })
    );
    await this.charger();
  },

  async charger() {
    const donnees = await appeler(window.caisse.tableauDeBord.lire());
    this.afficher(donnees);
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

  afficher(d) {
    const zone = $('#contenu-tableau-bord');
    vider(zone);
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
    zone.append(creer('div', { classe: 'grille-indicateurs grille-tableau-bord' }, [
      carte('Caisse', etatCaisse, detailCaisse, d.caisse.ouverte ? 'succes carte-caisse' : 'alerte carte-caisse', '₣'),
      carte('Ventes du jour', formater(d.ventes.total), d.ventes.nombre + ' ticket(s)', 'carte-ventes', 'V'),
      carte('Marge du jour', formater(d.rentabilite?.margeNette ?? 0),
        'Taux ' + pourcentage(d.rentabilite?.tauxMarge ?? 0),
        (d.rentabilite?.margeNette ?? 0) < 0 ? 'alerte carte-marge' : 'carte-marge', 'M'),
      carte('Encaisse', formater(d.ventes.encaisse), 'Hors ventes a credit', 'carte-encaisse', 'E'),
      carte('Ventes du mois', formater(proprietaire.mois?.ventes ?? 0),
        (proprietaire.mois?.tickets ?? 0) + ' ticket(s) depuis le 1er', 'carte-mois', 'Σ'),
      carte('Benefice du mois', formater(proprietaire.mois?.margeNette ?? 0),
        'Taux ' + pourcentage(proprietaire.mois?.tauxMarge ?? 0),
        (proprietaire.mois?.margeNette ?? 0) < 0 ? 'alerte carte-marge' : 'carte-marge', 'B'),
      carte('Valeur achat stock', formater(proprietaire.stock?.valeurAchat ?? 0),
        (proprietaire.stock?.unitesStock ?? 0) + ' ' + motPieces() + ' en stock', 'carte-stock-valeur', '▣'),
      carte('Net credits', formater(proprietaire.netCredits ?? 0),
        'Clients - fournisseurs', (proprietaire.netCredits ?? 0) < 0 ? 'warning carte-net' : 'carte-net', 'N'),
      carte('Achats du jour', formater(d.achats?.total ?? 0), (d.achats?.nombre ?? 0) + ' reception(s)', 'carte-achats', 'A'),
      carte('Credit clients', formater(d.clients.solde), d.clients.nombre + ' creance(s)', 'carte-credit', 'C'),
      carte('A payer fournisseurs', formater(d.fournisseurs.solde), d.fournisseurs.nombre + ' dette(s)', 'carte-dettes', 'F'),
      carte('Stock en alerte', String(d.stock.alertes.length), d.stock.rupture + ' rupture(s)', d.stock.alertes.length ? 'warning carte-stock' : 'carte-stock', 'S'),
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
    zone.append(this.graphiques(d), panneaux);
  },
};
