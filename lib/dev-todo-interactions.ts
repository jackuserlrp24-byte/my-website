import { NextResponse } from 'next/server';
import { DEVELOPER_ROLE_IDS } from '@/lib/portal';
import { TODO_DM_USER_ID, addTodo, doneMessage, emojis, read, setDone } from '@/lib/dev-todo';

const reply = (content: string) => NextResponse.json({ type: 4, data: { content, flags: 64 } });
const select = (id: string, label: string, options: [string, string][]) => ({
  type: 18, label, component: { type: 3, custom_id: id, options: options.map(([value, l]) => ({ value, label: l })) },
});
const text = (id: string, label: string, style: number, required: boolean, max: number) => ({
  type: 18, label, component: { type: 4, custom_id: id, style, required, max_length: max },
});

/** The "Add to list" button and its pop-up. */
export async function handleDevTodo(body: any, defer: (task: () => Promise<void>) => void) {
  const user = body.member?.user ?? body.user;
  const allowed = user?.id === TODO_DM_USER_ID || (body.member?.roles ?? []).some((r: string) => DEVELOPER_ROLE_IDS.includes(r));
  if (!allowed) return reply('Only developers can add to this list.');

  // "Mark done" on a DM: turn that same message into the Done card.
  if (body.data.custom_id.startsWith('devtodo_complete:')) {
    defer(async () => {
      const original = `https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}/messages/@original`;
      try {
        const todo = await setDone(body.data.custom_id.split(':')[1], true);
        await fetch(original, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doneMessage(todo, await emojis())) });
      } catch (e) {
        await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `Could not mark that done: ${(e as Error).message}`, flags: 64 }),
        });
      }
    });
    return NextResponse.json({ type: 6 });
  }

  if (body.data.custom_id === 'devtodo_done') {
    const open = (await read()).filter((t) => !t.done_at).slice(0, 25);
    if (!open.length) return reply('Nothing left to mark done.');
    return NextResponse.json({ type: 4, data: { flags: 64, content: 'Which one is done?', components: [{ type: 1, components: [
      { type: 3, custom_id: 'devtodo_pick', options: open.map((t) => ({ value: t.id, label: t.title.slice(0, 100), description: `${t.priority} priority` })) },
    ] }] } });
  }

  if (body.data.custom_id === 'devtodo_pick') {
    defer(async () => {
      let content = 'Marked as done.';
      try {
        await setDone(body.data.values[0], true);
      } catch (e) {
        content = `Could not mark that done: ${(e as Error).message}`;
      }
      await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}/messages/@original`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content, components: [] }),
      });
    });
    return NextResponse.json({ type: 6 });
  }

  if (body.type === 3) {
    return NextResponse.json({
      type: 9,
      data: {
        custom_id: 'devtodo_modal',
        title: 'Add to the to-do list',
        components: [
          text('title', 'What needs doing?', 1, true, 150),
          select('category', 'Category', [['script', 'Script idea'], ['fix', 'Fix']]),
          select('priority', 'Priority', [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]),
          text('details', 'More detail (props, animations, behaviour)', 2, false, 3000),
        ],
      },
    });
  }

  const v: Record<string, string> = {};
  for (const c of body.data.components) v[c.component.custom_id] = c.component.values?.[0] ?? c.component.value ?? '';
  defer(async () => {
    let content = 'Added to the list.';
    try {
      await addTodo({ title: v.title, category: v.category, priority: v.priority, details: v.details }, body.member?.nick || user.global_name || user.username);
    } catch (e) {
      content = `Could not add that: ${(e as Error).message}`;
    }
    await fetch(`https://discord.com/api/v10/webhooks/${body.application_id}/${body.token}/messages/@original`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
    });
  });
  return NextResponse.json({ type: 5, data: { flags: 64 } });
}
