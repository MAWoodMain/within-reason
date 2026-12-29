package picker

import (
	"syscall"
	"unsafe"
)

// ShowWarning complements stderr when a browser launched the standalone helper.
func ShowWarning(message string) {
	title, _ := syscall.UTF16PtrFromString("Within Reason")
	text, err := syscall.UTF16PtrFromString(message)
	if err != nil {
		return
	}
	const mbIconWarning = 0x30
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(
		0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), mbIconWarning,
	)
}
