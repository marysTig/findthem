import { useEffect, useState } from 'react'
import { api, fmtDate, numberFmt } from '../api.js'
import { Card, CardHeader, Icon, Spinner, useToast } from '../components.jsx'
import { PlanCards } from './Pricing.jsx'
import { useAuth } from '../auth.js'
import {
  BANK_TRANSFER,
  bankTransfer,
  bankTransferReady,
  openPaddleCheckout,
  paddleReady,
  paymentMethodFor,
  whatsappReady,
  whatsappProofLink,
} from '../lib/payments.js'

export default function Billing() {
  const toast = useToast()
  const { session, refresh } = useAuth()
  const user = session?.user
  const method = paymentMethodFor(user?.country)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busyPlan, setBusyPlan] = useState('')

  useEffect(() => {
    api('/api/billing')
      .then(setData)
      .catch((err) => setError(err.message))
  }, [])

  const copy = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.push(`${label} copied`, 'success')
    } catch {
      toast.push('Copy failed. Select the text and copy it.', 'error')
    }
  }

  const choose = async (planId) => {
    setBusyPlan(planId)
    try {
      const planName = data?.plans?.find((p) => p.id === planId)?.name || planId
      await openPaddleCheckout({
        planId,
        planName,
        email: user?.email,
        userId: user?.id,
        onCompleted: () => {
          toast.push('Payment received. Your plan is added after Paddle confirms it.', 'success')
          refresh().catch(() => {})
        },
      })
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusyPlan('')
    }
  }

  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return <Spinner label="Loading your plan…" />

  const { plan, plans, credits, ledger, subscription } = data

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Account</span>
          <h1>Plan &amp; billing</h1>
          <p className="muted">Track credits, review usage and change your subscription.</p>
        </div>
      </header>

      <div className="grid-2">
        <Card>
          <CardHeader title="Your plan" subtitle="Credits are consumed by live discovery runs only." />
          <div className="plan-summary">
            <div className="row between">
              <div>
                <strong className="plan-name">{plan.name}</strong>
                <p className="small muted">${plan.price}/month · {numberFmt(plan.credits)} credits included</p>
              </div>
              <span className={`pill ${plan.status === 'active' ? 'pill-green' : 'pill-amber'}`}>
                {plan.status === 'active' ? 'Active' : 'Trial'}
              </span>
            </div>
            <div className="stat-inline">
              <div><span className="muted small">Remaining credits</span><strong>{numberFmt(credits.remaining)}</strong></div>
              <div><span className="muted small">Included</span><strong>{numberFmt(credits.included)}</strong></div>
              <div><span className="muted small">Trial ends</span><strong>{subscription?.current_period_end ? fmtDate(subscription.current_period_end) : '—'}</strong></div>
            </div>
            <div className="progress">
              <span style={{ width: `${Math.min(100, Math.max(0, (credits.remaining / Math.max(credits.included, 1)) * 100))}%` }} />
            </div>
          </div>
        </Card>

        {method === BANK_TRANSFER ? (
          <Card>
            <CardHeader title="Payment method" subtitle="Your account country is Algeria, so you pay by bank transfer." />
            {bankTransferReady ? (
              <>
                <dl className="detail-grid single">
                  {bankTransfer.accountName ? <div><dt>Account name</dt><dd>{bankTransfer.accountName}</dd></div> : null}
                  {bankTransfer.bankName ? <div><dt>Bank</dt><dd>{bankTransfer.bankName}</dd></div> : null}
                  <div>
                    <dt>RIB</dt>
                    <dd className="mono">
                      {bankTransfer.rib}{' '}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(bankTransfer.rib, 'RIB')}>
                        Copy
                      </button>
                    </dd>
                  </div>
                  {bankTransfer.swift ? (
                    <div>
                      <dt>SWIFT / BIC</dt>
                      <dd className="mono">
                        {bankTransfer.swift}{' '}
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(bankTransfer.swift, 'SWIFT')}>
                          Copy
                        </button>
                      </dd>
                    </div>
                  ) : null}
                  <div><dt>Currency</dt><dd>{bankTransfer.currency}</dd></div>
                  {whatsappReady ? (
                    <div>
                      <dt>WhatsApp (proof)</dt>
                      <dd className="mono">
                        <a href={whatsappProofLink('')} target="_blank" rel="noopener noreferrer">{bankTransfer.whatsapp}</a>{' '}
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => copy(bankTransfer.whatsapp, 'WhatsApp number')}>
                          Copy
                        </button>
                      </dd>
                    </div>
                  ) : null}
                  <div><dt>Reference</dt><dd className="mono">AF-{String(user?.id || '').slice(0, 8)}</dd></div>
                </dl>
                <ol className="small stack gap-8 mt-12">
                  <li>Transfer the amount of your plan to the RIB account above.</li>
                  <li>Use your reference in the transfer note.</li>
                  <li>
                    Send the payment proof {whatsappReady ? 'on WhatsApp' : `to ${bankTransfer.contactEmail}`}
                    {whatsappReady ? ` (${bankTransfer.whatsapp})` : ''}.
                  </li>
                  <li>We add your plan and credits after the transfer arrives.</li>
                </ol>
                {whatsappReady ? (
                  <a
                    className="btn btn-primary btn-sm mt-12"
                    href={whatsappProofLink(`AF-${String(user?.id || '').slice(0, 8)}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Send proof on WhatsApp
                  </a>
                ) : (
                  <p className="small muted mt-12">
                    WhatsApp number not set yet. Send the proof to {bankTransfer.contactEmail}.
                  </p>
                )}
              </>
            ) : (
              <div className="alert alert-warn">
                <div>
                  <strong>The RIB account is not open yet.</strong>
                  <p className="small">Send a message to {bankTransfer.contactEmail} to get the bank details.</p>
                  {whatsappReady ? (
                    <p className="small">
                      Or on WhatsApp:{' '}
                      <a
                        className="mono"
                        href={whatsappProofLink('')}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {bankTransfer.whatsapp}
                      </a>
                    </p>
                  ) : null}
                </div>
              </div>
            )}
          </Card>
        ) : (
          <Card>
            <CardHeader title="Payment method" subtitle="Your account country pays by card or PayPal." />
            <div className={`alert ${paddleReady ? 'alert-success' : 'alert-warn'}`}>
              <div>
                <strong>{paddleReady ? 'Card and PayPal are open' : 'Card payment is not open yet'}</strong>
                <p className="small">
                  {paddleReady
                    ? 'Payments are handled by Paddle. The money is charged when you finish the checkout.'
                    : `Card payment is being set up. Send a message to ${bankTransfer.contactEmail} to pay now.`}
                </p>
              </div>
            </div>
          </Card>
        )}
      </div>

      {method === BANK_TRANSFER ? (
        <Card>
          <CardHeader
            title="Choose your plan"
            subtitle="Send the amount of the plan you want. The price is in US dollars."
          />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Plan</th><th className="num">Price</th><th className="num">Credits</th><th>Status</th></tr></thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong> <span className="muted small">{p.tagline}</span></td>
                    <td className="num">${p.price}/month</td>
                    <td className="num">{numberFmt(p.credits)}</td>
                    <td>{plan.id === p.id ? <span className="pill pill-blue">Your plan</span> : <span className="muted small">Transfer the amount to choose it</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted mt-12">
            <Icon name="shield" size={14} /> No payment is simulated. Your plan changes only after the transfer arrives.
          </p>
        </Card>
      ) : (
        <Card>
          <CardHeader title="Change plan" subtitle="The plan starts after Paddle confirms the payment." />
          {paddleReady ? (
            <PlanCards
              plans={plans}
              currentPlan={plan.id}
              onChoose={choose}
              busyPlan={busyPlan}
              cta="Pay for"
            />
          ) : (
            <div className="stack gap-12">
              <button type="button" className="btn btn-primary" disabled>
                Pay (coming soon)
              </button>
              <p className="small muted">
                Card payment is being set up. No payment is taken and no plan changes until it is ready.
              </p>
            </div>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="Credit usage" subtitle="Most recent ledger entries." />
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Reason</th><th className="num">Credits</th><th>Date</th></tr></thead>
            <tbody>
              {ledger.map((row) => (
                <tr key={row.id}>
                  <td>{row.reason}</td>
                  <td className={`num ${row.delta < 0 ? 'neg' : 'pos'}`}>{row.delta > 0 ? `+${row.delta}` : row.delta}</td>
                  <td className="muted">{fmtDate(row.createdAt)}</td>
                </tr>
              ))}
              {!ledger.length ? <tr><td colSpan={3} className="muted">No usage recorded yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <p className="small muted mt-12">
          <Icon name="shield" size={14} /> Credits never expire during a trial. Each live lead costs 5 credits.
        </p>
      </Card>
    </div>
  )
}
