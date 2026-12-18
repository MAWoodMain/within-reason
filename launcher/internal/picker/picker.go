package picker

import "errors"

var (
	// ErrCancelled is returned when the user dismisses the folder picker dialog.
	ErrCancelled = errors.New("folder selection cancelled")
	// ErrUnavailable is returned when no native GUI folder dialog is available.
	ErrUnavailable = errors.New("native folder picker unavailable")
)
