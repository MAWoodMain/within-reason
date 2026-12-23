# Per-server privacy notices

Account-enabled hosts can publish their own Markdown notice in **Admin → Privacy & Data Policy**. Nothing is enabled by default. Each installation stores its own documents in the accounts database. This feature does not publish any operator's notice with the software.

## Publishing

1. Upload a UTF-8 file (up to 128 KiB) or paste its text. Preview it in the portal. The viewer supports headings (# through ###), dash or star lists, bold text and HTTPS or mailto links. Other syntax is treated as text. Images and raw HTML cannot embed content.
2. Enter a short summary and check the age setting. The optional 18+ declaration asks for confirmation without a birth date. It is a self-declaration, not an identity check. Existing confirmations carry over.
3. Flag material changes and choose when they take effect. The date picker uses the administrator's local time. Leaving it blank makes publication effective immediately. The material flag labels the change. It does not send email or defer processing. If you need to notify inactive users separately, arrange that before changing how you process their data.
4. Confirm publication. **The text and summary become public immediately, including scheduled versions.** Keep private contact details and secrets out of uploads. The public page at `/privacy` shows the current notice and any upcoming replacement. All published versions remain available by number.
5. Check publication history for counts of acknowledgements from accounts still on the system. To restore an earlier document, load it as a new version, review its settings and publish. Only one version can be scheduled. Publishing immediately supersedes a pending version. There is no edit, delete or unpublish action.

## Player experience

The sign-in screen links to the notice before requesting email. Account creation requires an explicit acknowledgement of the current version. Existing players including administrators receive a prompt at their next visit or on a periodic check in an open client. A running match defers the prompt until players return to the lobby. Players can read the policy in place, sign out and manage or delete their accounts without accepting an update. Clients can revisit the notice from the header.

Acknowledgement records that the policy was provided. It does not collect consent for separate optional processing. The receipt stores the account ID, version, SHA-256 digest of the document and timestamp. Age confirmations separately record the account, source and time. Both are removed when the account is deleted.

## JSON API

Use the existing authenticated admin session or machine API bearer credentials for administrator operations. Send JSON with `Content-Type: application/json` on writes. Dates are Unix milliseconds. Do not cache user-specific responses.

| Method and route | Purpose |
| --- | --- |
| GET /api/privacy | Current and upcoming metadata, plus account-specific status when signed in |
| GET /api/privacy/:version | Published version including Markdown |
| GET /api/admin/privacy | Admin history, newest first, with receipt counts and total accounts |
| POST /api/admin/privacy | Publish a new version and return its document |
| POST /api/admin/privacy/adult-confirmations | Record operator confirmations for 1–100 distinct known adult account IDs using `{"accountIds":["…"]}`. Returns `{"confirmed":1}` for one account. Never acknowledges a document |
| POST /api/account/privacy | Acknowledge the current document with `accountId`, `version`, `digest` and, when required, `adultConfirmed: true` |
| POST /api/account/register | Add `privacy` containing the current `version`, `digest` and, if adults-only, `adultConfirmed: true` to the normal registration request |

To publish, use the newest version number as `latest` (0 before the first publication). Include `markdown`, a `summary` of 1–1000 characters and a boolean `material` flag. Optional `adultsOnly` defaults to false. Set it explicitly on every publication to keep an age restriction. Optional `effectiveAt` must be a future timestamp. A stale publication or acknowledgement returns HTTP 409. Reload current metadata and review the changes before resubmitting. Restricted lobby writes return HTTP 428 pending acknowledgement.
