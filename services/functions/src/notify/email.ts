import { Resend } from 'resend';
import { log } from '../lib/logger';

let resend: Resend | undefined;
function getResend(apiKey: string): Resend {
  if (!resend) resend = new Resend(apiKey);
  return resend;
}

/** Minimal, calm transactional email. No tracking pixels, no noise. */
export function alertEmailHtml(args: {
  title: string;
  body: string;
  reason: string;
  consequence: string;
  appUrl: string;
  alertId: string;
}): string {
  const link = `${args.appUrl.replace(/\/$/, '')}/alert/${args.alertId}`;
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#fbfbf9;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;color:#191c1f;">
    <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
      <p style="font-size:13px;letter-spacing:0.06em;color:#14635b;font-weight:600;margin:0 0 16px;">AFFECTS YOU</p>
      <div style="background:#ffffff;border:1px solid #e6e6e0;border-radius:14px;padding:24px;">
        <h1 style="font-size:20px;line-height:1.3;margin:0 0 8px;">${escapeHtml(args.title)}</h1>
        <p style="font-size:15px;line-height:1.5;color:#5d646d;margin:0 0 16px;">${escapeHtml(args.body)}</p>
        <p style="font-size:14px;line-height:1.5;margin:0 0 6px;"><strong>Why this affects you</strong></p>
        <p style="font-size:14px;line-height:1.5;color:#5d646d;margin:0 0 16px;">${escapeHtml(args.reason)}</p>
        <p style="font-size:14px;line-height:1.5;margin:0 0 20px;">${escapeHtml(args.consequence)}</p>
        <a href="${link}" style="display:inline-block;background:#14635b;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:10px;">See the details</a>
      </div>
      <p style="font-size:12px;color:#8a9099;margin:16px 4px;">
        You're receiving this because Affects You watches this service for you.
        Manage notifications in the app's Settings.
      </p>
    </div>
  </body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendAlertEmail(args: {
  apiKey: string;
  from: string;
  to: string;
  title: string;
  body: string;
  reason: string;
  consequence: string;
  appUrl: string;
  alertId: string;
}): Promise<'sent' | 'failed'> {
  try {
    const { error } = await getResend(args.apiKey).emails.send({
      from: args.from,
      to: args.to,
      subject: args.title,
      html: alertEmailHtml(args),
    });
    if (error) {
      log.error('alert email rejected', { error: String(error.message ?? error) });
      return 'failed';
    }
    return 'sent';
  } catch (err) {
    log.error('alert email failed', { err: String(err) });
    return 'failed';
  }
}
