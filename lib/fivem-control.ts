import { supabaseAdmin } from '@/lib/portal';

// In-game weather / time control. The Staff Panel writes the wanted state here; the CO-WeatherSystem resource on the
// FiveM server asks the portal every few seconds, applies anything new, and reports the live state back.
// Stored in portal_settings (not memory) because every request can land on a different serverless instance.

export const WEATHER_TYPES = [
  'EXTRASUNNY', 'CLEAR', 'NEUTRAL', 'SMOG', 'FOGGY', 'OVERCAST', 'CLOUDS', 'CLEARING',
  'RAIN', 'THUNDER', 'SNOW', 'BLIZZARD', 'SNOWLIGHT', 'XMAS', 'HALLOWEEN',
] as const;
export type WeatherType = (typeof WEATHER_TYPES)[number];
export const isWeatherType = (v: unknown): v is WeatherType => WEATHER_TYPES.includes(v as WeatherType);

/** seq = 0 means "staff never set this", so the game server leaves it alone. Each change bumps seq so it is applied exactly once. */
export interface WeatherControl {
  weather: { value: WeatherType; seq: number };
  freeze: { value: boolean; seq: number };
  time: { hour: number; minute: number; seq: number };
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface WeatherState {
  weather: string;
  hour: number;
  minute: number;
  frozen: boolean;
  reportedAt: number; // ms
}

const CONTROL_KEY = 'fivem_weather_control';
const STATE_KEY = 'fivem_weather_state';
export const STATE_STALE_MS = 20000;

const DEFAULT_CONTROL: WeatherControl = {
  weather: { value: 'EXTRASUNNY', seq: 0 },
  freeze: { value: false, seq: 0 },
  time: { hour: 12, minute: 0, seq: 0 },
  updatedBy: null,
  updatedAt: null,
};

async function readJson<T>(key: string): Promise<T | null> {
  const { data } = await supabaseAdmin.from('portal_settings').select('value').eq('key', key).maybeSingle();
  if (!data?.value) return null;
  try {
    return JSON.parse(data.value) as T;
  } catch {
    return null;
  }
}

const writeJson = (key: string, value: unknown) =>
  supabaseAdmin.from('portal_settings').upsert({ key, value: JSON.stringify(value), updated_at: new Date().toISOString() });

export async function getControl(): Promise<WeatherControl> {
  const saved = await readJson<Partial<WeatherControl>>(CONTROL_KEY);
  return { ...DEFAULT_CONTROL, ...(saved ?? {}) } as WeatherControl;
}

export async function updateControl(
  patch: { weather?: WeatherType; freeze?: boolean; time?: { hour: number; minute: number } },
  by: string
): Promise<{ ok: boolean; control: WeatherControl }> {
  const c = await getControl();
  if (patch.weather) c.weather = { value: patch.weather, seq: c.weather.seq + 1 };
  if (typeof patch.freeze === 'boolean') c.freeze = { value: patch.freeze, seq: c.freeze.seq + 1 };
  if (patch.time) c.time = { hour: patch.time.hour, minute: patch.time.minute, seq: c.time.seq + 1 };
  c.updatedBy = by;
  c.updatedAt = new Date().toISOString();
  const { error } = await writeJson(CONTROL_KEY, c);
  if (error) console.error('weather control save failed:', error.message);
  return { ok: !error, control: c };
}

export const saveState = (s: WeatherState) => writeJson(STATE_KEY, s);

/** The live state the game server last reported, or null if it has not reported recently (server offline). */
export async function getLiveState(): Promise<WeatherState | null> {
  const s = await readJson<WeatherState>(STATE_KEY);
  return s && Date.now() - s.reportedAt <= STATE_STALE_MS ? s : null;
}
