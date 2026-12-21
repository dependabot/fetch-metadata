import * as core from '@actions/core'
import { GitHub } from '@actions/github/lib/utils'
import type { Context } from './github-context'
import type { alertLookup } from './update_metadata'
import https from 'https'

const DEPENDABOT_LOGIN = 'dependabot[bot]'

export async function getMessage (client: InstanceType<typeof GitHub>, context: Context, skipCommitVerification = false, skipVerification = false): Promise<string | false> {
  if (skipVerification) {
    core.debug('Skipping pull request verification')
  } else {
    core.debug('Verifying the job is for an authentic Dependabot Pull Request')
  }

  const { pull_request: pr } = context.payload

  if (!pr) {
    core.warning(
      "Event payload missing `pull_request` key. Make sure you're " +
        'triggering this action on the `pull_request` or `pull_request_target` events.'
    )
    return false
  }

  // Don't bother hitting the API if the PR author isn't Dependabot unless verification is disabled
  if (!skipVerification && pr.user.login !== DEPENDABOT_LOGIN) {
    core.debug(`PR author '${pr.user.login}' is not Dependabot.`)
    return false
  }

  const { data: commits } = await client.rest.pulls.listCommits({
    owner: context.repo.owner,
    repo: context.repo.repo,
    pull_number: pr.number
  })

  const headCommit = pr.head?.sha
    ? commits.find(({ sha }) => sha === pr.head.sha)
    : undefined
  const { commit, author } = headCommit ?? commits[0]

  if (!skipVerification && author?.login !== DEPENDABOT_LOGIN) {
    // TODO: Promote to setFailed
    core.warning(
      'It looks like this PR was not created by Dependabot, refusing to proceed.'
    )
    return false
  }

  if (!skipVerification && !skipCommitVerification && !commit.verification?.verified) {
    // TODO: Promote to setFailed
    core.warning(
      "Dependabot's commit signature is not verified, refusing to proceed."
    )
    return false
  }

  return commit.message
}

/**
 * @see https://docs.github.com/en/graphql/reference/objects#repositoryvulnerabilityalert
 */
interface RepositoryVulnerabilityAlert {
  vulnerableManifestFilename: string
  vulnerableManifestPath: string
  vulnerableRequirements: string
  state: "OPEN" | "FIXED" | "DISMISSED"
  securityVulnerability: {
    package: {
      name: string
    }
  }
  securityAdvisory: {
    cvss: {
      score: number
    }
    ghsaId: string
  }
}

type CursorValue = string | null | undefined;

interface PageInfoForward {
  hasNextPage: boolean
  endCursor: CursorValue
}

interface RepositoryVulnerabilityAlertsResult {
  repository: {
    vulnerabilityAlerts: {
      nodes: RepositoryVulnerabilityAlert[]
      pageInfo: PageInfoForward
    }
  }
}

export function createFetchVulnerabilityAlertsQuery(repoOwner: string, repoName: string, nResults: number = 100, endCursor?: CursorValue): string {
  const first = nResults < 1 || nResults > 100 ? 100 : nResults
  return `
    {
      repository(owner: "${repoOwner}", name: "${repoName}") {
        vulnerabilityAlerts(first: ${first} ${endCursor ? ', after: "' + endCursor + '"' : ''}) {
          nodes {
            vulnerableManifestFilename
            vulnerableManifestPath
            vulnerableRequirements
            state
            securityVulnerability {
              package { name }
            }
            securityAdvisory {
              cvss { score }
              ghsaId
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    }`
}

export function createAlertLookup (client: InstanceType<typeof GitHub>, context: Context, fetchDepth = 0): alertLookup {
  const pages = new Map<string, Promise<RepositoryVulnerabilityAlertsResult>>()

  return async (name, version, directory) => {
    const { owner, repo } = context.repo
    let fetchedResults = 0
    let endCursor: CursorValue
    while (true) {
      const query = createFetchVulnerabilityAlertsQuery(owner, repo, fetchDepth - fetchedResults, endCursor)
      let page = pages.get(query)
      if (!page) {
        core.debug(`Fetching vulnerability alerts for cursor ${endCursor ?? 'start'}`)
        page = client.graphql<RepositoryVulnerabilityAlertsResult>(query)
        pages.set(query, page)
      }

      const { nodes, pageInfo } = (await page).repository.vulnerabilityAlerts
      const found = nodes.find(alert =>
        (version === '' || alert.vulnerableRequirements === version || alert.vulnerableRequirements === `= ${version}`) &&
        trimSlashes(alert.vulnerableManifestPath) === trimSlashes(`${directory}/${alert.vulnerableManifestFilename}`) &&
        alert.securityVulnerability.package.name === name
      )
      if (found) {
        core.debug('Found matching vulnerability alert')
        return {
          alertState: found.state ?? '',
          ghsaId: found.securityAdvisory.ghsaId ?? '',
          cvss: found.securityAdvisory.cvss.score ?? 0
        }
      }
      if (!pageInfo.hasNextPage) break

      fetchedResults += nodes.length
      if (fetchDepth > 0 && fetchedResults >= fetchDepth) {
        core.warning('Query has more results, but reached number of max results configured via fetch-depth')
        break
      }

      endCursor = pageInfo.endCursor
      if (!endCursor) {
        core.warning('pageInfo.hasNextPage is true, but endCursor is missing; stopping pagination to avoid infinite loop')
        break
      }
    }

    core.debug('Did not find matching vulnerability alert')
    return { alertState: '', ghsaId: '', cvss: 0 }
  }
}

export function trimSlashes (value: string): string {
  return value.replace(/^\/+/, '').replace(/\/+$/, '')
}

export async function getCompatibility (name: string, oldVersion: string, newVersion: string, ecosystem: string): Promise<number> {
  const svg = await new Promise<string>((resolve) => {
    https.get(`https://dependabot-badges.githubapp.com/badges/compatibility_score?dependency-name=${name}&package-manager=${ecosystem}&previous-version=${oldVersion}&new-version=${newVersion}`, res => {
      let data = ''
      res.on('data', chunk => { data += chunk.toString('utf8') })
      res.on('end', () => { resolve(data) })
    }).on('error', () => { resolve('') })
  })

  const scoreChunk = svg.match(/<title>compatibility: (?<score>\d+)%<\/title>/m)
  return scoreChunk?.groups ? parseInt(scoreChunk.groups.score) : 0
}
