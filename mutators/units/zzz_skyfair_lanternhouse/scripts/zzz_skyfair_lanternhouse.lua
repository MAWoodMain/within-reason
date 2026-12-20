local lens = piece("lens")

function script.Create()
  Spin(lens, y_axis, 0.72, 1.4)
end

function script.Killed()
  return 0
end
