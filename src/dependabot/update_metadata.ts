import * as core from '@actions/core'
import * as YAML from 'yaml'

export interface dependencyAlert {
  alertState: string,
  ghsaId: string,
  cvss: number
}

interface dependencyVersions {
    prevVersion: string,
    newVersion: string
}

export interface updatedDependency extends dependencyAlert, dependencyVersions {
  dependencyName: string,
  dependencyType: string,
  updateType: string,
  directory: string,
  packageEcosystem: string,
  targetBranch: string,
  compatScore: number,
  maintainerChanges: boolean,
  dependencyGroup: string
}

export interface alertLookup {
    (dependencyName: string, dependencyVersion: string, directory: string): Promise<dependencyAlert>;
}

export interface scoreLookup {
    (dependencyName: string, previousVersion: string, newVersion: string, ecosystem: string): Promise<number>;
}

function branchNameToDirectoryName (chunks: string[], delimiter: string, updatedDependencies: any, dependencyGroup: string): string {
  // The first 2 pieces contain the branch prefix and package ecosystem,
  // e.g. "dependabot/npm_and_yarn" or "chore/npm_and_yarn".
  const sliceStart = 2
  let sliceEnd = chunks.length

  // If the delimiter is "-", we assume the last piece of the branch name is a version number.
  if (delimiter === '-') {
    sliceEnd -= 1
  }

  if (dependencyGroup) {
    // After replacing "/" in the dependency group with the delimiter, which could also be "/", we count how many pieces
    // the dependency group would split into by the delimiter, and slicing that amount off the end of the branch name.
    // e.g. "eslint/plugins" and a delimiter of "-" would show up in the branch name as "eslint-plugins".
    sliceEnd -= dependencyGroup.replace('/', delimiter).split(delimiter).length

    return `/${chunks.slice(sliceStart, sliceEnd).join('/')}`
  }

  // If there is more than 1 dependency name being updated, we assume 1 piece of the branch name will be "and".
  if (updatedDependencies.length > 1) {
    sliceEnd -= 1
  }

  updatedDependencies.forEach((dependency: any) => {
    // After replacing "/" in the dependency name with the delimiter, which could also be "/", we count how many pieces
    // the dependency name would split into by the delimiter, and slicing that amount off the end of the branch name.
    // e.g. "@types/twilio-video" and a delimiter of "-" would show up in the branch name as "types-twilio-video".
    sliceEnd -= dependency['dependency-name'].replace('/', delimiter).split(delimiter).length
  })

  return `/${chunks.slice(sliceStart, sliceEnd).join('/')}`
}

export async function parse (commitMessage: string, body: string, branchName: string, mainBranch: string, lookup?: alertLookup, getScore?: scoreLookup, title?: string): Promise<Array<updatedDependency>> {
  const updateRegex = /\b[Uu]pdate .* requirement from \S*? ?(?<from>v?\d\S*) to \S*? ?(?<to>v?\d\S*)/
  // Dependabot Core appends the ref-to-release note on the same line as the version bump.
  // https://github.com/dependabot/dependabot-core/blob/cb1418489d6846b81c31a067d8052c07702f5eaf/common/lib/dependabot/pull_request_creator/message_builder.rb#L458-L460
  const bumpFragment = commitMessage.match(/^Bumps .* from (?<from>v?\d[^ ]*) to (?<to>v?\d[^ ]*)\.(?: This release includes the previously tagged commit\.)?$/m)
  const updateFragment = commitMessage.split('\n')[0].match(updateRegex)
  const titleUpdateFragment = (!bumpFragment && !updateFragment && title) ? title.match(updateRegex) : null
  const yamlFragment = commitMessage.match(/^-{3}\n(?<dependencies>[\S|\s]*?)\n^\.{3}\n/m)
  const groupName = commitMessage.match(/dependency-group:\s(?<name>\S*)/m)
  const newMaintainer = !!body.match(/Maintainer changes/m)
  const lookupFn = lookup ?? (() => Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 }))
  const scoreFn = getScore ?? (() => Promise.resolve(0))

  const slashSeparated = /^[^/]+\/[^/]+\/.+/.test(branchName)

  if (yamlFragment?.groups && (slashSeparated || branchName.startsWith('dependabot'))) {
    const data = YAML.parse(yamlFragment.groups.dependencies)

    // Custom prefixes use the conventional PREFIX/ECOSYSTEM/... structure.
    // Preserve alternate separators for branches with the default prefix.
    const delim = slashSeparated ? '/' : branchName[10]
    const chunks = branchName.split(delim)
    const prev = bumpFragment?.groups?.from ?? updateFragment?.groups?.from ?? titleUpdateFragment?.groups?.from ?? ''
    const next = bumpFragment?.groups?.to ?? updateFragment?.groups?.to ?? titleUpdateFragment?.groups?.to ?? ''
    const dependencyGroup = groupName?.groups?.name ?? ''

    if (data['updated-dependencies']) {
      const updatedVersions = parseMetadataLinks(commitMessage)
      const dirname = branchNameToDirectoryName(chunks, delim, data['updated-dependencies'], dependencyGroup)
      const nameCounters: Map<string, number> = new Map()

      return await Promise.all(data['updated-dependencies'].map(async (dependency: any, index: number) => {
        const dependencyName = dependency['dependency-name']
        const nameIndex = nameCounters.get(dependencyName) ?? 0
        nameCounters.set(dependencyName, nameIndex + 1)
        const updatedVersionList = updatedVersions.get(dependencyName)
        const updatedVersion = updatedVersionList?.[nameIndex]
        const dependencyVersion = dependency['dependency-version']
        const describedVersion = updatedVersion?.newVersion
        // Human-readable SHA refs and Docker digests are not directly comparable to metadata versions.
        if (typeof dependencyVersion === 'string' && dependencyVersion && describedVersion &&
            !isMarkdownCodeSpan(describedVersion) && !/^[0-9a-f]{40}/i.test(dependencyVersion) &&
            dependencyVersion !== describedVersion) {
          core.warning(`${dependencyName}: metadata says ${dependencyVersion}, but the update description says ${describedVersion}; using ${dependencyVersion}. Check the PR diff.`)
        }
        // Digest-only Docker updates code-format the digests while dependency-version contains the unchanged tag.
        const isDockerDigestOnlyUpdate = chunks[1] === 'docker' &&
          !dependency['update-type'] &&
          isMarkdownCodeSpan(updatedVersion?.prevVersion) &&
          isNewVersionChanged(dependencyVersion, updatedVersion?.newVersion)
        const lastVersion = isDockerDigestOnlyUpdate ? dependencyVersion : updatedVersion?.prevVersion || (index === 0 ? prev : '')
        const nextVersion = dependencyVersion || updatedVersion?.newVersion || (index === 0 ? next : '')
        const updateType = dependency['update-type'] || calculateUpdateType(lastVersion, nextVersion)
        return {
          dependencyName: dependency['dependency-name'],
          dependencyType: dependency['dependency-type'],
          updateType,
          directory: dirname,
          packageEcosystem: chunks[1],
          targetBranch: mainBranch,
          prevVersion: lastVersion,
          newVersion: nextVersion,
          compatScore: await scoreFn(dependency['dependency-name'], lastVersion, nextVersion, chunks[1]),
          maintainerChanges: newMaintainer,
          dependencyGroup,
          ...await lookupFn(dependency['dependency-name'], lastVersion, dirname)
        }
      }))
    }
  }

  return Promise.resolve([])
}

/**
 * Parses the human-readable metadata links from a commit message.
 *
 * See `Dependabot::PullRequestCreator::MessageBuilder#metadata_links` in the Ruby codebase for more details
 * on the current format.
 *
 * **NOTE**: This data is only available if more than one dependency is updated in a single PR.
 *
 * @param commitMessage - The commit message containing metadata links.
 * @returns A map from each dependency name to an array of version pairs containing the old and new versions for that dependency.
 */
function parseMetadataLinks(commitMessage: string): Map<string, dependencyVersions[]> {
  const updates: Map<string, dependencyVersions[]> = new Map()
  const updatesExpr: RegExp = /^Updates `(?<dependencyName>\S+)` (from (?<from>\S+) )?to (?<to>\S+)$/gm
  let match: RegExpExecArray | null
  while ((match = updatesExpr.exec(commitMessage)) !== null) {
    const groups = match.groups
    if (groups) {
      const dependencyName = groups.dependencyName
      const entry: dependencyVersions = {
        prevVersion: groups.from ?? '',
        newVersion: groups.to
      }
      const existing = updates.get(dependencyName)
      if (existing) {
        existing.push(entry)
      } else {
        updates.set(dependencyName, [entry])
      }
    }
  }
  return updates
}

function isMarkdownCodeSpan (value?: string): value is string {
  return !!value && value.startsWith('`') && value.endsWith('`')
}

function isNewVersionChanged (dependencyVersion?: string, newVersion?: string): boolean {
  return !!dependencyVersion &&
    isMarkdownCodeSpan(newVersion) &&
    !dependencyVersion.startsWith(newVersion.slice(1, -1))
}

export function calculateUpdateType (lastVersion: string, nextVersion: string) {
  if (!lastVersion || !nextVersion || lastVersion === nextVersion) {
    return ''
  }

  const lastParts = lastVersion.replace('v', '').split('.')
  const nextParts = nextVersion.replace('v', '').split('.')

  if (lastParts[0] !== nextParts[0]) {
    return 'version-update:semver-major'
  }

  if (lastParts.length < 2 || nextParts.length < 2 || lastParts[1] !== nextParts[1]) {
    return 'version-update:semver-minor'
  }

  return 'version-update:semver-patch'
}
