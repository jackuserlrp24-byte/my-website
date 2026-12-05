'use server';

import { getPortalUser } from '@/lib/portal';
import { getControl, getLiveState, isWeatherType, updateControl, type WeatherState } from '@/lib/fivem-control';
import type { ActionResult } from '@/lib/portal-types';

// Same people who can post patrols: staff, not limited accounts.
async function allowed() {
  const user = await getPortalUser();
  return user?.canStaff && !user.limited ? user : null;
}

export interface WeatherPanelData {
  live: WeatherState | null; // null = the game server is not reporting (offline, or CO-WeatherSystem not updated yet)
  wantedWeather: string | null; // what staff last chose (null = never)
  wantedFrozen: boolean | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

export async function getWeatherPanel(): Promise<WeatherPanelData | null> {
  if (!(await allowed())) return null;
  const [c, live] = await Promise.all([getControl(), getLiveState()]);
  return {
    live,
    wantedWeather: c.weather.seq ? c.weather.value : null,
    wantedFrozen: c.freeze.seq ? c.freeze.value : null,
    updatedBy: c.updatedBy,
    updatedAt: c.updatedAt,
  };
}

export async function setGameWeather(weather: string): Promise<ActionResult> {
  const user = await allowed();
  if (!user) return { ok: false, message: 'You do not have permission to change the weather.' };
  const w = String(weather).toUpperCase();
  if (!isWeatherType(w)) return { ok: false, message: 'Invalid weather type.' };
  const r = await updateControl({ weather: w }, user.name);
  return r.ok ? { ok: true, message: `Weather set to ${w}. The server picks it up within a few seconds.` } : { ok: false, message: 'Could not save. Try again.' };
}

export async function setGameFrozen(frozen: boolean): Promise<ActionResult> {
  const user = await allowed();
  if (!user) return { ok: false, message: 'You do not have permission to change the time.' };
  const r = await updateControl({ freeze: !!frozen }, user.name);
  return r.ok ? { ok: true, message: frozen ? 'Time paused. The server picks it up within a few seconds.' : 'Time resumed. The server picks it up within a few seconds.' } : { ok: false, message: 'Could not save. Try again.' };
}

export async function setGameTime(hour: number, minute: number): Promise<ActionResult> {
  const user = await allowed();
  if (!user) return { ok: false, message: 'You do not have permission to change the time.' };
  const h = Math.floor(Number(hour));
  const m = Math.floor(Number(minute));
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return { ok: false, message: 'Hour must be 0-23 and minute 0-59.' };
  const r = await updateControl({ time: { hour: h, minute: m } }, user.name);
  return r.ok ? { ok: true, message: `Time set to ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}. The server picks it up within a few seconds.` } : { ok: false, message: 'Could not save. Try again.' };
}
