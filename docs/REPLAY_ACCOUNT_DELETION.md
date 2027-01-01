# Managing replay masking after account deletion

On deletion the account database records match IDs associated with verified browser sessions and manually reviewed player slots. The archive processes these reviews on startup and immediately after account deletion. It never selects records by display name. Older recordings without a trustworthy account link require manual identification.

Deleting an account also clears its [Last Toll campaign progress](ORDER_OF_THE_LAST_TOLL.md#unlocking-missions) on this server. Linking an old match to a new account does not restore mission unlocks.

## Review older games before linking

In Admin → Accounts, verify the target account by email or player ID. Open Review match history and search for the historical name. Confirm the date, map and player slot against independent evidence of participation. Names can repeat and imported rosters may include players who never joined. Leave uncertain slots unchecked.

Linking a slot gives that account access to the match summary and includes the match in deletion reviews. Each participant has a separate link. To reverse a mistake, use Review manual links on the same account and unlink the affected slots. This cannot change automatic links.

## What happens to linked matches

* A pending or failed match is hidden from archive listings, downloads, bundles, analytics and diagnostic reads. The normal storage budget skips it. Live matches wait for finalisation.
* The worker replaces the whole roster with match-local labels. It removes chat, markers, log messages, client metadata, host and account fields, known feedback messages, and Lua messages containing the original literal player names. It rebuilds both start scripts, including the compressed copy embedded in the game data packet. It preserves supported gameplay commands, team statistics, the random seed, map and mod checksums, game options including simulation dates, and remaining Lua messages.
* A verified-format recording is replaced atomically. A private digest checkpoint supports retries. An unsupported recording or an incomplete replay write prevents publication and leaves the original available only on local storage for repair. Completed masks become subject to the ordinary archive storage limits again.
* The worker removes the linked match's separate raw log, script, interviews, reports, administrative notes and tags because they can identify other participants. It masks the roster and lane identifiers and removes free-form telemetry extras. Structured gameplay statistics remain in the separate metrics database. Existing matches and personal statistics for other accounts are preserved.
* Masked files can still contain identifying information in mod settings, encoded payloads and gameplay patterns. Treat them as private. Restrict access like any original recording. Never use the playable binary as a remote diagnostic export. The stricter inspection filter can change simulated outcomes.

[Censored replay diagnostics for all modes](MATCH_TELEMETRY_AND_DEBUGGING_GUIDE.md#full-censored-campaign-replays) use a separate restrictive filter and skip pending and masked games. Remove any downloaded copies separately.

## Resolving a review

1. Check the account deletion review in the admin portal. Pending recordings may still be playing. Allow the match to finish before investigating a stalled review.
2. For a blocked match, inspect its directory privately on the server. Check available space, permissions, malformed metadata and unsupported engine revisions. Preserve incomplete recordings, including temporary replay files, in restricted storage during investigation. Do not publish raw recordings, logs or player data in bug reports.
3. Resolve the cause and restart the service at an appropriate maintenance window. The server retries unfinished masks from both deletion reviews and independent archive markers. Do not remove the pending marker or edit the digest to bypass masking.
4. Verify the replay and review separate copies, including backups or previous exports, before marking the review complete. The API refuses to resolve pending and blocked reviews.

## Verification

Run `npm test -- server/tests/sanitizeReplay.test.ts server/tests/accounts.test.ts server/tests/matchArchive.test.ts`. For a new engine version or mod, use private copies to compare frame counts, command sequences, standalone playback and live resume checksums with the original, including a point after chat and a late join. Never modify a local game installation. Successful early checksums cannot guarantee identical gameplay for every frame or game version.
