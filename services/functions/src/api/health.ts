import { onRequest } from 'firebase-functions/v2/https';
import { REGION } from '../config';

export const health = onRequest({ region: REGION }, (_req, res) => {
  res.status(200).json({ ok: true, service: 'affects-you', at: new Date().toISOString() });
});
