'use client';

import { useEffect, useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/portal-types';
import { createChannel, getCategories } from './todo-actions';

const input = 'w-full bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2] select-text';

export default function ChannelsTab({ onResult }: { onResult: (r: ActionResult) => void }) {
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<0 | 2 | 4>(0);
  const [parent, setParent] = useState('');
  const [busy, start] = useTransition();
  const load = () => getCategories().then(setCats).catch(() => onResult({ ok: false, message: 'Could not load your Discord categories.' }));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await createChannel(name, kind, parent);
          onResult(r);
          if (r.ok) { setName(''); await load(); }
        });
      }}
      className="bg-neutral-900 border border-neutral-800 p-4 grid gap-3"
    >
      <select aria-label="Type" value={kind} onChange={(e) => setKind(Number(e.target.value) as 0 | 2 | 4)} className={input}>
        <option value={0}>Text channel</option><option value={2}>Voice channel</option><option value={4}>Category</option>
      </select>
      {kind !== 4 && (
        <select required aria-label="Category" value={parent} onChange={(e) => setParent(e.target.value)} className={input}>
          <option value="">Which category?</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      <input required maxLength={100} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className={input} />
      <button disabled={busy} className="justify-self-end px-4 py-2 bg-[#5865F2] hover:bg-[#4752c4] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer">{busy ? 'Creating...' : 'Create'}</button>
    </form>
  );
}
