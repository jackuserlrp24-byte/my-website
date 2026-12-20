import { postMessage } from '@/lib/discord';

/** Portal dev logs channel. Errors from the Discord button handler land here, so you never need the host's log viewer. */
export const DEV_LOG_CHANNEL_ID = process.env.PORTAL_DEV_LOG_CHANNEL_ID || '1571300231021203476';

const recent = new Map<string, number>(); // same error is only posted once a minute per server instance

/**
 * Posts an error / warning to the dev logs channel. Never throws and never pings anyone.
 * Call it from after(() => ...) when you are in the middle of answering Discord (3 second limit).
 */
export async function reportError(where: string, err: unknown, extra?: Record<string, unknown>, level: 'error' | 'warning' = 'error') {
  try {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : typeof err === 'string' ? err : JSON.stringify(err ?? 'Unknown');
    const key = `${where}|${message}`.slice(0, 200);
    const now = Date.now();
    if ((recent.get(key) ?? 0) > now - 60_000) return;
    recent.set(key, now);
    if (recent.size > 200) recent.clear();

    const fields = [
      { name: 'Where', value: `\`${where}\``.slice(0, 1000), inline: true },
      { name: 'Time (UK)', value: new Date().toLocaleString('en-GB', { timeZone: 'Europe/London' }), inline: true },
      ...Object.entries(extra ?? {}).slice(0, 8).map(([k, v]) => ({ name: k.slice(0, 250), value: String(v).slice(0, 1000) || '-', inline: false })),
    ];
    const stack = err instanceof Error && err.stack ? `\n\`\`\`\n${err.stack.split('\n').slice(0, 5).join('\n').slice(0, 700)}\n\`\`\`` : '';
    await postMessage(DEV_LOG_CHANNEL_ID, {
      embeds: [
        {
          title: level === 'error' ? 'Portal error' : 'Portal warning',
          description: `${message.slice(0, 1500)}${stack}`.slice(0, 3800),
          color: level === 'error' ? 15548997 : 16705372,
          fields,
          footer: { text: 'Central Operations Portal - dev log' },
          timestamp: new Date().toISOString(),
        },
      ],
      allowed_mentions: { parse: [] },
    });
  } catch (e) {
    console.error('reportError failed:', e);
  }
}

/** Private channel for the Developer panel's Test lab (UIs, staff LOA, Met LOA, patrol reminders). */
export const DEV_TEST_CHANNEL_ID = process.env.PORTAL_DEV_TEST_CHANNEL_ID || '1584227396716863559';
