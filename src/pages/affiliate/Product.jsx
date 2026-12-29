import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, fmtDA } from '../../api.js'
import { useCart } from '../../cart.jsx'
import { Card, CardHeader, EmptyState, Icon, Modal, Spinner, useToast } from '../../components.jsx'

const emptyForm = {
  quantity: '1',
  sellPrice: '',
  customerName: '',
  customerPhone: '',
  wilayaCode: '',
  communeId: '',
  deliveryType: 'office',
  address: '',
  note: '',
}

export default function AffiliateProduct() {
  const { id } = useParams()
  const toast = useToast()
  const cart = useCart()

  const [product, setProduct] = useState(null)
  const [error, setError] = useState('')
  const [activeImage, setActiveImage] = useState('')

  const [open, setOpen] = useState(false)
  const [geo, setGeo] = useState(null)
  const [communes, setCommunes] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')
  const [created, setCreated] = useState(null)
  const idempotency = useRef('')

  useEffect(() => {
    let alive = true
    api(`/api/affiliate/products/${id}`)
      .then((res) => {
        if (!alive) return
        setProduct(res.product)
        setActiveImage(res.product.images?.[0] || res.product.image || '')
      })
      .catch((err) => alive && setError(err.message))
    return () => { alive = false }
  }, [id])

  const loadGeo = useCallback(async (wilaya) => {
    const res = await api(`/api/affiliate/geo${wilaya ? `?wilaya=${wilaya}` : ''}`)
    setGeo(res)
    setCommunes(res.communes || [])
  }, [])

  const openForm = async () => {
    idempotency.current = `af-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    setForm({ ...emptyForm, sellPrice: product ? String(product.basePrice) : '' })
    setFormError('')
    setCreated(null)
    setOpen(true)
    try {
      await loadGeo()
    } catch (err) {
      setFormError(err.message)
    }
  }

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

  const base = product?.basePrice || 0
  const quantity = Math.max(Number(form.quantity) || 0, 0)
  const sell = form.sellPrice === '' ? base : Number(form.sellPrice)
  const fee = wilaya ? (form.deliveryType === 'office' ? wilaya.priceOffice : wilaya.priceHome) : null
  const safeFee = fee == null ? 0 : Number(fee)
  const total = Number.isFinite(sell) ? sell * quantity + safeFee : 0
  const commission = Number.isFinite(sell) ? Math.max(0, (sell - base) * quantity) : 0
  const priceTooLow = Number.isFinite(sell) && sell < base
  const deliveryUnavailable = wilaya != null && fee == null

  const submit = async () => {
    setFormError('')
    setBusy(true)
    try {
      const res = await api('/api/affiliate/orders', {
        method: 'POST',
        body: {
          productId: product.id,
          quantity: Number(form.quantity),
          sellPrice: form.sellPrice === '' ? base : Number(form.sellPrice),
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
      toast.push(`Commande ${res.order.order_number} créée`, 'success')
    } catch (err) {
      setFormError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return (
      <div className="page">
        <div className="alert alert-error">{error}</div>
        <Link className="btn btn-secondary mt-12" to="/app/affiliate">Retour au catalogue</Link>
      </div>
    )
  }
  if (!product) return <Spinner label="Chargement de la fiche produit…" />

  const gallery = product.images?.length ? product.images : product.image ? [product.image] : []

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Affiliate marketing / Produit</span>
          <h1>{product.name}</h1>
          <p className="muted">
            {product.category || 'Sans catégorie'}
            {product.subcategory ? ` · ${product.subcategory}` : ''}
          </p>
        </div>
        <div className="row gap-8 wrap">
          <Link className="btn btn-ghost" to="/app/affiliate">Catalogue</Link>
          <Link className="btn btn-secondary" to="/app/affiliate/cart">
            <Icon name="billing" size={16} /> Panier ({cart.count})
          </Link>
          <button
            className="btn btn-secondary"
            onClick={() => {
              const res = cart.add(product, 1)
              if (res.ok) toast.push(`${product.name} ajouté au panier`, 'success')
              else toast.push(res.message, 'error')
            }}
          >
            <Icon name="plus" size={16} /> Ajouter au panier
          </button>
          <button className="btn btn-primary" onClick={openForm}>
            <Icon name="plus" size={16} /> Commander pour un client
          </button>
        </div>
      </header>

      <div className="grid-main">
        <Card>
          <div className="product-gallery">
            {activeImage ? (
              <img className="product-hero" src={activeImage} alt={product.name} />
            ) : (
              <div className="product-hero product-thumb-empty"><Icon name="globe" size={28} /></div>
            )}
            {gallery.length > 1 ? (
              <div className="thumb-row">
                {gallery.map((src) => (
                  <button
                    key={src}
                    type="button"
                    className={`thumb ${src === activeImage ? 'active' : ''}`}
                    onClick={() => setActiveImage(src)}
                  >
                    <img src={src} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </Card>

        <Card>
          <CardHeader title="Prix et commission" subtitle="Le prix de base est fixé par l’admin." />
          <div className="stack gap-12">
            <div className="row between">
              <span className="muted">Prix de base</span>
              <strong className="price-lg">{fmtDA(product.basePrice)}</strong>
            </div>
            <div className="row between">
              <span className="muted">Votre marge</span>
              <span className="small">Vous fixez le prix de vente à la commande.</span>
            </div>
            <div className="alert alert-info slim">
              <Icon name="spark" size={15} />
              Commission = (prix de vente − prix de base) × quantité. La livraison est payée par le client, hors commission.
            </div>
            <div className="row gap-8 wrap">
              <button className="btn btn-primary" onClick={openForm}>
                <Icon name="plus" size={16} /> Commander pour un client
              </button>
              <button
                className="btn btn-secondary"
                onClick={() => {
                  const res = cart.add(product, 1)
                  if (res.ok) toast.push(`${product.name} ajouté au panier`, 'success')
                  else toast.push(res.message, 'error')
                }}
              >
                <Icon name="billing" size={16} /> Ajouter au panier
              </button>
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Description" />
        {product.description ? (
          <p className="product-desc" dir="auto">{product.description}</p>
        ) : (
          <p className="muted small">Aucune description fournie.</p>
        )}
        <dl className="detail-grid mt-12">
          <div><dt>Référence</dt><dd>{product.sawa9lyId}</dd></div>
          <div><dt>Catégorie</dt><dd>{product.category || '—'}</dd></div>
          <div><dt>Sous-catégorie</dt><dd>{product.subcategory || '—'}</dd></div>
          <div><dt>Disponibilité</dt><dd>{product.isActive ? 'Actif' : 'Inactif'}</dd></div>
        </dl>
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Commander — ${product.name}`}
        wide
        footer={
          created ? (
            <button className="btn btn-primary" onClick={() => setOpen(false)}>Fermer</button>
          ) : (
            <>
              <button className="btn btn-ghost" onClick={() => setOpen(false)}>Annuler</button>
              <button
                className="btn btn-primary"
                onClick={submit}
                disabled={busy || priceTooLow || deliveryUnavailable || !quantity}
              >
                {busy ? 'Envoi…' : 'Créer la commande'}
              </button>
            </>
          )
        }
      >
        {created ? (
          <div className="stack gap-12">
            <div className="alert alert-success slim">
              <Icon name="check" size={15} /> Commande <strong>{created.order_number}</strong> enregistrée.
            </div>
            <dl className="detail-grid">
              <div><dt>Client</dt><dd>{created.customer_name}</dd></div>
              <div><dt>Téléphone</dt><dd>{created.customer_phone}</dd></div>
              <div><dt>Quantité</dt><dd>{created.quantity}</dd></div>
              <div><dt>Total</dt><dd>{fmtDA(created.total)}</dd></div>
              <div><dt>Commission</dt><dd>{fmtDA(created.commission)}</dd></div>
              <div><dt>Statut</dt><dd>Nouvelle</dd></div>
            </dl>
            <Link className="btn btn-secondary btn-sm" to="/app/affiliate/orders">Voir mes commandes</Link>
          </div>
        ) : (
          <div className="stack gap-12">
            {formError ? <div className="alert alert-error slim">{formError}</div> : null}
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Quantité</span>
                <input
                  className="input"
                  type="number"
                  min="1"
                  max="999"
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                />
              </label>
              <label className="field">
                <span className="field-label">Prix de vente unitaire (DA)</span>
                <input
                  className="input"
                  type="number"
                  min={product.basePrice}
                  step="0.01"
                  value={form.sellPrice}
                  onChange={(e) => setForm({ ...form, sellPrice: e.target.value })}
                />
                {priceTooLow ? (
                  <span className="small" style={{ color: '#b91c1c' }}>
                    Minimum : {fmtDA(product.basePrice)}
                  </span>
                ) : null}
              </label>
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
              <div className="row between"><span>Prix de vente</span><strong>{fmtDA(sell)}</strong></div>
              <div className="row between"><span>Quantité</span><strong>{quantity}</strong></div>
              <div className="row between"><span>Livraison</span><strong>{fmtDA(safeFee)}</strong></div>
              <div className="row between"><span>Total client</span><strong>{fmtDA(total)}</strong></div>
              <div className="row between commission"><span>Votre commission</span><strong>{fmtDA(commission)}</strong></div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
