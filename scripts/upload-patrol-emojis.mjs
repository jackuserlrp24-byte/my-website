// Uploads the patrol icons in public/patrol-icons/ as BOT (application) emojis and prints the env lines to set.
// Bot emojis work in every server the bot is in, so nothing has to be uploaded by hand.
//
//   DISCORD_BOT_TOKEN=xxxx node scripts/upload-patrol-emojis.mjs
//
// Safe to run twice: emojis that already exist are reused, not duplicated.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const token = process.env.DISCORD_BOT_TOKEN;
if (!token) {
  console.error('Set DISCORD_BOT_TOKEN first, e.g.  DISCORD_BOT_TOKEN=xxxx node scripts/upload-patrol-emojis.mjs');
  process.exit(1);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'patrol-icons');
const ICONS = {
  patrol_server: 'PATROL_ICON_SERVER',
  patrol_calendar: 'PATROL_ICON_CALENDAR',
  patrol_booked: 'PATROL_ICON_BOOKED',
  patrol_absent: 'PATROL_ICON_ABSENT',
  patrol_btn_book: 'PATROL_ICON_BTN_BOOK',
  patrol_btn_absent: 'PATROL_ICON_BTN_ABSENT',
};

const api = async (method, route, body) => {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`https://discord.com/api/v10${route}`, {
      method,
      headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const wait = ((await res.json().catch(() => ({}))).retry_after ?? 2) * 1000;
      await new Promise((r) => setTimeout(r, wait + 250));
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${route} -> ${res.status} ${JSON.stringify(data)}`);
    return data;
  }
  throw new Error(`${method} ${route} kept being rate limited`);
};

const app = await api('GET', '/oauth2/applications/@me');
const existing = new Map(((await api('GET', `/applications/${app.id}/emojis`)).items ?? []).map((e) => [e.name, e]));

const lines = [];
for (const [name, envVar] of Object.entries(ICONS)) {
  let emoji = existing.get(name);
  if (emoji) console.log(`= ${name} already exists`);
  else {
    const png = await readFile(path.join(dir, `${name}.png`));
    emoji = await api('POST', `/applications/${app.id}/emojis`, { name, image: `data:image/png;base64,${png.toString('base64')}` });
    console.log(`+ ${name} uploaded`);
  }
  lines.push(`${envVar}=${emoji.name}:${emoji.id}`);
}

console.log('\nAdd these to your environment (Vercel > Settings > Environment Variables, and .env.local), then redeploy:\n');
console.log(lines.join('\n'));
console.log('\nFooter logo: public/patrol-icons/logo.png is served at /patrol-icons/logo.png once deployed (replace it with your real logo file if you like).');
