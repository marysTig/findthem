import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

// Panier du catalogue produits. Il reste sur l'appareil (localStorage) jusqu'à
// la création de la commande.
const STORAGE_KEY = 'agentfox.cart'
const MAX_LINES = 30
const MAX_QTY = 999

const CartContext = createContext(null)

function readCart() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((i) => i && Number(i.id) > 0)
      .map((i) => ({
        id: Number(i.id),
        name: String(i.name || ''),
        image: i.image || '',
        basePrice: Number(i.basePrice) || 0,
        quantity: Math.min(Math.max(Number(i.quantity) || 1, 1), MAX_QTY),
        sellPrice: Number(i.sellPrice) || Number(i.basePrice) || 0,
      }))
  } catch {
    return []
  }
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(readCart)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      /* storage may be unavailable in private windows */
    }
  }, [items])

  const add = useCallback((product, quantity = 1, sellPrice) => {
    if (!product?.id) return { ok: false, message: 'Produit invalide.' }
    const qty = Math.min(Math.max(Number(quantity) || 1, 1), MAX_QTY)
    const sell = Number(sellPrice) >= Number(product.basePrice) ? Number(sellPrice) : Number(product.basePrice)
    let result = { ok: true, added: true }
    setItems((prev) => {
      const existing = prev.find((i) => i.id === product.id)
      if (existing) {
        result = { ok: true, added: false }
        return prev.map((i) =>
          i.id === product.id ? { ...i, quantity: Math.min(i.quantity + qty, MAX_QTY) } : i,
        )
      }
      if (prev.length >= MAX_LINES) {
        result = { ok: false, message: `Le panier est limité à ${MAX_LINES} produits.` }
        return prev
      }
      return [
        ...prev,
        {
          id: product.id,
          name: product.name,
          image: product.image || product.images?.[0] || '',
          basePrice: Number(product.basePrice) || 0,
          quantity: qty,
          sellPrice: sell,
        },
      ]
    })
    return result
  }, [])

  const update = useCallback((id, patch) => {
    setItems((prev) =>
      prev.map((i) => {
        if (i.id !== id) return i
        const next = { ...i, ...patch }
        next.quantity = Math.min(Math.max(Number(next.quantity) || 1, 1), MAX_QTY)
        next.sellPrice = Number(next.sellPrice)
        if (!Number.isFinite(next.sellPrice)) next.sellPrice = i.basePrice
        return next
      }),
    )
  }, [])

  const remove = useCallback((id) => setItems((prev) => prev.filter((i) => i.id !== id)), [])
  const clear = useCallback(() => setItems([]), [])

  const value = useMemo(() => {
    const count = items.reduce((sum, i) => sum + i.quantity, 0)
    const subtotal = items.reduce((sum, i) => sum + Math.max(i.sellPrice, 0) * i.quantity, 0)
    const baseTotal = items.reduce((sum, i) => sum + i.basePrice * i.quantity, 0)
    return { items, count, subtotal, baseTotal, commission: Math.max(0, subtotal - baseTotal), add, update, remove, clear }
  }, [items, add, update, remove, clear])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used inside CartProvider')
  return ctx
}
