/**
 * The built-in patrol banners live in public/patrol-banners/0.jpg ... N.jpg and are served by the site itself
 * (static assets, free). A patrol stores its pick as image_url = 'banner:N', so Book On / Not Attending keep the same one.
 */
export const BANNER_COUNT = 4;
export const BANNER_PREFIX = 'banner:';
const SITE = (process.env.CO_PORTAL_URL || 'https://www.centraloperationsportal.com').replace(/\/+$/, '');

/** Picks a random banner and returns its stored form, e.g. 'banner:2'. */
export function randomPatrolBanner(): string {
  return `${BANNER_PREFIX}${Math.floor(Math.random() * BANNER_COUNT)}`;
}

/** 'banner:N' -> the public URL of that banner; any other value (a normal URL, or empty) is returned as is. */
export function resolveBannerUrl(value?: string | null): string | null {
  if (!value) return null;
  if (!value.startsWith(BANNER_PREFIX)) return value;
  const n = Number(value.slice(BANNER_PREFIX.length));
  return Number.isInteger(n) && n >= 0 && n < BANNER_COUNT ? `${SITE}/patrol-banners/${n}.jpg` : null;
}
