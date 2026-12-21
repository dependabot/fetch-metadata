import type { Context } from './github-context'

export function parseNwo (nwo: string): {owner: string; repo: string} {
  const [owner, name] = nwo.split('/')

  if (!owner || !name) {
    throw new Error(`'${nwo}' does not appear to be a valid repository NWO`)
  }

  return { owner, repo: name }
}

export interface branchNames {
  headName: string,
  baseName: string
}

export function getBranchNames (context: Context): branchNames {
  const { pull_request: pr } = context.payload
  return { headName: pr?.head.ref || '', baseName: pr?.base.ref }
}

export function getBody (context: Context): string {
  const { pull_request: pr } = context.payload
  return pr?.body || ''
}

export function getTitle (context: Context): string {
  const { pull_request: pr } = context.payload
  return pr?.title || ''
}

export function getFetchDepth (): number {
  const input = process.env['INPUT_FETCH-DEPTH']?.trim()
  if (input === undefined) return 0

  const depth = Number(input)
  if (!/^[+-]?\d+$/.test(input) || !Number.isSafeInteger(depth)) {
    throw new Error('fetch-depth must be a safe integer (0 or negative means unlimited).')
  }
  return depth
}
