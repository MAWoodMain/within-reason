# 🛠️ Agent operations and recovery

The independent monitor owns rules, the stop switch and approval queue. Only the release controller operates containers. Its read-only control mount accepts fixed actions. Paths, images, commands and container names never come from agents. The monitor has no Docker socket.

## Defaults

- Scaling follows the existing configured limits. Idle workers missing heartbeats for 45 seconds restart. Repeated failures can recreate an idle worker using its pinned image. Repairs are limited to three per slot per hour with two minutes between attempts. The lobby must confirm the slot is unreserved and fence it before any change. Occupied slots cannot be selected.
- Failed scheduled settings backups retry at most three times per hour, two minutes apart, with verification. Unhealthy frontend, gateway and replay containers require the recovery setting as well as the services rule. Restarts have a ten minute cooldown.
- The existing transactional restore protects a failed switch. A separate rollback rule watches the first five minutes after deployment for a newly installed component reporting unhealthy for a full minute. This rule allows one rollback per hour and pauses automatic deployments. Missing telemetry alone never triggers a rollback.
- Start with automatic deployment paused. Discovery still runs every ten minutes. An administrator can explicitly deploy a candidate or enable unattended updates in Deployments. Agent deploy and rollback commands always create requests bound to the exact release revision and SHA.
- Lobby restarts require a second account, room persistence and a successful maintenance lock. They are limited to two per hour and at least ten minutes apart. No arbitrary shell, occupied worker restart or data deletion operation exists.

## Emergency stop

Stop prevents new controller actions, cancels queued proposals and pauses rollouts at safe boundaries. An operation already running, a critical switch or a safety restore can finish. Games, scheduled snapshots, monitoring and Docker restart policies continue. During a lobby outage, an unexpired cached administrator grant can only read or stop. Resuming needs live authorisation. Missing control state blocks controller automation. Inspect current release state and the action journal before resuming.
