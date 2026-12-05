// Provider registry — add new compliant data sources here.

import * as demo from './demo.js'
import * as overpass from './overpass.js'
import * as photon from './photon.js'
import { all } from '../db.js'

export const REGISTRY = { photon, overpass, demo }

export function providerStatus() {
  const rows = all('SELECT * FROM providers ORDER BY CASE id WHEN \'photon\' THEN 0 WHEN \'overpass\' THEN 1 ELSE 2 END')
  return rows.map((r) => {
    const impl = REGISTRY[r.id]
    return {
      id: r.id,
      label: r.label,
      license: r.license,
      allowsCommercialExport: !!r.allows_commercial_export,
      enabled: !!r.enabled,
      configured: impl ? impl.isConfigured() : false,
      notes: r.notes,
    }
  })
}

export function activeProviderId() {
  return (process.env.DATA_PROVIDER || 'auto').toLowerCase()
}

export function allowsExport(providerId) {
  const row = all('SELECT allows_commercial_export FROM providers WHERE id = ?', [providerId])[0]
  return !!row?.allows_commercial_export
}

/**
 * Runs a search through the configured provider.
 * `auto` walks the live sources in order and only falls back to the clearly
 * labelled demo dataset when no live source answers.
 */
export async function runSearch(params) {
  const mode = activeProviderId()

  if (mode === 'demo') return demo.search(params)
  if (mode === 'overpass') return overpass.search(params)
  if (mode === 'photon') return photon.search(params)

  const attempts = [photon, overpass]
  const problems = []

  for (const provider of attempts) {
    if (!provider.isConfigured()) {
      problems.push(`${provider.key}: disabled`)
      continue
    }
    try {
      const result = await provider.search(params)
      if (result.records.length > 0) return result
      problems.push(`${provider.key}: no records`)
    } catch (err) {
      problems.push(`${provider.key}: ${err.message}`)
    }
  }

  const fallback = await demo.search(params)
  return {
    ...fallback,
    note: `No live source returned records (${problems.join(' | ')}). Clearly labelled demo records are shown instead. ${fallback.note}`,
  }
}
