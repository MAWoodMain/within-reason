-- Shared by the synced catalog and the unsynced experience bar.
local thresholds = {
	[0] = 0, 0.10, 0.25, 0.45, 0.70, 1.00, 1.40, 1.90, 2.50, 3.25, 4.20,
}

return { thresholds = thresholds, maxRank = #thresholds }
