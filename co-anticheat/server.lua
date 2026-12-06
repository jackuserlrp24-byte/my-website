local PORTAL_URL = GetConvar('co_portal_url', '')   -- e.g. set co_portal_url "https://your-portal.com"
local SECRET = GetConvar('co_mod_secret', '')       -- must equal FIVEM_MOD_SECRET on the website

local blacklistedWeapons, blacklistedModels = {}, {}
for _, w in ipairs(Config.BlacklistedWeapons) do blacklistedWeapons[joaat(w)] = w end
for _, m in ipairs(Config.BlacklistedModels) do blacklistedModels[joaat(m)] = m end

local handled = {}      -- src -> true once banned/kicked so one cheater does not spam the portal
local counters = {}     -- src -> { key -> { n, resetAt } }
local lastBeat = {}     -- src -> GetGameTimer()
local retryQueue = {}

local function exempt(src)
    return src == nil or src <= 0 or IsPlayerAceAllowed(src, Config.BypassAce)
end

local function identifier(src, kind)
    local id = GetPlayerIdentifierByType(src, kind)
    if not id then return nil end
    return (id:gsub('^' .. kind .. ':', ''))
end

local function postPortal(payload, attempt)
    if PORTAL_URL == '' or SECRET == '' then
        print('^1[co-anticheat]^7 co_portal_url / co_mod_secret are not set - detection was NOT sent to the portal.')
        return
    end
    PerformHttpRequest(PORTAL_URL .. '/api/anticheat', function(status)
        if status ~= 200 and (attempt or 1) < 5 then
            retryQueue[#retryQueue + 1] = { payload = payload, attempt = (attempt or 1) + 1, at = GetGameTimer() + 30000 }
        end
    end, 'POST', json.encode(payload), { ['Content-Type'] = 'application/json', ['Authorization'] = 'Bearer ' .. SECRET })
end

CreateThread(function()
    while true do
        Wait(5000)
        local now = GetGameTimer()
        for i = #retryQueue, 1, -1 do
            local r = retryQueue[i]
            if now >= r.at then
                table.remove(retryQueue, i)
                postPortal(r.payload, r.attempt)
            end
        end
    end
end)

-- severity: 'ban' (instant) or 'strike'
local function flag(src, dtype, detail, severity)
    if exempt(src) or handled[src] then return end
    local discord = identifier(src, 'discord')
    local name = GetPlayerName(src) or 'Unknown'
    local license = identifier(src, 'license')
    print(('^3[co-anticheat]^7 %s (%s) - %s - %s [%s]'):format(name, discord or 'no discord', dtype, detail or '', severity))

    if discord then
        postPortal({ discordId = discord, username = name, license = license, type = dtype, detail = detail, severity = severity })
    end

    if severity == 'ban' then
        handled[src] = true
        DropPlayer(src, 'You have been banned by Central Operations Anti-Cheat.\nIf you think this is a mistake, appeal on the portal (the link was sent to your Discord DMs).')
    end
end

local function bump(src, key, limit, seconds)
    counters[src] = counters[src] or {}
    local c = counters[src][key]
    local now = GetGameTimer()
    if not c or now > c.resetAt then
        c = { n = 0, resetAt = now + seconds * 1000 }
        counters[src][key] = c
    end
    c.n = c.n + 1
    return c.n > limit
end

-- ===== Connect: require Discord =====
AddEventHandler('playerConnecting', function(_, _, deferrals)
    local src = source
    deferrals.defer()
    Wait(0)
    if Config.RequireDiscord and not exempt(src) and not identifier(src, 'discord') then
        deferrals.done('Open Discord and restart FiveM - Central Operations needs your Discord to be running.')
        return
    end
    deferrals.done()
end)

AddEventHandler('playerDropped', function()
    local src = source
    handled[src], counters[src], lastBeat[src] = nil, nil, nil
end)

-- ===== Honeypot events =====
for _, ev in ipairs(Config.HoneypotEvents) do
    RegisterNetEvent(ev, function()
        flag(source, 'honeypot_event', ev, 'ban')
    end)
end

-- ===== Explosions =====
AddEventHandler('explosionEvent', function(sender, ev)
    local src = tonumber(sender)
    if exempt(src) then return end
    if Config.BlacklistedExplosions[ev.explosionType] then
        CancelEvent()
        flag(src, 'blacklisted_explosion', ('explosion type %s'):format(ev.explosionType), 'ban')
        return
    end
    if bump(src, 'explosion', Config.ExplosionLimit.count, Config.ExplosionLimit.seconds) then
        CancelEvent()
        flag(src, 'explosion_spam', ('more than %d explosions in %ds'):format(Config.ExplosionLimit.count, Config.ExplosionLimit.seconds), 'ban')
    end
end)

-- ===== Weapons =====
AddEventHandler('giveWeaponEvent', function(sender, data)
    local src = tonumber(sender)
    if exempt(src) then return end
    local w = blacklistedWeapons[data.weaponType]
    if w then
        CancelEvent()
        flag(src, 'blacklisted_weapon', 'given ' .. w, 'ban')
    end
end)

AddEventHandler('weaponDamageEvent', function(sender, data)
    local src = tonumber(sender)
    if exempt(src) then return end
    local w = blacklistedWeapons[data.weaponType]
    if w then
        CancelEvent()
        flag(src, 'blacklisted_weapon', 'damage with ' .. w, 'ban')
    end
end)

-- ===== Clearing other players' tasks =====
AddEventHandler('clearPedTasksEvent', function(sender, data)
    local src = tonumber(sender)
    if exempt(src) then return end
    local ped = NetworkGetEntityFromNetworkId(data.pedId)
    if ped and ped ~= 0 and IsPedAPlayer(ped) then
        local owner = NetworkGetEntityOwner(ped)
        if owner and owner ~= src then
            CancelEvent()
            flag(src, 'clear_tasks', 'cleared tasks of player ' .. tostring(owner), 'strike')
        end
    end
end)

-- ===== Entity spawns =====
AddEventHandler('entityCreating', function(entity)
    if not DoesEntityExist(entity) then return end
    local owner = NetworkGetEntityOwner(entity)
    if not owner or owner <= 0 or exempt(owner) then return end

    local model = GetEntityModel(entity)
    local bad = blacklistedModels[model]
    if bad then
        CancelEvent()
        flag(owner, 'blacklisted_model', 'spawned ' .. bad, 'ban')
        return
    end

    -- Only entities spawned by scripts (population type 7), never ambient NPC traffic.
    if GetEntityPopulationType(entity) ~= 7 then return end
    local kind = GetEntityType(entity)
    local key, limit = nil, nil
    if kind == 2 then key, limit = 'veh', Config.EntitySpam.vehicles
    elseif kind == 1 then key, limit = 'ped', Config.EntitySpam.peds
    elseif kind == 3 then key, limit = 'obj', Config.EntitySpam.objects end
    if key and bump(owner, key, limit, Config.EntitySpam.seconds) then
        CancelEvent()
        flag(owner, 'entity_spam', ('%s spawn spam'):format(key), 'strike')
    end
end)

-- ===== Client reports (spoofable, so only ever strikes) =====
local allowedReports = { godmode = true, invisible = true, speedhack = true, damage_modifier = true }

RegisterNetEvent('co_anticheat:report', function(dtype, detail)
    local src = source
    if not allowedReports[dtype] then return end
    if bump(src, 'report', 5, 60) then return end -- stop a client flooding the portal
    flag(src, dtype, tostring(detail or ''):sub(1, 120), 'strike')
end)

RegisterNetEvent('co_anticheat:beat', function()
    lastBeat[source] = GetGameTimer()
end)

CreateThread(function()
    if not Config.Heartbeat.enabled then return end
    while true do
        Wait(15000)
        local now = GetGameTimer()
        for _, id in ipairs(GetPlayers()) do
            local src = tonumber(id)
            if not exempt(src) then
                lastBeat[src] = lastBeat[src] or now -- grace starts when we first see them
                if now - lastBeat[src] > Config.Heartbeat.graceSeconds * 1000 then
                    lastBeat[src] = now + 60000
                    DropPlayer(src, 'Anti-cheat client did not respond. Restart FiveM and rejoin.')
                end
            end
        end
    end
end)
