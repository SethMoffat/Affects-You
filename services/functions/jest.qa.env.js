/**
 * Environment for the QA simulation. HARD SAFETY GATE: refuses to run unless
 * the Firestore emulator host is present, so this can never touch production
 * data or paid APIs no matter how it is invoked.
 */
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error(
    'QA simulation requires the Firestore emulator. Run via:\n' +
      '  npx firebase emulators:exec --only firestore,storage,pubsub --project demo-affects-qa ' +
      '"npx jest --config jest.qa.config.js --runInBand"',
  );
}

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-affects-qa';
if (!process.env.GCLOUD_PROJECT.startsWith('demo-')) {
  throw new Error('QA simulation must run against a demo- project id.');
}

// Default bucket for the Storage emulator (snapshot text).
process.env.FIREBASE_CONFIG =
  process.env.FIREBASE_CONFIG ||
  JSON.stringify({
    projectId: process.env.GCLOUD_PROJECT,
    storageBucket: `${process.env.GCLOUD_PROJECT}.appspot.com`,
  });
process.env.FIREBASE_STORAGE_EMULATOR_HOST =
  process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
process.env.PUBSUB_EMULATOR_HOST = process.env.PUBSUB_EMULATOR_HOST || '127.0.0.1:8085';

// Function params — never real secrets; the fake Gemini intercepts all calls.
process.env.GEMINI_API_KEY = 'qa-fake-key';
process.env.RESEND_API_KEY = 're_qa_fake';
process.env.TOKEN_ENCRYPTION_KEY = 'qa-unused';
process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'qa-unused';
process.env.GEMINI_EXTRACTION_MODEL = 'qa-fake-model';
process.env.GEMINI_RADAR_MODEL = 'qa-fake-model';
