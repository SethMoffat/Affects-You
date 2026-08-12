/**
 * Polyfills for running jest-expo on Node < 18.
 *
 * expo's WinterCG runtime (`expo/src/winter`) is required by jest-expo's setup
 * and evaluates the bare identifiers `FormData` and `Blob`, and expects the
 * whatwg-fetch globals (`Headers`/`Request`/`Response`/`fetch`). Node 16 has
 * none of these as globals, so install them before the preset's setup files.
 * This file MUST run before `jest-expo/src/preset/setup.js` (see jest.config.js).
 */
/* eslint-env node */

if (typeof globalThis.Blob === 'undefined') {
  globalThis.Blob = require('buffer').Blob;
}

if (typeof globalThis.FormData === 'undefined') {
  // React Native's FormData — the shape expo's winter runtime expects (_parts).
  // jest-expo mocks installFormDataPatch, so this only needs to exist.
  globalThis.FormData = require('react-native/Libraries/Network/FormData');
}

if (typeof globalThis.Headers === 'undefined') {
  // whatwg-fetch is a react-native dependency; expo/src/winter asserts that
  // globalThis.Headers exists before it installs its own fetch.
  const { Headers, Request, Response, fetch } = require('whatwg-fetch');
  globalThis.Headers = Headers;
  globalThis.Request = globalThis.Request ?? Request;
  globalThis.Response = globalThis.Response ?? Response;
  globalThis.fetch = globalThis.fetch ?? fetch;
}

if (typeof globalThis.structuredClone === 'undefined') {
  // Node 16 lacks structuredClone (added in 17). expo/src/winter installs a
  // lazy @ungap fallback, but keep a global for any direct test usage.
  globalThis.structuredClone = (value) => JSON.parse(JSON.stringify(value));
}
