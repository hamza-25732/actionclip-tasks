/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.ts', '!src/index.ts', '!src/types/**'],
  transform: {
    // Mirror tsconfig.json rather than forcing `module: CommonJS`. node16 still emits
    // CommonJS (no `"type": "module"` in package.json), which is what Jest needs, and
    // keeping the pair aligned avoids TS5095 — `module` must match `moduleResolution`.
    '^.+\\.ts$': [
      'ts-jest',
      { tsconfig: { module: 'node16', moduleResolution: 'node16', isolatedModules: false } },
    ],
  },
};
