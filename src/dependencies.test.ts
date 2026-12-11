import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { globSync } from 'glob'

const root = resolve(__dirname, '..')

function lockedVersions (pkg: string): number[][] {
  const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'))
  return Object.entries(lock.packages)
    .filter(([name]) => name.endsWith(`node_modules/${pkg}`))
    .map(([, entry]) => (entry as { version: string }).version.split('.').map(Number))
}

function atLeast (version: number[], minimum: number[]): boolean {
  for (let i = 0; i < minimum.length; i++) {
    if (version[i] !== minimum[i]) return version[i] > minimum[i]
  }
  return true
}

test('the lockfile excludes minimatch affected by GHSA-g3hv-75wg-m249, GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4 and GHSA-3924-r96c-gp9w', () => {
  const versions = lockedVersions('minimatch')

  expect(versions.length).toBeGreaterThan(0)
  for (const version of versions) {
    expect(version[0] < 7 || atLeast(version, [11, 0, 10])).toBe(true)
  }
})

test('the lockfile excludes glob affected by GHSA-3g3m-2fjr-6pw4 and GHSA-qxr8-q827-836c', () => {
  const versions = lockedVersions('glob')

  expect(versions.length).toBeGreaterThan(0)
  for (const version of versions) {
    expect(atLeast(version, [14, 0, 6])).toBe(true)
  }
})

test('the lockfile excludes semver 6 affected by GHSA-c2qf-rxjj-qqgw', () => {
  for (const version of lockedVersions('semver').filter(([major]) => major === 6)) {
    expect(atLeast(version, [6, 3, 1])).toBe(true)
  }
})

test('glob still discovers files with wildcard and globstar patterns', () => {
  const files = globSync('src/**/*.test.ts', { cwd: root })

  expect(files).toEqual(expect.arrayContaining([
    'src/main.test.ts',
    'src/dependabot/update_metadata.test.ts'
  ]))
})

test('test-exclude preserves synchronous and asynchronous file filtering', async () => {
  const TestExclude = require('test-exclude')
  const exclude = new TestExclude({
    cwd: resolve(root, 'src/dependabot'),
    extension: ['.ts'],
    exclude: ['**/*.test.ts']
  })
  const files = exclude.globSync()

  expect(files).toContain('output.ts')
  expect(files).not.toContain('output.test.ts')
  expect((await exclude.glob()).sort()).toEqual(files.sort())
})
