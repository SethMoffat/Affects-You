/**
 * Jest config (replaces the package.json "jest" block) so the Node 16
 * polyfills in ./jest.polyfills.js run BEFORE jest-expo's own setup files.
 * Jest concatenates preset setupFiles ahead of project ones, so a plain
 * `"preset": "jest-expo"` cannot order a polyfill first — spread the preset
 * object instead and build setupFiles by hand.
 */
/* eslint-env node */
const expoPreset = require('jest-expo/jest-preset');

module.exports = {
  ...expoPreset,
  setupFiles: [require.resolve('./jest.polyfills.js'), ...(expoPreset.setupFiles ?? [])],
  testMatch: ['**/__tests__/**/*.test.[jt]s?(x)'],
  moduleNameMapper: {
    // Must precede the preset's `@/*` tsconfig-paths mapping so `@/global.css`
    // resolves to the style mock instead of the raw css file.
    '\\.css$': '<rootDir>/src/types/style-mock.js',
    ...(expoPreset.moduleNameMapper ?? {}),
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|firebase|@firebase/.*)',
  ],
};
