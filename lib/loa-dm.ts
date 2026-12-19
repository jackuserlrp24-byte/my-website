import { endLoaFromDiscord } from '@/lib/loa';

/**
 * The "End LOA" / "Cancel LOA" button on the bot's LOA DMs (custom_id "loa_end:<loa id>").
 * Use from any interactions route:
 *
 *   if (interaction.type === 3 && isLoaButton(interaction.data?.custom_id)) {
 *     waitUntil(runLoaEnd(interaction));            // after you have verified the signature
 *     return Response.json({ type: 6 });            // answer Discord immediately
 *   }
 */
const API = 'https://discord.com/api/v10';
export const LOA_END_PREFIX = 'loa_end:';
export const isLoaButton = (customId?: string | null) => !!customId && customId.startsWith(LOA_END_PREFIX);

export async function runLoaEnd(interaction: any): Promise<void> {
  const appId: string = interaction.application_id;
  const token: string = interaction.token;
  const clicker: string | undefined = interaction.user?.id ?? interaction.member?.user?.id; // DMs have `user`, servers have `member`
  const loaId = String(interaction.data?.custom_id ?? '').slice(LOA_END_PREFIX.length);

  let result: { ok: boolean; message: string };
  try {
    result = clicker ? await endLoaFromDiscord(clicker, loaId) : { ok: false, message: "I couldn't tell who pressed that, so nothing was changed." };
  } catch (e) {
    console.error('Ending the LOA from a DM failed:', e);
    result = { ok: false, message: 'Something went wrong, so your LOA was not changed. Try again, or end it on the portal.' };
  }

  // Edit the DM that had the button: new text, button removed.
  const res = await fetch(`${API}/webhooks/${appId}/${token}/messages/@original`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      embeds: [{ title: result.ok ? 'LOA ended' : 'LOA not changed', description: result.message, color: result.ok ? 9807270 : 15548997 }],
      components: [],
      allowed_mentions: { parse: [] },
    }),
  });
  if (res.status !== 200) console.error('Discord rejected the LOA DM update:', res.status, await res.text().catch(() => '<unreadable body>'));
}
