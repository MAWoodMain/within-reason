# 🔑 Account-linked agents

Each installation belongs to the account that approves it in the browser. The effective permissions are the intersection of the account's current roles, the original approval and any narrower administrator restrictions. Hosting and administration are independent. Removing a role removes grants that depended on it. Granting a role later requires fresh browser approval for additional capabilities.

## Version 1 API

The base path is `/api/v1/agents`. Use HTTPS. Request a login with POST /device and a short installation name. Display the returned code to the user and open /cli. Keep the device secret private. POST /token with the device secret every five seconds for up to ten minutes. A 202 means pending, 403 denied, 410 expired or consumed, 429 slow down. A successful exchange returns a bearer credential once. A lobby restart cancels pending codes.

Use the credential only as an Authorization bearer on this API. There is no cookie or admin token fallback. GET /me returns the agent ID, current account roles, original ceiling after role changes, active scopes and expiry. POST /logout revokes that installation. Account deletion and signing out everywhere revoke all linked installations. Signing out of just the browser leaves approved agents connected.

| Account permission | Default grants | Optional grants |
| --- | --- | --- |
| Signed in | GET /rooms (counts and modes), GET /presets | |
| Can host | Player grants | POST /presets with name and modOptions, create only |
| Admin | GET /status, /history, /releases and /matches/summary?mode=td, POST /scale | POST /deploy and /rollback |

Send JSON for writes. Scaling takes revision from /status and spare from zero to the configured maximum. Automatic scaling must be on. This changes the spare target only. Releases take revision from /releases and the exact full sha of the candidate or previous release. A 202 queues a request. Follow the existing controller until completion. On 409 read current state and review before retrying. Unhealthy service recovery stays with the controller. Direct restarts, personal match data, raw logs, arbitrary host commands, credentials and backup restores are outside this API.

Accounts hold credential digests, permissions and the latest 10,000 audit events. Protect account database backups. Revocations made after a restored database snapshot can be lost. Invalidate prior grants before reopening an old account database. Events retain time, agent ID, actor, action, outcome and bounded change details, excluding request bodies and credentials. Deleting an account removes its agents and anonymises the actor field. Keep each device private and revoke lost installations promptly.
