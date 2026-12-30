'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import type { ActionResult, Division, RoleRequest, TrainingBar } from '@/lib/portal-types';
import { REQUESTABLE_ROLES } from '@/lib/training-config';
import { TRAINING_TEMPLATES } from '@/lib/training-templates';
import { createTraining, getCurfewStatus, updateTrainingRequirements } from '@/app/dashboard/trainings/actions';
import { DEPARTMENT_LABELS, defaultVcLabel, trainingVcName, type TrainingDepartment } from '@/lib/training-departments';
import { londonToday } from '@/lib/london-time';
import TrainingActions from './TrainingActions';
import { barFromTrainings, decideRoleRequest, liftTrainingBar, requestRole } from './actions';

const inputClass =
  'w-full bg-neutral-950 border border-neutral-800 px-3 py-2 text-xs text-neutral-200 focus:outline-none focus:border-[#5865F2]';
const btnClass =
  'px-4 py-2 bg-[#5865F2] hover:bg-[#4752c4] disabled:opacity-50 text-white text-xs font-mono font-medium uppercase tracking-wider cursor-pointer';

const ROLE_OPTIONS = REQUESTABLE_ROLES.map(({ key, label, group }) => ({ key, label, group }));

/** LAS pages offer the LAS roles, every other page offers the rest. Real Discord names replace the fallbacks. */
const roleOptions = (dept: TrainingDepartment, names: Record<string, string>) =>
  ROLE_OPTIONS.filter((r) => r.key.startsWith('las-') === (dept === 'LAS')).map((r) => ({ ...r, label: names[r.key] ?? r.label }));

export interface ManageTraining {
  id: string;
  title: string;
  department: TrainingDepartment;
  starts_at: string;
  vc_label: string | null;
  host?: string | null;
  requiredKeys: string[];
}

// Role keys that make up the usual "IPP + Advanced" requirement.
const IPP_ADVANCED = ['ipp', 'advanced'];

/** Which divisions belong to which section of the panel. */
const divisionInDepartment = (d: Division, dept: TrainingDepartment) => {
  const dd = String(d.department ?? '').toUpperCase();
  if (dept === 'LAS') return dd === 'LAS' || dd === 'CONTROL';
  if (dept === 'LFB') return dd === 'LFB' || dd === 'CONTROL';
  if (dept === 'CIV') return dd === 'CIV';
  return dd !== 'LAS' && dd !== 'LFB' && dd !== 'CONTROL' && dd !== 'CIV';
};

/** Tick the roles someone needs before they can book on (and use the room). Shared by "Post" and "Manage". */
function RequirementPicker({ selected, onChange, options }: { selected: string[]; onChange: (keys: string[]) => void; options: typeof ROLE_OPTIONS }) {
  const [search, setSearch] = useState('');
  const toggle = (key: string) => onChange(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  const selectable = options.filter((r) => REQUESTABLE_ROLES.find((x) => x.key === r.key)?.roleId);
  const groups = Array.from(new Set(selectable.map((r) => r.group)));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-neutral-400">Quick set:</span>
        <button type="button" onClick={() => onChange([])} className="px-2 py-0.5 bg-neutral-950 border border-neutral-800 text-[10px] font-mono uppercase text-neutral-300 hover:bg-neutral-800 cursor-pointer">No requirements</button>
        <button type="button" onClick={() => onChange(['ipp'])} className="px-2 py-0.5 bg-neutral-950 border border-neutral-800 text-[10px] font-mono uppercase text-neutral-300 hover:bg-neutral-800 cursor-pointer">IPP</button>
        <button type="button" onClick={() => onChange(IPP_ADVANCED)} className="px-2 py-0.5 bg-neutral-950 border border-neutral-800 text-[10px] font-mono uppercase text-neutral-300 hover:bg-neutral-800 cursor-pointer">IPP + Advanced</button>
      </div>
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {selected.map((k) => (
            <button type="button" key={k} onClick={() => toggle(k)} title="Click to remove" className="px-2 py-0.5 bg-[#5865F2]/20 border border-[#5865F2]/40 text-[10px] font-mono text-neutral-200 hover:bg-red-500/20 cursor-pointer">
              {options.find((o) => o.key === k)?.label ?? k} x
            </button>
          ))}
        </div>
      )}
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search roles..." className={inputClass} />
      <div className="max-h-56 overflow-y-auto border border-neutral-800 bg-neutral-950 p-2 space-y-3">
        {groups.map((g) => {
          const list = selectable.filter((r) => r.group === g && (!search.trim() || r.label.toLowerCase().includes(search.trim().toLowerCase())));
          if (!list.length) return null;
          return (
            <div key={g}>
              <p className="text-[10px] font-mono uppercase tracking-wider text-neutral-500 mb-1">{g}</p>
              {list.map((r) => (
                <label key={r.key} className="flex items-center gap-2 py-0.5 text-xs text-neutral-300 cursor-pointer">
                  <input type="checkbox" checked={selected.includes(r.key)} onChange={() => toggle(r.key)} />
                  {r.label}
                </label>
              ))}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-neutral-500">Members need <b>every</b> ticked role to book on. Leave empty for open training.</p>
    </div>
  );
}

export default function TrainerClient({
  divisions,
  requests,
  bars,
  canRequestRoles,
  canReview,
  department,
  manage,
  roleNames,
}: {
  divisions: Division[];
  requests: RoleRequest[];
  bars: TrainingBar[];
  canRequestRoles: boolean;
  canReview: boolean;
  department: TrainingDepartment;
  manage: ManageTraining[];
  roleNames: Record<string, string>;
}) {
  const options = roleOptions(department, roleNames);
  const requirementOptions = ROLE_OPTIONS.map((r) => ({ ...r, label: roleNames[r.key] ?? r.label }));
  const roleGroups = Array.from(new Set(options.map((r) => r.group)));
  const showRoles = canRequestRoles || canReview;
  const [tab, setTab] = useState<'post' | 'manage' | 'roles' | 'bars'>('post');
  const dept = department;
  const [requiredKeys, setRequiredKeys] = useState<string[]>(department === 'CIV' ? [] : IPP_ADVANCED);
  const [vcLabel, setVcLabel] = useState('');
  const [edits, setEdits] = useState<Record<string, { keys: string[]; label: string }>>({});
  const deptDivisions = divisions.filter((d) => divisionInDepartment(d, dept));
  const deptTemplates = TRAINING_TEMPLATES.filter((t) => (t.department ?? 'MET') === dept);
  const deptManage = manage.filter((m) => m.department === dept);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);

  // Controlled bits of the training form so templates can pre-fill them.
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startTime, setStartTime] = useState('');
  const [month, setMonth] = useState(() => Number(londonToday().split('-')[1]));
  const [day, setDay] = useState(() => Number(londonToday().split('-')[2]));
  const [templateKey, setTemplateKey] = useState('');
  const [divisionId, setDivisionId] = useState('');

  // Silent ping: auto-ticked and locked while it is curfew (9pm-7am London); free to tick outside curfew.
  const [curfew, setCurfew] = useState(false);
  const [silentTick, setSilentTick] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = () => getCurfewStatus().then((v) => alive && setCurfew(v)).catch(() => {});
    check();
    const t = setInterval(check, 30000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const silentOn = curfew || silentTick;

  // Role request: several roles can be ticked and sent in one go.
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [roleSearch, setRoleSearch] = useState('');
  const toggleRole = (key: string) =>
    setSelectedRoles((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  function applyTemplate(key: string) {
    const t = TRAINING_TEMPLATES.find((x) => x.key === key);
    if (!t) return;
    setTemplateKey(t.key);
    setTitle(t.title);
    setDescription(t.description);
    setRequiredKeys(t.requiredRoleKeys ?? (t.requiresIpp ? IPP_ADVANCED : []));
    setVcLabel(t.vcLabel ?? defaultVcLabel(t.title));
    // MET templates default to the Emergency Response team (still changeable); CIV ones to the civilian application.
    const ert = dept === 'MET' ? deptDivisions.find((d) => /emergency response/i.test(d.name)) : dept === 'CIV' ? deptDivisions.find((d) => /civilian/i.test(d.name)) : undefined;
    if (ert) setDivisionId(ert.id);
  }

  // Year is preset (this year; next year if the chosen month has already passed).
  const [todayY, todayM, todayD] = londonToday().split('-').map(Number);
  const year = month < todayM ? todayY + 1 : todayY;
  const daysInMonth = new Date(year, month, 0).getDate();
  // Days that have already gone can't be picked: an earlier day in the current month snaps to today.
  const minDay = year === todayY && month === todayM ? todayD : 1;
  const safeDay = Math.min(Math.max(day, minDay), daysInMonth);
  const weekdayName = new Date(Date.UTC(year, month - 1, safeDay)).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' });
  const dateValue = `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function submit(e: React.FormEvent<HTMLFormElement>, action: (fd: FormData) => Promise<ActionResult>, reset: () => void) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    startTransition(async () => {
      const r = await action(fd);
      setResult(r);
      if (r.ok) {
        form.reset();
        reset();
      }
    });
  }

  const clearTraining = () => {
    setTemplateKey('');
    setDivisionId('');
    setTitle('');
    setDescription('');
    setStartTime('');
    setMonth(todayM);
    setDay(todayD);
    setRequiredKeys(dept === 'CIV' ? [] : IPP_ADVANCED);
    setVcLabel('');
    setSilentTick(false);
  };

  return (
    <main className="flex flex-col px-8 mt-6 max-w-[1450px] mx-auto w-full gap-6 pb-16 select-none antialiased">
      <div className="w-full bg-neutral-900 border border-neutral-800 p-6 shadow-2xl relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
        <div>
          <span className="text-[10px] font-mono text-[#5865F2] tracking-widest uppercase block mb-1">TRAINER PANEL · {dept}</span>
          <h2 className="text-2xl font-bold tracking-tight text-neutral-100">{DEPARTMENT_LABELS[dept]} Command</h2>
          <p className="text-xs text-neutral-400 mt-1">Post {DEPARTMENT_LABELS[dept]} trainings, set what roles they need, bar people from a training{showRoles ? ' and manage role requests' : ''}.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setTab('post')} className={`${btnClass} ${tab === 'post' ? '' : '!bg-neutral-800 hover:!bg-neutral-700'}`}>
            Post Training
          </button>
          <button onClick={() => setTab('manage')} className={`${btnClass} ${tab === 'manage' ? '' : '!bg-neutral-800 hover:!bg-neutral-700'}`}>
            Manage Trainings
          </button>
          {showRoles && (
            <button onClick={() => setTab('roles')} className={`${btnClass} ${tab === 'roles' ? '' : '!bg-neutral-800 hover:!bg-neutral-700'}`}>
              Role Requests
            </button>
          )}
          <button onClick={() => setTab('bars')} className={`${btnClass} ${tab === 'bars' ? '' : '!bg-neutral-800 hover:!bg-neutral-700'}`}>
            Training Bars
          </button>
          <Link href="/dashboard/trainings" className={`${btnClass} !bg-neutral-800 hover:!bg-neutral-700`}>
            View Trainings
          </Link>
          <Link href="/trainer" className={`${btnClass} !bg-neutral-800 hover:!bg-neutral-700`}>
            &larr; Trainer hub
          </Link>
        </div>
      </div>

      {result && (
        <div
          className={`border p-3 text-xs font-mono ${
            result.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {result.message}
        </div>
      )}

      {tab === 'post' && (
        <form onSubmit={(e) => submit(e, createTraining, clearTraining)} className="bg-neutral-900 border border-neutral-800 p-6 space-y-4">
          <input type="hidden" name="templateKey" value={templateKey} />
          <input type="hidden" name="department" value={dept} />
          {requiredKeys.map((k) => (
            <input key={k} type="hidden" name="requiredRole" value={k} />
          ))}
          <div>
            <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-2">Templates · {dept}</h3>
            {deptTemplates.length === 0 && <p className="text-[11px] text-neutral-500 mb-2">No {dept} templates yet - fill the form in by hand.</p>}
            <div className="flex flex-wrap gap-2">
              {deptTemplates.map((t) => (
                <button
                  type="button"
                  key={t.key}
                  onClick={() => applyTemplate(t.key)}
                  className="px-3 py-1.5 bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-[11px] font-mono uppercase tracking-wider cursor-pointer"
                >
                  {t.name}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-500 mt-2">Pick a template, then choose the day and start time. Everything can still be edited.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Title</label>
              <input name="title" required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Division (optional)</label>
              <select name="divisionId" value={divisionId} onChange={(e) => setDivisionId(e.target.value)} className={inputClass}>
                <option value="">General</option>
                {deptDivisions.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Date (UK time)</label>
              <input type="hidden" name="date" value={dateValue} />
              <div className="grid grid-cols-3 gap-2">
                <div className={`${inputClass} text-neutral-400`}>{year}</div>
                <select value={month} onChange={(e) => setMonth(Number(e.target.value))} className={inputClass}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <select value={safeDay} onChange={(e) => setDay(Number(e.target.value))} className={inputClass}>
                  {Array.from({ length: daysInMonth - minDay + 1 }, (_, i) => i + minDay).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-neutral-500 mt-1">{weekdayName}, {safeDay} {MONTHS[month - 1]} {year}</p>
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Start</label>
              <input type="time" name="startTime" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputClass} />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">Details</label>
            <textarea name="description" rows={7} maxLength={1500} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">Banner image URL (optional, https)</label>
            <input name="imageUrl" type="url" placeholder="https://..." className={inputClass} />
          </div>
          <div className="border border-neutral-800 p-4 space-y-3">
            <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Requirements</h3>
            <RequirementPicker options={requirementOptions} selected={requiredKeys} onChange={setRequiredKeys} />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">Training room name</label>
            <input name="vcLabel" maxLength={60} value={vcLabel} onChange={(e) => setVcLabel(e.target.value)} placeholder={defaultVcLabel(title) || 'CED'} className={inputClass} />
            <p className="text-[11px] text-neutral-500 mt-1">
              The room will be renamed to <span className="font-mono text-neutral-300">{trainingVcName(vcLabel || defaultVcLabel(title) || 'Training')}</span> shortly before the start and put back when it ends.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-neutral-300">
            <input type="checkbox" name="ping" /> Ping the training role in Discord
          </label>
          <label className={`flex items-center gap-2 text-xs ${curfew ? 'text-amber-300' : 'text-neutral-300'}`}>
            <input
              type="checkbox"
              name={curfew ? undefined : 'silentPing'}
              checked={silentOn}
              disabled={curfew}
              onChange={(e) => setSilentTick(e.target.checked)}
            />
            {curfew && <input type="hidden" name="silentPing" value="on" />}
            Silent ping (no notification sound)
            {curfew && <span className="text-[11px] text-amber-400/80">- curfew (9pm-7am): locked on until it ends</span>}
          </label>
          <button type="submit" disabled={pending} className={btnClass}>
            {pending ? 'Posting...' : 'Post to website & Discord'}
          </button>
        </form>
      )}

      {tab === 'manage' && (
        <div className="bg-neutral-900 border border-neutral-800 p-6 space-y-4">
          <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Upcoming {dept} trainings <span className="text-neutral-500 normal-case font-normal">- reschedule, delay, swap instructor or cancel; attendees are DMed</span></h3>
          {deptManage.length === 0 ? (
            <p className="text-xs font-mono text-neutral-500">No upcoming {dept} trainings. Post one from the Post Training tab.</p>
          ) : (
            deptManage.map((m) => {
              const edit = edits[m.id] ?? { keys: m.requiredKeys, label: m.vc_label ?? defaultVcLabel(m.title) };
              const setEdit = (patch: Partial<{ keys: string[]; label: string }>) => setEdits((prev) => ({ ...prev, [m.id]: { ...edit, ...patch } }));
              return (
                <div key={m.id} className="bg-neutral-950 border border-neutral-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-neutral-200">
                      <span className="font-mono font-bold">{m.id}</span> <span className="text-neutral-500">-</span> {m.title}
                      <span className="text-neutral-500"> ({new Date(m.starts_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' })} UK)</span>
                    </div>
                  </div>
                  <RequirementPicker options={requirementOptions} selected={edit.keys} onChange={(keys) => setEdit({ keys })} />
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">Training room name</label>
                    <input maxLength={60} value={edit.label} onChange={(e) => setEdit({ label: e.target.value })} className={inputClass} />
                    <p className="text-[11px] text-neutral-500 mt-1">
                      <span className="font-mono text-neutral-300">{trainingVcName(edit.label || defaultVcLabel(m.title))}</span>
                    </p>
                  </div>
                  <button
                    disabled={pending}
                    onClick={() => startTransition(async () => setResult(await updateTrainingRequirements(m.id, edit.keys, edit.label)))}
                    className={btnClass}
                  >
                    {pending ? 'Saving...' : 'Save requirements'}
                  </button>
                  <TrainingActions id={m.id} title={m.title} startsAt={m.starts_at} host={m.host} onResult={setResult} />
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'roles' && showRoles && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {canRequestRoles && (
          <form onSubmit={(e) =>
              submit(
                e,
                (fd) => {
                  fd.delete('roleKey');
                  selectedRoles.forEach((k) => fd.append('roleKey', k));
                  return requestRole(fd);
                },
                () => {
                  setSelectedRoles([]);
                  setRoleSearch('');
                }
              )
            } className="bg-neutral-900 border border-neutral-800 p-6 space-y-4 lg:col-span-1">
            <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Request a role</h3>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Member Discord ID</label>
              <input name="target" required placeholder="e.g. 123456789012345678" className={inputClass} />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">
                Roles <span className="text-neutral-500">({selectedRoles.length} selected - tick as many as you need)</span>
              </label>
              <input
                value={roleSearch}
                onChange={(e) => setRoleSearch(e.target.value)}
                placeholder="Search roles..."
                className={`${inputClass} mb-2`}
              />
              {selectedRoles.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {selectedRoles.map((k) => (
                    <button
                      type="button"
                      key={k}
                      onClick={() => toggleRole(k)}
                      className="px-2 py-0.5 bg-[#5865F2]/20 border border-[#5865F2]/40 text-[10px] font-mono text-neutral-200 hover:bg-red-500/20 cursor-pointer"
                      title="Click to remove"
                    >
                      {options.find((o) => o.key === k)?.label ?? k} x
                    </button>
                  ))}
                </div>
              )}
              <div className="max-h-72 overflow-y-auto border border-neutral-800 bg-neutral-950 p-2 space-y-3">
                {roleGroups.map((g) => {
                  const list = options.filter(
                    (r) => r.group === g && (!roleSearch.trim() || r.label.toLowerCase().includes(roleSearch.trim().toLowerCase()))
                  );
                  if (list.length === 0) return null;
                  return (
                    <div key={g}>
                      <p className="text-[10px] font-mono uppercase tracking-wider text-neutral-500 mb-1">{g}</p>
                      {list.map((r) => (
                        <label key={r.key} className="flex items-center gap-2 py-0.5 text-xs text-neutral-300 cursor-pointer">
                          <input type="checkbox" checked={selectedRoles.includes(r.key)} onChange={() => toggleRole(r.key)} />
                          {r.label}
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Reason / training passed</label>
              <textarea name="reason" required rows={4} maxLength={500} className={inputClass} />
            </div>
            <button type="submit" disabled={pending || selectedRoles.length === 0} className={btnClass}>
              {pending ? 'Sending...' : selectedRoles.length > 1 ? `Send ${selectedRoles.length} requests` : 'Send request'}
            </button>
            <p className="text-[11px] text-neutral-500">Silver or Gold Command approves or denies it. When approved, the bot gives the role on Discord automatically.</p>
          </form>
          )}

          <div className={`bg-neutral-900 border border-neutral-800 p-6 ${canRequestRoles ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
            <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-4">Recent requests</h3>
            {requests.length === 0 ? (
              <p className="text-xs font-mono text-neutral-500">No role requests yet.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {requests.map((r) => (
                  <div key={r.id} className="bg-neutral-950 border border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-neutral-300">
                      <span className="font-mono font-bold">{r.target_name || r.target_discord_id}</span>
                      <span className="text-neutral-500"> - </span>
                      {roleNames[r.role_key] ?? ROLE_OPTIONS.find((o) => o.key === r.role_key)?.label ?? r.role_key}
                      <span className="text-neutral-500"> (by {r.requested_by})</span>
                    </div>
                    {canReview && r.status === 'pending' && (
                      <div className="flex gap-2">
                        <button
                          disabled={pending}
                          onClick={() => startTransition(async () => setResult(await decideRoleRequest(r.id, true)))}
                          className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[10px] font-mono uppercase tracking-wider cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          disabled={pending}
                          onClick={() => startTransition(async () => setResult(await decideRoleRequest(r.id, false)))}
                          className="px-3 py-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-[10px] font-mono uppercase tracking-wider cursor-pointer"
                        >
                          Deny
                        </button>
                      </div>
                    )}
                    <span
                      className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border ${
                        r.status === 'approved'
                          ? 'text-emerald-300 border-emerald-500/30'
                          : r.status === 'denied'
                          ? 'text-red-300 border-red-500/30'
                          : 'text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'bars' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <form onSubmit={(e) => submit(e, barFromTrainings, () => {})} className="bg-neutral-900 border border-neutral-800 p-6 space-y-4">
            <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider">Bar from trainings</h3>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Member's Discord ID</label>
              <input name="target" required placeholder="Right click them > Copy User ID" className={inputClass} />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Barred from which training</label>
              <select name="trainingKey" required defaultValue="" className={inputClass}>
                <option value="" disabled>
                  Choose a training...
                </option>
                {TRAINING_TEMPLATES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-1">Reason</label>
              <textarea name="reason" required rows={4} maxLength={300} className={inputClass} />
            </div>
            <button type="submit" disabled={pending} className={btnClass}>
              {pending ? 'Saving...' : 'Bar from trainings'}
            </button>
            <p className="text-[11px] text-neutral-500">
              They can't book that training and are taken off any upcoming one they're booked on. The bar ends automatically when a new training of the same type is posted.
            </p>
          </form>

          <div className="bg-neutral-900 border border-neutral-800 p-6 lg:col-span-2">
            <h3 className="text-sm font-bold text-neutral-100 uppercase tracking-wider mb-4">Currently barred</h3>
            {bars.length === 0 ? (
              <p className="text-xs font-mono text-neutral-500">Nobody is barred.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {bars.map((b) => (
                  <div key={b.id} className="bg-neutral-950 border border-neutral-800 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-neutral-300">
                      <span className="font-mono font-bold">{b.target_name || b.discord_id}</span>
                      <span className="text-neutral-500"> - </span>
                      {b.training_title || b.training_key}
                      <span className="text-neutral-500"> (by {b.barred_by})</span>
                      {b.reason && <div className="text-neutral-500 mt-1">{b.reason}</div>}
                    </div>
                    <button
                      disabled={pending}
                      onClick={() => startTransition(async () => setResult(await liftTrainingBar(b.id)))}
                      className="px-3 py-1 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50 text-[10px] font-mono uppercase tracking-wider cursor-pointer"
                    >
                      Lift bar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
