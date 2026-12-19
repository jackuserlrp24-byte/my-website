import { ImageResponse } from 'next/og';
/* eslint-disable @next/next/no-img-element, jsx-a11y/alt-text -- satori renders these to a PNG, not to the page */
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { PATROL_ICON_PNG } from '@/lib/patrol-icon-data';
import { embeddedBanner } from '@/lib/patrol-banners';
import { PATROL_FONT_B64, PATROL_LOGO_B64 } from '@/lib/patrol-image-assets';

/**
 * Renders the patrol card to a 2x (retina) PNG. Runs on Cloudflare Workers (OpenNext): `next/og` is satori + resvg
 * compiled to WASM, so there is no native module. Satori has no CSS grid, so the two grids are flex rows with
 * `gap: 8` and equal `flex: 1` children, which lays out the same.
 *
 *   Outer card    #2B2D31, 8px radius, 1px #3F4147 border, 4px state-coloured left border
 *   Header        @everyone pill, [server] title (bold white), [calendar] description (#B5BAC1)
 *   Row 1         3 equal boxes: Patrol Starts | Patrol Ends | Bookings Close   (padding 10px 12px)
 *   Row 2         2 equal boxes: Booked On (n) | Not Attending (n)              (padding 12px)
 *   Banner        optional image (random built-in banner)
 *   Footer        [CO] Central Operations Portal • timestamp
 *
 * Every size below is written in CSS px and multiplied by S (2) so the PNG is 1120px wide.
 */

export const PATROL_CARD_COLORS = {
  open: '#80848E', // grey
  booked: '#23A55A', // green
  notAttending: '#DA373C', // red
} as const;
export type PatrolImageState = keyof typeof PATROL_CARD_COLORS;

const S = 2;
const W = 560; // CSS px
const u = (n: number) => n * S;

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

const png = (b64: string) => `data:image/png;base64,${b64}`;

// satori-only property, not in React's CSSProperties type
const clamp = { lineClamp: MAX_DESC_LINES } as CSSProperties;
const ellipsis: CSSProperties = { display: 'flex', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' };

function Box({ pad, children }: { pad: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, background: C.bg, border: `${u(1)}px solid ${C.border}`, borderRadius: u(8), padding: pad }}>
      {children}
    </div>
  );
}

function Roster({ label, iconB64, names, empty }: { label: string; iconB64: string; names: string[]; empty: string }) {
  const lines = !names.length ? [empty] : [...names.slice(0, MAX_NAMES).map((n) => `• ${n}`), ...(names.length > MAX_NAMES ? [`…and ${names.length - MAX_NAMES} more`] : [])];
  return (
    <Box pad={`${u(12)}px`}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <img src={png(iconB64)} width={u(20)} height={u(20)} style={{ marginRight: u(8) }} />
        <div style={{ ...ellipsis, fontSize: u(14), fontWeight: 700, color: C.white }}>{`${label} (${names.length})`}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: u(6) }}>
        {lines.map((l, i) => (
          <div key={i} style={{ ...ellipsis, fontSize: u(13), lineHeight: `${u(18)}px`, color: C.text }}>{l}</div>
        ))}
      </div>
    </Box>
  );
}

function TimeBox({ label, value }: { label: string; value: string }) {
  return (
    <Box pad={`${u(10)}px ${u(12)}px`}>
      <div style={{ ...ellipsis, fontSize: u(13), fontWeight: 700, color: C.white, lineHeight: `${u(16)}px` }}>{label}</div>
      <div style={{ ...ellipsis, fontSize: u(14), color: C.text, lineHeight: `${u(20)}px`, marginTop: u(4) }}>{value}</div>
    </Box>
  );
}

export function buildPatrolCardElement(p: PatrolImageInput): ReactElement {
  const stateColor = PATROL_CARD_COLORS[p.state ?? 'open'];
  const showServer = /server/i.test(p.title);
  const banner = embeddedBanner(p.imageUrl) ?? (p.imageUrl ? p.imageUrl : null);
  const inner = W - 4 - 1; // card width minus the left bar and the right border
  const bannerH = Math.round((inner - 32) / 3); // banners are 3:1

  return (
    <div style={{ display: 'flex', width: u(W), background: C.border, borderRadius: u(8), overflow: 'hidden', fontFamily: 'Inter' }}>
      <div style={{ display: 'flex', width: u(4), background: stateColor }} />
      <div
        style={{
          display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, background: C.bg, margin: `${u(1)}px ${u(1)}px ${u(1)}px 0`,
          borderTopRightRadius: u(7), borderBottomRightRadius: u(7), padding: `${u(15)}px ${u(16)}px ${u(15)}px ${u(16)}px`,
        }}
      >
        {(p.showEveryone || p.isTest) && (
          <div style={{ display: 'flex', alignSelf: 'flex-start', alignItems: 'center', height: u(22), padding: `0 ${u(6)}px`, borderRadius: u(4), background: p.isTest ? C.testBg : C.pillBg, color: p.isTest ? C.testText : C.pillText, fontSize: u(13), fontWeight: 600, marginBottom: u(10) }}>
            {p.isTest ? 'Test patrol - please do not react' : '@everyone'}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center' }}>
          {showServer && <img src={png(PATROL_ICON_PNG.patrol_server)} width={u(20)} height={u(20)} style={{ marginRight: u(4) }} />}
          <div style={{ ...ellipsis, fontSize: u(16), fontWeight: 700, color: C.white, lineHeight: `${u(22)}px` }}>{p.title || 'Patrol Shift'}</div>
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-start', marginTop: u(4) }}>
          <img src={png(PATROL_ICON_PNG.patrol_calendar)} width={u(18)} height={u(18)} style={{ marginRight: u(6), marginTop: u(1) }} />
          <div style={{ display: 'block', flex: 1, minWidth: 0, fontSize: u(14), lineHeight: `${u(20)}px`, color: C.muted, ...clamp }}>
            {p.description?.trim() || 'No additional details provided.'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: u(8), marginTop: u(14) }}>
          <TimeBox label="Patrol Starts" value={p.starts} />
          <TimeBox label="Patrol Ends" value={p.ends} />
          <TimeBox label="Bookings Close" value={p.closes} />
        </div>

        <div style={{ display: 'flex', gap: u(8), marginTop: u(8) }}>
          <Roster label="Booked On" iconB64={PATROL_ICON_PNG.patrol_booked} names={p.attending} empty="No one booked on yet." />
          <Roster label="Not Attending" iconB64={PATROL_ICON_PNG.patrol_absent} names={p.unattending} empty="No one marked absent." />
        </div>

        {banner && (
          <div style={{ display: 'flex', marginTop: u(12), height: u(bannerH), borderRadius: u(8), backgroundImage: `url(${banner})`, backgroundSize: '100% 100%' }} />
        )}

        <div style={{ display: 'flex', alignItems: 'center', marginTop: u(14) }}>
          <img src={png(PATROL_LOGO_B64)} width={u(16)} height={u(16)} style={{ marginRight: u(6) }} />
          <div style={{ display: 'flex', fontSize: u(12), color: C.footer }}>{`Central Operations Portal • ${p.timestampText}`}</div>
        </div>
      </div>
    </div>
  );
}

let fonts: { name: string; data: ArrayBuffer; weight: 400 | 600 | 700; style: 'normal' }[] | null = null;
function loadFonts() {
  fonts ??= Object.entries(PATROL_FONT_B64).map(([w, b64]) => {
    const buf = Buffer.from(b64, 'base64');
    return { name: 'Inter', data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight: Number(w) as 400 | 600 | 700, style: 'normal' as const };
  });
  return fonts;
}

/**
 * The PNG as bytes. `height: undefined` makes satori size the card to its content (the rosters and description
 * change the height); next/og would otherwise default to 630.
 */
export async function renderPatrolCard(p: PatrolImageInput): Promise<Buffer> {
  const res = new ImageResponse(buildPatrolCardElement(p), { width: u(W), height: undefined as unknown as number, fonts: loadFonts() });
  return Buffer.from(await res.arrayBuffer());
}
