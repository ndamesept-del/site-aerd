// Export CSV ouvrable directement dans Excel (UTF-8 avec BOM,
// séparateur point-virgule, format français). Aucune librairie
// supplémentaire : le fichier est fabriqué dans le navigateur à
// partir des données déjà affichées, rien n'est envoyé au serveur.

function cellule(valeur) {
  const texte = valeur == null ? '' : String(valeur)
  // Guillemets doublés, cellule entre guillemets si elle contient
  // un point-virgule, un guillemet ou un retour à la ligne.
  if (/[";\r\n]/.test(texte)) return '"' + texte.replace(/"/g, '""') + '"'
  return texte
}

export function telechargerCsv(nomFichier, entetes, lignes) {
  const contenu =
    '\uFEFF' +
    [entetes, ...lignes].map((ligne) => ligne.map(cellule).join(';')).join('\r\n') +
    '\r\n'
  const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const lien = document.createElement('a')
  lien.href = url
  lien.download = nomFichier
  document.body.appendChild(lien)
  lien.click()
  lien.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Nom de fichier propre : sans accents ni espaces.
export function nomFichierPropre(texte) {
  return String(texte || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
