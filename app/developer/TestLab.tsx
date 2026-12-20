'use client';

import { useState, useTransition } from 'react';
import { postTestMetLoaLog, postTestStaffLoa, runDiagnostics, runPatrolReminderTest, sendTestLog, sendTestLoaDm, sendTestPatrolReminder, type TestResult } from './test-actions';

interface Entry extends TestResult {
  at: string;
  label: string;
}

const btn = 'px-4 py-2 bg-[#5865F2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-[11px] font-mono font-semibold uppercase tracking-wider cursor-pointer text-left';

export default function TestLab({ defaultChannelId }: { defaultChannelId: string }) {
  const [channelId, setChannelId] = useState(defaultChannelId);
  const [log, setLog] = useState<Entry[]>([]);
  const [pending, startTransition] = useTransition();

  function run(label: string, fn: () => Promise<TestResult>) {
    startTransition(async () => {
      const r = await fn();
      setLog((l) => [{ ...r, label, at: new Date().toLocaleTimeString('en-GB', { timeZone: 'Europe/London' }) }, ...l].slice(0, 50));
    });
  }

  const tests: { label: string; hint: string; fn: () => Promise<TestResult> }[] = [
    { label: 'Run diagnostics', hint: 'Checks env vars, the bot token, DMs to you and posting in the test channel. Start here.', fn: () => runDiagnostics(channelId) },
    { label: 'DM me: staff LOA accepted', hint: 'Accepted DM with the End LOA button.', fn: () => sendTestLoaDm('staff-accepted', channelId) },
    { label: 'DM me: staff LOA declined', hint: 'Declined DM.', fn: () => sendTestLoaDm('staff-declined', channelId) },
    { label: 'DM me: command LOA approved', hint: 'Press its button: it should answer "That LOA no longer exists" (proves the route works).', fn: () => sendTestLoaDm('command-approved', channelId) },
    { label: 'Post test staff LOA request', hint: 'Posts Accept / Decline buttons in the test channel. Deciding it DMs you.', fn: () => postTestStaffLoa(channelId) },
    { label: 'Post test Met LOA log', hint: 'A sample Met Command LOA log entry (same layout as the real one).', fn: () => postTestMetLoaLog(channelId) },
    { label: 'Send test log', hint: 'Posts a test error to the dev log channel (and a note to the test channel).', fn: () => sendTestLog(channelId) },
    { label: 'Post test patrol reminder', hint: 'The real 5 minute reminder with @everyone, in the test channel.', fn: () => sendTestPatrolReminder(channelId) },
    { label: 'Run patrol reminders now', hint: 'Runs the real patrol reminder job and shows what it found.', fn: () => runPatrolReminderTest() },
  ];

  return (
    <div className="flex flex-col gap-6">
      <section className="bg-neutral-900 border border-neutral-800 p-5 space-y-3">
        <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Test channel</h3>
        <p className="text-[11px] text-neutral-500">
          A private Discord channel for test posts. Paste its ID here, or set <span className="font-mono text-neutral-400">PORTAL_DEV_TEST_CHANNEL_ID</span> so it is filled in for you. The bot needs View, Send Messages and Embed Links there.
        </p>
        <input
          value={channelId}
          onChange={(e) => setChannelId(e.target.value.trim())}
          inputMode="numeric"
          placeholder="Discord channel ID"
          className="w-full bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2] select-text font-mono"
        />
      </section>

      <section className="bg-neutral-900 border border-neutral-800 p-5 space-y-3">
        <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Tests</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {tests.map((t) => (
            <div key={t.label} className="flex flex-col gap-1.5">
              <button disabled={pending} onClick={() => run(t.label, t.fn)} className={btn}>{t.label}</button>
              <p className="text-[11px] text-neutral-500">{t.hint}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-neutral-900 border border-neutral-800 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Results log</h3>
          {log.length > 0 && <button onClick={() => setLog([])} className="text-[10px] font-mono uppercase tracking-wider text-neutral-500 hover:text-neutral-300 cursor-pointer">Clear</button>}
        </div>
        {pending && <p className="text-xs font-mono text-neutral-500">Running...</p>}
        {log.length === 0 && !pending && <p className="text-xs font-mono text-neutral-500">Nothing run yet.</p>}
        <div className="flex flex-col gap-2">
          {log.map((e, i) => (
            <div key={i} className={`border p-3 text-xs font-mono ${e.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
              <div className="flex justify-between gap-2"><span className="font-bold">{e.label}</span><span className="opacity-60">{e.at}</span></div>
              <p className="mt-1">{e.message}</p>
              {e.lines && e.lines.length > 0 && <pre className="mt-2 whitespace-pre-wrap select-text opacity-90">{e.lines.join('\n')}</pre>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
