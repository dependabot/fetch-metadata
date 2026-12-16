import * as core from '@actions/core'
import * as updateMetadata from './update_metadata'

describe('custom branch prefixes with the default separator', () => {
  const groupedCommit = `Bumps the dependencies group with 2 updates.

Updates \`actions/checkout\` from 6.0.0 to 7.0.0
Updates \`actions/setup-node\` from 6.0.0 to 7.0.0

---
updated-dependencies:
- dependency-name: actions/checkout
  dependency-type: direct:production
  update-type: version-update:semver-major
  dependency-group: dependencies
- dependency-name: actions/setup-node
  dependency-type: direct:production
  update-type: version-update:semver-major
  dependency-group: dependencies
...
`

  test.each(['chore', 'deps', 'dependabot-custom', 'team_deps'])(
    'parses grouped updates with the %s prefix', async (prefix) => {
      const suffix = '/github-actions/dependencies-fca3083807'
      const expected = await updateMetadata.parse(groupedCommit, '', `dependabot${suffix}`, 'main')
      const actual = await updateMetadata.parse(groupedCommit, '', `${prefix}${suffix}`, 'main')

      expect(actual).toEqual(expected)
      expect(actual.map(dependency => dependency.dependencyName)).toEqual(['actions/checkout', 'actions/setup-node'])
      expect(actual[0]).toMatchObject({
        directory: '/',
        packageEcosystem: 'github-actions',
        dependencyGroup: 'dependencies',
        prevVersion: '6.0.0',
        newVersion: '7.0.0',
        updateType: 'version-update:semver-major'
      })
    }
  )

  test('preserves nested directories, scoped dependencies and lookup arguments', async () => {
    const commitMessage = `Bumps [@types/node](https://github.com/DefinitelyTyped/DefinitelyTyped) from 23.0.0 to 24.0.0.

---
updated-dependencies:
- dependency-name: '@types/node'
  dependency-type: direct:development
...
`
    const getAlert = jest.fn().mockResolvedValue({ alertState: 'FIXED', ghsaId: 'GHSA-test', cvss: 4.6 })
    const getScore = jest.fn().mockResolvedValue(43)
    const actual = await updateMetadata.parse(
      commitMessage, '', 'team-deps/npm_and_yarn/packages/api/types/node-24.0.0', 'main', getAlert, getScore
    )

    expect(actual).toHaveLength(1)
    expect(actual[0]).toMatchObject({
      dependencyName: '@types/node',
      directory: '/packages/api',
      packageEcosystem: 'npm_and_yarn',
      prevVersion: '23.0.0',
      newVersion: '24.0.0',
      compatScore: 43,
      alertState: 'FIXED'
    })
    expect(getAlert).toHaveBeenCalledWith('@types/node', '23.0.0', '/packages/api')
    expect(getScore).toHaveBeenCalledWith('@types/node', '23.0.0', '24.0.0', 'npm_and_yarn')
  })

  test.each(['', 'chore', 'chore/', 'chore//package', 'chore/npm/', '/npm/package'])(
    'does not parse an incomplete custom branch structure: %s', async (branchName) => {
      expect(await updateMetadata.parse(groupedCommit, '', branchName, 'main')).toEqual([])
    }
  )

  test('still requires a metadata fragment', async () => {
    expect(await updateMetadata.parse('An ordinary commit', '', 'chore/npm/package', 'main')).toEqual([])
  })
})

test('it returns an empty array for a blank string', async () => {
  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  expect(updateMetadata.parse('', '', 'dependabot/nuget/coffee-rails', 'main', getAlert, getScore)).resolves.toEqual([])
})

test('it returns an empty array for commit message with no dependabot yaml fragment', async () => {
  const commitMessage = `Bumps [coffee-rails](https://github.com/rails/coffee-rails) from 4.0.1 to 4.2.2.
  - [Release notes](https://github.com/rails/coffee-rails/releases)
  - [Changelog](https://github.com/rails/coffee-rails/blob/master/CHANGELOG.md)
  - [Commits](rails/coffee-rails@v4.0.1...v4.2.2)

  Signed-off-by: dependabot[bot] <support@github.com>`

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  expect(updateMetadata.parse(commitMessage, '', 'dependabot/nuget/coffee-rails', 'main', getAlert, getScore)).resolves.toEqual([])
})

test('it returns the updated dependency information when there is a yaml fragment', async () => {
  const commitMessage =
    'Bumps [coffee-rails](https://github.com/rails/coffee-rails) from 4.0.1 to 4.2.2.\n' +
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
  const body =
    'Bumps [coffee-rails](https://github.com/rails/coffee-rails) from 4.0.1 to 4.2.2.\n' +
    '- [Release notes](https://github.com/rails/coffee-rails/releases)\n' +
    '- [Changelog](https://github.com/rails/coffee-rails/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rails/coffee-rails@v4.0.1...v4.2.2)\n' +
    '\n' +
    'Maintainer changes:\n' +
    'The maintainer changed!'

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  const updatedDependencies = await updateMetadata.parse(commitMessage, body, 'dependabot/nuget/coffee-rails', 'main', getAlert, getScore)

  expect(updatedDependencies).toHaveLength(1)

  expect(updatedDependencies[0].dependencyName).toEqual('coffee-rails')
  expect(updatedDependencies[0].dependencyType).toEqual('direct:production')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
  expect(updatedDependencies[0].directory).toEqual('/')
  expect(updatedDependencies[0].packageEcosystem).toEqual('nuget')
  expect(updatedDependencies[0].targetBranch).toEqual('main')
  expect(updatedDependencies[0].prevVersion).toEqual('4.0.1')
  expect(updatedDependencies[0].newVersion).toEqual('4.2.2')
  expect(updatedDependencies[0].compatScore).toEqual(43)
  expect(updatedDependencies[0].maintainerChanges).toEqual(true)
  expect(updatedDependencies[0].alertState).toEqual('DISMISSED')
  expect(updatedDependencies[0].ghsaId).toEqual('GHSA-III-BBB')
  expect(updatedDependencies[0].cvss).toEqual(4.6)
  expect(updatedDependencies[0].dependencyGroup).toEqual('')
})

test.each([
  ['This release includes the previously tagged commit.', '0.13.9', 'version-update:semver-patch'],
  ['Unrecognized trailing text.', '', '']
])('it parses pre-commit bump metadata with the suffix %s', async (suffix, prevVersion, updateType) => {
  const repo = 'https://github.com/astral-sh/uv-pre-commit'
  const commitMessage = `Bump ${repo} from 0.13.9 to 0.13.10

Bumps [${repo}](${repo}) from 0.13.9 to 0.13.10. ${suffix}
- [Release notes](${repo}/releases)

---
updated-dependencies:
- dependency-name: ${repo}
  dependency-version: 0.13.10
  dependency-type: direct:production
...
`

  const updatedDependencies = await updateMetadata.parse(
    commitMessage, '', 'dependabot/pre_commit/https-github.com-astral-sh-uv-pre-commit-0.13.10', 'main'
  )

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0]).toMatchObject({ prevVersion, newVersion: '0.13.10', updateType })
})

test('it supports multiple dependencies within a single fragment', async () => {
  const commitMessage =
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
    '  update-type: version-update:semver-patch\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const body =
    'Bumps [coffee-rails](https://github.com/rails/coffee-rails) from 4.0.1 to 4.2.2.\n' +
    '- [Release notes](https://github.com/rails/coffee-rails/releases)\n' +
    '- [Changelog](https://github.com/rails/coffee-rails/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rails/coffee-rails@v4.0.1...v4.2.2)\n' +
    '\n' +
    'Has the maintainer changed?'

  const getAlert = async (name: string) => {
    if (name === 'coffee-rails') {
      return Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
    }

    return Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 })
  }

  const getScore = async (name: string) => {
    if (name === 'coffee-rails') {
      return Promise.resolve(34)
    }

    return Promise.resolve(0)
  }

  const updatedDependencies = await updateMetadata.parse(commitMessage, body, 'dependabot/nuget/api/main/coffee-rails/and/coffeescript', 'main', getAlert, getScore)

  expect(updatedDependencies).toHaveLength(2)

  expect(updatedDependencies[0].dependencyName).toEqual('coffee-rails')
  expect(updatedDependencies[0].dependencyType).toEqual('direct:production')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
  expect(updatedDependencies[0].directory).toEqual('/api/main')
  expect(updatedDependencies[0].packageEcosystem).toEqual('nuget')
  expect(updatedDependencies[0].targetBranch).toEqual('main')
  expect(updatedDependencies[0].prevVersion).toEqual('4.0.1')
  expect(updatedDependencies[0].newVersion).toEqual('4.2.2')
  expect(updatedDependencies[0].compatScore).toEqual(34)
  expect(updatedDependencies[0].maintainerChanges).toEqual(false)
  expect(updatedDependencies[0].alertState).toEqual('DISMISSED')
  expect(updatedDependencies[0].ghsaId).toEqual('GHSA-III-BBB')
  expect(updatedDependencies[0].cvss).toEqual(4.6)
  expect(updatedDependencies[0].dependencyGroup).toEqual('')
  expect(updatedDependencies[0].dependencyGroup).toEqual('')

  expect(updatedDependencies[1].dependencyName).toEqual('coffeescript')
  expect(updatedDependencies[1].dependencyType).toEqual('indirect')
  expect(updatedDependencies[1].updateType).toEqual('version-update:semver-patch')
  expect(updatedDependencies[1].directory).toEqual('/api/main')
  expect(updatedDependencies[1].packageEcosystem).toEqual('nuget')
  expect(updatedDependencies[1].targetBranch).toEqual('main')
  expect(updatedDependencies[1].prevVersion).toEqual('')
  expect(updatedDependencies[1].compatScore).toEqual(0)
  expect(updatedDependencies[1].maintainerChanges).toEqual(false)
  expect(updatedDependencies[1].alertState).toEqual('')
  expect(updatedDependencies[1].ghsaId).toEqual('')
  expect(updatedDependencies[1].cvss).toEqual(0)
  expect(updatedDependencies[1].dependencyGroup).toEqual('')
})

test('it returns the updated dependency information when there is a leading v in the commit message versions', async () => {
  const commitMessage =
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

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/nuget/coffee-rails', 'main', getAlert, getScore)

  expect(updatedDependencies).toHaveLength(1)

  expect(updatedDependencies[0].dependencyName).toEqual('coffee-rails')
  expect(updatedDependencies[0].dependencyType).toEqual('direct:production')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
  expect(updatedDependencies[0].directory).toEqual('/')
  expect(updatedDependencies[0].packageEcosystem).toEqual('nuget')
  expect(updatedDependencies[0].targetBranch).toEqual('main')
  expect(updatedDependencies[0].prevVersion).toEqual('v4.0.1')
  expect(updatedDependencies[0].newVersion).toEqual('v4.2.2')
  expect(updatedDependencies[0].compatScore).toEqual(43)
  expect(updatedDependencies[0].alertState).toEqual('DISMISSED')
  expect(updatedDependencies[0].ghsaId).toEqual('GHSA-III-BBB')
  expect(updatedDependencies[0].cvss).toEqual(4.6)
  expect(updatedDependencies[0].dependencyGroup).toEqual('')
})

test('it supports returning information about grouped updates', async () => {
  const commitMessage =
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

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/docker/gh-base-image/docker-1234566789', 'main', getAlert, getScore)

  expect(updatedDependencies).toHaveLength(3)

  expect(updatedDependencies[0].dependencyName).toEqual('github.com/docker/cli')
  expect(updatedDependencies[0].dependencyGroup).toEqual('docker')
})

test('it only returns information within the first fragment if there are multiple yaml documents', async () => {
  const commitMessage =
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
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: coffeescript\n' +
    '  dependency-type: indirect\n' +
    '  update-type: version-update:semver-patch\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'

  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot|nuget|coffee-rails', 'main', undefined, undefined)

  expect(updatedDependencies).toHaveLength(1)

  expect(updatedDependencies[0].dependencyName).toEqual('coffee-rails')
  expect(updatedDependencies[0].dependencyType).toEqual('direct:production')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
  expect(updatedDependencies[0].directory).toEqual('/')
  expect(updatedDependencies[0].packageEcosystem).toEqual('nuget')
  expect(updatedDependencies[0].targetBranch).toEqual('main')
  expect(updatedDependencies[0].prevVersion).toEqual('')
  expect(updatedDependencies[0].newVersion).toEqual('')
  expect(updatedDependencies[0].compatScore).toEqual(0)
  expect(updatedDependencies[0].maintainerChanges).toEqual(false)
  expect(updatedDependencies[0].alertState).toEqual('')
  expect(updatedDependencies[0].ghsaId).toEqual('')
  expect(updatedDependencies[0].cvss).toEqual(0)
  expect(updatedDependencies[0].dependencyGroup).toEqual('')
})

test('it properly handles dependencies which contain slashes', async () => {
  const commitMessage =
    '- [Release notes](https://github.com/rails/coffee/releases)\n' +
    '- [Changelog](https://github.com/rails/coffee/blob/master/CHANGELOG.md)\n' +
    '- [Commits](rails/coffee@v4.0.1...v4.2.2)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: rails/coffee\n' +
    '  dependency-type: direct:production\n' +
    '  update-type: version-update:semver-minor\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'

  const getAlert = async () => Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 })
  const getScore = async () => Promise.resolve(0)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/nuget/api/rails/coffee', 'main', getAlert, getScore)

  expect(updatedDependencies).toHaveLength(1)

  expect(updatedDependencies[0].dependencyName).toEqual('rails/coffee')
  expect(updatedDependencies[0].dependencyType).toEqual('direct:production')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
  expect(updatedDependencies[0].directory).toEqual('/api')
  expect(updatedDependencies[0].packageEcosystem).toEqual('nuget')
  expect(updatedDependencies[0].targetBranch).toEqual('main')
  expect(updatedDependencies[0].prevVersion).toEqual('')
  expect(updatedDependencies[0].newVersion).toEqual('')
  expect(updatedDependencies[0].compatScore).toEqual(0)
  expect(updatedDependencies[0].maintainerChanges).toEqual(false)
  expect(updatedDependencies[0].alertState).toEqual('')
  expect(updatedDependencies[0].ghsaId).toEqual('')
  expect(updatedDependencies[0].cvss).toEqual(0)
  expect(updatedDependencies[0].dependencyGroup).toEqual('')
})

test('it handles branch names with hyphen separator', async () => {
  const commitMessage =
      '- [Release notes](https://github.com/fsevents/fsevents/releases)\n' +
      '- [Commits](fsevents/fsevents@v1.2.9...v1.2.13)\n' +
      '\n' +
      '---\n' +
      'updated-dependencies:\n' +
      '- dependency-name: fsevents\n' +
      '  dependency-type: indirect\n' +
      '...\n' +
      '\n' +
      'Signed-off-by: dependabot[bot] <support@github.com>'

  const getAlert = async () => Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 })
  const getScore = async () => Promise.resolve(0)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot-npm_and_yarn-fsevents-1.2.13', 'master', getAlert, getScore)

  expect(updatedDependencies[0].directory).toEqual('/')
})

test('it handles branch names with hyphen separator and manifest files in nested directories', async () => {
  const commitMessage =
      '- [Release notes](https://github.com/fsevents/fsevents/releases)\n' +
      '- [Commits](fsevents/fsevents@v1.2.9...v1.2.13)\n' +
      '\n' +
      '---\n' +
      'updated-dependencies:\n' +
      '- dependency-name: fsevents\n' +
      '  dependency-type: indirect\n' +
      '...\n' +
      '\n' +
      'Signed-off-by: dependabot[bot] <support@github.com>'

  const getAlert = async () => Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 })
  const getScore = async () => Promise.resolve(0)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot-npm_and_yarn-nested-nested-fsevents-1.2.13', 'master', getAlert, getScore)

  expect(updatedDependencies[0].directory).toEqual('/nested/nested')
})

test('it handles branch names with hyphen separator and dependency names with forward slashes', async () => {
  const commitMessage =
      '- [Release notes](https://github.com/composer/composer/releases)\n' +
      '- [Changelog](https://github.com/composer/composer/blob/main/CHANGELOG.md)\n' +
      '- [Commits](composer/composer@1.10.26...2.6.5)\n' +
      '\n' +
      '---\n' +
      'updated-dependencies:\n' +
      '- dependency-name: composer/composer\n' +
      '  dependency-type: indirect\n' +
      '...\n' +
      '\n' +
      'Signed-off-by: dependabot[bot] <support@github.com>'

  const getAlert = async () => Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 })
  const getScore = async () => Promise.resolve(0)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot-composer-composer-composer-2.6.5', 'master', getAlert, getScore)

  expect(updatedDependencies[0].directory).toEqual('/')
})

test('it handles branch names with hyphen separator and multiple dependencies', async () => {
  const commitMessage =
      'Updates `twilio-video` from 2.7.0 to 2.28.1\n' +
      '- [Release notes](https://github.com/twilio/twilio-video.js/releases)\n' +
      '- [Changelog](https://github.com/twilio/twilio-video.js/blob/master/CHANGELOG.md)\n' +
      '- [Commits](twilio/twilio-video.js@2.7.0...2.28.1)\n' +
      '\n' +
      'Updates `@types/twilio-video` from 2.7.0 to 2.11.0\n' +
      '- [Release notes](https://github.com/DefinitelyTyped/DefinitelyTyped/releases)\n' +
      '- [Commits](https://github.com/DefinitelyTyped/DefinitelyTyped/commits/HEAD/types/twilio-video)\n' +
      '\n' +
      '---\n' +
      'updated-dependencies:\n' +
      '- dependency-name: twilio-video\n' +
      '  dependency-type: direct:production\n' +
      '  update-type: version-update:semver-minor\n' +
      '- dependency-name: "@types/twilio-video"\n' +
      '  dependency-type: direct:development\n' +
      '  update-type: version-update:semver-minor\n' +
      '...\n' +
      '\n' +
      'Signed-off-by: dependabot[bot] <support@github.com>'

  const getAlert = async () => Promise.resolve({ alertState: '', ghsaId: '', cvss: 0 })
  const getScore = async () => Promise.resolve(0)

  const updatedDependencies = await updateMetadata.parse(
    commitMessage,
    '',
    'dependabot-npm_and_yarn-twilio-video-and-types-twilio-video-2.28.1',
    'master',
    getAlert,
    getScore
  )

  expect(updatedDependencies[0].directory).toEqual('/')
})

test('it handles branch names when it has dependency-group and non-root directory', async () => {
  const commitMessage = `Bumps the eslint group in /first-package with 1 update: [eslint](https://github.com/eslint/eslint).


Updates \`eslint\` from 9.12.0 to 9.13.0
- [Release notes](https://github.com/eslint/eslint/releases)
- [Changelog](https://github.com/eslint/eslint/blob/main/CHANGELOG.md)
- [Commits](eslint/eslint@v9.12.0...v9.13.0)

---
updated-dependencies:
- dependency-name: eslint
  dependency-type: direct:development
  update-type: version-update:semver-minor
  dependency-group: eslint
...

Signed-off-by: dependabot[bot] <support@github.com>`

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/npm_and_yarn/first-package/eslint-3c401b8a51', 'main', getAlert, getScore)

  expect(updatedDependencies[0].directory).toEqual('/first-package')
})

test('it handles branch names when it has dependency-group and root directory', async () => {
  const commitMessage = `Bumps the eslint group in /first-package with 1 update: [eslint](https://github.com/eslint/eslint).


Updates \`eslint\` from 9.12.0 to 9.13.0
- [Release notes](https://github.com/eslint/eslint/releases)
- [Changelog](https://github.com/eslint/eslint/blob/main/CHANGELOG.md)
- [Commits](eslint/eslint@v9.12.0...v9.13.0)

---
updated-dependencies:
- dependency-name: eslint
  dependency-type: direct:development
  update-type: version-update:semver-minor
  dependency-group: eslint
...

Signed-off-by: dependabot[bot] <support@github.com>`

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/npm_and_yarn/first-package/eslint-3c401b8a51', 'main', getAlert, getScore)

  expect(updatedDependencies[0].directory).toEqual('/first-package')
})

test('it handles branch names when it has dependency-group with multiple dependencies and non-root directory', async () => {
  const commitMessage = `Bumps the grouped-dependencies group with 3 updates in the /first-package directory: [eslint](https://github.com/eslint/eslint), [rimraf](https://github.com/isaacs/rimraf) and [vitest](https://github.com/vitest-dev/vitest/tree/HEAD/packages/vitest).


Updates \`eslint\` from 9.12.0 to 9.13.0
- [Release notes](https://github.com/eslint/eslint/releases)
- [Changelog](https://github.com/eslint/eslint/blob/main/CHANGELOG.md)
- [Commits](eslint/eslint@v9.12.0...v9.13.0)

Updates \`rimraf\` from 5.0.10 to 6.0.1
- [Changelog](https://github.com/isaacs/rimraf/blob/main/CHANGELOG.md)
- [Commits](isaacs/rimraf@v5.0.10...v6.0.1)

Updates \`vitest\` from 1.6.0 to 2.1.3
- [Release notes](https://github.com/vitest-dev/vitest/releases)
- [Commits](https://github.com/vitest-dev/vitest/commits/v2.1.3/packages/vitest)

---
updated-dependencies:
- dependency-name: eslint
  dependency-type: direct:development
  update-type: version-update:semver-minor
  dependency-group: grouped-dependencies
- dependency-name: rimraf
  dependency-type: direct:development
  update-type: version-update:semver-major
  dependency-group: grouped-dependencies
- dependency-name: vitest
  dependency-type: direct:development
  update-type: version-update:semver-major
  dependency-group: grouped-dependencies
...

Signed-off-by: dependabot[bot] <support@github.com>`

  const getAlert = async () => Promise.resolve({ alertState: 'DISMISSED', ghsaId: 'GHSA-III-BBB', cvss: 4.6 })
  const getScore = async () => Promise.resolve(43)
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/npm_and_yarn/first-package/grouped-dependencies-b23a7a6750', 'main', getAlert, getScore)

  expect(updatedDependencies[0].directory).toEqual('/first-package')
})

test('calculateUpdateType should handle all paths', () => {
  expect(updateMetadata.calculateUpdateType('', '')).toEqual('')
  expect(updateMetadata.calculateUpdateType('', '1')).toEqual('')
  expect(updateMetadata.calculateUpdateType('1', '')).toEqual('')
  expect(updateMetadata.calculateUpdateType('1.1.1', '1.1.1')).toEqual('')
  expect(updateMetadata.calculateUpdateType('1', '2')).toEqual('version-update:semver-major')
  expect(updateMetadata.calculateUpdateType('1.2.2', '2.2.2')).toEqual('version-update:semver-major')
  expect(updateMetadata.calculateUpdateType('1.1', '1')).toEqual('version-update:semver-minor')
  expect(updateMetadata.calculateUpdateType('1', '1.1')).toEqual('version-update:semver-minor')
  expect(updateMetadata.calculateUpdateType('1.2.1', '1.1.1')).toEqual('version-update:semver-minor')
  expect(updateMetadata.calculateUpdateType('1.1.1', '1.1')).toEqual('version-update:semver-patch')
  expect(updateMetadata.calculateUpdateType('1.1', '1.1.1')).toEqual('version-update:semver-patch')
  expect(updateMetadata.calculateUpdateType('1.1.1', '1.1.2')).toEqual('version-update:semver-patch')
  expect(updateMetadata.calculateUpdateType('1.1.1.1', '1.1.1.2')).toEqual('version-update:semver-patch')
})

test('it handles versions from `metadataLinks`', async () => {
  const commitMessage = `Bump the non-breaking group in /log4j-parent with 2 updates

Bumps the non-breaking group in /log4j-parent with 2 updates:


Updates \`commons-codec:commons-codec\` from 1.17.0 to 1.18.0
- [Changelog](https://github.com/apache/commons-codec/blob/master/RELEASE-NOTES.txt)
- [Commits](apache/commons-codec@rel/commons-codec-1.17.0...rel/commons-codec-1.18.0)

Updates \`org.apache.commons:commons-compress\` to 1.27.1

---
updated-dependencies:
- dependency-name: commons-codec:commons-codec
- dependency-name: org.apache.commons:commons-compress
...
`
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/maven/non-breaking-cc60d48967', '2.x')
  expect(updatedDependencies).toHaveLength(2)
  expect(updatedDependencies[0].dependencyName).toEqual('commons-codec:commons-codec')
  expect(updatedDependencies[0].prevVersion).toEqual('1.17.0')
  expect(updatedDependencies[0].newVersion).toEqual('1.18.0')
  expect(updatedDependencies[1].dependencyName).toEqual('org.apache.commons:commons-compress')
  expect(updatedDependencies[1].prevVersion).toEqual('')
  expect(updatedDependencies[1].newVersion).toEqual('1.27.1')
})

test('it handles grouped Maven updates with the format from issue 602', async () => {
  const commitMessage = `NOJIRA | Dependabot | Bump io.netty:netty-common
Bumps the maven group in /xxx_core with 1 update: [io.netty:netty-common](https://github.com/netty/netty).

Updates \`io.netty:netty-common\` from 4.1.115.Final to 4.1.118.Final
- [Commits](https://github.com/netty/netty/compare/netty-4.1.115.Final...netty-4.1.118.Final)

---
updated-dependencies:
- dependency-name: io.netty:netty-common
  dependency-type: direct:production
  dependency-group: maven
...

Signed-off-by: dependabot[bot] <support@github.com>`

  const updatedDependencies = await updateMetadata.parse(
    commitMessage, '', 'dependabot/maven/xxx_core/maven-abc123', 'main'
  )

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0]).toMatchObject({
    dependencyName: 'io.netty:netty-common',
    dependencyType: 'direct:production',
    dependencyGroup: 'maven',
    directory: '/xxx_core',
    packageEcosystem: 'maven',
    prevVersion: '4.1.115.Final',
    newVersion: '4.1.118.Final',
    updateType: 'version-update:semver-patch'
  })
})

test('it handles Docker digest-only updates without classifying the tag as changed', async () => {
  const commitMessage = `Bumps the docker group with 1 update: shawntoffel/dependabot-digest-test.


Updates \`shawntoffel/dependabot-digest-test\` from \`e1b523f\` to \`5fdf1f3\`

---
updated-dependencies:
- dependency-name: shawntoffel/dependabot-digest-test
  dependency-version: 1.0-alpine3.24
  dependency-type: direct:production
  dependency-group: docker
...

Signed-off-by: dependabot[bot] <support@github.com>
`
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/docker/docker-2b208d09c0', 'master')

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].dependencyName).toEqual('shawntoffel/dependabot-digest-test')
  expect(updatedDependencies[0].updateType).toEqual('')
  expect(updatedDependencies[0].prevVersion).toEqual('1.0-alpine3.24')
  expect(updatedDependencies[0].newVersion).toEqual('1.0-alpine3.24')
})

test('it does not suppress updates between Docker tags that are commit SHAs', async () => {
  const previousTag = '0123456789abcdef0123456789abcdef01234567'
  const nextTag = '89abcdef0123456789abcdef0123456789abcdef'
  const commitMessage = `Bumps the docker group with 1 update: example/image.

Updates \`example/image\` from \`${previousTag.slice(0, 7)}\` to \`${nextTag.slice(0, 7)}\`

---
updated-dependencies:
- dependency-name: example/image
  dependency-version: ${nextTag}
  dependency-type: direct:production
  dependency-group: docker
...
`
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/docker/docker-2b208d09c0', 'main')

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].prevVersion).toEqual('`0123456`')
  expect(updatedDependencies[0].newVersion).toEqual(nextTag)
  expect(updatedDependencies[0].updateType).not.toEqual('')
})

test('it handles new versions from YAML', async () => {
  const commitMessage = `Bump the non-breaking group in /log4j-parent with 2 updates

Bumps the non-breaking group in /log4j-parent with 2 updates:

---
updated-dependencies:
- dependency-name: commons-codec:commons-codec
  dependency-version: 1.18.0
- dependency-name: org.apache.commons:commons-compress
  dependency-version: 1.27.1
...
`
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/maven/non-breaking-cc60d48967', '2.x')
  expect(updatedDependencies).toHaveLength(2)
  expect(updatedDependencies[0].dependencyName).toEqual('commons-codec:commons-codec')
  expect(updatedDependencies[0].prevVersion).toEqual('')
  expect(updatedDependencies[0].newVersion).toEqual('1.18.0')
  expect(updatedDependencies[1].dependencyName).toEqual('org.apache.commons:commons-compress')
  expect(updatedDependencies[1].prevVersion).toEqual('')
  expect(updatedDependencies[1].newVersion).toEqual('1.27.1')
})

test('it handles pip requirement updates with directory suffix', async () => {
  const commitMessage =
    'Update boto3 requirement from <=1.42.76 to <=1.42.86 in /app\n' +
    '\n' +
    'Updates the requirements on [boto3](https://github.com/boto/boto3) to permit the latest version.\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: boto3\n' +
    '  dependency-version: 1.42.86\n' +
    '  dependency-type: direct:production\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/pip/app/boto3-1.42.86', 'main')

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].dependencyName).toEqual('boto3')
  expect(updatedDependencies[0].dependencyType).toEqual('direct:production')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-patch')
  expect(updatedDependencies[0].directory).toEqual('/app')
  expect(updatedDependencies[0].packageEcosystem).toEqual('pip')
  expect(updatedDependencies[0].prevVersion).toEqual('1.42.76')
  expect(updatedDependencies[0].newVersion).toEqual('1.42.86')
})

test('it handles Composer updates where commit message lacks versions but PR title has them', async () => {
  const commitMessage =
    'Updates the requirements on [rector/rector](https://github.com/rectorphp/rector) to permit the latest version.\n' +
    '- [Release notes](https://github.com/rectorphp/rector/releases)\n' +
    '- [Changelog](https://github.com/rectorphp/rector/blob/main/CHANGELOG.md)\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: rector/rector\n' +
    '  dependency-type: direct:development\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const title = 'Update rector/rector requirement from ^1.2 to ^2.0'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/composer/rector/rector-2.0.4', 'main', undefined, undefined, title)

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].dependencyName).toEqual('rector/rector')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-major')
  expect(updatedDependencies[0].prevVersion).toEqual('1.2')
  expect(updatedDependencies[0].newVersion).toEqual('2.0')
})

test('it handles Terraform updates with chore(deps) commit prefix', async () => {
  const commitMessage =
    'chore(deps): Update hashicorp/aws requirement from ~> 5.90 to ~> 5.92 in /terraform/test/region/us-west-2\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: hashicorp/aws\n' +
    '  dependency-type: direct:production\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/terraform/terraform/test/region/us-west-2/hashicorp/aws-5.92', 'main')

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].dependencyName).toEqual('hashicorp/aws')
  expect(updatedDependencies[0].prevVersion).toEqual('5.90')
  expect(updatedDependencies[0].newVersion).toEqual('5.92')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
})

test('it handles Python pip updates where commit lacks versions and PR title is used as fallback', async () => {
  const commitMessage =
    'Updates the requirements on [faker](https://github.com/joke2k/faker) to permit the latest version.\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: faker\n' +
    '  dependency-type: direct:production\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const title = 'Update faker requirement from ~=35.0 to ~=35.2 in /asset_api'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/pip/asset_api/faker-35.2', 'main', undefined, undefined, title)

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].dependencyName).toEqual('faker')
  expect(updatedDependencies[0].prevVersion).toEqual('35.0')
  expect(updatedDependencies[0].newVersion).toEqual('35.2')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-minor')
})

test('it handles Python pip updates with ~= prefix in PR title for boto3', async () => {
  const commitMessage =
    'Updates the requirements on [boto3](https://github.com/boto/boto3) to permit the latest version.\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: boto3\n' +
    '  dependency-type: direct:production\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const title = 'Update boto3 requirement from ~=1.42.73 to ~=1.42.88 in /services/search'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/pip/services/search/boto3-1.42.88', 'main', undefined, undefined, title)

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].dependencyName).toEqual('boto3')
  expect(updatedDependencies[0].prevVersion).toEqual('1.42.73')
  expect(updatedDependencies[0].newVersion).toEqual('1.42.88')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-patch')
})

test('it prefers commit message versions over PR title versions', async () => {
  const commitMessage =
    'Update boto3 requirement from <=1.42.76 to <=1.42.86 in /app\n' +
    '\n' +
    'Updates the requirements on [boto3](https://github.com/boto/boto3) to permit the latest version.\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: boto3\n' +
    '  dependency-type: direct:production\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const title = 'Update boto3 requirement from <=1.42.00 to <=1.42.99 in /app'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/pip/app/boto3-1.42.86', 'main', undefined, undefined, title)

  expect(updatedDependencies).toHaveLength(1)
  expect(updatedDependencies[0].prevVersion).toEqual('1.42.76')
  expect(updatedDependencies[0].newVersion).toEqual('1.42.86')
})

test('it handles duplicate dependency names in metadata links without mixing versions', async () => {
  const commitMessage =
    'Bumps the production group with 2 updates\n' +
    '\n' +
    'Bumps the production group with 2 updates:\n' +
    '\n' +
    'Updates `picomatch` from 2.3.1 to 2.3.2\n' +
    'Updates `picomatch` from 4.0.1 to 4.0.2\n' +
    '\n' +
    '---\n' +
    'updated-dependencies:\n' +
    '- dependency-name: picomatch\n' +
    '  dependency-type: direct:production\n' +
    '- dependency-name: picomatch\n' +
    '  dependency-type: indirect\n' +
    '...\n' +
    '\n' +
    'Signed-off-by: dependabot[bot] <support@github.com>'
  const updatedDependencies = await updateMetadata.parse(commitMessage, '', 'dependabot/npm_and_yarn/production-abc123', 'main')

  expect(updatedDependencies).toHaveLength(2)

  expect(updatedDependencies[0].dependencyName).toEqual('picomatch')
  expect(updatedDependencies[0].prevVersion).toEqual('2.3.1')
  expect(updatedDependencies[0].newVersion).toEqual('2.3.2')
  expect(updatedDependencies[0].updateType).toEqual('version-update:semver-patch')

  expect(updatedDependencies[1].dependencyName).toEqual('picomatch')
  expect(updatedDependencies[1].prevVersion).toEqual('4.0.1')
  expect(updatedDependencies[1].newVersion).toEqual('4.0.2')
  expect(updatedDependencies[1].updateType).toEqual('version-update:semver-patch')
})

describe('warnings for inconsistent versions', () => {
  beforeEach(() => {
    jest.spyOn(core, 'warning').mockImplementation(jest.fn())
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('warns for each mismatch while retaining the metadata versions', async () => {
    const commitMessage = `Bumps the grpc-compatible group with 2 updates.

Updates \`grpcio\` from 1.84.0 to 1.85.1
Updates \`grpcio-tools\` from 1.84.0 to 1.85.1

---
updated-dependencies:
- dependency-name: grpcio
  dependency-version: 1.85.0
  dependency-type: direct:production
  update-type: version-update:semver-minor
  dependency-group: grpc-compatible
- dependency-name: grpcio-tools
  dependency-version: 1.85.0
  dependency-type: direct:development
  update-type: version-update:semver-minor
  dependency-group: grpc-compatible
...
`
    const getScore = jest.fn().mockResolvedValue(43)
    const updatedDependencies = await updateMetadata.parse(
      commitMessage, '', 'dependabot/pip/grpc-compatible-166a9411c6', 'main', undefined, getScore
    )

    expect(core.warning).toHaveBeenCalledTimes(2)
    expect(core.warning).toHaveBeenNthCalledWith(
      1, 'grpcio: metadata says 1.85.0, but the update description says 1.85.1; using 1.85.0. Check the PR diff.'
    )
    expect(core.warning).toHaveBeenNthCalledWith(
      2, 'grpcio-tools: metadata says 1.85.0, but the update description says 1.85.1; using 1.85.0. Check the PR diff.'
    )
    expect(updatedDependencies.map(({ dependencyName, prevVersion, newVersion, updateType }) => ({
      dependencyName, prevVersion, newVersion, updateType
    }))).toEqual([
      { dependencyName: 'grpcio', prevVersion: '1.84.0', newVersion: '1.85.0', updateType: 'version-update:semver-minor' },
      { dependencyName: 'grpcio-tools', prevVersion: '1.84.0', newVersion: '1.85.0', updateType: 'version-update:semver-minor' }
    ])
    expect(getScore).toHaveBeenNthCalledWith(1, 'grpcio', '1.84.0', '1.85.0', 'pip')
    expect(getScore).toHaveBeenNthCalledWith(2, 'grpcio-tools', '1.84.0', '1.85.0', 'pip')
  })

  test('matches repeated dependency names by occurrence', async () => {
    const commitMessage = `Bumps the production group with 2 updates.

Updates \`picomatch\` from 2.3.1 to 2.3.2
Updates \`picomatch\` from 4.0.1 to 4.0.2

---
updated-dependencies:
- dependency-name: picomatch
  dependency-version: 2.3.2
- dependency-name: picomatch
  dependency-version: 4.0.1
...
`
    const updatedDependencies = await updateMetadata.parse(
      commitMessage, '', 'dependabot/npm_and_yarn/production-abc123', 'main'
    )

    expect(core.warning).toHaveBeenCalledTimes(1)
    expect(core.warning).toHaveBeenCalledWith(
      'picomatch: metadata says 4.0.1, but the update description says 4.0.2; using 4.0.1. Check the PR diff.'
    )
    expect(updatedDependencies.map(dependency => dependency.newVersion)).toEqual(['2.3.2', '4.0.1'])
  })

  test.each([
    {
      name: 'matching versions',
      updateLine: 'Updates `example` from 1.0.0 to 1.1.0',
      metadataLine: '  dependency-version: 1.1.0'
    },
    {
      name: 'a missing metadata version',
      updateLine: 'Updates `example` from 1.0.0 to 1.1.0',
      metadataLine: ''
    },
    {
      name: 'an empty metadata version',
      updateLine: 'Updates `example` from 1.0.0 to 1.1.0',
      metadataLine: "  dependency-version: ''"
    },
    {
      name: 'a missing update description',
      updateLine: '',
      metadataLine: '  dependency-version: 1.1.0'
    }
  ])('does not warn for $name', async ({ updateLine, metadataLine }) => {
    const commitMessage = `Bumps example.

${updateLine}

---
updated-dependencies:
- dependency-name: example
${metadataLine}
...
`
    const updatedDependencies = await updateMetadata.parse(
      commitMessage, '', 'dependabot/npm_and_yarn/example-1.1.0', 'main'
    )

    expect(core.warning).not.toHaveBeenCalled()
    expect(updatedDependencies[0].newVersion).toEqual('1.1.0')
  })

  test.each([
    {
      name: 'Docker digest',
      ecosystem: 'docker',
      previousVersion: '`e1b523f`',
      describedVersion: '`5fdf1f3`',
      metadataVersion: '1.0-alpine3.24'
    },
    {
      name: 'shortened SHA',
      ecosystem: 'github-actions',
      previousVersion: '`0123456`',
      describedVersion: '`89abcde`',
      metadataVersion: '89abcdef0123456789abcdef0123456789abcdef'
    },
    {
      name: 'Git ref for a SHA',
      ecosystem: 'github-actions',
      previousVersion: 'v1',
      describedVersion: 'v2',
      metadataVersion: '89abcdef0123456789abcdef0123456789abcdef'
    }
  ])('does not compare a $name with its metadata version', async ({
    ecosystem, previousVersion, describedVersion, metadataVersion
  }) => {
    const commitMessage = `Bumps example.

Updates \`example\` from ${previousVersion} to ${describedVersion}

---
updated-dependencies:
- dependency-name: example
  dependency-version: '${metadataVersion}'
...
`
    const updatedDependencies = await updateMetadata.parse(
      commitMessage, '', `dependabot/${ecosystem}/example-1`, 'main'
    )

    expect(core.warning).not.toHaveBeenCalled()
    expect(updatedDependencies[0].newVersion).toEqual(metadataVersion)
  })
})
