import type { NotificationPrefs } from '@affects-you/shared';

/** UI-facing notification choice — one chip per combination. */
export type NotifChoice = 'both' | 'push' | 'email' | 'none';

export const NOTIF_CHOICES: readonly NotifChoice[] = ['both', 'push', 'email', 'none'];

/** Map a picker choice onto the stored {push, email} prefs. */
export function notifChoiceToPrefs(choice: NotifChoice): NotificationPrefs {
  return {
    push: choice === 'both' || choice === 'push',
    email: choice === 'both' || choice === 'email',
  };
}

/**
 * Map stored prefs back onto the picker choice. Missing prefs mean the
 * schema defaults (both on), matching how the backend provisions users.
 */
export function prefsToNotifChoice(
  prefs: Partial<Pick<NotificationPrefs, 'push' | 'email'>> | undefined,
): NotifChoice {
  const push = prefs?.push ?? true;
  const email = prefs?.email ?? true;
  if (push && email) return 'both';
  if (push) return 'push';
  if (email) return 'email';
  return 'none';
}
