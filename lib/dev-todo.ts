import { supabaseAdmin } from '@/lib/portal';
import { editMessage, postMessage, sendDm } from '@/lib/discord';
import { ICONS } from '@/lib/dev-todo-icons';
import { londonLocalToUtc, londonToday } from '@/lib/london-time';

export const TODO_CHANNEL_ID = '1585726852037615616';
export const TODO_DM_USER_ID = '1086668007180341377';
export const CATEGORIES = { script: 'Script idea', fix: 'Fix' } as const;
export const PRIORITIES = { high: 'High', medium: 'Medium', low: 'Low' } as const;

export interface Todo {
  id: string;
  title: string;
  category: keyof typeof CATEGORIES;
  priority: keyof typeof PRIORITIES;
  details: string | null;
  added_by: string | null;
  created_at: string;
  done_at: string | null;
}

const rank = { high: 0, medium: 1, low: 2 };

/** Open items first by priority then age. */
export async function read(): Promise<Todo[]> {
  const { data, error } = await supabaseAdmin.from('dev_todos').select('*').order('created_at');
  if (error) throw new Error(error.message);
  return (data as Todo[]).sort((a, b) => rank[a.priority] - rank[b.priority]);
}

/** Removes anything completed before 12am today (UK time). */
export async function wipeDone() {
  const midnight = londonLocalToUtc(londonToday(), '00:00').toISOString();
  const { data } = await supabaseAdmin.from('dev_todos').delete().lt('done_at', midnight).select('id');
  if (data?.length) await syncBoard();
}

export async function listTodos() {
  await wipeDone();
  return read();
}

/** Uploads any missing icons to the bot once, then returns the text that shows each one. */
let emojiCache: Record<keyof typeof ICONS, string> | null = null;
export async function emojis() {
  if (emojiCache) return emojiCache;
  const out = { code: '</>', high: '🔴', medium: '🟠', low: '⚪', done: '✅' } as Record<keyof typeof ICONS, string>;
  try {
    const headers = { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' };
    const api = 'https://discord.com/api/v10';
    const app = await fetch(`${api}/applications/@me`, { headers, cache: 'no-store' });
    if (!app.ok) throw new Error(`app lookup ${app.status}`);
    const url = `${api}/applications/${(await app.json()).id}/emojis`;
    const list = await fetch(url, { headers, cache: 'no-store' });
    if (!list.ok) throw new Error(`emoji list ${list.status}`);
    const have: { id: string; name: string }[] = (await list.json()).items;
    let complete = true;
    for (const key of Object.keys(ICONS) as (keyof typeof ICONS)[]) {
      const name = `todo_${key}`;
      let e = have.find((x) => x.name === name);
      if (!e) {
        const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ name, image: `data:image/png;base64,${ICONS[key]}` }) });
        if (res.ok) e = await res.json();
        else complete = false;
      }
      if (e) out[key] = `<:${name}:${e.id}>`;
    }
    if (complete) emojiCache = out;
  } catch (err) {
    console.error('To-do icons unavailable:', err);
  }
  return out;
}

/** Keeps one list message in the to-do channel up to date. */
export async function syncBoard() {
  const todos = await read();
  const icon = await emojis();
  const open = todos.filter((t) => !t.done_at);
  const done = todos.filter((t) => t.done_at);
  const sections = Object.entries(PRIORITIES).map(([k, label]) => {
    const rows = open.filter((t) => t.priority === k).map((t) => `> ${t.title} \`${t.category === 'script' ? 'idea' : 'fix'}\``);
    return `${icon[k as Todo['priority']]} **${label}**\n${rows.join('\n') || '> Nothing here'}`;
  });
  const description = [
    `-# ${icon.code}  dev-tasks • done tasks clear 12am\n### Developer to-do list`,
    ...sections,
    `${icon.done} Done (clears 12am): ${done.map((t) => `~~${t.title}~~`).join(', ') || 'nothing yet'}`,
  ].join('\n').slice(0, 4000);
  const payload = {
    embeds: [{ description, color: 0x5865f2 }],
    components: [{ type: 1, components: [
      { type: 2, style: 1, label: 'Add to list', custom_id: 'devtodo_add' },
      { type: 2, style: 2, label: 'Mark done', custom_id: 'devtodo_done' },
    ] }],
    allowed_mentions: { parse: [] },
  };
  const { data } = await supabaseAdmin.from('dev_todo_board').select('message_id').eq('id', 1).maybeSingle();
  if (data && (await editMessage(TODO_CHANNEL_ID, data.message_id, payload))) return;
  const id = await postMessage(TODO_CHANNEL_ID, payload);
  if (id) await supabaseAdmin.from('dev_todo_board').upsert({ id: 1, message_id: id });
}

const PANEL_URL = `${process.env.CO_PORTAL_URL || 'https://www.centraloperationsportal.com'}/developer`;
const COLOR = { high: 0xed4245, medium: 0xf0b232, low: 0x6d6f78 } as const;
const viewPanel = { type: 2, style: 5, label: 'View panel', url: PANEL_URL };

export function doneMessage(t: Todo, icon: Record<keyof typeof ICONS, string>) {
  return {
    embeds: [{ description: `-# ${icon.code}  dev-tasks • completed\n### ${icon.done} Done: ~~${t.title}~~`, color: 0x23a559 }],
    components: [{ type: 1, components: [
      { type: 2, style: 2, label: '✓ Done', custom_id: `devtodo_complete:${t.id}`, disabled: true },
      viewPanel,
    ] }],
    allowed_mentions: { parse: [] },
  };
}

async function dmAdded(t: Todo) {
  const icon = await emojis();
  const details = t.details ? `\n${t.details.slice(0, 3000).split('\n').map((l) => `> ${l}`).join('\n')}` : '';
  await sendDm(TODO_DM_USER_ID, {
    embeds: [{
      description: `-# ${icon.code}  dev-tasks • added by ${t.added_by}\n### ${icon[t.priority]} ${t.title} \`${t.category === 'script' ? 'idea' : 'fix'}\`${details}`.slice(0, 4000),
      color: COLOR[t.priority],
    }],
    components: [{ type: 1, components: [{ type: 2, style: 3, label: '✓ Mark done', custom_id: `devtodo_complete:${t.id}` }, viewPanel] }],
    allowed_mentions: { parse: [] },
  });
}

export async function addTodo(input: { title: string; category: string; priority: string; details?: string }, by: string) {
  const title = input.title.trim().slice(0, 150);
  if (!title || !Object.hasOwn(CATEGORIES, input.category) || !Object.hasOwn(PRIORITIES, input.priority)) {
    throw new Error('Add a title, category and priority.');
  }
  const details = input.details?.trim().slice(0, 3000) || null;
  const { data, error } = await supabaseAdmin
    .from('dev_todos')
    .insert({ title, category: input.category, priority: input.priority, details, added_by: by })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  await syncBoard();
  await dmAdded(data as Todo);
}

/** Returns the item, and only sends the "Done" DM the first time it is completed. */
export async function setDone(id: string, done: boolean): Promise<Todo> {
  let query = supabaseAdmin.from('dev_todos').update({ done_at: done ? new Date().toISOString() : null }).eq('id', id);
  if (done) query = query.is('done_at', null);
  const { data, error } = await query.select('*').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const existing = (await read()).find((x) => x.id === id);
    if (!existing) throw new Error('That item is no longer on the list.');
    return existing;
  }
  await syncBoard();
  if (done) await sendDm(TODO_DM_USER_ID, doneMessage(data as Todo, await emojis()));
  return data as Todo;
}

export async function removeTodo(id: string) {
  const { error } = await supabaseAdmin.from('dev_todos').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await syncBoard();
}
