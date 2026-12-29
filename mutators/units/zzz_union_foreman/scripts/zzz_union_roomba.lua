local lidar = piece("lidar")

function script.Create()
    Spin(lidar, y_axis, 5)
end

function script.StartMoving()
    Spin(lidar, y_axis, 16, 25)
end

function script.StopMoving()
    Spin(lidar, y_axis, 5, 12)
end

function script.Killed()
    Explode(lidar, SFX.FALL + SFX.SMOKE)
    return 0
end
