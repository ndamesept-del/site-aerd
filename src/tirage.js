// Tirage au sort du parrainage (loterie équilibrée).
//
// Recette, d'après la recherche du 28/11 :
//   1. On mélange la liste des filleuls (L1) et celle des parrains
//      (L2, L3, M1, M2) avec le mélange de Fisher-Yates : chaque ordre
//      possible a exactement la même chance. Le mélange naïf (échanger
//      chaque élément avec un index pris au hasard dans toute la
//      liste) est biaisé, on ne l'utilise jamais.
//   2. On distribue en tourniquet (round-robin) : filleul 1 au
//      parrain 1, filleul 2 au parrain 2, et on recommence au premier
//      parrain quand on a fait le tour. Chaque parrain reçoit donc
//      presque le même nombre de filleuls (écart d'au plus 1), et
//      quand il y a au moins autant de filleuls que de parrains,
//      chaque parrain a au moins un filleul.
//   3. Le hasard vient de crypto.getRandomValues() quand il est
//      disponible (navigateur), avec un tirage sans biais de modulo
//      (rejet des valeurs au-dessus de la limite). Sinon, on retombe
//      sur Math.random().
//
// Ce module ne touche pas à la base : il fabrique juste les paires.
// C'est le bureau qui les regarde (aperçu) puis confirme, et c'est
// le serveur qui les enregistre, avec les mêmes règles que pour un
// parrainage un par un (filleul en L1, parrain en L2 et plus).

// Entier uniformément réparti entre 0 et max - 1 (max exclu).
export function entierAleatoire(max) {
  if (!Number.isInteger(max) || max <= 0) throw new Error('Nombre invalide pour le tirage.')
  const cryptoObjet =
    typeof globalThis !== 'undefined' ? globalThis.crypto : undefined
  if (cryptoObjet && typeof cryptoObjet.getRandomValues === 'function') {
    // Rejet des valeurs qui créeraient un biais de modulo : on ne
    // garde que les valeurs sous la plus grande limite multiple de max.
    const limite = Math.floor(4294967296 / max) * max
    const tab = new Uint32Array(1)
    let x
    do {
      cryptoObjet.getRandomValues(tab)
      x = tab[0]
    } while (x >= limite)
    return x % max
  }
  return Math.floor(Math.random() * max)
}

// Mélange de Fisher-Yates : renvoie une copie mélangée, sans toucher
// à la liste d'origine. `entier` est la fonction de tirage (par
// défaut entierAleatoire) : on peut en passer une autre pour tester.
export function melanger(liste, entier = entierAleatoire) {
  const copie = [...liste]
  for (let i = copie.length - 1; i > 0; i--) {
    const j = entier(i + 1)
    const tmp = copie[i]
    copie[i] = copie[j]
    copie[j] = tmp
  }
  return copie
}

// Tire les paires au hasard, de façon équilibrée.
//   filleuls : membres en L1, objets { id, ... }
//   parrains : membres en L2, L3, M1 ou M2, objets { telephone, ... }
// Renvoie un tableau de { filleul_id, parrain_telephone }.
export function tirerAuSort(filleuls, parrains) {
  if (!parrains || parrains.length === 0) {
    throw new Error('Aucun parrain en L2, L3, M1 ou M2.')
  }
  if (!filleuls || filleuls.length === 0) return []
  const filleulsMelanges = melanger(filleuls)
  const parrainsMelanges = melanger(parrains)
  return filleulsMelanges.map((filleul, i) => ({
    filleul_id: filleul.id,
    parrain_telephone: parrainsMelanges[i % parrainsMelanges.length].telephone
  }))
}
