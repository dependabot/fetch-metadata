import { patchCoordinates } from '@mattbusel/throng-review/coordinates'

interface FilePatch {
  filename: string
  patch?: string
}

// This is a bounded preview of the PR, not a mapping of files to packages.
export function changeLocations (files: FilePatch[]) {
  const locations = []
  for (const file of files) {
    if (!file.patch) continue
    for (const row of patchCoordinates(file.patch)) {
      if (row.type !== 'added') continue
      locations.push({ path: file.filename, line: row.newLine })
      break
    }
    if (locations.length === 50) break
  }
  return locations
}
