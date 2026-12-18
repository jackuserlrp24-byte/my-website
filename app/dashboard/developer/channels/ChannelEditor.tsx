'use client';

import { useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/portal-types';
import { updateChannel } from './actions';

export interface ChannelRow {
  id: string;
  name: string;
  discord_channel_id: string;
  description: string | null;
}

const inputClass =
  'w-full bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2] select-text';

/** Drop this in next to each channel in the developer panel: <ChannelEditor channel={c} /> */
export default function ChannelEditor({ channel }: { channel: ChannelRow }) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<ActionResult | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => { setOpen(!open); setResult(null); }}
        className="self-start px-2.5 py-1 border border-neutral-700 hover:bg-neutral-800 text-neutral-300 text-[10px] font-mono uppercase tracking-wider cursor-pointer"
      >
        {open ? 'Cancel' : 'Edit'}
      </button>

      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            startTransition(async () => {
              const r = await updateChannel(channel.id, fd);
              setResult(r);
              if (r.ok) setOpen(false);
            });
          }}
          className="grid grid-cols-1 md:grid-cols-2 gap-3"
        >
          <input name="name" required maxLength={80} defaultValue={channel.name} placeholder="Channel name" className={inputClass} />
          <input name="discordChannelId" required inputMode="numeric" pattern="\d{17,20}" defaultValue={channel.discord_channel_id} placeholder="Discord channel ID" className={inputClass} />
          <input name="description" maxLength={300} defaultValue={channel.description ?? ''} placeholder="Description (optional)" className={`${inputClass} md:col-span-2`} />
          <div className="md:col-span-2 flex justify-end">
            <button type="submit" disabled={pending} className="px-4 py-2 bg-[#5865F2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-[11px] font-mono uppercase tracking-wider cursor-pointer">
              {pending ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      )}

      {result && (
        <div className={`border p-2 text-xs font-mono ${result.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'}`}>
          {result.message}
        </div>
      )}
    </div>
  );
}
