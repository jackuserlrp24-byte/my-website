'use server';

import { getPortalUser } from '@/lib/portal';
import { addTodo, listTodos, removeTodo, setDone, type Todo } from '@/lib/dev-todo';
import type { ActionResult } from '@/lib/portal-types';

async function developer() {
  const user = await getPortalUser();
  if (!user?.isDeveloper) throw new Error('Only founders and developers can do this.');
  return user;
}

async function run(fn: (name: string) => Promise<void>, message: string): Promise<ActionResult> {
  try {
    await fn((await developer()).name);
    return { ok: true, message };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function getTodos(): Promise<{ todos: Todo[] } | { error: string }> {
  try {
    await developer();
    return { todos: await listTodos() };
  } catch (e) {
    console.error('To-do list failed to load:', e);
    return { error: (e as Error).message };
  }
}
export async function createTodo(input: { title: string; category: string; priority: string; details: string }) {
  return run((name) => addTodo(input, name), 'Added to the list.');
}
export async function completeTodo(id: string, done: boolean) {
  return run(async () => { await setDone(id, done); }, done ? 'Moved to Done.' : 'Moved back to the list.');
}
export async function deleteTodo(id: string) {
  return run(() => removeTodo(id), 'Deleted.');
}

const API = 'https://discord.com/api/v10';
async function discord(path: string, body?: object) {
  const res = await fetch(`${API}/guilds/${process.env.DISCORD_GUILD_ID}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Discord refused (${res.status}). Check the bot has Manage Channels and can see that category.`);
  return res.json();
}

export async function getCategories(): Promise<{ id: string; name: string }[]> {
  await developer();
  const all: { id: string; name: string; type: number; position: number }[] = await discord('/channels');
  return all.filter((c) => c.type === 4).sort((a, b) => a.position - b.position).map(({ id, name }) => ({ id, name }));
}

/** kind: 0 text, 2 voice, 4 category. A new channel takes the category's permissions. */
export async function createChannel(name: string, kind: 0 | 2 | 4, parentId: string) {
  return run(async () => {
    if (![0, 2, 4].includes(kind)) throw new Error('Unknown channel type.');
    if (!name.trim() || name.length > 100) throw new Error('Enter a name (100 characters max).');
    if (kind !== 4 && !parentId) throw new Error('Pick a category.');
    await discord('/channels', { name: name.trim(), type: kind, ...(kind !== 4 ? { parent_id: parentId } : {}) });
  }, `Created ${name.trim()}.`);
}
