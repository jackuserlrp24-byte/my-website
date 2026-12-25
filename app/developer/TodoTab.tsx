'use client';

import { useEffect, useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/portal-types';
import type { Todo } from '@/lib/dev-todo';
import { completeTodo, createTodo, deleteTodo, getTodos } from './todo-actions';

const input = 'w-full bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2] select-text';
const button = 'px-3 py-1.5 border border-neutral-700 hover:bg-neutral-800 disabled:opacity-40 text-xs text-neutral-300 cursor-pointer';
const PRIORITY = [['high', 'High priority', 'border-l-red-500'], ['medium', 'Medium priority', 'border-l-amber-500'], ['low', 'Low priority', 'border-l-emerald-500']] as const;
const EXTRAS = [['does', 'What should it do?'], ['props', 'Props'], ['anims', 'Animations'], ['notes', 'Anything else']] as const;
const blank = { title: '', category: '', priority: '', does: '', props: '', anims: '', notes: '' };

export default function TodoTab({ onResult }: { onResult: (r: ActionResult) => void }) {
  const [todos, setTodos] = useState<Todo[] | null>(null);
  const [f, setF] = useState(blank);
  const [more, setMore] = useState(false);
  const [busy, start] = useTransition();
  const fail = (why: string) => onResult({ ok: false, message: `Could not load the list: ${why}` });
  const load = () => getTodos().then((r) => ('todos' in r ? setTodos(r.todos) : fail(r.error))).catch((e) => fail(e.message));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      onResult(r);
      if (r.ok) after?.();
      await load();
    });

  const add = () => {
    const details = f.category === 'script'
      ? EXTRAS.filter(([k]) => f[k].trim()).map(([k, label]) => `${label}: ${f[k].trim()}`).join('\n')
      : f.notes;
    run(() => createTodo({ title: f.title, category: f.category, priority: f.priority, details }), () => { setF(blank); setMore(false); });
  };

  const row = (t: Todo, edge: string) => (
    <li key={t.id} className={`flex items-start gap-3 border-l-2 ${edge} bg-neutral-950 p-3`}>
      <input type="checkbox" checked={!!t.done_at} disabled={busy} aria-label={`Complete ${t.title}`}
        onChange={(e) => run(() => completeTodo(t.id, e.target.checked))} className="mt-0.5 cursor-pointer" />
      <div className="flex-1 min-w-0 select-text">
        <p className={`text-sm break-words ${t.done_at ? 'line-through text-neutral-500' : 'text-neutral-100'}`}>{t.title}</p>
        <p className="text-[11px] text-neutral-500">{t.category === 'script' ? 'Script idea' : 'Fix'}, added by {t.added_by}</p>
        {t.details && <p className="mt-1 text-xs text-neutral-400 whitespace-pre-wrap break-words">{t.details}</p>}
      </div>
      <button type="button" disabled={busy} className={button} onClick={() => confirm(`Delete "${t.title}"?`) && run(() => deleteTodo(t.id))}>Delete</button>
    </li>
  );

  const section = (heading: string, items: Todo[], edge: string) => (
    <section key={heading} className="bg-neutral-900 border border-neutral-800 p-4 space-y-2">
      <h3 className="text-sm font-bold text-neutral-200">{heading} ({items.length})</h3>
      <ul className="space-y-2">{items.map((t) => row(t, edge))}</ul>
    </section>
  );

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={(e) => { e.preventDefault(); add(); }} className="bg-neutral-900 border border-neutral-800 p-4 grid gap-3 md:grid-cols-2">
        <input required maxLength={150} placeholder="What needs doing?" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} className={`${input} md:col-span-2`} />
        <select required aria-label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={input}>
          <option value="">Which category?</option><option value="script">Script idea</option><option value="fix">Fix</option>
        </select>
        <select required aria-label="Priority" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} className={input}>
          <option value="">How urgent?</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
        </select>
        {f.category === 'script' && (
          <button type="button" className={`${button} justify-self-start`} onClick={() => setMore(!more)}>{more ? 'Hide detail' : 'Add more detail'}</button>
        )}
        {f.category === 'script' && more && EXTRAS.map(([k, label]) => (
          <textarea key={k} rows={2} maxLength={700} placeholder={label} aria-label={label} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={`${input} md:col-span-2`} />
        ))}
        {f.category === 'fix' && <textarea rows={2} maxLength={2000} placeholder="Details (optional)" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={`${input} md:col-span-2`} />}
        <button disabled={busy} className="md:col-span-2 justify-self-end px-4 py-2 bg-[#5865F2] hover:bg-[#4752c4] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer">Add to list</button>
      </form>
      {!todos ? <p className="text-xs text-neutral-500">Loading list...</p> : (
        <>
          {PRIORITY.map(([k, label, edge]) => section(label, todos.filter((t) => !t.done_at && t.priority === k), edge))}
          {section('Done (clears at 12am)', todos.filter((t) => t.done_at), 'border-l-neutral-700')}
        </>
      )}
    </div>
  );
}
