// Business taxonomy shared by the web app, the server and the desktop app.
// A key is stable: "<group id>.<subcategory slug>", e.g. "sante_medecine.dentistes".

const GROUPS = [
  {
    id: 'immobilier_construction',
    name: 'Immobilier et construction',
    subcategories: [
      'Agences immobilières',
      'Promoteurs immobiliers',
      'Marchands de biens',
      'Location immobilière',
      'Gestion locative',
      'Syndics de copropriété',
      'Architectes',
      'Bureaux d’études',
      'Entreprises de construction',
      'Entrepreneurs en bâtiment',
      'Maçonnerie',
      'Plomberie',
      'Électricité',
      'Menuiserie',
      'Peinture et décoration',
      'Carrelage et revêtements',
      'Étanchéité et isolation',
      'Travaux publics',
      'Aménagement extérieur',
      'Paysagistes',
    ],
  },
  {
    id: 'commerce_distribution',
    name: 'Commerce et distribution',
    subcategories: [
      'Magasins de vêtements',
      'Magasins de chaussures',
      'Accessoires et maroquinerie',
      'Supermarchés',
      'Supérettes',
      'Épiceries',
      'Grossistes',
      'Distributeurs',
      'Importateurs',
      'Exportateurs',
      'Centres commerciaux',
      'Boutiques en ligne',
      'Magasins spécialisés',
      'Commerce de gros',
      'Commerce de détail',
    ],
  },
  {
    id: 'restauration_hotellerie',
    name: 'Restauration et hôtellerie',
    subcategories: [
      'Restaurants',
      'Fast-foods',
      'Cafés',
      'Pâtisseries',
      'Boulangeries',
      'Traiteurs',
      'Food trucks',
      'Hôtels',
      'Auberges',
      'Résidences touristiques',
      'Maisons d’hôtes',
      'Salles de réception',
      'Services de livraison',
      'Glaciers',
    ],
  },
  {
    id: 'sante_medecine',
    name: 'Santé et médecine',
    subcategories: [
      'Cliniques',
      'Hôpitaux',
      'Cabinets médicaux',
      'Médecins généralistes',
      'Dentistes',
      'Ophtalmologues',
      'Dermatologues',
      'Cardiologues',
      'Pharmacies',
      'Laboratoires d’analyses',
      'Centres d’imagerie médicale',
      'Kinésithérapeutes',
      'Orthophonistes',
      'Centres de soins',
      'Vétérinaires',
      'Opticiens',
    ],
  },
  {
    id: 'beaute_bien_etre',
    name: 'Beauté et bien-être',
    subcategories: [
      'Salons de coiffure',
      'Barbiers',
      'Instituts de beauté',
      'Spas',
      'Centres de massage',
      'Centres d’esthétique',
      'Ongleries',
      'Maquilleurs',
      'Centres d’épilation',
      'Centres de remise en forme',
      'Nutritionnistes',
      'Centres de bien-être',
    ],
  },
  {
    id: 'automobile_transport',
    name: 'Automobile et transport',
    subcategories: [
      'Concessionnaires automobiles',
      'Garages',
      'Mécaniciens',
      'Carrossiers',
      'Électriciens automobiles',
      'Lavages automobiles',
      'Location de voitures',
      'Vente de pièces détachées',
      'Pneumatiques',
      'Dépannage automobile',
      'Auto-écoles',
      'Transport de personnes',
      'Taxis',
      'VTC',
      'Transport de marchandises',
      'Entreprises de logistique',
      'Déménagement',
    ],
  },
  {
    id: 'technologie_informatique',
    name: 'Technologie et informatique',
    subcategories: [
      'Entreprises informatiques',
      'Développement logiciel',
      'Développement web',
      'Agences digitales',
      'Cybersécurité',
      'Télécommunications',
      'Réparation informatique',
      'Vente de matériel informatique',
      'Vente de téléphones',
      'Services cloud',
      'Intelligence artificielle',
      'Hébergement web',
      'Data centers',
      'Fournisseurs de solutions numériques',
    ],
  },
  {
    id: 'marketing_communication',
    name: 'Marketing et communication',
    subcategories: [
      'Agences marketing',
      'Agences de publicité',
      'Agences de communication',
      'Community managers',
      'Agences SEO',
      'Agences de branding',
      'Studios graphiques',
      'Photographes',
      'Vidéastes',
      'Production audiovisuelle',
      'Imprimeries',
      'Relations publiques',
      'Influenceurs',
      'Agences événementielles',
    ],
  },
  {
    id: 'services_professionnels',
    name: 'Services professionnels et entreprises',
    subcategories: [
      'Cabinets comptables',
      'Experts-comptables',
      'Cabinets d’avocats',
      'Notaires',
      'Cabinets de conseil',
      'Consultants indépendants',
      'Bureaux d’études',
      'Cabinets de recrutement',
      'Agences d’intérim',
      'Services administratifs',
      'Services de secrétariat',
      'Centres d’appels',
      'Services de traduction',
      'Services juridiques',
      'Services aux entreprises',
    ],
  },
  {
    id: 'education_formation',
    name: 'Éducation et formation',
    subcategories: [
      'Écoles privées',
      'Écoles publiques',
      'Universités',
      'Centres de formation',
      'Écoles de langues',
      'Crèches',
      'Garderies',
      'Établissements professionnels',
      'Centres de soutien scolaire',
      'Formateurs indépendants',
      'Écoles de conduite',
      'Centres de formation en ligne',
    ],
  },
  {
    id: 'tourisme_loisirs',
    name: 'Tourisme et loisirs',
    subcategories: [
      'Agences de voyages',
      'Tour-opérateurs',
      'Guides touristiques',
      'Sites touristiques',
      'Offices de tourisme',
      'Campings',
      'Parcs de loisirs',
      'Parcs aquatiques',
      'Musées',
      'Salles de jeux',
      'Organisateurs d’excursions',
      'Activités sportives et récréatives',
    ],
  },
  {
    id: 'sport_fitness',
    name: 'Sport et fitness',
    subcategories: [
      'Salles de sport',
      'Clubs de fitness',
      'Clubs de football',
      'Clubs sportifs',
      'Écoles de danse',
      'Studios de yoga',
      'Centres de pilates',
      'Piscines',
      'Clubs d’arts martiaux',
      'Coachs sportifs',
      'Magasins d’équipements sportifs',
    ],
  },
  {
    id: 'industrie_fabrication',
    name: 'Industrie et fabrication',
    subcategories: [
      'Usines',
      'Industries agroalimentaires',
      'Industrie textile',
      'Industrie pharmaceutique',
      'Industrie chimique',
      'Industrie métallurgique',
      'Plasturgie',
      'Fabrication de meubles',
      'Fabrication de matériaux',
      'Emballage et conditionnement',
      'Ateliers de production',
      'Fournisseurs industriels',
    ],
  },
  {
    id: 'agriculture_environnement',
    name: 'Agriculture et environnement',
    subcategories: [
      'Exploitations agricoles',
      'Élevages',
      'Fermes',
      'Pépinières',
      'Jardineries',
      'Fournisseurs agricoles',
      'Matériel agricole',
      'Irrigation',
      'Entreprises de nettoyage',
      'Gestion des déchets',
      'Recyclage',
      'Énergies renouvelables',
      'Services environnementaux',
    ],
  },
  {
    id: 'finance_assurance',
    name: 'Finance et assurance',
    subcategories: [
      'Banques',
      'Assurances',
      'Courtiers en assurance',
      'Cabinets financiers',
      'Sociétés de financement',
      'Microfinance',
      'Gestion de patrimoine',
      'Services de paiement',
      'Sociétés de leasing',
      'Conseillers financiers',
    ],
  },
  {
    id: 'evenementiel_divertissement',
    name: 'Événementiel et divertissement',
    subcategories: [
      'Organisateurs d’événements',
      'Salles des fêtes',
      'Salles de mariage',
      'Discothèques',
      'Centres culturels',
      'Studios de musique',
      'Artistes',
      'Groupes musicaux',
      'Théâtres',
      'Cinémas',
      'Photographes événementiels',
      'Décoration événementielle',
      'Location de matériel événementiel',
    ],
  },
  {
    id: 'maison_services_domicile',
    name: 'Maison et services à domicile',
    subcategories: [
      'Entreprises de nettoyage',
      'Aides à domicile',
      'Services de plomberie',
      'Électriciens',
      'Réparation et maintenance',
      'Climatisation',
      'Chauffage',
      'Sécurité et surveillance',
      'Domotique',
      'Décoration intérieure',
      'Ameublement',
      'Dératisation et désinsectisation',
      'Jardinage',
      'Services de déménagement',
    ],
  },
  {
    id: 'mode_textile',
    name: 'Mode et textile',
    subcategories: [
      'Marques de vêtements',
      'Fabricants textiles',
      'Ateliers de couture',
      'Créateurs de mode',
      'Boutiques de prêt-à-porter',
      'Magasins de tissus',
      'Retouche et confection',
      'Chaussures',
      'Bijouteries',
      'Horlogeries',
      'Accessoires de mode',
    ],
  },
  {
    id: 'services_publics_associations',
    name: 'Services publics et associations',
    subcategories: [
      'Administrations publiques',
      'Collectivités locales',
      'Associations',
      'ONG',
      'Organisations caritatives',
      'Chambres de commerce',
      'Organisations professionnelles',
      'Fondations',
      'Centres communautaires',
      'Organismes de développement',
    ],
  },
  {
    id: 'autres_activites',
    name: 'Autres activités',
    subcategories: [
      'Services indépendants',
      'Freelances',
      'Startups',
      'Entrepreneurs',
      'Entreprises multiservices',
      'Franchises',
      'Coopératives',
      'Autres activités commerciales',
    ],
  },
]

function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export const CATEGORY_GROUPS = GROUPS.map((group) => {
  const used = new Map()
  return {
    id: group.id,
    name: group.name,
    subcategories: group.subcategories.map((name) => {
      const base = slugify(name)
      const count = (used.get(base) || 0) + 1
      used.set(base, count)
      const id = count === 1 ? base : `${base}_${count}`
      return { id, key: `${group.id}.${id}`, name }
    }),
  }
})

/** Flat list of every subcategory, with its group. */
export const ALL_SUBCATEGORIES = CATEGORY_GROUPS.flatMap((group) =>
  group.subcategories.map((sub) => ({ ...sub, groupId: group.id, groupName: group.name })),
)

const LABELS = new Map(ALL_SUBCATEGORIES.map((sub) => [sub.key, sub.name]))
const GROUPS_BY_KEY = new Map(ALL_SUBCATEGORIES.map((sub) => [sub.key, sub.groupName]))

export const CATEGORY_KEYS = ALL_SUBCATEGORIES.map((sub) => sub.key)

/** Query used by the "All categories" option: a real, broad Google search. */
export const ALL_CATEGORIES_TERM = 'entreprises'

export function categoryLabel(key) {
  return LABELS.get(key) || key || 'Custom'
}

export function categoryGroupName(key) {
  return GROUPS_BY_KEY.get(key) || ''
}

export function isCategoryKey(key) {
  return LABELS.has(key)
}
