package launch

import (
	"net/netip"
	"strings"
	"testing"
)

func TestLAN(t *testing.T) {
	catalog := LocalCatalog{Game: "Game", Engine: "2026", Maps: []string{"Map"}}
	host := []netip.Prefix{netip.MustParsePrefix("192.168.1.8/24")}
	guest := []netip.Prefix{netip.MustParsePrefix("192.168.1.9/24")}
	invite := LANInvite{"192.168.1.8", strings.Repeat("a", 32), "Game", "2026", "Map", "Armada"}
	for _, item := range []struct {
		network []netip.Prefix
		host    bool
		want    string
	}{{host, true, "TeamLeader=1"}, {guest, false, "MyPlayerName=Guest"}} {
		script, err := catalog.lanScript(invite, item.host, item.network)
		if err != nil || !strings.Contains(script, item.want) || !strings.Contains(script, invite.Password) {
			t.Fatal("LAN script", err)
		}
	}
	for _, address := range []string{"8.8.8.8", "192.168.1.0", "192.168.1.255", "192.168.2.1", "192.168.1.9", "127.0.0.1", "localhost"} {
		bad := invite
		bad.Address = address
		if _, err := catalog.lanScript(bad, false, guest); err == nil {
			t.Fatal(address)
		}
	}
	if _, err := catalog.lanScript(invite, true, guest); err == nil {
		t.Fatal("bound nonlocal interface")
	}
	invite.Engine = "old"
	if _, err := catalog.lanScript(invite, false, guest); err == nil {
		t.Fatal("accepted incompatible engine")
	}
}
