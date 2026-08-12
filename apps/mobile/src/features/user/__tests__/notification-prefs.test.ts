import {
  NOTIF_CHOICES,
  notifChoiceToPrefs,
  prefsToNotifChoice,
  type NotifChoice,
} from '../notification-prefs';

describe('notifChoiceToPrefs', () => {
  it('maps each choice onto the stored prefs', () => {
    expect(notifChoiceToPrefs('both')).toEqual({ push: true, email: true });
    expect(notifChoiceToPrefs('push')).toEqual({ push: true, email: false });
    expect(notifChoiceToPrefs('email')).toEqual({ push: false, email: true });
    expect(notifChoiceToPrefs('none')).toEqual({ push: false, email: false });
  });
});

describe('prefsToNotifChoice', () => {
  it('maps stored prefs back onto the choice', () => {
    expect(prefsToNotifChoice({ push: true, email: true })).toBe('both');
    expect(prefsToNotifChoice({ push: true, email: false })).toBe('push');
    expect(prefsToNotifChoice({ push: false, email: true })).toBe('email');
    expect(prefsToNotifChoice({ push: false, email: false })).toBe('none');
  });

  it('treats missing prefs as the schema defaults (both on)', () => {
    expect(prefsToNotifChoice(undefined)).toBe('both');
    expect(prefsToNotifChoice({})).toBe('both');
    expect(prefsToNotifChoice({ push: false })).toBe('email');
    expect(prefsToNotifChoice({ email: false })).toBe('push');
  });

  it('round-trips every choice', () => {
    for (const choice of NOTIF_CHOICES as NotifChoice[]) {
      expect(prefsToNotifChoice(notifChoiceToPrefs(choice))).toBe(choice);
    }
  });
});
