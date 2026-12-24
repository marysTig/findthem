import { scoreLead, scoreBand } from '../src/lib/scoring.js'

let failed = 0
function check(name, cond) {
  if (cond) console.log('PASS', name)
  else { console.log('FAIL', name); failed++ }
}

const high = scoreLead({ name: 'Acme', category_key: 'restaurant', country: 'Algeria', city: 'Algiers', phone: '0550', email: 'a@b.com', website: 'https://acme.dz', verification_status: 'website_reachable', last_verified_at: new Date().toISOString() }, { categories: ['restaurant'], city: 'Algiers', country: 'Algeria' })
check('high score >= 80', high.score >= 80)
check('score band high', scoreBand(high.score) === 'high')

const low = scoreLead({ name: 'X', category_key: 'other' }, {})
check('missing contact data scores 0', low.breakdown.find(b => b.label.includes('phone'))?.points === 0 && low.breakdown.find(b => b.label.includes('email'))?.points === 0)
check('no invented email score 0', low.breakdown.find(b => b.label.includes('email'))?.points === 0)

console.log(failed ? `${failed} test(s) failed` : 'All tests passed')
process.exit(failed ? 1 : 0)
