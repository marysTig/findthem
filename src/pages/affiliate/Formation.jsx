import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardHeader, Icon } from '../../components.jsx'

const SECTIONS = [
  {
    title: 'Introduction',
    body: [
      'L’affiliation consiste à vendre des produits à des clients et à toucher une commission sur chaque vente.',
      'Le prix de base est fixe. Vous choisissez le prix de vente : il doit être égal ou supérieur au prix de base.',
      'Commission = (prix de vente − prix de base) × quantité.',
      'La livraison est payée par le client. Elle n’entre pas dans la commission.',
    ],
  },
  {
    title: 'Comment commencer',
    body: [
      '1. Connectez-vous à votre compte.',
      '2. Ouvrez la page Catalogue produits.',
      '3. Choisissez un produit adapté à votre client.',
      '4. Fixez le prix de vente (égal ou supérieur au prix de base).',
      '5. Saisissez les informations du client (nom, téléphone).',
      '6. Choisissez la wilaya et la commune.',
      '7. Choisissez le type de livraison (bureau ou domicile).',
      '8. Créez la commande.',
      '9. Suivez la commande et la commission.',
    ],
  },
  {
    title: 'Étapes de la vente',
    body: [
      '• Recherchez un produit.',
      '• Consultez la fiche du produit.',
      '• Cliquez sur « Commander pour un client » ou ajoutez-le au panier.',
      '• Saisissez la quantité et le prix de vente.',
      '• Saisissez le nom et le téléphone du client.',
      '• Choisissez la wilaya et la commune.',
      '• Choisissez la livraison (bureau ou domicile).',
      '• Saisissez l’adresse si besoin.',
      '• Vérifiez le total et la commission.',
      '• Créez la commande.',
    ],
  },
  {
    title: 'Fixer le prix et la commission',
    body: [
      '• Le prix de vente doit être égal ou supérieur au prix de base.',
      '• Votre commission = (prix de vente − prix de base) × quantité.',
      '• Plus le prix de vente est élevé, plus la commission est élevée, mais gardez un prix compétitif.',
      '• La livraison est payée par le client. Elle n’entre pas dans la commission.',
    ],
  },
  {
    title: 'Publier et vendre',
    body: [
      '• Publiez vos produits en Algérie.',
      '• Utilisez Facebook Marketplace et Ouedkniss.',
      '• Publiez plusieurs produits pour augmenter vos chances de vente.',
      '• Republiez régulièrement.',
      '• Répondez vite aux messages et aux commentaires.',
    ],
  },
  {
    title: 'Trouver des clients',
    body: [
      '• Utilisez la plateforme pour trouver des clients.',
      '• Contactez les clients.',
      '• Présentez le produit.',
      '• Répondez aux questions.',
      '• La confiance augmente les ventes.',
    ],
  },
  {
    title: 'Livraison',
    body: [
      '• Choisissez le type de livraison : bureau ou domicile.',
      '• Les frais de livraison changent selon la wilaya.',
      '• Vérifiez que la livraison est disponible dans la wilaya.',
      '• Saisissez l’adresse avec précision.',
      '• Vérifiez le numéro de téléphone du client.',
    ],
  },
  {
    title: 'Suivre les commandes et les commissions',
    body: [
      '• Ouvrez « Mes commandes ».',
      '• Statuts de commande : nouvelle, confirmée, expédiée, livrée, annulée, retournée.',
      '• Statuts de commission : en attente, validée, annulée.',
      '• Une commande peut être annulée seulement si son statut est « nouvelle ».',
      '• Exportez les enregistrements pour le suivi.',
    ],
  },
  {
    title: 'Conseils',
    body: [
      '• Ne fixez pas un prix trop élevé.',
      '• Vérifiez que la livraison est disponible.',
      '• Contactez le client pour confirmer la commande.',
      '• Gardez un suivi de vos commissions.',
      '• Soyez transparent avec le client sur le prix et la livraison.',
    ],
  },
  {
    title: 'Questions fréquentes',
    body: [
      'Q : Puis-je vendre au prix de base ? R : Oui, la commission est alors zéro.',
      'Q : Qui paie la livraison ? R : Le client.',
      'Q : Quand est-ce que je touche la commission ? R : À la livraison.',
      'Q : Que se passe-t-il en cas d’annulation ou de retour ? R : La commission est annulée.',
      'Q : Puis-je changer le statut de la commande ? R : Seul l’admin peut le faire.',
    ],
  },
]

export default function AffiliateFormation() {
  const [opened, setOpened] = useState({})
  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Marketing d’affiliation</span>
          <h1>Formation à l’affiliation</h1>
          <p className="muted">
            Formation générale pour les utilisateurs : comment vendre des produits et toucher une commission. Elle ne contient pas les tâches d’administration.
          </p>
        </div>
        <div className="row gap-8">
          <Link to="/app/affiliate" className="btn btn-secondary">
            <Icon name="globe" size={16} /> Catalogue produits
          </Link>
          <Link to="/app/affiliate/orders" className="btn btn-primary">
            <Icon name="list" size={16} /> Mes commandes
          </Link>
        </div>
      </header>

      <Card>
        <CardHeader title="Schéma du processus" subtitle="Les étapes de la vente, de haut en bas." />
        <div
          className="stack gap-8"
          style={{
            alignItems: 'center',
            padding: '8px 0',
            textAlign: 'center',
          }}
        >
          {[
            'Choisir un produit (ou plusieurs)',
            'Fixer le prix de vente',
            'Publier le produit',
            'Publier sur Facebook Marketplace et Ouedkniss',
            'Publier plusieurs produits',
            'Trouver un client',
            'Créer une commande',
            'Livraison',
            'Toucher la commission',
          ].map((label, index, arr) => (
            <div key={label} style={{ textAlign: 'center' }}>
              <div
                style={{
                  padding: '10px 14px',
                  border: '1px solid #d1d5db',
                  borderRadius: 8,
                  background: '#f9fafb',
                  color: '#111827',
                  fontWeight: 600,
                  fontSize: 14,
                  whiteSpace: 'nowrap',
                  display: 'inline-block',
                }}
              >
                {label}
              </div>
              {index < arr.length - 1 ? (
                <div style={{ fontSize: 18, color: '#6b7280', lineHeight: 1 }}>↓</div>
              ) : null}
            </div>
          ))}
        </div>
        <p className="small muted" style={{ margin: '8px 0 0', textAlign: 'center', lineHeight: 1.8 }}>
          Votre commission = (prix de vente − prix de base) × quantité. La livraison est payée par le client.
        </p>
      </Card>

      <Card>
        <CardHeader title="Contenu de la formation" subtitle="Cliquez sur une section pour voir son contenu." />
        <ul className="stack gap-8" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
          {SECTIONS.map((s) => (
            <li key={s.title}>
              <strong>{s.title}</strong>
            </li>
          ))}
        </ul>
      </Card>

      {SECTIONS.map((s) => (
        <Card key={s.title}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <strong>{s.title}</strong>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setOpened((prev) => ({ ...prev, [s.title]: !prev[s.title] }))}
            >
              {opened[s.title] ? 'Masquer' : 'Cliquer pour voir'}
            </button>
          </div>
          {opened[s.title] ? (
            <div className="stack gap-8" style={{ marginTop: 12 }}>
              {s.body.map((line, i) => (
                <p key={i} className="small" style={{ margin: 0, lineHeight: 1.9, whiteSpace: 'pre-wrap' }}>
                  {line}
                </p>
              ))}
            </div>
          ) : null}
        </Card>
      ))}

      <Card>
        <CardHeader title="Remarque" />
        <p className="small muted" style={{ margin: 0, lineHeight: 1.9 }}>
          Cette formation est destinée aux utilisateurs. Pour toute question, contactez l’administration.
        </p>
      </Card>
    </div>
  )
}
