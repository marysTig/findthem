import { useCallback, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, fmtDA } from '../../api.js'
import { useCart } from '../../cart.jsx'
import { Card, CardHeader, EmptyState, Icon, Spinner, useToast } from '../../components.jsx'

const emptyForm = {
  customerName: '',
  customerPhone: '',
  wilayaCode: '',
  communeId: '',
  deliveryType: 'office',
  address: '',
  note: '',
}

export default function AffiliateCart() {
  const toast = useToast()
  const navigate = useNavigate()
  const cart = useCart()

  const [geo, setGeo] = useState(null)
  const [communes, setCommunes] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [created, setCreated] = useState(null)
  const idempotency = useRef('')

  const loadGeo = useCallback(async (wilaya) => {
    const res = await api(`/api/affiliate/geo${wilaya ? `?wilaya=${wilaya}` : ''}`)
    setGeo(res)
    setCommunes(res.communes || [])
  }, [])

  const changeWilaya = async (code) => {
    setForm((prev) => ({ ...prev, wilayaCode: code, communeId: '' }))
    if (!code) {
      setCommunes([])
      return
    }
    try {
      await loadGeo(code)
    } catch (err) {
      setFormError(err.message)
    }
  }

  const wilaya = useMemo(
    () => (geo?.wilayas || []).find((w) => String(w.code) === String(form.wilayaCode)) || null,
    [geo, form.wilayaCode],
  )
  const fee = wilaya ? (form.deliveryType === 'office' ? wilaya.priceOffice : wilaya.priceHome) : null
  const safeFee = fee == null ? 0 : Number(fee)
  const deliveryUnavailable = wilaya != null && fee == null
  const priceTooLow = cart.items.some((i) => !Number.isFinite(i.sellPrice) || i.sellPrice < i.basePrice)
  const total = cart.subtotal + safeFee

  const submit = async () => {
    setFormError('')
    if (!geo) {
      try {
        await loadGeo()
      } catch (err) {
        setFormError(err.message)
        return
      }
    }
    if (!idempotency.current) {
      idempotency.current = `afc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    }
    setBusy(true)
    try {
      const res = await api('/api/affiliate/orders/cart', {
        method: 'POST',
        body: {
          items: cart.items.map((i) => ({ productId: i.id, quantity: i.quantity, sellPrice: i.sellPrice })),
          customerName: form.customerName,
          customerPhone: form.customerPhone,
          wilayaCode: Number(form.wilayaCode),
          communeId: form.communeId || null,
          deliveryType: form.deliveryType,
          address: form.address,
          note: form.note,
          idempotency: idempotency.current,
        },
      })
      setCreated(res.order)
      cart.clear()
      idempotency.current = ''
      toast.push(`Commande ${res.order.order_number} créée`, 'success')
    } catch (err) {
      setFormError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <div className="page stack gap-20">
        <header className="page-head">
          <div>
            <span className="eyebrow">Affiliate marketing / Panier</span>
            <h1>Commande enregistrée</h1>
          </div>
        </header>
        <Card>
          <div className="stack gap-12">
            <div className="alert alert-success slim">
              <Icon name="check" size={15} /> Commande <strong>{created.order_number}</strong> enregistrée.
            </div>
            <dl className="detail-grid">
              <div><dt>Client</dt><dd>{created.customer_name}</dd></div>
              <div><dt>Téléphone</dt><dd>{created.customer_phone}</dd></div>
              <div><dt>Articles</dt><dd>{created.quantity}</dd></div>
              <div><dt>Total</dt><dd>{fmtDA(created.total)}</dd></div>
              <div><dt>Commission</dt><dd>{fmtDA(created.commission)}</dd></div>
              <div><dt>Statut</dt><dd>Nouvelle</dd></div>
            </dl>
            <div className="row gap-8 wrap">
              <Link className="btn btn-primary btn-sm" to="/app/affiliate/orders">Voir mes commandes</Link>
              <button className="btn btn-secondary btn-sm" onClick={() => { setCreated(null); setForm(emptyForm); setCommunes([]) }}>
                Nouvelle commande
              </button>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Affiliate marketing</span>
          <h1>Panier</h1>
          <p className="muted">
            Plusieurs produits pour un même client, dans une seule commande.
            La livraison est comptée une fois.
          </p>
        </div>
        <div className="row gap-8">
          <Link to="/app/affiliate" className="btn btn-ghost">
            <Icon name="globe" size={16} /> Catalogue
          </Link>
          {cart.items.length ? (
            <button className="btn btn-secondary" onClick={() => cart.clear()}>
              <Icon name="trash" size={16} /> Vider le panier
            </button>
          ) : null}
        </div>
      </header>

      {cart.items.length === 0 ? (
        <EmptyState
          icon="list"
          title="Votre panier est vide"
          body="Ajoutez des produits depuis le catalogue pour préparer une commande."
          action={<Link to="/app/affiliate" className="btn btn-primary btn-sm">Ouvrir le catalogue</Link>}
        />
      ) : (
        <>
          <Card>
            <CardHeader
              title="Articles"
              subtitle={`${cart.items.length} produit(s) · ${cart.count} article(s)`}
            />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th className="num">Prix de base</th>
                    <th>Quantité</th>
                    <th>Prix de vente unitaire (DA)</th>
                    <th className="num">Sous-total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {cart.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link to={`/app/affiliate/p/${item.id}`}><strong>{item.name}</strong></Link>
                      </td>
                      <td className="num">{fmtDA(item.basePrice)}</td>
                      <td>
                        <input
                          className="input"
                          type="number"
                          min="1"
                          max="999"
                          style={{ width: 90 }}
                          value={item.quantity}
                          onChange={(e) => cart.update(item.id, { quantity: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="input"
                          type="number"
                          min={item.basePrice}
                          step="0.01"
                          style={{ width: 130 }}
                          value={item.sellPrice}
                          onChange={(e) => cart.update(item.id, { sellPrice: e.target.value })}
                        />
                        {item.sellPrice < item.basePrice ? (
                          <span className="small" style={{ color: '#b91c1c' }}>
                            Minimum : {fmtDA(item.basePrice)}
                          </span>
                        ) : null}
                      </td>
                      <td className="num"><strong>{fmtDA(Math.max(item.sellPrice, 0) * item.quantity)}</strong></td>
                      <td className="right">
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => cart.remove(item.id)}
                          aria-label={`Retirer ${item.name}`}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader title="Livraison et client" subtitle="Les coordonnées du client et l'adresse de livraison." />
            <div className="stack gap-12">
              {formError ? <div className="alert alert-error slim">{formError}</div> : null}
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">Nom du client</span>
                  <input
                    className="input"
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    placeholder="Nom et prénom"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Téléphone du client</span>
                  <input
                    className="input"
                    value={form.customerPhone}
                    onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                    placeholder="05XXXXXXXX ou +213..."
                    inputMode="tel"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Wilaya</span>
                  <select className="input" value={form.wilayaCode} onChange={(e) => changeWilaya(e.target.value)}>
                    <option value="">Choisir une wilaya</option>
                    {(geo?.wilayas || []).map((w) => (
                      <option key={w.code} value={w.code}>
                        {String(w.code).padStart(2, '0')} — {w.name}{w.available ? '' : ' (livraison indisponible)'}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Commune</span>
                  <select
                    className="input"
                    value={form.communeId}
                    onChange={(e) => setForm({ ...form, communeId: e.target.value })}
                    disabled={!form.wilayaCode}
                  >
                    <option value="">{form.wilayaCode ? 'Choisir une commune' : 'Choisir d’abord une wilaya'}</option>
                    {communes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Type de livraison</span>
                  <select
                    className="input"
                    value={form.deliveryType}
                    onChange={(e) => setForm({ ...form, deliveryType: e.target.value })}
                  >
                    <option value="office">Bureau</option>
                    <option value="home">Porte (domicile)</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Frais de livraison</span>
                  <input className="input" value={wilaya ? (fee == null ? 'Indisponible' : fmtDA(fee)) : '—'} readOnly />
                </label>
              </div>

              <label className="field">
                <span className="field-label">Adresse {form.deliveryType === 'home' ? '(obligatoire)' : '(facultative)'}</span>
                <input
                  className="input"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Rue, quartier, repère"
                />
              </label>
              <label className="field">
                <span className="field-label">Note (facultative)</span>
                <textarea
                  className="input"
                  rows={2}
                  maxLength={1000}
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                  placeholder="Précision pour la livraison, horaire d'appel…"
                />
              </label>

              {deliveryUnavailable ? (
                <div className="alert alert-warn slim">
                  <Icon name="alert" size={15} /> Livraison non disponible en {form.deliveryType === 'office' ? 'bureau' : 'porte'} dans cette wilaya.
                </div>
              ) : null}

              <div className="totals">
                <div className="row between"><span>Total produits</span><strong>{fmtDA(cart.subtotal)}</strong></div>
                <div className="row between"><span>Livraison</span><strong>{fmtDA(safeFee)}</strong></div>
                <div className="row between"><span>Total client</span><strong>{fmtDA(total)}</strong></div>
                <div className="row between commission"><span>Votre commission</span><strong>{fmtDA(cart.commission)}</strong></div>
              </div>

              <div className="row gap-8 wrap">
                <button
                  className="btn btn-primary"
                  onClick={submit}
                  disabled={busy || priceTooLow || deliveryUnavailable || cart.items.length === 0}
                >
                  <Icon name="check" size={16} /> {busy ? 'Envoi…' : 'Créer la commande'}
                </button>
                {busy ? <Spinner label="Création de la commande…" /> : null}
              </div>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
