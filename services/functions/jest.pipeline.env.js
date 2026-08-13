/**
 * Safety gate for the pipeline e2e tests: refuses to run outside the
 * emulator, so these can never write to production no matter how invoked.
 */
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error(
    'Pipeline e2e tests require the Firestore emulator. Run via:\n' +
      '  firebase emulators:exec --only firestore --project demo-affects-pipeline ' +
      '"jest --config jest.pipeline.config.js --runInBand"',
  );
}

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'demo-affects-pipeline';
if (!process.env.GCLOUD_PROJECT.startsWith('demo-')) {
  throw new Error('Pipeline e2e tests must run against a demo- project id.');
}

process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: process.env.GCLOUD_PROJECT,
  storageBucket: `${process.env.GCLOUD_PROJECT}.appspot.com`,
});

// Never real credentials — every outbound service is mocked in the suite.
process.env.GEMINI_API_KEY = 'pipeline-fake-key';
process.env.RESEND_API_KEY = 're_pipeline_fake';
process.env.TOKEN_ENCRYPTION_KEY = 'pipeline-unused';
process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'pipeline-unused';
