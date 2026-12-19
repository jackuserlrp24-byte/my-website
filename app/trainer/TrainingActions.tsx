'use client';

import { useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/portal-types';
import { cancelTraining, changeTrainingHost, delayTraining, rescheduleTraining } from '@/app/dashboard/trainings/actions';
import { londonToday } from '@/lib/london-time';

const inputClass =
  'w-full bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2]';
const smallBtn =
  'px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider cursor-pointer disabled:opacity-50 border';

type Panel = 'reschedule' | 'delay' | 'host' | 'cancel' | null;

const londonParts = (iso: string) => ({
  date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)),
  time: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)),
});

/** Reschedule / Delay / Swap instructor / Cancel for one upcoming training. Everyone booked on is DMed and the Discord post is edited. */
export default function TrainingActions({
  id,
  title,
  startsAt,
  host,
  onResult,
}: {
  id: string;
  title: string;
  startsAt: string;
  host?: string | null;
  onResult: (r: ActionResult) => void;
}) {
  const initial = londonParts(startsAt);
  const [open, setOpen] = useState<Panel>(null);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [minutes, setMinutes] = useState('15');
  const [reason, setReason] = useState('');
  const [newHost, setNewHost] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pending, startTransition] = useTransition();

  const run = (fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      const r = await fn();
      onResult(r);
      if (r.ok) {
        setOpen(null);
        setReason('');
        setNewHost('');
        setConfirmCancel(false);
      }
    });

  const tab = (key: Exclude<Panel, null>, label: string, tone = 'border-neutral-700 text-neutral-200 hover:bg-neutral-800') => (
    <button
      type="button"
      onClick={() => {
        setOpen(open === key ? null : key);
        setConfirmCancel(false);
      }}
      className={`${smallBtn} ${tone} ${open === key ? 'bg-neutral-800' : ''}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-3 border-t border-neutral-800 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-neutral-400 mr-1">Change this training:</span>
        {tab('reschedule', 'Reschedule')}
        {tab('delay', 'Delay')}
        {tab('host', 'Swap instructor')}
        {tab('cancel', 'Cancel training', 'border-red-500/40 text-red-300 hover:bg-red-500/10')}
      </div>
      {host && <p className="text-[11px] text-neutral-500">Instructor: {host}</p>}

      {open && open !== 'host' && open !== 'delay' && open !== 'cancel' && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">New date (UK)</label>
              <input type="date" min={londonToday()} value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">New start (UK)</label>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inputClass} />
            </div>
          </div>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Reason (optional)" className={inputClass} />
          <button disabled={pending || !date || !time} onClick={() => run(() => rescheduleTraining(id, date, time, reason))} className={`${smallBtn} border-[#5865F2] bg-[#5865F2] text-white hover:bg-[#4752c4]`}>
            {pending ? 'Rescheduling...' : 'Reschedule & notify'}
          </button>
        </div>
      )}

      {open === 'delay' && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Delay by (minutes)</label>
              <input type="number" min={1} max={240} value={minutes} onChange={(e) => setMinutes(e.target.value)} className={inputClass} />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] text-neutral-400 mb-1">Reason (optional)</label>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} className={inputClass} />
            </div>
          </div>
          <button disabled={pending} onClick={() => run(() => delayTraining(id, Number(minutes), reason))} className={`${smallBtn} border-[#5865F2] bg-[#5865F2] text-white hover:bg-[#4752c4]`}>
            {pending ? 'Delaying...' : 'Delay & notify'}
          </button>
        </div>
      )}

      {open === 'host' && (
        <div className="space-y-2">
          <label className="block text-[11px] text-neutral-400 mb-1">New instructor (Discord ID, @mention or name)</label>
          <input value={newHost} onChange={(e) => setNewHost(e.target.value)} maxLength={80} placeholder="e.g. 123456789012345678" className={inputClass} />
          <button disabled={pending || !newHost.trim()} onClick={() => run(() => changeTrainingHost(id, newHost))} className={`${smallBtn} border-[#5865F2] bg-[#5865F2] text-white hover:bg-[#4752c4]`}>
            {pending ? 'Swapping...' : 'Swap instructor & notify'}
          </button>
          <p className="text-[11px] text-neutral-500">Only Gold Command and management can do this.</p>
        </div>
      )}

      {open === 'cancel' && (
        <div className="space-y-2">
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Reason (optional)" className={inputClass} />
          {!confirmCancel ? (
            <button type="button" onClick={() => setConfirmCancel(true)} className={`${smallBtn} border-red-500/40 text-red-300 hover:bg-red-500/10`}>
              Cancel {id}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-red-300">Cancel &quot;{title}&quot; for everyone booked on?</span>
              <button disabled={pending} onClick={() => run(() => cancelTraining(id, reason))} className={`${smallBtn} border-red-600 bg-red-600 text-white hover:bg-red-700`}>
                {pending ? 'Cancelling...' : 'Yes, cancel & notify'}
              </button>
              <button type="button" onClick={() => setConfirmCancel(false)} className={`${smallBtn} border-neutral-700 text-neutral-300 hover:bg-neutral-800`}>
                Keep it
              </button>
            </div>
          )}
          <p className="text-[11px] text-neutral-500">No role ping. The Discord post is marked cancelled and attendees + the instructor get a DM.</p>
        </div>
      )}
    </div>
  );
}
