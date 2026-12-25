import { supabaseAdmin } from '@/lib/portal';
import { editMessage, postMessage, sendDm } from '@/lib/discord';
import { londonLocalToUtc, londonToday } from '@/lib/london-time';

export const TODO_CHANNEL_ID = '1585726852037615616';
export const TODO_DM_USER_ID = '1086668007180341377';
export const CATEGORIES = { script: 'Script idea', fix: 'Fix' } as const;
export const PRIORITIES = { high: 'High', medium: 'Medium', low: 'Low' } as const;
const DOT = { high: '🔴', medium: '🟠', low: '🟢' } as const;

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
const line = (t: Todo) => `${DOT[t.priority]} ${t.title} (${CATEGORIES[t.category]})`;

/** Open items first by priority then age. */
async function read(): Promise<Todo[]> {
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

/** Keeps one list message in the to-do channel up to date. */
export async function syncBoard() {
  const todos = await read();
  const open = todos.filter((t) => !t.done_at);
  const done = todos.filter((t) => t.done_at);
  const block = (name: string, rows: string[]) => `**${name}**\n${rows.join('\n') || 'Nothing here'}`;
  const description = [
    ...Object.entries(PRIORITIES).map(([k, label]) => block(`${label} priority`, open.filter((t) => t.priority === k).map(line))),
    block('Done (clears at 12am)', done.map((t) => `~~${t.title}~~`)),
  ].join('\n\n').slice(0, 4000);
  const payload = {
    embeds: [{ title: 'Developer to-do list', description, color: 16096779 }],
    components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Add to list', custom_id: 'devtodo_add' }] }],
    allowed_mentions: { parse: [] },
  };
  const { data } = await supabaseAdmin.from('dev_todo_board').select('message_id').eq('id', 1).maybeSingle();
  if (data && (await editMessage(TODO_CHANNEL_ID, data.message_id, payload))) return;
  const id = await postMessage(TODO_CHANNEL_ID, payload);
  if (id) await supabaseAdmin.from('dev_todo_board').upsert({ id: 1, message_id: id });
}

async function notify(heading: string) {
  const open = (await read()).filter((t) => !t.done_at);
  const next = open.slice(0, 3).map(line).join('\n') || 'Your list is clear.';
  await sendDm(TODO_DM_USER_ID, {
    content: `${heading}\n\n**Next up (${open.length} open):**\n${next}`.slice(0, 1900),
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
  await notify(`📝 **Added by ${by}:** ${line(data as Todo)}${details ? `\n${details.slice(0, 1000)}` : ''}`);
}

export async function setDone(id: string, done: boolean) {
  const { data, error } = await supabaseAdmin
    .from('dev_todos')
    .update({ done_at: done ? new Date().toISOString() : null })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  await syncBoard();
  if (done) await notify(`✅ **Done:** ~~${(data as Todo).title}~~`);
}

export async function removeTodo(id: string) {
  const { error } = await supabaseAdmin.from('dev_todos').delete().eq('id', id);
  if (error) throw new Error(error.message);
  await syncBoard();
}
