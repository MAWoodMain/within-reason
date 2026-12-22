package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/signal"
	"syscall"

	"within-reason/launcher/internal/launch"
)

func runLAN(command string, args []string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) != 0 || stdin == nil {
		return 2
	}
	var invite launch.LANInvite
	data, err := io.ReadAll(io.LimitReader(stdin, 4097))
	if err != nil || len(data) > 4096 || json.Unmarshal(data, &invite) != nil {
		return 2
	}
	catalog, err := launch.DiscoverLocal(envWithFallback("WITHIN_REASON_BAR_DIR", "BAR_RESUME_BAR_DIR"))
	if err == nil {
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer cancel()
		err = catalog.LAN(ctx, invite, command == "lan-host", func() { fmt.Fprintln(stdout, "WR_STARTED") })
	}
	if err != nil {
		fmt.Fprintln(stderr, "LAN game failed:", err)
		return 1
	}
	return 0
}
