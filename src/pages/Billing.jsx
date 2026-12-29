import { useEffect, useState } from 'react'
import { api, fmtDate, numberFmt } from '../api.js'
import { Card, CardHeader, Icon, Spinner, useToast } from '../components.jsx'
import { PlanCards } from './Pricing.jsx'
import { useAuth } from '../auth.js'
import { slickpayPlans, startSlickPayCheckout, verifySlickPayPayment } from '../lib/payments.js'

export default function Billing() {
  const toast = useToast()
  const { refresh } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busyPlan, setBusyPlan] = useState('')
  const [verifying, setVerifying] = useState(false)

  const load = () =>
    api('/api/billing')
      .then(setData)
      .catch((err) => setError(err.message))

  useEffect(() => {
    load()
  }, [])

  // Back from the SlickPay payment page: check the invoice with the server.
  // The server also receives a webhook, so the plan is applied only once.
  useEffect(() => {
    const rawSearch = window.location.search || ''
    const params = new URLSearchParams(rawSearch)
    const idFromRaw = rawSearch.match(/invoice_id(?:=|%3D)([A-Za-z0-9_-]+)/i)
    const invoiceId = params.get('invoice_id') || params.get('invoiceId') || (idFromRaw ? idFromRaw[1] : '')
    const isReturn = rawSearch.includes('slickpay=return') || Boolean(invoiceId)
    if (!isReturn) return
    window.history.replaceState({}, '', '/app/billing')
    setVerifying(true)
    verifySlickPayPayment({ invoiceId })
      .then((res) => {
        if (res?.paid) {
          toast.push(`Paiement reçu. Votre plan ${res.plan} est actif.`, 'success')
          refresh().catch(() => {})
          load()
        } else {
          toast.push('Paiement pas encore confirmé. Si vous avez payé, rechargez cette page dans un instant.', 'error')
          load()
        }
      })
      .catch((err) => toast.push(err.message, 'error'))
      .finally(() => setVerifying(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const choose = async (planId) => {
    setBusyPlan(planId)
    try {
      await startSlickPayCheckout({ planId })
    } catch (err) {
      toast.push(err.message, 'error')
      setBusyPlan('')
    }
  }

  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return <Spinner label="Chargement de votre plan…" />

  const { plan, plans, credits, ledger, subscription } = data
  const paidPlans = plans.filter((p) => p.id !== 'basic')

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Compte</span>
          <h1>Plan et facturation</h1>
          <p className="muted">Suivez vos crédits, consultez l'utilisation et changez d'abonnement.</p>
        </div>
      </header>

      {verifying ? (
        <div className="alert alert-info">
          <div>
            <strong>Vérification de votre paiement…</strong>
            <p className="small">Nous demandons à SlickPay de confirmer la facture. Cela prend quelques secondes.</p>
          </div>
        </div>
      ) : null}

      <div className="grid-2">
        <Card>
          <CardHeader title="Votre plan" subtitle="Les crédits sont consommés uniquement par les recherches réelles." />
          <div className="plan-summary">
            <div className="row between">
              <div>
                <strong className="plan-name">{plan.name}</strong>
                <p className="small muted">
                  {plan.id === 'basic'
                    ? `Plan de base gratuit · ${numberFmt(plan.credits)} crédits inclus`
                    : `${numberFmt(slickpayPlans[plan.id] || 0)} DA / mois · ${numberFmt(plan.credits)} crédits inclus`}
                </p>
              </div>
              <span className={`pill ${plan.status === 'active' ? 'pill-green' : 'pill-amber'}`}>
                {plan.status === 'active' ? 'Actif' : 'Essai'}
              </span>
            </div>
            <div className="stat-inline">
              <div><span className="muted small">Crédits restants</span><strong>{numberFmt(credits.remaining)}</strong></div>
              <div><span className="muted small">Inclus</span><strong>{numberFmt(credits.included)}</strong></div>
              <div><span className="muted small">{plan.id === 'basic' ? 'Expiration du plan' : plan.status === 'active' ? 'Fin de la période' : 'Fin de l’essai'}</span><strong>{plan.id === 'basic' ? 'Jamais' : subscription?.current_period_end ? fmtDate(subscription.current_period_end) : '—'}</strong></div>
            </div>
            <div className="progress">
              <span style={{ width: `${Math.min(100, Math.max(0, (credits.remaining / Math.max(credits.included, 1)) * 100))}%` }} />
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Moyen de paiement" subtitle="Paiement par carte avec SlickPay." />
          <div className="alert alert-success">
            <div>
              <strong>Payez avec votre carte CIB ou Edahabia</strong>
              <p className="small">
                SlickPay traite le paiement sur sa page sécurisée. Le montant est débité en dinars algériens
                (DA). Votre plan démarre dès que SlickPay confirme le paiement.
              </p>
            </div>
          </div>
          <dl className="detail-grid single mt-12">
            {paidPlans.map((p) => (
              <div key={p.id}>
                <dt>{p.name}</dt>
                <dd>{numberFmt(slickpayPlans[p.id] || 0)} DA / mois</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card>
        <CardHeader title="Changer de plan" subtitle="Vous êtes envoyé vers la page de paiement SlickPay. Le plan démarre après la confirmation du paiement par SlickPay." />
        <PlanCards
          plans={paidPlans}
          currentPlan={plan.id}
          onChoose={choose}
          busyPlan={busyPlan}
          payment={data.payment}
          cta="Payer"
        />
        <p className="small muted mt-12">
          <Icon name="shield" size={14} /> Aucun paiement n'est simulé. Votre plan change seulement après la confirmation du paiement par SlickPay.
        </p>
      </Card>

      <Card>
        <CardHeader title="Utilisation des crédits" subtitle="Entrées les plus récentes du registre." />
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Motif</th><th className="num">Crédits</th><th>Date</th></tr></thead>
            <tbody>
              {ledger.map((row) => (
                <tr key={row.id}>
                  <td>{row.reason}</td>
                  <td className={`num ${row.delta < 0 ? 'neg' : 'pos'}`}>{row.delta > 0 ? `+${row.delta}` : row.delta}</td>
                  <td className="muted">{fmtDate(row.createdAt)}</td>
                </tr>
              ))}
              {!ledger.length ? <tr><td colSpan={3} className="muted">Aucune utilisation enregistrée.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className="small muted mt-12">
          <Icon name="shield" size={14} /> Les crédits n'expirent pas sur le plan de base. Chaque prospect réel coûte 5 crédits.
        </p>
      </Card>
    </div>
  )
}
