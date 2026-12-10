'use strict';

/*
 * Depenses de marche. Ecran reserve au mode restaurant.
 *
 * Le geste du matin doit tenir en quinze secondes : un montant, deux mots, on
 * valide. Le logiciel propose la repartition, l'exploitant la corrige s'il
 * veut. Tout le reste de l'ecran sert a repondre a une seule question le soir :
 * combien la matiere m'a coute par rapport a ce que j'ai vendu.
 */

const Depenses = {
  fiches: [],
  postes: [],
  resume: null,
  ratio: null,
  periode: 'jour',

  async activer() {
    const actions = $('#actions-vue');
    vider(actions);
    actions.append(
      creer('button', {
        classe: 'bouton', texte: 'Nouvelle depense',
        sur: { click: () => this.nouvelle() },
      }),
      creer('button', {
        classe: 'bouton discret espace-gauche', texte: 'Actualiser',
        sur: { click: () => this.charger() },
      })
    );
    await this.charger();
  },

  /**
   * Bornes de la periode affichee, en date locale. Les fiches sont datees a
   * l'heure du poste : comparer avec une date universelle ferait disparaitre
   * la depense du matin sur un fuseau decale.
   */
  jourLocal(date) {
    const deux = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + deux(date.getMonth() + 1) + '-' + deux(date.getDate());
  },

  bornes() {
    const aujourdhui = new Date();
    const fin = this.jourLocal(aujourdhui);
    if (this.periode === 'jour') return { du: fin, au: fin };
    const depart = new Date(aujourdhui);
    depart.setDate(depart.getDate() - (this.periode === 'semaine' ? 6 : 29));
    return { du: this.jourLocal(depart), au: fin };
  },

  async charger() {
    const bornes = this.bornes();
    const [postes, fiches, resume, ratio] = await Promise.all([
      appeler(window.caisse.depenses.postes()),
      appeler(window.caisse.depenses.lister({ ...bornes, limite: 200 })),
      appeler(window.caisse.depenses.parPoste(bornes)),
      appeler(window.caisse.depenses.ratio(bornes)),
    ]);
    this.postes = postes;
    this.fiches = fiches;
    this.resume = resume;
    this.ratio = ratio;
    this.afficher();
  },

  afficher() {
    this.afficherPeriode();
    this.afficherRatio();
    this.afficherPostes();
    this.afficherFiches();
  },

  afficherPeriode() {
    const zone = $('#periode-depenses');
    vider(zone);
    const choix = [
      ['jour', "Aujourd'hui"],
      ['semaine', '7 derniers jours'],
      ['mois', '30 derniers jours'],
    ];
    for (const [code, libelle] of choix) {
      zone.append(creer('button', {
        classe: 'onglet-famille' + (this.periode === code ? ' actif' : ''),
        texte: libelle,
        sur: {
          click: async () => {
            this.periode = code;
            await this.charger();
          },
        },
      }));
    }
  },

  afficherRatio() {
    const zone = $('#ratio-matiere');
    vider(zone);
    const r = this.ratio;
    if (!r) return;
    const valeur = r.ratio === null ? '-' : r.ratio + ' %';
    const niveau = r.ratio === null ? 'neutre'
      : r.ratio <= 38 ? 'bon' : r.ratio <= 45 ? 'moyen' : 'mauvais';

    zone.append(
      creer('div', { classe: 'carte-ratio ' + niveau }, [
        creer('span', { classe: 'libelle-doux', texte: 'Ratio matiere' }),
        creer('strong', { classe: 'valeur-ratio', texte: valeur }),
        creer('span', { classe: 'aide', texte: r.appreciation }),
      ]),
      this.carteChiffre('Ventes de la periode', formater(r.chiffreAffaires)),
      this.carteChiffre('Matiere achetee', formater(r.matiere)),
      this.carteChiffre('Autres charges', formater(r.autresCharges)),
      this.carteChiffre('Total sorti', formater(r.totalDepenses))
    );
  },

  carteChiffre(libelle, valeur) {
    return creer('div', { classe: 'carte-chiffre' }, [
      creer('span', { classe: 'libelle-doux', texte: libelle }),
      creer('strong', { texte: valeur }),
    ]);
  },

  afficherPostes() {
    const corps = $('#corps-postes-depense');
    vider(corps);
    if (!this.resume || this.resume.lignes.length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', {
          classe: 'vide', attributs: { colspan: '4' },
          texte: 'Aucune depense sur la periode.',
        }),
      ]));
      return;
    }

    /* Deux familles, jamais melangees : ce qui se mange et se boit d'un cote,
       ce qui fait tourner le maquis de l'autre. C'est cette separation qui
       donne le ratio matiere ; les melanger rendait le tableau illisible. */
    const total = this.resume.total || 0;
    const groupes = [
      {
        titre: 'Matiere',
        explication: 'Ce qui part dans l assiette et dans le verre',
        lignes: this.resume.lignes.filter((l) => l.matiere),
        sousTotal: this.resume.matiere,
      },
      {
        titre: 'Fonctionnement',
        explication: 'Ce qui fait tourner le maquis sans se manger',
        lignes: this.resume.lignes.filter((l) => !l.matiere),
        sousTotal: this.resume.autres,
      },
    ];

    for (const groupe of groupes) {
      if (groupe.lignes.length === 0) continue;
      const part = total > 0 ? Math.round((groupe.sousTotal / total) * 1000) / 10 : 0;

      corps.append(creer('tr', { classe: 'groupe-poste' }, [
        creer('td', {}, [
          creer('strong', { texte: groupe.titre }),
          creer('span', { classe: 'aide', texte: groupe.explication }),
        ]),
        creer('td', { texte: '' }),
        creer('td', { classe: 'nombre montant', texte: formater(groupe.sousTotal) }),
        creer('td', { classe: 'nombre part-groupe', texte: part + ' %' }),
      ]));

      for (const ligne of groupe.lignes) {
        corps.append(creer('tr', { classe: 'ligne-poste' }, [
          creer('td', {}, [
            creer('strong', { texte: ligne.libelle }),
            // Le numero de compte interesse le comptable, pas le patron : il
            // reste lisible mais il ne mange plus une colonne entiere.
            creer('span', {
              classe: 'compte-poste',
              texte: ligne.compte ? 'compte ' + ligne.compte : '',
              attributs: ligne.compte
                ? { title: 'Compte ' + ligne.compte + ' du plan SYSCOHADA' }
                : {},
            }),
          ]),
          creer('td', {
            classe: 'nombre',
            texte: ligne.fiches + (ligne.fiches > 1 ? ' fiches' : ' fiche'),
          }),
          creer('td', { classe: 'nombre montant', texte: formater(ligne.total) }),
          creer('td', {}, [this.barre(ligne.part)]),
        ]));
      }
    }

    corps.append(creer('tr', { classe: 'total' }, [
      creer('td', { texte: 'Total sorti' }),
      creer('td', { texte: '' }),
      creer('td', { classe: 'nombre montant', texte: formater(this.resume.total) }),
      creer('td', { classe: 'nombre part-groupe', texte: total > 0 ? '100 %' : '-' }),
    ]));
  },

  /* Le pourcentage se lit a cote de la barre : ecrit dedans, il disparaissait
     des que la part etait petite. */
  barre(part) {
    const contenant = creer('div', { classe: 'barre-part' });
    contenant.append(creer('div', { classe: 'rail' }, [
      creer('div', {
        classe: 'remplissage',
        attributs: { style: 'width:' + Math.max(1, Math.min(100, part)) + '%' },
      }),
    ]));
    contenant.append(creer('span', { classe: 'valeur-part', texte: part + ' %' }));
    return contenant;
  },

  afficherFiches() {
    const corps = $('#corps-depenses');
    vider(corps);
    if (this.fiches.length === 0) {
      corps.append(creer('tr', {}, [
        creer('td', {
          classe: 'vide', attributs: { colspan: '7' },
          texte: 'Aucune fiche de marche. Cliquez sur Nouvelle depense.',
        }),
      ]));
      return;
    }
    for (const fiche of this.fiches) {
      const actions = creer('td', { classe: 'nombre' });
      if (!fiche.annulee) {
        actions.append(creer('button', {
          classe: 'bouton discret', texte: 'Annuler',
          sur: { click: () => this.annuler(fiche) },
        }));
      }
      corps.append(creer('tr', { classe: fiche.annulee ? 'annulee' : '' }, [
        creer('td', { texte: fiche.numero }),
        creer('td', { texte: String(fiche.dateDepense).slice(0, 10) }),
        creer('td', { texte: fiche.libelle ?? '-' }),
        creer('td', { texte: fiche.beneficiaire ?? '-' }),
        creer('td', { texte: fiche.lignes.map((l) => l.posteLibelle + ' ' + formater(l.montant)).join(' + ') }),
        creer('td', { classe: 'nombre montant', texte: formater(fiche.montant) }),
        actions,
      ]));
    }
  },

  /** Saisie d'une fiche de marche. */
  async nouvelle() {
    const postes = this.postes;
    await ouvrirBoite((fermer) => {
      const message = creer('div', { classe: 'message' });
      // Une erreur qu'on ne voit pas donne l'impression que rien ne marche :
      // on la ramene toujours sous les yeux.
      const signaler = (texte) => {
        afficherMessage(message, texte);
        if (typeof message.scrollIntoView === 'function') {
          message.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      };
      const champMontant = creer('input', {
        attributs: { type: 'number', min: '1', step: '1', required: 'required', placeholder: '12000' },
      });
      const champLibelle = creer('input', {
        attributs: { type: 'text', maxlength: '160', placeholder: 'tomates, gombo, piment' },
      });
      const champQui = creer('input', {
        attributs: { type: 'text', maxlength: '80', placeholder: 'Awa, le cuisinier...' },
      });
      const champMode = creer('select', {}, [
        creer('option', { texte: 'Especes (sortie de caisse)', attributs: { value: 'especes' } }),
        creer('option', { texte: 'Mobile money', attributs: { value: 'mobile' } }),
        creer('option', { texte: 'Carte', attributs: { value: 'carte' } }),
      ]);
      const zoneVentilation = creer('div', { classe: 'ventilation' });
      const origine = creer('p', { classe: 'aide' });

      // Lignes de ventilation, modifiables.
      let lignes = [];

      const total = () => lignes.reduce((s, l) => s + (Number(l.montant) || 0), 0);

      const dessiner = () => {
        vider(zoneVentilation);
        // Tant qu'aucun montant n'est tape, la zone reste vide : sans un mot
        // d'explication elle ressemble a un champ casse.
        if (lignes.length === 0) {
          zoneVentilation.append(creer('p', {
            classe: 'aide vide-ventilation',
            texte: 'Tapez le montant remis : les postes se remplissent tout seuls ici, et vous pourrez les corriger.',
          }));
        }
        for (const [index, ligne] of lignes.entries()) {
          const choix = creer('select', {});
          for (const poste of postes) {
            const option = creer('option', { texte: poste.libelle, attributs: { value: poste.code } });
            if (poste.code === ligne.poste) option.selected = true;
            choix.append(option);
          }
          choix.addEventListener('change', () => { lignes[index].poste = choix.value; });

          const montant = creer('input', {
            attributs: { type: 'number', min: '0', step: '1', value: String(ligne.montant) },
          });
          montant.addEventListener('input', () => {
            lignes[index].montant = Number(montant.value) || 0;
            majEcart();
          });

          zoneVentilation.append(creer('div', { classe: 'ligne-ventilation' }, [
            choix,
            montant,
            creer('button', {
              classe: 'bouton discret', texte: 'Retirer', attributs: { type: 'button' },
              sur: {
                click: () => {
                  lignes.splice(index, 1);
                  dessiner();
                  majEcart();
                },
              },
            }),
          ]));
        }
        zoneVentilation.append(creer('button', {
          classe: 'bouton discret', texte: '+ Ajouter un poste', attributs: { type: 'button' },
          sur: {
            click: () => {
              // Un poste deja pris et un montant a zero ne servent a rien :
              // on propose le premier poste libre et ce qui reste a repartir.
              const pris = new Set(lignes.map((l) => l.poste));
              const libre = postes.find((p) => !pris.has(p.code)) || postes[0];
              const reste = Math.max(0, (Number(champMontant.value) || 0) - total());
              lignes.push({ poste: libre.code, montant: reste });
              dessiner();
              majEcart();
            },
          },
        }));
        majEcart();
      };

      const ecart = creer('p', { classe: 'aide ecart-ventilation' });
      const majEcart = () => {
        const paye = Number(champMontant.value) || 0;
        const reparti = total();
        ecart.textContent = reparti === paye
          ? 'Reparti : ' + formater(reparti) + ' — la ventilation tombe juste.'
          : 'Reparti : ' + formater(reparti) + ' sur ' + formater(paye) + ' payes. Ecart de ' +
            formater(Math.abs(paye - reparti)) + '.';
        ecart.className = reparti === paye ? 'aide ecart-ventilation' : 'aide alerte ecart-ventilation';
      };

      // Pendant la frappe, deux demandes peuvent se croiser : celle de « 600 »
      // peut revenir apres celle de « 6000 » et ecraser la bonne repartition
      // par des montants qui ne correspondent a rien. Seule la derniere
      // demande partie a le droit d'ecrire a l'ecran.
      let demande = 0;
      const proposer = async () => {
        const montant = Number(champMontant.value) || 0;
        const mienne = ++demande;
        if (montant <= 0) {
          lignes = [];
          dessiner();
          return;
        }
        try {
          const proposition = await appeler(window.caisse.depenses.proposer({
            montant, libelle: champLibelle.value,
          }));
          if (mienne !== demande) return;
          lignes = proposition.lignes.map((l) => ({ poste: l.poste, montant: l.montant }));
          origine.textContent = proposition.origine === 'libelle'
            ? 'Reparti d apres ce que vous avez ecrit.'
            : proposition.origine === 'habitudes'
              ? 'Reparti d apres vos habitudes des 30 derniers jours.'
              : 'Aucun indice : tout est mis en vivres frais, corrigez si besoin.';
          dessiner();
        } catch (erreur) {
          if (mienne === demande) signaler(erreur.message);
        }
      };

      // On n'attend pas que le champ perde le focus : la repartition se forme
      // pendant la frappe, avec un court repos pour ne pas appeler a chaque
      // chiffre.
      let minuteur = null;
      const proposerBientot = () => {
        if (minuteur) clearTimeout(minuteur);
        minuteur = setTimeout(() => { minuteur = null; proposer(); }, 350);
      };
      champMontant.addEventListener('change', proposer);
      champLibelle.addEventListener('change', proposer);
      champMontant.addEventListener('input', proposerBientot);
      champLibelle.addEventListener('input', proposerBientot);

      const valider = async () => {
        const montant = Number(champMontant.value) || 0;
        if (montant <= 0) {
          signaler('Indiquez d abord le montant remis.');
          champMontant.focus();
          return;
        }
        if (lignes.length === 0) await proposer();
        lignes = lignes.filter((l) => Number(l.montant) > 0);
        dessiner();
        if (total() !== montant) {
          signaler('La ventilation doit faire exactement ' + formater(montant) + '.');
          return;
        }
        try {
          const fiche = await appeler(window.caisse.depenses.enregistrer({
            montant,
            libelle: champLibelle.value,
            beneficiaire: champQui.value,
            modeReglement: champMode.value,
            lignes: lignes.map((l) => ({ poste: l.poste, montant: l.montant, libelle: champLibelle.value })),
          }));
          fermer(fiche);
        } catch (erreur) {
          signaler(erreur.message);
        }
      };

      dessiner();

      // Meme charpente que l'ecran de vente : un cadre qui ne bouge pas, une
      // seule zone qui coulisse au milieu, les boutons toujours en bas.
      return creer('div', { classe: 'formulaire-depense' }, [
        creer('h3', { texte: 'Nouvelle depense de marche' }),
        creer('div', { classe: 'corps-depense' }, [
          creer('p', {
            classe: 'aide',
            texte: 'Montant remis, deux mots sur ce qui a ete achete, et le logiciel repartit tout seul.',
          }),
          creer('label', { texte: 'Montant remis (F CFA)' }, [champMontant]),
          creer('label', { texte: 'Achete (quelques mots suffisent)' }, [champLibelle]),
          creer('label', { texte: 'Qui est parti' }, [champQui]),
          creer('label', { texte: 'Reglement' }, [champMode]),
          creer('h4', { texte: 'Repartition' }),
          origine,
          zoneVentilation,
          ecart,
          message,
        ]),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Annuler', attributs: { type: 'button' },
            sur: { click: () => fermer(null) },
          }),
          creer('button', {
            classe: 'bouton', texte: 'Enregistrer', attributs: { type: 'button' },
            sur: { click: valider },
          }),
        ]),
      ]);
    });
    await this.charger();
  },

  async annuler(fiche) {
    const motif = await ouvrirBoite((fermer) => {
      const champ = creer('input', {
        attributs: { type: 'text', placeholder: 'motif obligatoire', required: 'required' },
      });
      const erreur = creer('p', { classe: 'message erreur' });
      return creer('form', {
        sur: {
          submit: (evenement) => {
            evenement.preventDefault();
            if (!champ.value.trim()) return afficherMessage(erreur, 'Le motif est obligatoire.');
            fermer(champ.value.trim());
          },
        },
      }, [
        creer('h3', { texte: 'Annuler la depense ' + fiche.numero }),
        creer('p', { classe: 'aide', texte: 'La fiche reste visible, barree, avec son motif : rien ne disparait de la caisse.' }),
        erreur,
        creer('label', { texte: 'Motif' }, [champ]),
        creer('div', { classe: 'actions' }, [
          creer('button', {
            classe: 'bouton discret', texte: 'Abandonner', attributs: { type: 'button' },
            sur: { click: () => fermer(null) },
          }),
          creer('button', { classe: 'bouton danger', texte: 'Annuler la depense', attributs: { type: 'submit' } }),
        ]),
      ]);
    });
    if (!motif) return;
    try {
      await appeler(window.caisse.depenses.annuler({ id: fiche.id, motif }));
      await this.charger();
    } catch (erreur) {
      await ouvrirBoite((fermer) => creer('div', {}, [
        creer('h3', { texte: 'Annulation impossible' }),
        creer('p', { texte: erreur.message }),
        creer('div', { classe: 'actions' }, [
          creer('button', { classe: 'bouton', texte: 'Fermer', sur: { click: () => fermer(null) } }),
        ]),
      ]));
    }
  },
};
