'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/portal-types';
import { getWeatherPanel, setGameFrozen, setGameTime, setGameWeather, type WeatherPanelData } from '../weather-actions';

const WEATHER = [
  { key: 'EXTRASUNNY', label: 'Extra Sunny' },
  { key: 'CLEAR', label: 'Clear' },
  { key: 'NEUTRAL', label: 'Neutral' },
  { key: 'SMOG', label: 'Smog' },
  { key: 'FOGGY', label: 'Foggy' },
  { key: 'OVERCAST', label: 'Overcast' },
  { key: 'CLOUDS', label: 'Clouds' },
  { key: 'CLEARING', label: 'Clearing' },
  { key: 'RAIN', label: 'Rain' },
  { key: 'THUNDER', label: 'Thunder' },
  { key: 'SNOW', label: 'Snow' },
  { key: 'BLIZZARD', label: 'Blizzard' },
  { key: 'SNOWLIGHT', label: 'Light Snow' },
  { key: 'XMAS', label: 'Christmas' },
  { key: 'HALLOWEEN', label: 'Halloween' },
];

const PRESETS = [
  { label: 'Morning', h: 8, m: 0 },
  { label: 'Noon', h: 12, m: 0 },
  { label: 'Evening', h: 18, m: 0 },
  { label: 'Midnight', h: 0, m: 0 },
];

const input = 'bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2] w-20';
const btn = 'px-4 py-2 text-xs font-mono uppercase tracking-wider cursor-pointer disabled:opacity-50 border';

export default function WeatherControl() {
  const [data, setData] = useState<WeatherPanelData | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [hour, setHour] = useState('12');
  const [minute, setMinute] = useState('0');

  const refresh = useCallback(() => {
    getWeatherPanel().then(setData).catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  function run(action: () => Promise<ActionResult>) {
    startTransition(async () => {
      const r = await action();
      setResult(r);
      refresh();
    });
  }

  const live = data?.live ?? null;
  const frozen = live ? live.frozen : data?.wantedFrozen ?? false;
  const currentWeather = live?.weather ?? data?.wantedWeather ?? null;
  const clock = live ? `${String(live.hour).padStart(2, '0')}:${String(live.minute).padStart(2, '0')}` : '--:--';

  return (
    <main className="flex flex-col gap-6 pb-16 select-none antialiased">
      <div className="w-full bg-neutral-900 border border-neutral-800 p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
        <span className="text-[10px] font-mono text-[#5865F2] tracking-widest uppercase block mb-1">IN-GAME CONTROL</span>
        <h2 className="text-2xl font-bold tracking-tight text-neutral-100">Weather &amp; Time</h2>
        <p className="text-xs text-neutral-400 mt-1">Changes apply to everyone in the server within a few seconds.</p>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-neutral-950 border border-neutral-800 p-3">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-neutral-500">Server</span>
            <span className={`text-xs font-mono font-bold ${live ? 'text-emerald-300' : 'text-red-300'}`}>{live ? 'Connected' : 'Not reporting'}</span>
          </div>
          <div className="bg-neutral-950 border border-neutral-800 p-3">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-neutral-500">Game clock</span>
            <span className="text-xs font-mono font-bold text-neutral-200">
              {clock} {live && (frozen ? '· PAUSED' : '· running')}
            </span>
          </div>
          <div className="bg-neutral-950 border border-neutral-800 p-3">
            <span className="block text-[10px] font-mono uppercase tracking-wider text-neutral-500">Weather</span>
            <span className="text-xs font-mono font-bold text-neutral-200">{currentWeather ?? 'Unknown'}</span>
          </div>
        </div>
        {!live && data && (
          <p className="mt-3 text-[11px] font-mono text-amber-300/80">
            The game server is not reporting. It is offline, or CO-WeatherSystem has not been updated yet. Changes made now are saved and will apply when it reconnects.
          </p>
        )}
        {result && <p className={`mt-3 text-xs font-mono ${result.ok ? 'text-emerald-300' : 'text-red-300'}`}>{result.message}</p>}
        {data?.updatedBy && (
          <p className="mt-2 text-[10px] font-mono text-neutral-500">Last changed by {data.updatedBy}.</p>
        )}
      </div>

      <div className="bg-neutral-900 border border-neutral-800 p-6 shadow-2xl relative overflow-hidden">
        <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-4">Time</h3>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <button
            disabled={pending}
            onClick={() => run(() => setGameFrozen(!frozen))}
            className={`${btn} ${frozen ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-500 text-white' : 'bg-amber-600 hover:bg-amber-700 border-amber-500 text-white'}`}
          >
            {frozen ? 'Resume time' : 'Pause time'}
          </button>
          {PRESETS.map((p) => (
            <button key={p.label} disabled={pending} onClick={() => run(() => setGameTime(p.h, p.m))} className={`${btn} bg-neutral-950 hover:bg-neutral-800 border-neutral-800 text-neutral-300`}>
              {p.label} ({String(p.h).padStart(2, '0')}:00)
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="block text-[10px] text-neutral-400 mb-1">Hour (0-23)</span>
            <input type="number" min={0} max={23} value={hour} onChange={(e) => setHour(e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className="block text-[10px] text-neutral-400 mb-1">Minute (0-59)</span>
            <input type="number" min={0} max={59} value={minute} onChange={(e) => setMinute(e.target.value)} className={input} />
          </label>
          <button disabled={pending} onClick={() => run(() => setGameTime(Number(hour), Number(minute)))} className={`${btn} bg-[#5865F2] hover:bg-[#4752c4] border-[#5865F2] text-white`}>
            Set time
          </button>
        </div>
      </div>

      <div className="bg-neutral-900 border border-neutral-800 p-6 shadow-2xl relative overflow-hidden">
        <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-4">Weather</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {WEATHER.map((w) => {
            const active = currentWeather === w.key;
            return (
              <button
                key={w.key}
                disabled={pending}
                onClick={() => run(() => setGameWeather(w.key))}
                className={`${btn} ${active ? 'bg-[#5865F2]/20 border-[#5865F2] text-white' : 'bg-neutral-950 hover:bg-neutral-800 border-neutral-800 text-neutral-300'}`}
              >
                {w.label}
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
