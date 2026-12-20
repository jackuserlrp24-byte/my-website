'use server';

import { getPortalUser } from '@/lib/portal';
import { postMessage } from '@/lib/discord';
import { reportError, DEV_LOG_CHANNEL_ID } from '@/lib/dev-log';
import { postLoaLog, sendLoaDm } from '@/lib/loa-notify';
import { dmStaffLoa } from '@/lib/staff-loa-interactions';
import { patrolReminderPayload, sendPatrolReminders } from '@/lib/patrol-remind';

export interface TestResult {
  ok: boolean;
  message: string;
  lines?: string[];
}

const DISCORD_ID = /^\d{17,20}$/;
const stamp = (offsetDays: number) => `<t:${Math.floor(Date.now() / 1000) + offsetDays * 86400}:D>`;

async function requireDev() {
  const user = await getPortalUser();
  return user?.isDeveloper ? user : null;
}
const denied: TestResult = { ok: false, message: 'Only founders and developers can use the test lab.' };
const needChannel = (id: string) => (DISCORD_ID.test(id) ? null : ({ ok: false, message: 'Enter the test channel ID first (17-20 digits).' } as TestResult));

/** Checks the Discord setup and reports the REAL error for anything that fails (this is what "no DM" usually comes down to). */
export async function runDiagnostics(channelId: string): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  const lines: string[] = [];
  const flag = (name: string) => `${process.env[name] ? 'OK ' : 'MISSING'} ${name}`;
  lines.push(flag('DISCORD_BOT_TOKEN'), flag('DISCORD_GUILD_ID'), flag('DISCORD_PUBLIC_KEY'), flag('SUPABASE_SERVICE_ROLE_KEY'));

  if (process.env.DISCORD_BOT_TOKEN) {
    try {
      const me = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}` } });
      lines.push(me.ok ? `OK bot token valid (${((await me.json()) as { username?: string }).username ?? 'bot'})` : `FAIL bot token rejected by Discord (HTTP ${me.status})`);
    } catch (e) {
      lines.push(`FAIL could not reach Discord: ${String(e)}`);
    }
  }

  const dm = await sendLoaDm(user.id, { embeds: [{ title: 'Test lab: diagnostics', description: 'If you can read this, the bot can DM you.', color: 5793266 }] });
  lines.push(dm.ok ? 'OK DM to you delivered' : `FAIL DM to you: ${dm.code === 50007 ? 'your DMs are closed (Server settings > Privacy > allow direct messages from server members)' : dm.error ?? 'unknown'}`);

  if (DISCORD_ID.test(channelId)) {
    const post = await postLoaLog(channelId, { embeds: [{ title: 'Test lab: diagnostics', description: 'The bot can post in this channel.', color: 5793266 }] });
    lines.push(post.ok ? 'OK posted in the test channel' : `FAIL posting in the test channel: ${post.error ?? 'unknown'} (bot needs View + Send Messages + Embed Links there)`);
  } else {
    lines.push('SKIP test channel (no valid ID entered)');
  }
  const allOk = lines.every((l) => !l.startsWith('FAIL') && !l.startsWith('MISSING'));
  return { ok: allOk, message: allOk ? 'Everything checks out.' : 'Something needs fixing:', lines };
}

/** DMs YOU a sample of each LOA message so you can see them and press the End button. */
export async function sendTestLoaDm(kind: 'staff-accepted' | 'staff-declined' | 'command-approved', channelId: string): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  const warn = DISCORD_ID.test(channelId) ? channelId : undefined;

  if (kind === 'command-approved') {
    // Same button as a real command LOA. There is no database row behind it, so pressing it should answer "That LOA no longer exists" - which proves the button, the route and the message edit all work.
    const out = await sendLoaDm(user.id, {
      embeds: [{ title: 'Your LOA was approved (TEST)', description: `${stamp(0)} → ${stamp(3)}.\nThis is a test DM. The button has no real LOA behind it.`, color: 5763719 }],
      components: [{ type: 1, components: [{ type: 2, style: 4, label: 'End LOA now', custom_id: 'loa_end:00000000-0000-0000-0000-000000000000' }] }],
    });
    return out.ok ? { ok: true, message: 'Test DM sent. Press its button to test the end-early route.' } : { ok: false, message: `DM failed: ${out.error ?? 'unknown'}${out.code === 50007 ? ' (your DMs are closed)' : ''}` };
  }

  const accepted = kind === 'staff-accepted';
  const ok = await dmStaffLoa(
    user.id,
    accepted,
    accepted
      ? `TEST: your Dev test LOA (${stamp(0)} → ${stamp(3)}) was accepted.\n\nBack early? Press the button.`
      : `TEST: your Dev test LOA (${stamp(0)} → ${stamp(3)}) was declined.`,
    warn,
  );
  return ok ? { ok: true, message: 'Test DM sent.' } : { ok: false, message: 'DM failed. Run diagnostics for the exact reason.' };
}

/** Posts a fake staff LOA request with Accept / Decline in the test channel. Deciding it DMs you the outcome. */
export async function postTestStaffLoa(channelId: string): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  const bad = needChannel(channelId);
  if (bad) return bad;
  const id = await postMessage(channelId, {
    content: 'TEST staff LOA request. Press Accept or Decline: you should get a DM, and the card should update.',
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: 'DEV TEST LOA REQUEST',
        color: 5793266,
        fields: [
          { name: 'Staff member', value: `${user.name} (<@${user.id}>)` },
          { name: 'Division', value: 'Dev test' },
          { name: 'From', value: stamp(0), inline: true },
          { name: 'To', value: stamp(3), inline: true },
          { name: 'Reason', value: 'Testing the LOA buttons and DMs.' },
          { name: 'Status', value: '⏳ Waiting for command to accept' },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
    components: [{ type: 1, components: [
      { type: 2, style: 3, label: 'Accept', custom_id: `staffloa:accept:dev:${user.id}` },
      { type: 2, style: 4, label: 'Decline', custom_id: `staffloa:decline:dev:${user.id}` },
    ] }],
  });
  return id ? { ok: true, message: 'Test request posted. Press Accept or Decline in Discord.' } : { ok: false, message: 'Could not post. Check the channel ID and that the bot can send messages there.' };
}

/** Sends a test error to the dev log channel and a note to the test channel, so you can see where logs land. */
export async function sendTestLog(channelId: string): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  await reportError('developer/test-lab', new Error(`Test error from ${user.name}`), { Note: 'Sent from the Developer panel test lab.' }, 'warning');
  let note = `Sent to the dev log channel (${DEV_LOG_CHANNEL_ID}). Same error is only posted once a minute.`;
  if (DISCORD_ID.test(channelId)) {
    const sent = await postMessage(channelId, { allowed_mentions: { parse: [] }, content: `Test log from ${user.name}.` });
    note += sent ? ' Also posted in the test channel.' : ' Could not post in the test channel.';
  }
  return { ok: true, message: note };
}

/** Runs the real patrol reminder job now and shows what it did. */
export async function runPatrolReminderTest(): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  try {
    const r = await sendPatrolReminders();
    return { ok: !r.error, message: `Checked ${r.checked} patrol(s), sent ${r.sent} reminder DM(s).${r.error ? ` Error: ${r.error}` : ''}`, lines: r.details };
  } catch (e) {
    return { ok: false, message: `Patrol reminder job failed: ${String(e)}` };
  }
}

/** Posts the real patrol reminder message (with @everyone) in the TEST channel, so you can check the ping and the bot's Mention Everyone permission. */
export async function sendTestPatrolReminder(channelId: string): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  const bad = needChannel(channelId);
  if (bad) return bad;
  const id = await postMessage(channelId, patrolReminderPayload('Test Patrol', 'starts in 5 minutes', true));
  return id
    ? { ok: true, message: 'Posted. It should have pinged @everyone in the test channel. If nobody was notified, give the bot "Mention @everyone, @here and All Roles" in the patrol channel.' }
    : { ok: false, message: 'Could not post. Check the channel ID and bot permissions.' };
}

/** Posts a sample Met Command LOA log entry (same layout as the real log) in the test channel. */
export async function postTestMetLoaLog(channelId: string): Promise<TestResult> {
  const user = await requireDev();
  if (!user) return denied;
  const bad = needChannel(channelId);
  if (bad) return bad;
  const out = await postLoaLog(channelId, {
    embeds: [
      {
        title: 'Met Command - LOA approved (TEST)',
        description: `**${user.name}** is on leave. The portal checked and authorised it.\nDiscord name changed to **${user.name} [LOA]**.`,
        color: 5763719,
        fields: [
          { name: 'Met Command', value: `<@${user.id}>\n(\`${user.id}\`)`, inline: true },
          { name: 'Dates', value: `${new Date().toISOString().slice(0, 10)} → ${new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)}`, inline: true },
          { name: 'Reason', value: 'Testing the Met LOA log.', inline: false },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
  });
  return out.ok ? { ok: true, message: 'Sample Met LOA log posted.' } : { ok: false, message: `Could not post: ${out.error ?? 'unknown'}` };
}
