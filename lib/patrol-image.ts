import { createCanvas, GlobalFonts, loadImage, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import { PATROL_ICON_PNG } from '@/lib/patrol-icon-data';
import { embeddedBanner } from '@/lib/patrol-banners';
import { PATROL_FONT_B64, PATROL_LOGO_B64 } from '@/lib/patrol-image-assets';

/**
 * Renders the patrol card to a 2x (retina) PNG with @napi-rs/canvas, laid out like the CSS spec:
 *
 *   Outer card    #2B2D31, 8px radius, 1px #3F4147 border, 4px state-coloured left border
 *   Header        @everyone pill, [server] title (bold white), [calendar] description (#B5BAC1)
 *   Row 1         3-column grid, gap 8: Patrol Starts | Patrol Ends | Bookings Close   (boxes: padding 10px 12px)
 *   Row 2         2-column grid, gap 8: Booked On (n) | Not Attending (n)              (boxes: padding 12px)
 *   Banner        optional image (random built-in banner), full content width, rounded
 *   Footer        [CO] Central Operations Portal • timestamp   (#949BA4)
 *
 * Everything is measured first, so the card grows with the rosters (and the two roster boxes stay equal height,
 * like a CSS grid row). Fonts and the CO logo are embedded (patrol-image-assets.ts), so nothing depends on system
 * fonts or file tracing on serverless hosts.
 */

export const PATROL_CARD_COLORS = {
  open: '#80848E', // grey
  booked: '#23A55A', // green
  notAttending: '#DA373C', // red
} as const;
export type PatrolImageState = keyof typeof PATROL_CARD_COLORS;

const SCALE = 2; // retina
const WIDTH = 560; // CSS px (Discord shows attachments up to ~550px wide)
const family = (weight: number) => `PatrolInter${weight}`; // one family per weight: Skia would otherwise pick one face for all

const C = {
  bg: '#2B2D31',
  border: '#3F4147',
  white: '#FFFFFF',
  text: '#DBDEE1',
  muted: '#B5BAC1',
  footer: '#949BA4',
  pillBg: '#3C4270',
  pillText: '#C9CDFB',
  testBg: '#4E3235',
  testText: '#F4B4B7',
} as const;

const MAX_NAMES = 18; // per roster box; the rest become "…and N more"
const MAX_DESC_LINES = 4;
const MAX_IMAGE_HEIGHT = 260;

export interface PatrolImageInput {
  title: string;
  description?: string | null;
  imageUrl?: string | null;
  /** Pre-formatted values, e.g. "Fri 20 Nov 18:00" or "TBD". */
  starts: string;
  ends: string;
  closes: string;
  attending: string[];
  unattending: string[];
  state?: PatrolImageState;
  showEveryone?: boolean;
  isTest?: boolean;
  /** Shown after "Central Operations Portal •". */
  timestampText: string;
}

// ---------------------------------------------------------------- assets
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  for (const [weight, b64] of Object.entries(PATROL_FONT_B64)) GlobalFonts.register(Buffer.from(b64, 'base64'), family(Number(weight)));
  fontsReady = true;
}
const iconCache = new Map<string, Promise<Image>>();
function icon(key: 'patrol_server' | 'patrol_calendar' | 'patrol_booked' | 'patrol_absent' | 'logo'): Promise<Image> {
  let p = iconCache.get(key);
  if (!p) {
    const b64 = key === 'logo' ? PATROL_LOGO_B64 : PATROL_ICON_PNG[key];
    p = loadImage(Buffer.from(b64, 'base64'));
    iconCache.set(key, p);
  }
  return p;
}

// ---------------------------------------------------------------- drawing helpers
const font = (weight: 400 | 600 | 700, px: number) => `${px}px ${family(weight)}, sans-serif`;

function rr(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Box with background + 1px inside border (CSS `border: 1px solid`, box-sizing: border-box). */
function box(ctx: SKRSContext2D, x: number, y: number, w: number, h: number) {
  rr(ctx, x, y, w, h, 8);
  ctx.fillStyle = C.bg;
  ctx.fill();
  rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 7.5);
  ctx.lineWidth = 1;
  ctx.strokeStyle = C.border;
  ctx.stroke();
}

function fit(ctx: SKRSContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function wrap(ctx: SKRSContext2D, text: string, maxW: number, maxLines: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(next).width <= maxW || !cur) {
        cur = next;
      } else {
        lines.push(cur);
        cur = word;
      }
    }
    lines.push(cur);
  }
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = fit(ctx, `${kept[maxLines - 1]} …`, maxW);
    return kept;
  }
  return lines.map((l) => fit(ctx, l, maxW));
}

// ---------------------------------------------------------------- main
export async function renderPatrolCard(p: PatrolImageInput): Promise<Buffer> {
  ensureFonts();
  const [iServer, iCal, iBooked, iAbsent, iLogo] = await Promise.all([
    icon('patrol_server'), icon('patrol_calendar'), icon('patrol_booked'), icon('patrol_absent'), icon('logo'),
  ]);
  let banner: Image | null = null;
  if (p.imageUrl) {
    try {
      const embedded = embeddedBanner(p.imageUrl); // 'banner:N' = one of the built-in banners
      banner = await loadImage(embedded ?? p.imageUrl);
    } catch (e) {
      console.error('Patrol card: could not load the banner image', e);
    }
  }

  // Measuring pass (a throwaway canvas gives us a context to measure text with).
  const m = createCanvas(10, 10).getContext('2d');

  const BAR = 4; // left border
  const PAD = 16;
  const cx = BAR + PAD; // content left edge
  const cw = WIDTH - BAR - PAD * 2; // content width
  const GAP = 8;

  const showServer = /server/i.test(p.title);
  const titleX = cx + (showServer ? 24 : 0);
  m.font = font(700, 16);
  const titleText = fit(m, p.title || 'Patrol Shift', cw - (showServer ? 24 : 0));
  m.font = font(400, 14);
  const descLines = wrap(m, p.description?.trim() || 'No additional details provided.', cw - 24, MAX_DESC_LINES);
  const DESC_LH = 20;

  let bannerH = 0;
  if (banner) bannerH = Math.min(MAX_IMAGE_HEIGHT, Math.round((cw / banner.width) * banner.height));

  const col3 = (cw - GAP * 2) / 3;
  const col2 = (cw - GAP) / 2;
  const row1H = 10 + 16 + 4 + 20 + 10; // padding + label + gap + value + padding

  const rosterLines = (names: string[], empty: string, innerW: number): string[] => {
    m.font = font(400, 13);
    if (!names.length) return [empty];
    const shown = names.slice(0, MAX_NAMES).map((n) => fit(m, `• ${n}`, innerW));
    if (names.length > MAX_NAMES) shown.push(`…and ${names.length - MAX_NAMES} more`);
    return shown;
  };
  const LINE = 18;
  const booked = rosterLines(p.attending, 'No one booked on yet.', col2 - 24);
  const absent = rosterLines(p.unattending, 'No one marked absent.', col2 - 24);
  const rosterBodyH = Math.max(booked.length, absent.length) * LINE;
  const row2H = 12 + 20 + 6 + rosterBodyH + 12;

  // Vertical layout (CSS px)
  const top = 16;
  const pillH = 22;
  let y = top;
  const yPill = y; y += pillH + 10;
  const yTitle = y; y += 22 + 4;
  const yDesc = y; y += descLines.length * DESC_LH;
  const yRow1 = y + 14; y = yRow1 + row1H + GAP;
  const yRow2 = y; y += row2H;
  const yBanner = y + 12; // banner sits at the bottom, between the rosters and the footer
  if (banner) y += 12 + bannerH;
  y += 14;
  const yFooter = y; y += 16 + 16; // icon row + bottom padding
  const HEIGHT = Math.ceil(y);

  // Drawing pass
  const canvas = createCanvas(WIDTH * SCALE, HEIGHT * SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

  // Outer card: clip to the rounded rect, paint the 4px state bar, then the body, then the 1px border.
  ctx.save();
  rr(ctx, 0, 0, WIDTH, HEIGHT, 8);
  ctx.clip();
  ctx.fillStyle = PATROL_CARD_COLORS[p.state ?? 'open'];
  ctx.fillRect(0, 0, BAR, HEIGHT);
  ctx.fillStyle = C.bg;
  ctx.fillRect(BAR, 0, WIDTH - BAR, HEIGHT);
  ctx.restore();
  ctx.save();
  rr(ctx, 0, 0, WIDTH, HEIGHT, 8);
  ctx.clip();
  // 1px border on top / right / bottom (the left side is the 4px bar)
  rr(ctx, 0.5, 0.5, WIDTH - 1, HEIGHT - 1, 7.5);
  ctx.lineWidth = 1;
  ctx.strokeStyle = C.border;
  ctx.stroke();
  ctx.fillStyle = PATROL_CARD_COLORS[p.state ?? 'open'];
  ctx.fillRect(0, 0, BAR, HEIGHT);
  ctx.restore();

  // Header pill
  if (p.showEveryone || p.isTest) {
    const label = p.isTest ? 'Test patrol - please do not react' : '@everyone';
    ctx.font = font(600, 13);
    const w = Math.ceil(ctx.measureText(label).width) + 12;
    rr(ctx, cx, yPill, w, pillH, 4);
    ctx.fillStyle = p.isTest ? C.testBg : C.pillBg;
    ctx.fill();
    ctx.fillStyle = p.isTest ? C.testText : C.pillText;
    ctx.fillText(label, cx + 6, yPill + 15.5);
  }

  // Title
  if (showServer) ctx.drawImage(iServer, cx, yTitle + 1, 20, 20);
  ctx.font = font(700, 16);
  ctx.fillStyle = C.white;
  ctx.fillText(titleText, titleX, yTitle + 17);

  // Description
  ctx.drawImage(iCal, cx, yDesc + 1, 18, 18);
  ctx.font = font(400, 14);
  ctx.fillStyle = C.muted;
  descLines.forEach((l, i) => ctx.fillText(l, cx + 24, yDesc + 15 + i * DESC_LH));

  // Optional banner image (bottom of the card)
  if (banner) {
    ctx.save();
    rr(ctx, cx, yBanner, cw, bannerH, 8);
    ctx.clip();
    ctx.drawImage(banner, cx, yBanner, cw, (cw / banner.width) * banner.height);
    ctx.restore();
  }

  // Row 1: three equal boxes
  const times: [string, string][] = [['Patrol Starts', p.starts], ['Patrol Ends', p.ends], ['Bookings Close', p.closes]];
  times.forEach(([label, value], i) => {
    const x = cx + i * (col3 + GAP);
    box(ctx, x, yRow1, col3, row1H);
    ctx.font = font(700, 13);
    ctx.fillStyle = C.white;
    ctx.fillText(fit(ctx, label, col3 - 24), x + 12, yRow1 + 10 + 13);
    ctx.font = font(400, 14);
    ctx.fillStyle = C.text;
    ctx.fillText(fit(ctx, value, col3 - 24), x + 12, yRow1 + 10 + 16 + 4 + 15);
  });

  // Row 2: two equal-height boxes with icon headings and rosters
  const rosters: [string, Image, string[], string[]][] = [
    [`Booked On (${p.attending.length})`, iBooked, booked, p.attending],
    [`Not Attending (${p.unattending.length})`, iAbsent, absent, p.unattending],
  ];
  rosters.forEach(([label, ic, lines], i) => {
    const x = cx + i * (col2 + GAP);
    box(ctx, x, yRow2, col2, row2H);
    ctx.drawImage(ic, x + 12, yRow2 + 12, 20, 20);
    ctx.font = font(700, 14);
    ctx.fillStyle = C.white;
    ctx.fillText(fit(ctx, label, col2 - 24 - 28), x + 12 + 28, yRow2 + 12 + 15);
    ctx.font = font(400, 13);
    ctx.fillStyle = C.text;
    lines.forEach((l, j) => ctx.fillText(l, x + 12, yRow2 + 12 + 20 + 6 + 13 + j * LINE));
  });

  // Footer
  ctx.drawImage(iLogo, cx, yFooter, 16, 16);
  ctx.font = font(400, 12);
  ctx.fillStyle = C.footer;
  ctx.fillText(`Central Operations Portal • ${p.timestampText}`, cx + 22, yFooter + 12);

  return canvas.toBuffer('image/png');
}
