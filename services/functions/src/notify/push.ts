import { Expo, type ExpoPushMessage } from 'expo-server-sdk';
import { COL, db, FieldValue } from '../lib/firestore';
import { log } from '../lib/logger';

let expo: Expo | undefined;
function getExpo(): Expo {
  if (!expo) expo = new Expo();
  return expo;
}

/**
 * Send a push notification via Expo Push to all of a user's devices.
 * Invalid tokens (uninstalled devices) are pruned from the user doc.
 */
export async function sendPush(args: {
  uid: string;
  tokens: string[];
  title: string;
  body: string;
  /** Deep-link payload: the app routes to this change on tap. */
  changeId: string;
}): Promise<'sent' | 'failed' | 'skipped'> {
  const valid = args.tokens.filter((t) => Expo.isExpoPushToken(t));
  if (valid.length === 0) return 'skipped';

  const messages: ExpoPushMessage[] = valid.map((to) => ({
    to,
    title: args.title,
    body: args.body,
    sound: 'default',
    data: { url: `/change/${args.changeId}` },
  }));

  try {
    const tickets = await getExpo().sendPushNotificationsAsync(messages);
    const deadTokens: string[] = [];
    tickets.forEach((ticket, i) => {
      if (ticket.status === 'error') {
        log.warn('push ticket error', { uid: args.uid, error: ticket.message });
        if (ticket.details?.error === 'DeviceNotRegistered') {
          deadTokens.push(valid[i]!);
        }
      }
    });
    if (deadTokens.length > 0) {
      await db
        .collection(COL.users)
        .doc(args.uid)
        .update({ pushTokens: FieldValue.arrayRemove(...deadTokens) });
    }
    return tickets.some((t) => t.status === 'ok') ? 'sent' : 'failed';
  } catch (err) {
    log.error('push send failed', { uid: args.uid, err: String(err) });
    return 'failed';
  }
}
