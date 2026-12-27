// Reçu de paiement caravane : image PNG générée dans le navigateur,
// sans dépendance. Même esprit visuel que la carte de membre
// (CarteMembre.jsx) : bleu marine #0a2347, doré #e3b02e, logo AERD
// dans un rond blanc, alignements propres, rien de décalé.
//
// Utilisé à deux endroits :
// - côté bureau, bouton « Reçu (image) » ;
// - page publique /mon-recu, ouverte depuis le lien WhatsApp envoyé
//   par le bureau. Le serveur a déjà vérifié le code du lien et le
//   statut « payé » avant de renvoyer les données du reçu.
import { formatDate, formatHeure, formatMontant } from './data.js'

const LARGEUR = 1000
const HAUTEUR = 1420
const BLEU_FONCE = '#0a2347'
const BLEU = '#12407f'
const OR = '#e3b02e'
const GRIS = '#5b6b82'
const FOND_LIGNE = '#f2f6fc'
const VERT = '#15803d'

export function telephoneMasque(telephone) {
  const chiffres = String(telephone || '').replace(/\D/g, '')
  const tel9 = chiffres.slice(-9)
  return tel9.length >= 9 ? tel9.slice(0, 2) + ' *** ** ' + tel9.slice(-2) : '—'
}

function arrondir(ctx, x, y, l, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + l, y, x + l, y + h, r)
  ctx.arcTo(x + l, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + l, y, r)
  ctx.closePath()
}

function chargerImage(src) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

// Écrit un texte en réduisant la taille si besoin pour tenir dans la
// largeur donnée : aucun texte ne déborde ni ne se décale.
function texteAjuste(ctx, texte, x, y, largeurMax, taille, graisse, couleur, alignement = 'left') {
  let t = taille
  ctx.textAlign = alignement
  ctx.fillStyle = couleur
  do {
    ctx.font = graisse + ' ' + t + 'px Arial, sans-serif'
    if (ctx.measureText(texte).width <= largeurMax || t <= 20) break
    t -= 2
  } while (t > 20)
  let affiche = texte
  while (ctx.measureText(affiche).width > largeurMax && affiche.length > 4) {
    affiche = affiche.slice(0, -2).trimEnd() + '…'
  }
  ctx.fillText(affiche, x, y)
}

export async function genererImageRecu(recu) {
  const logo = await chargerImage('/Logo_AERD_UAM.png')
  const canvas = document.createElement('canvas')
  canvas.width = LARGEUR
  canvas.height = HAUTEUR
  const ctx = canvas.getContext('2d')
  ctx.textBaseline = 'alphabetic'

  // Fond blanc, bordure dorée comme la carte.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, LARGEUR, HAUTEUR)
  ctx.lineWidth = 8
  ctx.strokeStyle = OR
  arrondir(ctx, 10, 10, LARGEUR - 20, HAUTEUR - 20, 34)
  ctx.stroke()

  // En-tête bleu marine, coins hauts arrondis.
  ctx.save()
  arrondir(ctx, 10, 10, LARGEUR - 20, 252, 34)
  ctx.clip()
  ctx.fillStyle = BLEU_FONCE
  ctx.fillRect(10, 10, LARGEUR - 20, 252)
  ctx.restore()
  // Liseré doré sous l'en-tête.
  ctx.fillStyle = OR
  ctx.fillRect(10, 258, LARGEUR - 20, 6)

  // Logo dans un rond blanc, comme sur la carte.
  if (logo) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(128, 136, 74, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.clip()
    ctx.drawImage(logo, 54, 62, 148, 148)
    ctx.restore()
    ctx.lineWidth = 4
    ctx.strokeStyle = OR
    ctx.beginPath()
    ctx.arc(128, 136, 74, 0, Math.PI * 2)
    ctx.stroke()
  }
  texteAjuste(ctx, 'AERD / UAM', 238, 122, 700, 58, '800', '#ffffff')
  texteAjuste(ctx, 'Amicale des Étudiants Ressortissants', 240, 166, 700, 27, '400', '#c9d8f2')
  texteAjuste(ctx, 'de Diourbel et Bambey à l’UAM', 240, 202, 700, 27, '400', '#c9d8f2')

  // Titre.
  texteAjuste(ctx, 'REÇU DE PAIEMENT', LARGEUR / 2, 348, 860, 50, '800', BLEU_FONCE, 'center')
  texteAjuste(ctx, 'C A R A V A N E', LARGEUR / 2, 392, 860, 27, '800', OR, 'center')

  // Lignes du reçu, dans un cadre clair, toutes alignées à gauche
  // sur la même marge, séparées par un trait fin.
  const lignes = [
    ['Nom', recu.prenom + ' ' + recu.nom],
    ['Destination', recu.destination],
    ['Départ', formatDate(recu.date_depart) + ' à ' + formatHeure(recu.heure_depart)],
    ['Lieu de départ', recu.lieu_depart || '—'],
    ['Téléphone', recu.telephone_masque || '—']
  ]
  const cadreX = 70
  const cadreL = LARGEUR - 140
  const cadreY = 436
  const hauteurLigne = 104
  const cadreH = hauteurLigne * lignes.length + 28
  arrondir(ctx, cadreX, cadreY, cadreL, cadreH, 22)
  ctx.fillStyle = FOND_LIGNE
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#d7e2f2'
  ctx.stroke()

  lignes.forEach(([etiquette, valeur], index) => {
    const y = cadreY + 14 + index * hauteurLigne
    if (index > 0) {
      ctx.fillStyle = '#d7e2f2'
      ctx.fillRect(cadreX + 36, y, cadreL - 72, 2)
    }
    texteAjuste(ctx, etiquette.toUpperCase(), cadreX + 36, y + 40, cadreL - 72, 22, '800', GRIS)
    texteAjuste(ctx, String(valeur || '—'), cadreX + 36, y + 82, cadreL - 72, 36, '800', BLEU_FONCE)
  })

  // Montant, bien visible, bleu marine et doré.
  const montantY = cadreY + cadreH + 44
  arrondir(ctx, cadreX, montantY, cadreL, 132, 22)
  ctx.fillStyle = BLEU_FONCE
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = OR
  ctx.stroke()
  texteAjuste(ctx, 'MONTANT PAYÉ', cadreX + 36, montantY + 50, 380, 24, '800', OR)
  const montantTexte = recu.montant_paye == null ? '—' : formatMontant(recu.montant_paye)
  texteAjuste(ctx, montantTexte, cadreX + cadreL - 36, montantY + 88, 460, 54, '800', '#ffffff', 'right')
  if (recu.reduction_carte) {
    texteAjuste(
      ctx,
      'Carte de membre : -' + formatMontant(recu.reduction_carte),
      cadreX + 36,
      montantY + 92,
      400,
      25,
      '400',
      '#c9d8f2'
    )
  }

  // Badge PAYÉ, centré.
  const badgeY = montantY + 176
  const badgeL = 340
  const badgeX = (LARGEUR - badgeL) / 2
  arrondir(ctx, badgeX, badgeY, badgeL, 84, 42)
  ctx.fillStyle = VERT
  ctx.fill()
  texteAjuste(ctx, '✓ PAYÉ', LARGEUR / 2, badgeY + 57, badgeL - 40, 42, '800', '#ffffff', 'center')

  // Pied bleu marine, comme le bas de la carte.
  const piedY = HAUTEUR - 118
  ctx.save()
  arrondir(ctx, 10, piedY, LARGEUR - 20, 108, 34)
  ctx.clip()
  ctx.fillStyle = BLEU_FONCE
  ctx.fillRect(10, piedY, LARGEUR - 20, 108)
  ctx.restore()
  ctx.fillStyle = OR
  ctx.fillRect(10, piedY, LARGEUR - 20, 5)
  texteAjuste(
    ctx,
    'Reçu généré le ' + new Date().toLocaleDateString('fr-FR') + ' — AERD / UAM, Diamniadio',
    LARGEUR / 2,
    piedY + 66,
    880,
    26,
    '400',
    '#c9d8f2',
    'center'
  )

  return canvas.toDataURL('image/png')
}

export async function telechargerRecu(recu) {
  const url = await genererImageRecu(recu)
  const a = document.createElement('a')
  a.href = url
  a.download =
    'recu-' +
    (recu.prenom + '-' + recu.nom + '-' + recu.destination)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() +
    '.png'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return url
}
