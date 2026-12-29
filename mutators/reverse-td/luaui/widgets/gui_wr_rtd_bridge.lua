function widget:GetInfo()
    return {name="Reverse TD • State", layer=-100, enabled=true, author="Within Reason"}
end

function widget:Initialize()
    widgetHandler:RegisterGlobal("WR_RTD_Update", function(state)
        WG.WR_RTD = state
    end)
end

function widget:Shutdown()
    widgetHandler:DeregisterGlobal("WR_RTD_Update")
    WG.WR_RTD = nil
end
