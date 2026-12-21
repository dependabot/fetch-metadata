import * as core from '@actions/core'
import { run } from './main'
import { RequestError } from '@octokit/request-error'
import * as dependabotCommits from './dependabot/verified_commits'
import * as util from './dependabot/util'

beforeEach(() => {
  jest.restoreAllMocks()

  jest.spyOn(core, 'info').mockImplementation(jest.fn())
  jest.spyOn(core, 'setFailed').mockImplementation(jest.fn())
  jest.spyOn(core, 'startGroup').mockImplementation(jest.fn())
  jest.spyOn(core, 'getBooleanInput').mockReturnValue(false)
  jest.spyOn(util, 'getBody').mockReturnValue(`
Bumps [fake/package](https://github.com/) from 0.0.0 to 0.0.1.
<details>
<summary>Release notes</summary>
<blockquote>
<h2>0.0.1</h2>
<h2>Summary</h2>
<p>This is a fake description for a fake update</p>
<h2>What's Changed</h2>
* Nothing
</blockquote>
</details>
`)
})

test('it early exits with an error if github-token is not set', async () => {
  jest.spyOn(core, 'getInput').mockReturnValue('')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })

  await run()

  expect(core.setFailed).toHaveBeenCalledWith(
    expect.stringContaining('github-token is not set!')
  )
   
  expect(dependabotCommits.getMessage).not.toHaveBeenCalled
  expect(dependabotCommits.createAlertLookup).not.toHaveBeenCalled
   
})

test('it does nothing if the PR is not verified as from Dependabot', async () => {
  jest.spyOn(core, 'getInput').mockImplementation(name => name === 'github-token' ? 'mock-token' : '')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve(false)
  ))

  await run()

  expect(core.setFailed).toHaveBeenCalledWith(
    expect.stringContaining('PR is not from Dependabot, nothing to do.')
  )
   
  expect(dependabotCommits.createAlertLookup).not.toHaveBeenCalled
   
})

test('it does nothing if there is no metadata in the commit', async () => {
  jest.spyOn(core, 'getInput').mockImplementation(name => name === 'github-token' ? 'mock-token' : '')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve('Just a commit message, nothing to see here.')
  ))

  await run()

  expect(core.setFailed).toHaveBeenCalledWith(
    expect.stringContaining('PR does not contain metadata, nothing to do.')
  )
   
  expect(dependabotCommits.createAlertLookup).not.toHaveBeenCalled
   
})

test.each(['', ' ', '0.5', '1e3', '3alerts', 'garbage', '9007199254740992'])(
  'it fails the action for invalid fetch-depth %j',
  async depth => {
    jest.replaceProperty(process, 'env', { ...process.env, 'INPUT_FETCH-DEPTH': depth })
    jest.spyOn(core, 'getInput').mockImplementation(name => ({
      'github-token': 'mock-token',
      'alert-lookup': 'true'
    })[name] ?? '')
    jest.spyOn(dependabotCommits, 'getMessage').mockResolvedValue(false)
    const createAlertLookup = jest.spyOn(dependabotCommits, 'createAlertLookup')

    await run()

    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('fetch-depth must be a safe integer'))
    expect(createAlertLookup).not.toHaveBeenCalled()
  }
)

test.each([[undefined, 0], ['0', 0], [' -2 ', -2], ['+3', 3], ['9007199254740991', Number.MAX_SAFE_INTEGER]])(
  'it accepts fetch-depth %j as %i',
  (depth, expected) => {
    const env = { ...process.env }
    if (depth === undefined) delete env['INPUT_FETCH-DEPTH']
    else env['INPUT_FETCH-DEPTH'] = depth
    jest.replaceProperty(process, 'env', env)

    expect(util.getFetchDepth()).toBe(expected)
  }
)

test('it outputs verified metadata from a custom-prefix branch', async () => {
  const commitMessage = `Bumps the dependencies group with 1 update.

---
updated-dependencies:
- dependency-name: actions/checkout
  dependency-type: direct:production
  update-type: version-update:semver-major
  dependency-group: dependencies
...
`
  jest.spyOn(core, 'getInput').mockImplementation(name => name === 'github-token' ? 'mock-token' : '')
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())
  jest.spyOn(util, 'getBranchNames').mockReturnValue({
    headName: 'chore/github-actions/dependencies-fca3083807', baseName: 'main'
  })
  jest.spyOn(dependabotCommits, 'getMessage').mockResolvedValue(commitMessage)

  await run()

  expect(core.setFailed).not.toHaveBeenCalled()
  expect(core.setOutput).toHaveBeenCalledWith('dependency-names', 'actions/checkout')
  expect(core.setOutput).toHaveBeenCalledWith('directory', '/')
  expect(core.setOutput).toHaveBeenCalledWith('package-ecosystem', 'github-actions')
})

test('a custom-prefix branch does not bypass failed Dependabot verification', async () => {
  jest.spyOn(core, 'getInput').mockImplementation(name => name === 'github-token' ? 'mock-token' : '')
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())
  jest.spyOn(util, 'getBranchNames').mockReturnValue({
    headName: 'chore/github-actions/dependencies-fca3083807', baseName: 'main'
  })
  jest.spyOn(dependabotCommits, 'getMessage').mockResolvedValue(false)

  await run()

  expect(core.setFailed).toHaveBeenCalledWith('PR is not from Dependabot, nothing to do.')
  expect(core.setOutput).not.toHaveBeenCalled()
})

test('it warns about inconsistent versions without changing the outputs', async () => {
  const commitMessage = `Bumps the grpc-compatible group with 1 update.

Updates \`grpcio\` from 1.84.0 to 1.85.1

---
updated-dependencies:
- dependency-name: grpcio
  dependency-version: 1.85.0
  dependency-type: direct:production
  dependency-group: grpc-compatible
...
`
  jest.spyOn(core, 'getInput').mockImplementation(name => name === 'github-token' ? 'mock-token' : '')
  jest.spyOn(core, 'warning').mockImplementation(jest.fn())
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())
  jest.spyOn(util, 'getBranchNames').mockReturnValue({
    headName: 'dependabot/pip/grpc-compatible-166a9411c6', baseName: 'main'
  })
  jest.spyOn(dependabotCommits, 'getMessage').mockResolvedValue(commitMessage)

  await run()

  expect(core.warning).toHaveBeenCalledWith(
    'grpcio: metadata says 1.85.0, but the update description says 1.85.1; using 1.85.0. Check the PR diff.'
  )
  expect(core.setFailed).not.toHaveBeenCalled()
  expect(core.setOutput).toHaveBeenCalledWith('new-version', '1.85.0')
  expect(core.setOutput).toHaveBeenCalledWith('updated-dependencies-json', [
    expect.objectContaining({ dependencyName: 'grpcio', prevVersion: '1.84.0', newVersion: '1.85.0' })
  ])
})

test('it sets the updated dependency as an output for subsequent actions when given a commit message for application', async () => {
  const mockCommitMessage =
    'Bumps [coffee-rails](https://github.com/rails/coffee-rails) from 4.0.1 to 4.2.2.\n' +
    '- [Release notes](https://github.com/rails/coffee-rails/releases)\n' +
    '- [Changelog](https://github.com/rails/coffee-rails/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rails/coffee-rails@v4.0.1...v4.2.2)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: coffee-rails\n' +
    '  dependency-type: direct:production\n' +
    '  update-type: version-update:semver-minor\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const mockAlert = { alertState: 'FIXED', ghsaId: 'GSHA', cvss: 3.4 }

  jest.spyOn(core, 'getInput').mockImplementation(jest.fn((name) => { return name === 'github-token' ? 'mock-token' : '' }))
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve(mockCommitMessage)
  ))
  jest.spyOn(dependabotCommits, 'createAlertLookup').mockReturnValue(jest.fn().mockResolvedValue(mockAlert))
  jest.spyOn(dependabotCommits, 'getCompatibility').mockImplementation(jest.fn(
    () => Promise.resolve(34)
  ))
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())

  await run()

  expect(core.startGroup).toHaveBeenCalledWith(
    expect.stringContaining('Outputting metadata for 1 updated dependency')
  )

  expect(core.setOutput).toHaveBeenCalledWith(
    'updated-dependencies-json',
    [
      {
        dependencyName: 'coffee-rails',
        dependencyType: 'direct:production',
        updateType: 'version-update:semver-minor',
        directory: '/',
        packageEcosystem: 'nuget',
        targetBranch: 'main',
        prevVersion: '4.0.1',
        newVersion: '4.2.2',
        compatScore: 0,
        maintainerChanges: false,
        dependencyGroup: '',
        alertState: '',
        ghsaId: '',
        cvss: 0
      }
    ]
  )

  expect(core.setOutput).toHaveBeenCalledWith('dependency-names', 'coffee-rails')
  expect(core.setOutput).toHaveBeenCalledWith('dependency-type', 'direct:production')
  expect(core.setOutput).toHaveBeenCalledWith('update-type', 'version-update:semver-minor')
  expect(core.setOutput).toHaveBeenCalledWith('directory', '/')
  expect(core.setOutput).toHaveBeenCalledWith('package-ecosystem', 'nuget')
  expect(core.setOutput).toHaveBeenCalledWith('target-branch', 'main')
  expect(core.setOutput).toHaveBeenCalledWith('previous-version', '4.0.1')
  expect(core.setOutput).toHaveBeenCalledWith('new-version', '4.2.2')
  expect(core.setOutput).toHaveBeenCalledWith('compatibility-score', 0)
  expect(core.setOutput).toHaveBeenCalledWith('maintainer-changes', false)
  expect(core.setOutput).toHaveBeenCalledWith('dependency-group', '')
  expect(core.setOutput).toHaveBeenCalledWith('alert-state', '')
  expect(core.setOutput).toHaveBeenCalledWith('ghsa-id', '')
  expect(core.setOutput).toHaveBeenCalledWith('cvss', 0)
})

test('it sets the updated dependency as an output for subsequent actions when there is a leading v in the commit message version', async () => {
  const mockCommitMessage =
    'Bumps [coffee-rails](https://github.com/rails/coffee-rails) from v4.0.1 to v4.2.2.\n' +
    '- [Release notes](https://github.com/rails/coffee-rails/releases)\n' +
    '- [Changelog](https://github.com/rails/coffee-rails/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rails/coffee-rails@v4.0.1...v4.2.2)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: coffee-rails\n' +
    '  dependency-type: direct:production\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const mockAlert = { alertState: 'FIXED', ghsaId: 'GSHA', cvss: 3.4 }

  jest.spyOn(core, 'getInput').mockImplementation(jest.fn((name) => { return name === 'github-token' ? 'mock-token' : '' }))
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve(mockCommitMessage)
  ))
  jest.spyOn(dependabotCommits, 'createAlertLookup').mockReturnValue(jest.fn().mockResolvedValue(mockAlert))
  jest.spyOn(dependabotCommits, 'getCompatibility').mockImplementation(jest.fn(
    () => Promise.resolve(34)
  ))
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())

  await run()

  expect(core.startGroup).toHaveBeenCalledWith(
    expect.stringContaining('Outputting metadata for 1 updated dependency')
  )

  expect(core.setOutput).toHaveBeenCalledWith(
    'updated-dependencies-json',
    [
      {
        dependencyName: 'coffee-rails',
        dependencyType: 'direct:production',
        updateType: 'version-update:semver-minor',
        directory: '/',
        packageEcosystem: 'nuget',
        maintainerChanges: false,
        dependencyGroup: '',
        targetBranch: 'main',
        prevVersion: 'v4.0.1',
        newVersion: 'v4.2.2',
        compatScore: 0,
        alertState: '',
        ghsaId: '',
        cvss: 0
      }
    ]
  )

  expect(core.setOutput).toHaveBeenCalledWith('dependency-names', 'coffee-rails')
  expect(core.setOutput).toHaveBeenCalledWith('dependency-type', 'direct:production')
  expect(core.setOutput).toHaveBeenCalledWith('update-type', 'version-update:semver-minor')
  expect(core.setOutput).toHaveBeenCalledWith('directory', '/')
  expect(core.setOutput).toHaveBeenCalledWith('package-ecosystem', 'nuget')
  expect(core.setOutput).toHaveBeenCalledWith('target-branch', 'main')
  expect(core.setOutput).toHaveBeenCalledWith('previous-version', 'v4.0.1')
  expect(core.setOutput).toHaveBeenCalledWith('new-version', 'v4.2.2')
  expect(core.setOutput).toHaveBeenCalledWith('compatibility-score', 0)
  expect(core.setOutput).toHaveBeenCalledWith('maintainer-changes', false)
  expect(core.setOutput).toHaveBeenCalledWith('dependency-group', '')
  expect(core.setOutput).toHaveBeenCalledWith('alert-state', '')
  expect(core.setOutput).toHaveBeenCalledWith('ghsa-id', '')
  expect(core.setOutput).toHaveBeenCalledWith('cvss', 0)
})

test('it supports returning information about grouped updates', async () => {
  const mockCommitMessage =
    'Bumps the docker group with 3 updates: [github.com/docker/cli](https://github.com/docker/cli), [github.com/docker/docker](https://github.com/docker/docker) and [github.com/moby/moby](https://github.com/moby/moby).\n' +
    '\n' +
    'Updates `github.com/docker/cli` from 24.0.1+incompatible to 24.0.2+incompatible\n' +
    '- [Commits](docker/cli@v24.0.1...v24.0.2)\n' +
    '\n' +
    'Updates `github.com/docker/docker` from 24.0.1+incompatible to 24.0.2+incompatible\n' +
    '- [Release notes](https://github.com/docker/docker/releases)\n' +
    '- [Commits](moby/moby@v24.0.1...v24.0.2)\n' +
    '\n' +
    'Updates `github.com/moby/moby` from 24.0.1+incompatible to 24.0.2+incompatible\n' +
    '- [Release notes](https://github.com/moby/moby/releases)\n' +
    '- [Commits](moby/moby@v24.0.1...v24.0.2)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: github.com/docker/cli\n' +
    '  dependency-type: direct:production\n' +
    '  update-type: version-update:semver-patch\n' +
    '  dependency-group: docker\n' +
    '- dependency-name: github.com/docker/docker\n' +
    '  dependency-type: direct:production\n' +
    '  update-type: version-update:semver-patch\n' +
    '  dependency-group: docker\n' +
    '- dependency-name: github.com/moby/moby\n' +
    '  dependency-type: direct:production\n' +
    '  update-type: version-update:semver-patch\n' +
    '  dependency-group: docker\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>\n'

  const mockAlert = { alertState: '', ghsaId: '', cvss: 0 }

  jest.spyOn(core, 'getInput').mockReturnValue('mock-token')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot/docker/gh-base-image/docker-1234566789', baseName: 'trunk' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve(mockCommitMessage)
  ))
  jest.spyOn(dependabotCommits, 'createAlertLookup').mockReturnValue(jest.fn().mockResolvedValue(mockAlert))
  jest.spyOn(dependabotCommits, 'getCompatibility').mockImplementation(jest.fn(
    () => Promise.resolve(34)
  ))
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())

  await run()

  expect(core.startGroup).toHaveBeenCalledWith(
    expect.stringContaining('Outputting metadata for 3 updated dependencies')
  )

  expect(core.setOutput).toHaveBeenCalledWith(
    'updated-dependencies-json',
    [
      {
        dependencyName: 'github.com/docker/cli',
        dependencyType: 'direct:production',
        updateType: 'version-update:semver-patch',
        directory: '/gh-base-image',
        packageEcosystem: 'docker',
        targetBranch: 'trunk',
        prevVersion: '24.0.1+incompatible',
        newVersion: '24.0.2+incompatible',
        compatScore: 34,
        maintainerChanges: false,
        dependencyGroup: 'docker',
        alertState: '',
        ghsaId: '',
        cvss: 0
      },
      {
        dependencyName: 'github.com/docker/docker',
        dependencyType: 'direct:production',
        updateType: 'version-update:semver-patch',
        directory: '/gh-base-image',
        packageEcosystem: 'docker',
        targetBranch: 'trunk',
        prevVersion: '24.0.1+incompatible',
        newVersion: '24.0.2+incompatible',
        compatScore: 34,
        maintainerChanges: false,
        dependencyGroup: 'docker',
        alertState: '',
        ghsaId: '',
        cvss: 0
      },
      {
        dependencyName: 'github.com/moby/moby',
        dependencyType: 'direct:production',
        updateType: 'version-update:semver-patch',
        directory: '/gh-base-image',
        packageEcosystem: 'docker',
        targetBranch: 'trunk',
        prevVersion: '24.0.1+incompatible',
        newVersion: '24.0.2+incompatible',
        compatScore: 34,
        maintainerChanges: false,
        dependencyGroup: 'docker',
        alertState: '',
        ghsaId: '',
        cvss: 0
      }
    ]
  )
})

test('it sets the updated dependency as an output for subsequent actions when given a commit message for library', async () => {
  const mockCommitMessage =
    'Update rubocop requirement from ~> 1.30.1 to ~> 1.31.0\n' +
    '\n' +
    'Updates the requirements on [rubocop](https://github.com/rubocop/rubocop) to permit the latest version.\n' +
    '- [Release notes](https://github.com/rubocop/rubocop/releases)\n' +
    '- [Changelog](https://github.com/rubocop/rubocop/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rubocop/rubocop@v1.30.1...v1.31.0)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: rubocop\n' +
    '  dependency-type: direct:development\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const mockAlert = { alertState: 'FIXED', ghsaId: 'GSHA', cvss: 3.4 }

  jest.spyOn(core, 'getInput').mockImplementation(jest.fn((name) => { return name === 'github-token' ? 'mock-token' : '' }))
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|bundler|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve(mockCommitMessage)
  ))
  jest.spyOn(dependabotCommits, 'createAlertLookup').mockReturnValue(jest.fn().mockResolvedValue(mockAlert))
  jest.spyOn(dependabotCommits, 'getCompatibility').mockImplementation(jest.fn(
    () => Promise.resolve(34)
  ))
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())

  await run()

  expect(core.startGroup).toHaveBeenCalledWith(
    expect.stringContaining('Outputting metadata for 1 updated dependency')
  )

  expect(core.setOutput).toHaveBeenCalledWith(
    'updated-dependencies-json',
    [
      {
        dependencyName: 'rubocop',
        dependencyType: 'direct:development',
        updateType: 'version-update:semver-minor',
        directory: '/',
        packageEcosystem: 'bundler',
        targetBranch: 'main',
        maintainerChanges: false,
        dependencyGroup: '',
        prevVersion: '1.30.1',
        newVersion: '1.31.0',
        compatScore: 0,
        alertState: '',
        ghsaId: '',
        cvss: 0
      }
    ]
  )

  expect(core.setOutput).toHaveBeenCalledWith('dependency-names', 'rubocop')
  expect(core.setOutput).toHaveBeenCalledWith('dependency-type', 'direct:development')
  expect(core.setOutput).toHaveBeenCalledWith('update-type', 'version-update:semver-minor')
  expect(core.setOutput).toHaveBeenCalledWith('directory', '/')
  expect(core.setOutput).toHaveBeenCalledWith('package-ecosystem', 'bundler')
  expect(core.setOutput).toHaveBeenCalledWith('target-branch', 'main')
  expect(core.setOutput).toHaveBeenCalledWith('previous-version', '1.30.1')
  expect(core.setOutput).toHaveBeenCalledWith('new-version', '1.31.0')
  expect(core.setOutput).toHaveBeenCalledWith('compatibility-score', 0)
  expect(core.setOutput).toHaveBeenCalledWith('maintainer-changes', false)
  expect(core.setOutput).toHaveBeenCalledWith('dependency-group', '')
  expect(core.setOutput).toHaveBeenCalledWith('alert-state', '')
  expect(core.setOutput).toHaveBeenCalledWith('ghsa-id', '')
  expect(core.setOutput).toHaveBeenCalledWith('cvss', 0)
})

test('if there are multiple dependencies, it summarizes them', async () => {
  const mockCommitMessage =
    'Bump coffee-rails from 4.0.1 to 4.2.2 in api/main\n' +
    'Bumps [coffee-rails](https://github.com/rails/coffee-rails) from 4.0.1 to 4.2.2.\n' +
    '- [Release notes](https://github.com/rails/coffee-rails/releases)\n' +
    '- [Changelog](https://github.com/rails/coffee-rails/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rails/coffee-rails@v4.0.1...v4.2.2)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: coffee-rails\n' +
    '  dependency-type: direct:production\n' +
    '  update-type: version-update:semver-minor\n' +
    '- dependency-name: coffeescript\n' +
    '  dependency-type: indirect\n' +
    '  update-type: version-update:semver-major\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const mockAlert = { alertState: '', ghsaId: '', cvss: 0 }

  jest.spyOn(core, 'getInput').mockReturnValue('mock-token')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot/npm_and_yarn/api/main/coffee-rails/and/coffeescript', baseName: 'trunk' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.resolve(mockCommitMessage)
  ))
  jest.spyOn(dependabotCommits, 'createAlertLookup').mockReturnValue(jest.fn().mockResolvedValue(mockAlert))
  jest.spyOn(dependabotCommits, 'getCompatibility').mockImplementation(jest.fn(
    () => Promise.resolve(34)
  ))
  jest.spyOn(core, 'setOutput').mockImplementation(jest.fn())

  await run()

  expect(core.startGroup).toHaveBeenCalledWith(
    expect.stringContaining('Outputting metadata for 2 updated dependencies')
  )

  expect(core.setOutput).toHaveBeenCalledWith(
    'updated-dependencies-json',
    [
      {
        dependencyName: 'coffee-rails',
        dependencyType: 'direct:production',
        updateType: 'version-update:semver-minor',
        directory: '/api/main',
        packageEcosystem: 'npm_and_yarn',
        targetBranch: 'trunk',
        prevVersion: '4.0.1',
        newVersion: '4.2.2',
        compatScore: 34,
        maintainerChanges: false,
        dependencyGroup: '',
        alertState: '',
        ghsaId: '',
        cvss: 0
      },
      {
        dependencyName: 'coffeescript',
        dependencyType: 'indirect',
        updateType: 'version-update:semver-major',
        directory: '/api/main',
        packageEcosystem: 'npm_and_yarn',
        targetBranch: 'trunk',
        prevVersion: '',
        newVersion: '',
        compatScore: 34,
        maintainerChanges: false,
        dependencyGroup: '',
        alertState: '',
        ghsaId: '',
        cvss: 0
      }
    ]
  )

  expect(core.setOutput).toHaveBeenCalledWith('dependency-names', 'coffee-rails, coffeescript')
  expect(core.setOutput).toHaveBeenCalledWith('dependency-type', 'direct:production')
  expect(core.setOutput).toHaveBeenCalledWith('update-type', 'version-update:semver-major')
  expect(core.setOutput).toHaveBeenCalledWith('directory', '/api/main')
  expect(core.setOutput).toHaveBeenCalledWith('package-ecosystem', 'npm_and_yarn')
  expect(core.setOutput).toHaveBeenCalledWith('target-branch', 'trunk')
  expect(core.setOutput).toHaveBeenCalledWith('previous-version', '4.0.1')
  expect(core.setOutput).toHaveBeenCalledWith('new-version', '4.2.2')
  expect(core.setOutput).toHaveBeenCalledWith('compatibility-score', 34)
  expect(core.setOutput).toHaveBeenCalledWith('maintainer-changes', false)
  expect(core.setOutput).toHaveBeenCalledWith('dependency-group', '')
  expect(core.setOutput).toHaveBeenCalledWith('alert-state', '')
  expect(core.setOutput).toHaveBeenCalledWith('ghsa-id', '')
  expect(core.setOutput).toHaveBeenCalledWith('cvss', 0)
})

test('it sets the action to failed if there is an unexpected exception', async () => {
  jest.spyOn(core, 'getInput').mockReturnValue('mock-token')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.reject(new Error('Something bad happened!'))
  ))

  await run()

  expect(core.setFailed).toHaveBeenCalledWith(
    expect.stringContaining('Something bad happened!')
  )
   
  expect(dependabotCommits.createAlertLookup).not.toHaveBeenCalled
   
})

test('it sets the action to failed if there is a request error', async () => {
  jest.spyOn(core, 'getInput').mockReturnValue('mock-token')
  jest.spyOn(util, 'getBranchNames').mockReturnValue({ headName: 'dependabot|nuget|feature1', baseName: 'main' })
  jest.spyOn(dependabotCommits, 'getMessage').mockImplementation(jest.fn(
    () => Promise.reject(new RequestError('Something bad happened!', 500, {
      request: {
        method: 'GET',
        url: 'https://api.github.com/repos/dependabot/dependabot/pulls/101/commits',
        headers: {
          authorization: 'foo'
        }
      }
    }))
  ))

  await run()

  expect(core.setFailed).toHaveBeenCalledWith(
    expect.stringContaining('(500) Something bad happened!')
  )
   
  expect(dependabotCommits.createAlertLookup).not.toHaveBeenCalled
   
})
