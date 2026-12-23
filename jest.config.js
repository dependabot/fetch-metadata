module.exports = {
  preset: 'ts-jest',
  transform: {
    '^.+\\.(ts|tsx)?$': 'ts-jest',
    '^.+\\.mjs$': ['ts-jest', { tsconfig: { allowJs: true } }],
    '^.+\\.js$': 'ts-jest'
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(@mattbusel/throng-review|@actions|@octokit|universal-user-agent|before-after-hook)/)',
  ],
  resolver: './jest-resolver.js',
  reporters: [['github-actions', {silent: false}], 'summary']
}
