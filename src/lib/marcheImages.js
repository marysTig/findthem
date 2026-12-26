// Photo shown for a wholesale-market group, chosen from its category.
// Each category of the Marché du gros has its own local photo; unknown
// categories (and "Tous les produits") use the generic wholesale photo.

import accessoiresAuto from '../assets/marche/accessoires-auto.jpg'
import accessoiresFemmes from '../assets/marche/accessoires-femmes.jpg'
import accessoiresTelephone from '../assets/marche/accessoires-telephone.jpg'
import beauteSoins from '../assets/marche/beaute-soins.jpg'
import chaussures from '../assets/marche/chaussures.jpg'
import cuisine from '../assets/marche/cuisine.jpg'
import decoration from '../assets/marche/decoration.jpg'
import fournituresScolaires from '../assets/marche/fournitures-scolaires.jpg'
import jouets from '../assets/marche/jouets.jpg'
import montres from '../assets/marche/montres.jpg'
import parfums from '../assets/marche/parfums.jpg'
import sacsMain from '../assets/marche/sacs-main.jpg'
import tousProduits from '../assets/marche/tous-produits.jpg'
import vetementsEnfants from '../assets/marche/vetements-enfants.jpg'
import vetementsFemmes from '../assets/marche/vetements-femmes.jpg'

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

// Order matters: the most specific categories come first.
const RULES = [
  [/telephone|phone|portable|smartphone|coque|ecouteur/, accessoiresTelephone],
  [/parfum|fragrance|odeur/, parfums],
  [/beaute|soin|cosmet|maquillage|hygien|cheveux/, beauteSoins],
  [/chaussure|semelle|sneaker|talon|basket/, chaussures],
  [/montre|horlog|bracelet de poignet/, montres],
  [/sac a main|sacoche|maroquinerie|sacs?\b/, sacsMain],
  [/jouet|jeu(x)?\b|peluche|poupee/, jouets],
  [/enfant|bebe|kids?|junior/, vetementsEnfants],
  [/ustensile|cuisine|vaisselle|casserole|poele/, cuisine],
  [/decor|decoration|cadeau|souvenir|maison hors cuisine/, decoration],
  [/scolaire|fourniture|papeterie|librairie|cahier|stylo/, fournituresScolaires],
  [/auto|voiture|vehicule|moto|piece detachee|garage|pneu/, accessoiresAuto],
  [/accessoire.*(femme|dame)|(femme|dame).*accessoire|bijou|monture/, accessoiresFemmes],
  [/femme|dame|robe|vetement|hijab|abaya|mode/, vetementsFemmes],
]

export function marcheCategoryImage(category) {
  // The photo depends on the category only, never on the group name.
  const value = normalize(category)
  if (/^tous les produits\b/.test(value)) return tousProduits
  for (const [pattern, image] of RULES) {
    if (pattern.test(value)) return image
  }
  return tousProduits
}
