Config = {}

-- Players with this ACE are never checked:  add_ace group.admin co_anticheat.bypass allow
Config.BypassAce = 'co_anticheat.bypass'

-- Kick anyone who connects without Discord running (the portal bans by Discord id).
Config.RequireDiscord = true

-- Client heartbeat: kick (no ban) if the anti-cheat client script stops reporting.
Config.Heartbeat = { enabled = true, graceSeconds = 90 }

-- Portal bans are 'ban' (instant). Everything marked 'strike' only counts towards the portal's strike limit (default 3 in 24h).
-- Events nobody on your server uses. Cheat menus fire these; if any of your own resources use a name here, remove it.
Config.HoneypotEvents = {
    'AdminMenu:giveCash',
    'adminmenu:allowall',
    'mellotrainer:adminKick',
    'mellotrainer:adminTempBan',
    'antilag:getplayerinfo',
}

-- Weapons that are never allowed (checked when given and when used to deal damage).
Config.BlacklistedWeapons = {
    'WEAPON_RPG', 'WEAPON_MINIGUN', 'WEAPON_RAILGUN', 'WEAPON_HOMINGLAUNCHER', 'WEAPON_COMPACTLAUNCHER',
    'WEAPON_GRENADELAUNCHER', 'WEAPON_FIREWORK', 'WEAPON_RAYPISTOL', 'WEAPON_RAYCARBINE', 'WEAPON_RAYMINIGUN',
}

-- Explosion types that are never allowed (https://docs.fivem.net/natives/?_0xE3AD2BDBAEE269AC). 1 grenade launcher, 2 sticky, 4 rocket, 5 tank shell, 32 blimp, 35 plane rocket.
Config.BlacklistedExplosions = { [1] = true, [2] = true, [4] = true, [5] = true, [32] = true, [35] = true }

-- More than this many explosions from one player inside the window = ban.
Config.ExplosionLimit = { count = 6, seconds = 10 }

-- Vehicles / peds / objects a player must never spawn (model names).
Config.BlacklistedModels = {
    'rhino', 'lazer', 'hydra', 'savage', 'hunter', 'apc', 'khanjali', 'oppressor', 'oppressor2', 'cargoplane',
    'jet', 'buzzard', 'valkyrie', 'akula', 'annihilator', 'barrage', 'chernobog', 'scarab', 'thruster',
}

-- Script-created entities spawned by one player inside the window before it counts as a strike (your own police/props scripts count too - keep it high).
Config.EntitySpam = { vehicles = 15, peds = 20, objects = 60, seconds = 10 }

-- Client-side checks (reported to the server, always only a strike).
Config.Client = {
    godmode = true,
    invisible = true,
    speed = true,         -- on-foot speed (noclip / speedhack)
    onFootMaxSpeed = 14.0, -- m/s, a sprinting ped is ~7
    damageModifier = true,
    intervalMs = 2500,
}
