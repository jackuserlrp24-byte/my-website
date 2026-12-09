// Real patrols live in the main patrol channel; test patrols (title starts with [TEST]) go to their own channel
// so they never touch the real one.
export const PATROL_CHANNEL_ID = '1532786346920247398';
export const TEST_PATROL_CHANNEL_ID = '1571300231021203476';

export const isTestPatrolTitle = (title: string | null | undefined): boolean => /^\[test\]/i.test((title || '').trim());

export const patrolChannelFor = (title: string | null | undefined): string =>
  isTestPatrolTitle(title) ? TEST_PATROL_CHANNEL_ID : PATROL_CHANNEL_ID;
