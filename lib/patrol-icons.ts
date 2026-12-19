/**
 * The patrol post uses CUSTOM Discord emojis (the icons in the design), not unicode emojis.
 * Upload each icon as an emoji (Server Settings > Emoji, or the bot's Developer Portal > Emoji), then set the env vars
 * below to its code. Accepted forms: `name:123456789012345678`, `a:name:123...` (animated) or the full `<:name:123...>`.
 * Anything not set is simply left out - there is NO fallback emoji.
 *
 *   PATROL_ICON_SERVER        title icon of "Server - ..." patrols (the server rack)
 *   PATROL_ICON_CALENDAR      icon in front of the description (the calendar)
 *   PATROL_ICON_BOOKED        icon beside "Booked On" (green people)
 *   PATROL_ICON_ABSENT        icon beside "Not Attending" (red person)
 *   PATROL_ICON_BTN_BOOK      icon on the Book On button
 *   PATROL_ICON_BTN_ABSENT    icon on the Not Attending button (the white X)
 *   PATROL_FOOTER_ICON_URL    image URL of the logo next to the footer text (not an emoji)
 */
export interface CustomEmoji {
  id: string;
  name: string;
  animated: boolean;
}

export function parseEmoji(raw: string | undefined): CustomEmoji | null {
  const v = String(raw ?? '').trim().replace(/^<|>$/g, '');
  const m = /^(a:)?([A-Za-z0-9_]{2,32}):(\d{15,25})$/.exec(v);
  return m ? { animated: !!m[1], name: m[2], id: m[3] } : null;
}

/** Markdown form for embed text, or '' when the icon isn't configured. */
export function emojiText(raw: string | undefined): string {
  const e = parseEmoji(raw);
  return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : '';
}

/** Object form for button.emoji, or undefined when the icon isn't configured. */
export function buttonEmoji(raw: string | undefined) {
  const e = parseEmoji(raw);
  return e ? { id: e.id, name: e.name, animated: e.animated } : undefined;
}

const withIcon = (icon: string, text: string) => (icon ? `${icon} ${text}` : text);
export { withIcon };

export const patrolIcons = () => ({
  server: emojiText(process.env.PATROL_ICON_SERVER),
  calendar: emojiText(process.env.PATROL_ICON_CALENDAR),
  booked: emojiText(process.env.PATROL_ICON_BOOKED),
  absent: emojiText(process.env.PATROL_ICON_ABSENT),
  btnBook: buttonEmoji(process.env.PATROL_ICON_BTN_BOOK),
  btnAbsent: buttonEmoji(process.env.PATROL_ICON_BTN_ABSENT),
});
