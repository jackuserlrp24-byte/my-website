// Global type for the logged-in Discord user stored in the signed session cookie.
// Matches the payload written in app/api/auth/discord/callback/route.ts.
interface DiscordSessionUser {
  id: string;
  username: string;
  global_name?: string;
  nickname?: string;
  avatar?: string | null;
  name?: string;
  [key: string]: unknown;
}
