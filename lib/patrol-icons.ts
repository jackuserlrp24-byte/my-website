import { PATROL_ICON_PNG } from '@/lib/patrol-icon-data';

/**
 * The patrol post uses CUSTOM Discord emojis (the icons in the design), never unicode emojis.
 *
 * Nothing to set up: the first time a patrol is posted the bot uploads the icons to ITSELF as application emojis
 * (they work in every server it is in) and remembers them. To use your own emojis instead, set any of these env vars
 * to `name:id` (or `a:name:id`, or `<:name:id>`) and that one is used as-is:
 *   PATROL_ICON_SERVER, PATROL_ICON_CALENDAR, PATROL_ICON_BOOKED, PATROL_ICON_ABSENT, PATROL_ICON_BTN_BOOK, PATROL_ICON_BTN_ABSENT
 * PATROL_FOOTER_ICON_URL sets the footer logo image (not an emoji).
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

const KEYS = {
  server: ['patrol_server', 'PATROL_ICON_SERVER'],
  calendar: ['patrol_calendar', 'PATROL_ICON_CALENDAR'],
  booked: ['patrol_booked', 'PATROL_ICON_BOOKED'],
  absent: ['patrol_absent', 'PATROL_ICON_ABSENT'],
  btnBook: ['patrol_btn_book', 'PATROL_ICON_BTN_BOOK'],
  btnAbsent: ['patrol_btn_absent', 'PATROL_ICON_BTN_ABSENT'],
} as const;

let cache: Promise<Record<string, CustomEmoji>> | null = null;

/** Finds (or uploads) the bot's own emojis. Resolves to what it could get; a failure just means no icons this time. */
async function syncBotEmojis(): Promise<Record<string, CustomEmoji>> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return {};
  const call = async (method: string, route: string, body?: unknown) => {
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`https://discord.com/api/v10${route}`, {
        method,
        headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429) {
        const wait = ((await res.json().catch(() => ({}))) as { retry_after?: number }).retry_after ?? 1;
        await new Promise((r) => setTimeout(r, wait * 1000 + 200));
        continue;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${JSON.stringify(data)}`);
      return data;
    }
    throw new Error(`${method} ${route} rate limited`);
  };

  const app = (await call('GET', '/oauth2/applications/@me')) as { id: string };
  const list = (await call('GET', `/applications/${app.id}/emojis`)) as { items?: { id: string; name: string; animated?: boolean }[] };
  const have = new Map((list.items ?? []).map((e) => [e.name, e]));
  const out: Record<string, CustomEmoji> = {};
  for (const [name, png] of Object.entries(PATROL_ICON_PNG)) {
    let e = have.get(name);
    if (!e) {
      try {
        e = (await call('POST', `/applications/${app.id}/emojis`, { name, image: `data:image/png;base64,${png}` })) as { id: string; name: string; animated?: boolean };
      } catch (err) {
        console.error(`Could not upload patrol icon ${name}:`, err);
        continue;
      }
    }
    out[name] = { id: e.id, name: e.name, animated: !!e.animated };
  }
  return out;
}

export interface PatrolIcons {
  server: string;
  calendar: string;
  booked: string;
  absent: string;
  btnBook?: CustomEmoji;
  btnAbsent?: CustomEmoji;
}

const asText = (e?: CustomEmoji | null) => (e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : '');

/** The icons for the patrol post: env override first, otherwise the bot's own uploaded emojis. */
export async function getPatrolIcons(): Promise<PatrolIcons> {
  const needSync = Object.values(KEYS).some(([, env]) => !parseEmoji(process.env[env]));
  let auto: Record<string, CustomEmoji> = {};
  if (needSync) {
    cache ??= syncBotEmojis().then((r) => {
      if (Object.keys(r).length < Object.keys(PATROL_ICON_PNG).length) cache = null; // incomplete: try again next time
      return r;
    }).catch((err) => {
      console.error('Could not set up the patrol icons:', err);
      cache = null;
      return {};
    });
    auto = await cache;
  }
  const pick = (k: keyof typeof KEYS) => parseEmoji(process.env[KEYS[k][1]]) ?? auto[KEYS[k][0]] ?? null;
  return {
    server: asText(pick('server')),
    calendar: asText(pick('calendar')),
    booked: asText(pick('booked')),
    absent: asText(pick('absent')),
    btnBook: pick('btnBook') ?? undefined,
    btnAbsent: pick('btnAbsent') ?? undefined,
  };
}

export const withIcon = (icon: string, text: string) => (icon ? `${icon} ${text}` : text);
