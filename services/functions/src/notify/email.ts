import { Resend } from 'resend';
import type { PolicyChange } from '@affects-you/shared';
import { log } from '../lib/logger';

let resend: Resend | undefined;
function getResend(apiKey: string): Resend {
  if (!resend) resend = new Resend(apiKey);
  return resend;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Minimal, calm transactional email. No tracking pixels, no noise. */
export function changeEmailHtml(args: { change: PolicyChange; appUrl: string }): string {
  const { change } = args;
  const link = `${args.appUrl.replace(/\/$/, '')}/change/${change.id}`;
  const excerptRows = change.excerpts
    .slice(0, 2)
    .map((e) => {
      const before = e.before
        ? `<p style="font-size:13px;line-height:1.5;color:#8a5a52;background:#faf1ef;border-radius:8px;padding:10px 12px;margin:0 0 6px;">Before: ${escapeHtml(e.before)}</p>`
        : '';
      const after = e.after
        ? `<p style="font-size:13px;line-height:1.5;color:#3d6b50;background:#eef6f0;border-radius:8px;padding:10px 12px;margin:0 0 12px;">Now: ${escapeHtml(e.after)}</p>`
        : '';
      return before + after;
    })
    .join('');

  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#fbfbf9;font-family:-apple-system,'Segoe UI',Roboto,sans-serif;color:#191c1f;">
    <div style="max-width:520px;margin:0 auto;padding:32px 20px;">
      <p style="font-size:13px;letter-spacing:0.06em;color:#14635b;font-weight:600;margin:0 0 16px;">AFFECTS YOU</p>
      <div style="background:#ffffff;border:1px solid #e6e6e0;border-radius:14px;padding:24px;">
        <h1 style="font-size:20px;line-height:1.3;margin:0 0 8px;">${escapeHtml(change.serviceName)} changed its ${escapeHtml(change.policyKind)}</h1>
        <p style="font-size:15px;line-height:1.5;color:#3a4046;margin:0 0 16px;">${escapeHtml(change.whatChanged)}</p>
        ${
          change.whyItMatters
            ? `<p style="font-size:14px;line-height:1.5;margin:0 0 6px;"><strong>Why you might care</strong></p>
        <p style="font-size:14px;line-height:1.5;color:#5d646d;margin:0 0 16px;">${escapeHtml(change.whyItMatters)}</p>`
            : ''
        }
        ${excerptRows}
        <a href="${link}" style="display:inline-block;background:#14635b;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:10px;">See the change</a>
      </div>
      <p style="font-size:12px;color:#8a9099;margin:16px 4px;">
        You're receiving this because Affects You watches ${escapeHtml(change.serviceName)} for you.
        Change how we notify you in the app's Settings.
      </p>
    </div>
  </body>
</html>`;
}

export async function sendChangeEmail(args: {
  apiKey: string;
  from: string;
  to: string;
  appUrl: string;
  change: PolicyChange;
}): Promise<'sent' | 'failed'> {
  try {
    const { error } = await getResend(args.apiKey).emails.send({
      from: args.from,
      to: args.to,
      subject: `${args.change.serviceName} changed its ${args.change.policyKind}`,
      html: changeEmailHtml({ change: args.change, appUrl: args.appUrl }),
    });
    if (error) {
      log.error('change email rejected', { error: String(error.message ?? error) });
      return 'failed';
    }
    return 'sent';
  } catch (err) {
    log.error('change email failed', { err: String(err) });
    return 'failed';
  }
}
