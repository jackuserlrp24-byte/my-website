import { NextResponse } from 'next/server';
import { DEVELOPER_ROLE_IDS } from '@/lib/portal';
import { TODO_DM_USER_ID, addTodo } from '@/lib/dev-todo';

const reply = (content: string) => NextResponse.json({ type: 4, data: { content, flags: 64 } });
const select = (id: string, label: string, options: [string, string][]) => ({
  type: 18, label, component: { type: 3, custom_id: id, options: options.map(([value, l]) => ({ value, label: l })) },
});
const text = (id: string, label: string, style: number, required: boolean, max: number) => ({
  type: 18, label, component: { type: 4, custom_id: id, style, required, max_length: max },
});

/** The "Add to list" button and its pop-up. */
export function handleDevTodo(body: any, defer: (task: () => Promise<void>) => void) {
  const user = body.member?.user ?? body.user;
  const allowed = user?.id === TODO_DM_USER_ID || (body.member?.roles ?? []).some((r: string) => DEVELOPER_ROLE_IDS.includes(r));
  if (!allowed) return reply('Only developers can add to this list.');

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
