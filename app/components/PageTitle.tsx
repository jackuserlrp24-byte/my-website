'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const SITE = 'Central Operations Portal';

// Most specific (longest) prefix wins, so "/dashboard/command/loa" beats "/dashboard/command".
const TITLES: Record<string, string> = {
  '/': 'Login',
  '/about': 'About',
  '/info': 'Info',
  '/tos': 'Terms of Service',
  '/appeal': 'Appeal',
  '/app/appeal': 'Appeal',
  '/whitelistprocess': 'Whitelist Application',
  '/services': 'Services',
  '/dutyguide': 'Duty Guide',
  '/developer': 'Developer',
  '/trainer': 'Trainer',

  '/dashboard': 'Dashboard',
  '/dashboard/appeals': 'Appeals',
  '/dashboard/calendar': 'Calendar',
  '/dashboard/command': 'Command',
  '/dashboard/command/loa': 'Command - LOA',
  '/dashboard/command/met-police': 'Command - Met Police',
  '/dashboard/developer': 'Developer',
  '/dashboard/divisions': 'Divisions',
  '/dashboard/management': 'Management',
  '/dashboard/patrols': 'Patrols',
  '/dashboard/profile': 'Profile',
  '/dashboard/roster': 'Roster',
  '/dashboard/services': 'Services',
  '/dashboard/staff': 'Staff',
  '/dashboard/trainer': 'Trainer',
  '/dashboard/trainings': 'Trainings',

  '/staff': 'Staff',
  '/staff/activity': 'Staff - Activity',
  '/staff/appeals': 'Staff - Appeals',
  '/staff/loa': 'Staff - LOA',
  '/staff/logs': 'Staff - Logs',
  '/staff/management': 'Staff - Management',
  '/staff/patrols': 'Staff - Patrols',
  '/staff/requests': 'Staff - Requests',
  '/staff/weather': 'Staff - Weather',

  '/command': 'Command',
  '/command/acat': 'ACAT',
  '/command/announcements': 'Announcements',
  '/command/collisions': 'Collisions',
  '/command/firearms': 'Firearms',
  '/command/forms': 'Forms',
  '/command/loa': 'LOA',

  '/las': 'LAS',
  '/las/divisions': 'LAS - Divisions',
  '/las/my-details': 'LAS - My Details',
  '/las/policies': 'LAS - Policies',
  '/las/roster': 'LAS - Roster',

  '/met-police': 'Met Police',
  '/met-police/announcements': 'Met Police - Announcements',
  '/met-police/body-worn-video': 'Met Police - Body Worn Video',
  '/met-police/checks': 'Met Police - Checks',
  '/met-police/communications': 'Met Police - Communications',
  '/met-police/eforms': 'Met Police - E-Forms',
  '/met-police/evidence': 'Met Police - Evidence',
  '/met-police/forms': 'Met Police - Forms',
  '/met-police/incidents': 'Met Police - Incidents',
  '/met-police/law-book': 'Met Police - Law Book',
  '/met-police/my-details': 'Met Police - My Details',
  '/met-police/pnc': 'Met Police - PNC',
  '/met-police/policies': 'Met Police - Policies',
  '/met-police/reports': 'Met Police - Reports',
  '/met-police/roster': 'Met Police - Roster',
  '/met-police/statements': 'Met Police - Statements',
};

export function titleFor(pathname: string): string {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  let best = '';
  for (const key of Object.keys(TITLES)) {
    const match = key === '/' ? clean === '/' : clean === key || clean.startsWith(key + '/');
    if (match && key.length > best.length) best = key;
  }
  return best ? `${TITLES[best]} | ${SITE}` : SITE;
}

/** Keeps the browser tab title in sync with the page you are on (instead of showing the link). */
export default function PageTitle() {
  const pathname = usePathname() || '/';

  useEffect(() => {
    const wanted = titleFor(pathname);
    const apply = () => {
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    // Next can reset the <title> while navigating; put ours back if it does.
    const el = document.querySelector('title');
    if (!el) return;
    const obs = new MutationObserver(apply);
    obs.observe(el, { childList: true, characterData: true, subtree: true });
    return () => obs.disconnect();
  }, [pathname]);

  return null;
}
