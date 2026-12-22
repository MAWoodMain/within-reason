package launch

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"regexp"
	"slices"
)

// LANInvite is carried over stdin to avoid putting the lobby password in argv.
type LANInvite struct {
	Address  string `json:"address"`
	Password string `json:"password"`
	Game     string `json:"game"`
	Engine   string `json:"engine"`
	Map      string `json:"map"`
	Side     string `json:"side"`
}

const LANPort = 28452

func allowedAddress(ip netip.Addr, host bool, networks []netip.Prefix) bool {
	if !ip.Is4() || !ip.IsPrivate() {
		return false
	}
	for _, network := range networks {
		if !network.Addr().IsPrivate() || !network.Contains(ip) {
			continue
		}
		if host {
			if network.Addr() == ip {
				return true
			}
			continue
		}
		if network.Addr() == ip || network.Masked().Addr() == ip {
			continue
		}
		// Exclude directed broadcasts on broadcast-capable subnets.
		if network.Bits() < 31 && !network.Contains(ip.Next()) {
			continue
		}
		return true
	}
	return false
}

func (c LocalCatalog) lanScript(invite LANInvite, host bool, networks []netip.Prefix) (string, error) {
	ip, err := netip.ParseAddr(invite.Address)
	if err != nil || !allowedAddress(ip, host, networks) {
		return "", errors.New("choose a private address on your local subnet")
	}
	if !regexp.MustCompile("^[0-9a-f]{32}$").MatchString(invite.Password) ||
		(invite.Side != "Armada" && invite.Side != "Cortex") {
		return "", errors.New("invalid LAN invite")
	}
	if c.Game != invite.Game || c.Engine != invite.Engine || !safeValue(c.Game) || !safeValue(invite.Map) || !slices.Contains(c.Maps, invite.Map) {
		return "", errors.New("match the host's engine, game and map before joining")
	}
	if !host {
		return fmt.Sprintf("[GAME]\n{\n HostIP=%s;\n HostPort=%d;\n IsHost=0;\n MyPlayerName=Guest;\n MyPasswd=%s;\n}\n", ip, LANPort, invite.Password), nil
	}
	guest := "Cortex"
	if invite.Side == "Cortex" {
		guest = "Armada"
	}
	return fmt.Sprintf(`[GAME]
{
 GameType=%s;
 MapName=%s;
 StartPosType=0;
 IsHost=1;
 HostIP=%s;
 HostPort=%d;
 MyPlayerName=Host;
 [PLAYER0]{Name=Host; Team=0; Spectator=0;}
 [PLAYER1]{Name=Guest; Team=1; Spectator=0; Password=%s;}
 [TEAM0]{TeamLeader=0; AllyTeam=0; Side=%s; RGBColor=0.2 0.6 1.0;}
 [TEAM1]{TeamLeader=1; AllyTeam=1; Side=%s; RGBColor=1.0 0.25 0.25;}
 [ALLYTEAM0]{NumAllies=0;}
 [ALLYTEAM1]{NumAllies=0;}
}
`, c.Game, invite.Map, ip, LANPort, invite.Password, invite.Side, guest), nil
}

func (c LocalCatalog) LAN(ctx context.Context, invite LANInvite, host bool, started func()) error {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return err
	}
	var networks []netip.Prefix
	for _, addr := range addrs {
		if p, err := netip.ParsePrefix(addr.String()); err == nil {
			networks = append(networks, p)
		}
	}
	script, err := c.lanScript(invite, host, networks)
	if err != nil {
		return err
	}
	if host {
		listener, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(invite.Address), Port: LANPort})
		if err != nil {
			return errors.New("LAN game port is already in use")
		}
		listener.Close()
	}
	return c.runScript(ctx, script, started)
}
