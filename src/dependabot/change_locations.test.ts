import { changeLocations } from './change_locations'

test('finds head-side locations across context, deletions and later hunks', () => {
  expect(changeLocations([
    { filename: 'pnpm-lock.yaml', patch: '@@ -3,2 +3 @@\n line\n-old\n@@ -9,0 +9 @@\n+new' },
    { filename: 'package.json', patch: '@@ -6,2 +6,2 @@\n context\n---old\n+++new' },
    { filename: 'deleted', patch: '@@ -4 +3,0 @@\n-old' },
    { filename: 'binary' }
  ])).toEqual([{ path: 'pnpm-lock.yaml', line: 9 }, { path: 'package.json', line: 7 }])
})

test('bounds preview size for large grouped updates', () => {
  const files = Array.from({ length: 60 }, (_, i) => ({ filename: String(i), patch: '@@ -0,0 +1 @@\n+value' }))
  expect(changeLocations(files)).toHaveLength(50)
})
