# co-anticheat

1. Drop `co-anticheat` in resources, `ensure co-anticheat` in server.cfg.
2. server.cfg:
   ```
   set co_portal_url "https://YOUR-PORTAL-DOMAIN"
   set co_mod_secret "same value as FIVEM_MOD_SECRET on the website"
   add_ace group.admin co_anticheat.bypass allow
   ```
3. Run `supabase/anticheat-setup.sql` in Supabase, then redeploy the website with the updated files.

Instant-ban detections ban at once (kick + portal ban + CO-StaffMenu in-game ban list + DM with the appeal link).
Strikes ban after 3 in 24h (`ANTICHEAT_STRIKE_LIMIT` / `ANTICHEAT_STRIKE_WINDOW_HOURS`). Set `ANTICHEAT_DISCORD_BAN=true` to also ban on Discord.
The detections show up in the player's ban appeal ticket (Discord + portal).
Bans use the same queue as staff bans, so accepting an appeal unbans them in game with no extra step.
