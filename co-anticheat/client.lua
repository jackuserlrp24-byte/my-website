CreateThread(function()
    while true do
        Wait(15000)
        TriggerServerEvent('co_anticheat:beat')
    end
end)

CreateThread(function()
    Wait(30000) -- let the character spawn / load in first
    local C = Config.Client
    while true do
        Wait(C.intervalMs)
        local ped = PlayerPedId()
        local pid = PlayerId()

        if C.godmode and GetPlayerInvincible(pid) and not IsEntityDead(ped) then
            TriggerServerEvent('co_anticheat:report', 'godmode', 'player invincible flag set')
        end

        if C.invisible and not IsEntityVisible(ped) and not IsEntityDead(ped) and not IsCutsceneActive() then
            TriggerServerEvent('co_anticheat:report', 'invisible', 'ped not visible')
        end

        if C.damageModifier and GetPlayerWeaponDamageModifier(pid) > 1.01 then
            TriggerServerEvent('co_anticheat:report', 'damage_modifier', ('x%.2f'):format(GetPlayerWeaponDamageModifier(pid)))
        end

        if C.speed and not IsPedInAnyVehicle(ped, false) and not IsPedFalling(ped) and not IsPedRagdoll(ped)
            and not IsPedInParachuteFreeFall(ped) and GetPedParachuteState(ped) <= 0 and not IsEntityAttached(ped)
            and not IsPedSwimming(ped) then
            local speed = GetEntitySpeed(ped)
            if speed > C.onFootMaxSpeed then
                TriggerServerEvent('co_anticheat:report', 'speedhack', ('%.1f m/s on foot'):format(speed))
            end
        end
    end
end)
