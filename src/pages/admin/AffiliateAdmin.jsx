import { useCallback, useEffect, useState } from 'react'
import { api, fmtDA, numberFmt } from '../../api.js'
import { Card, CardHeader, Icon, Spinner, useToast } from '../../components.jsx'
import AffiliateImport from './AffiliateImport.jsx'
import AffiliateCatalogue from './AffiliateCatalogue.jsx'
import AffiliateRates from './AffiliateRates.jsx'
import AffiliateOrdersAdmin from './AffiliateOrdersAdmin.jsx'
import AffiliateSummary from './AffiliateSummary.jsx'

const TABS = [
  { key: 'import', label: 'Import CSV', icon: 'download' },
  { key: 'catalogue', label: 'Catalogue', icon: 'globe' },
  { key: 'tarifs', label: 'Tarifs livraison', icon: 'building' },
  { key: 'commandes', label: 'Commandes', icon: 'list' },
  { key: 'affilies', label: 'Affiliés', icon: 'leads' },
]

function Stat({ icon, tone, label, value, note }) {
  return (
    <Card className="stat">
      <div className="stat-top">
        <span className={`stat-icon ${tone}`}><Icon name={icon} size={18} /></span>
        {note ? <span className="muted small">{note}</span> : null}
      </div>
      <strong className="stat-value">{value}</strong>
      <span className="stat-label">{label}</span>
    </Card>
  )
}

export default function AffiliateAdmin() {
  const toast = useToast()
  const [tab, setTab] = useState('import')
  const [overview, setOverview] = useState(null)

  const loadOverview = useCallback(() => {
    api('/api/admin/affiliate/overview').then(setOverview).catch((err) => toast.push(err.message, 'error'))
  }, [toast])

  useEffect(() => { loadOverview() }, [loadOverview])

  const stats = overview?.stats

  return (
    <div className="stack gap-20">
      <div className="row gap-8 wrap">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={`btn btn-sm ${tab === t.key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setTab(t.key)}
          >
            <Icon name={t.icon} size={15} /> {t.label}
          </button>
        ))}
      </div>

      {stats ? (
        <div className="stat-grid">
          <Stat icon="globe" tone="blue" label="Produits" value={numberFmt(stats.products)} note={`${numberFmt(stats.productsActive)} actifs`} />
          <Stat icon="list" tone="green" label="Commandes" value={numberFmt(stats.orders)} note={`${numberFmt(stats.statuses.new)} nouvelles`} />
          <Stat icon="billing" tone="amber" label="Commission en attente" value={fmtDA(stats.pendingCommission)} note={`${fmtDA(stats.approvedCommission)} validée`} />
          <Stat icon="building" tone="slate" label="Wilayas avec tarif" value={`${numberFmt(stats.wilayasConfigured)} / 69`} />
        </div>
      ) : <Spinner label="Chargement des indicateurs…" />}

      {tab === 'import' ? <AffiliateImport onImported={loadOverview} /> : null}
      {tab === 'catalogue' ? <AffiliateCatalogue /> : null}
      {tab === 'tarifs' ? <AffiliateRates /> : null}
      {tab === 'commandes' ? <AffiliateOrdersAdmin /> : null}
      {tab === 'affilies' ? <AffiliateSummary /> : null}

      <Card>
        <CardHeader title="Rappel des règles" />
        <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Le prix du fichier est le prix de base : l'application n'ajoute aucune marge.</li>
          <li>Un produit absent d'un fichier n'est jamais supprimé ; les lignes invalides sont ignorées et listées dans un rapport.</li>
          <li>Commission = (prix de vente − prix de base) × quantité. La livraison est payée par le client, hors commission.</li>
          <li>Commission en attente → validée quand la commande est livrée ; annulée si la commande est annulée ou retournée.</li>
          <li>Un prix de livraison vide rend ce type indisponible pour la wilaya.</li>
        </ul>
      </Card>
    </div>
  )
}
