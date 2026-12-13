# BriefReady

**From First Message to Verified Delivery.**

Quick Analyse turns a client request into source-linked requirements and an editable brief. Business Workspace adds private project records, an intake inbox, client reviews, reviewed scope revisions, quotations, and delivery acceptance.

## Run locally

Install Node.js 24 or later. From this directory:

```powershell
npm ci
npm start
```

Open the [judge demo](http://127.0.0.1:4173/judge) to explore sample projects without signing in. The [home page](http://127.0.0.1:4173/) opens Quick Analyse and links to the demo. For private projects, open [Business Workspace](http://127.0.0.1:4173/business) and choose **Create a workspace**.

The standalone HTML and static build open directly to Business Workspace. Choose **Open judge demo** for two sample projects or create a separate browser account. Browser projects are encrypted locally and tied to the current browser and origin. Clearing site data or losing the password can make them unrecoverable. The demo resets on exit or reload.

Offline checks simulate the checkout. Shared client links, live integrations, server accounts and isolated verification require the Node server. To update an existing clone, stop the server, run `git pull --ff-only` on `main`, then repeat the commands above.

To work on the React interface, run `npm ci`, `npm run typecheck`, then `npm run build`. Vite compiles the TypeScript and Tailwind styles and copies the assets to `dist/` for the Node server. `npm run dev` starts a development preview with API requests proxied to the Node server on port 4173.

For configured integrations, copy `.env.example` to `.env` and start with `node --env-file=.env server.mjs`. Keep `.env`, the database, backups, and logs out of shared archives.

## Guided demo and ProofEngine

For judge access, open http://127.0.0.1:4173/judge or choose **Open judge demo** on the business page. The server creates a temporary workspace with two synthetic projects. **Explore client request** opens the unresolved decision. **Open ProofEngine** jumps to a reviewed sample baseline. Reloading resumes the same demo in that browser profile. Separate browser profiles get separate sessions. The guest cookie is independent of regular sign-in. **Exit demo** removes the demo account, data and links. The server also cleans up expired sessions after two hours. Use synthetic data only. Live connections and external analysis are disabled for guest workspaces.

Sign in or create a workspace. On Overview choose **Start guided demo**. A synthetic enquiry leaves delivery at exactly ₹1,000 unspecified. Inspect Decision impact, receive the sample client reply, click **Approve response** on that question and save reviewed scope. Approve the three proposed charges. Run the API checks against build 1, inspect the failed row using **Trace**, then approve and run build 2. The same checks are available in Browser mode using an installed Google Chrome. Set BRIEFREADY_CHROME to an absolute executable path if necessary.

After build 2 passes, load the revised fee. Compare it with scope, select Approve, save the review, then publish. The former checks become stale. Review the new expectations and run build 3. Edit the delivery report and download it or choose **Review with client**. Check the selected criteria, text and expiration before creating the link. Link creation does not send a message. The shop is a controlled fixture. Use manual acceptance for the real client application.

## Workspace walkthrough

1. Add a request under **Projects**, or import an email or WhatsApp export under **Client inbox** and assign it.
2. Analyse the original in the project. Review classifications, verify quotes against the source, and inspect **Decision impact**. Suggestions from optional templates start as unanswered decisions.
3. Open **Clarifications** to track ownership and follow-up dates, enter responses, or draft an email. Opening an email draft leaves the send decision in the mail application.
4. Open **Client links** to share selected questions, the latest reviewed scope, or approved acceptance criteria. Copy the URL when it is created. Use **Refresh project** to load new replies. Review each response before it updates project records.
5. Save a reviewed snapshot under **Brief & scope**. Submit later instructions under **Scope changes**, review each proposal, then publish approved proposals together as a new version.
6. Enter prices in **Quotation** or add prices from the service catalogue. Review taxes and discounts before saving an issued revision. **Print / save PDF** uses the browser’s print-to-PDF function.
7. Generate and approve **Acceptance** criteria, record feedback, and mark the project complete once each deliverable has an accepted or inapplicable criterion.

## Data and migrations

SQLite is built into Node. The server creates `.data/briefready.db` unless `BRIEFREADY_DB` is set. Create operations are additive and guarded with `IF NOT EXISTS`. Schema version 2 added Gmail connections and short-lived OAuth state. Version 3 adds workspace-specific label monitoring and a record of processed Gmail IDs. The original anonymous browser project remains in local storage. Run a consistent SQLite backup before upgrading a previously used server, and preserve the data volume across restarts.

The database separates accounts, hashed sessions, owner-scoped projects, deduplicated inbox records, hashed client links, encrypted Gmail connections, and OAuth state. Versioned requirements, evidence, response reviews, quotations, acceptance records, and audit events are stored inside their project or review documents. Mutations use an expected project revision to prevent overwritten edits. Projects, inbox messages, and company settings are bound to the authenticated workspace. Deleting a project revokes its links and unassigns the associated inbox messages.

### Backup and recovery

Run `node backup.mjs <new-backup-file>` with `BRIEFREADY_DB` set to the persistent database used by the server. The command takes a consistent SQLite snapshot, checks its integrity, and refuses to replace an existing destination. Keep backups in restricted storage with the appropriate access controls. [Node SQLite backup API](https://nodejs.org/api/sqlite.html#sqlitebackupsource-db-path-options)

For a restore drill, copy a known-good backup to a fresh path, point a separate instance at that copy, and verify sign-in, project history, and a synthetic client review. To recover production, stop the affected instance, preserve its current volume, restore the snapshot to a new persistent path, and start the instance against that path. Treat the restored client links and sessions as sensitive. Keep the same integration encryption key if the restored instance needs Gmail connections.

## Configuration

| Variable | Purpose |
| --- | --- |
| `HOST`, `PORT` | Default loopback `127.0.0.1:4173`. Set `HOST=0.0.0.0` behind your deployment proxy. |
| `BRIEFREADY_DB` | Persistent SQLite path. |
| `BRIEFREADY_SECURE_COOKIE` | Set `1` behind production HTTPS. |
| `BRIEFREADY_ALLOW_SIGNUP` | Set `0` after provisioning owner accounts if business signup should be closed. |
| `BRIEFREADY_RATE_LIMIT` | Baseline request budget per minute for analysis. Auth, sharing, workspace, and webhooks have separate limits. |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Enable optional structured AI analysis. Default model is `gpt-4o-mini`. |
| `BRIEFREADY_PUBLIC_ORIGIN` | Exact HTTPS origin for Gmail OAuth, with no trailing slash. |
| `BRIEFREADY_GMAIL_MONITOR` | Set to `1` to expose optional automatic label import to connected workspace owners. Off by default. |
| `BRIEFREADY_GMAIL_POLL_SECONDS` | Scheduler interval. Defaults to 60 seconds. |
| `BRIEFREADY_INTEGRATION_KEY` | 32-byte randomly generated key as 64 hexadecimal characters. Retain securely across restarts. |
| `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET` | Google OAuth web application credentials. |
| `BRIEFREADY_INBOUND_EMAIL`, `BRIEFREADY_EMAIL_OWNER`, `BRIEFREADY_EMAIL_SECRET` | Signed inbound relay recipient, registered owner email, and shared signing secret. |
| `WHATSAPP_PHONE_ID`, `WHATSAPP_OWNER`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` | Meta-assigned phone ID, registered owner email, Meta app secret, and an operator-chosen verification token. |
| `BRIEFREADY_EMAIL_OWNER_ID`, `WHATSAPP_OWNER_ID` | Required account IDs for live email and WhatsApp routing. An event is accepted for a workspace only when its configured account ID and email match the same account. |

### Gmail

Enable Gmail API and configure a Google web OAuth client and consent screen. Register the exact HTTPS callback at `/api/work/gmail/callback`. Supply the public origin, OAuth credentials, and integration key. Use **Integrations → Connect Gmail**, then enter a specific Gmail search or label, review sender and subject, and select messages to import. BriefReady requests Gmail read-only access to retrieve message bodies. Depending on your configured Google consent screen and audience, Google may require approval for the requested scope. [Google web OAuth documentation](https://developers.google.com/workspace/gmail/api/auth/web-server) · [Gmail message resource](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages)

To enable automatic intake, turn on `BRIEFREADY_GMAIL_MONITOR`, then choose **Integrations → Automatic label import → Choose label**. Use a custom label dedicated to project mail and select **Start monitoring**. The server scans existing and newly labelled messages in batches of up to 12 and sends them to the Client inbox for review. Large labels can take several checks to scan, and messages must retain the label until a check sees them. Spam and trash are excluded by the Gmail list endpoint's default. The saved cursor and Gmail IDs prevent unnecessary re-imports within a monitoring subscription. Existing inbox deduplication also applies across manual imports and new subscriptions. Use **Check now** for one additional batch. Stopping or reconnecting removes the subscription and preserves imported messages. For a restore drill on a separate instance, leave monitoring off. [Gmail message list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) · [Gmail label list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.labels/list)

Tokens are encrypted using AES-GCM with account-bound associated data, refreshed when needed, and revoked on disconnect. Failure to connect leaves .eml imports available.

### Email forwarding

Pre-provision the intended owner in a restricted environment. Retrieve the owner’s account ID from the authenticated `GET /api/work/session` response, verify the account email, and set the channel’s owner email and ID together. Apply the same procedure to WhatsApp Business. Existing installations must add the owner ID before enabling either inbound channel.

Configure a receiving provider or controlled SMTP relay outside BriefReady. Have the relay submit `POST /api/hooks/email` with a UTF-8 JSON body containing the configured `recipient` and raw RFC 822 `eml` string. Set `X-BriefReady-Timestamp` to current ten-digit epoch seconds and `X-BriefReady-Signature` to `sha256=` followed by the lowercase HMAC-SHA256 hex digest of the timestamp, a dot, and the exact request bytes. The receiver rejects old signatures and unexpected recipients, and deduplicates messages per workspace. The relay and mailbox are external requirements. .eml import works without them.

### WhatsApp Business

Configure a Meta Business and WhatsApp Cloud API application with a supported phone number. Register an HTTPS callback at `/api/hooks/whatsapp` and subscribe to message events. Use the configured verification token and app secret. BriefReady checks the subscription challenge and verifies `X-Hub-Signature-256` over the raw notification. Text messages for the configured phone ID enter the configured owner’s queue. Text replies require additional configuration described below. [Meta webhook documentation](https://developers.secure.facebook.com/docs/graph-api/webhooks/getting-started)

WhatsApp text exports and plain-text email files work without provider credentials.

## API summary

- `GET /api/health` exposes availability and integration mode flags without secrets.
- `POST /api/analyze` accepts `request` and optional `language`. Returns requirements, questions, deliverables, and supported impact findings.
- `POST /api/verify-rules` accepts structured `rules` plus `samples` or finite `domains`. Conditions use `eq`, `neq`, `gt`, `gte`, `lt`, and `lte`. Optional precedence is an integer from 0–100. When all matching rules declare precedence, only the highest rank applies. A tie may still conflict. Finite domain evaluation reports partial coverage beyond 100 cases.
- `/api/work/register`, `login`, `logout`, and `session` manage business identity. `/api/work/projects`, `project/{id}`, `inbox`, and `settings` manage business records.
- `/api/work/gmail/{start,callback,search,import,disconnect}` manages optional Gmail intake.
- `/api/work/gmail/{labels,monitor-start,monitor-check,monitor-stop}` manages optional automatic label intake.
- `GET/POST /api/share/{token}` reads or submits a scoped, expiring client review.
- `/api/hooks/email` and `/api/hooks/whatsapp` receive signed messages.

## Communication and job configuration

- Google OAuth defaults to read access. Set BRIEFREADY_GMAIL_SEND=1 to expose **Enable Gmail replies** and complete the additional consent step. Reconnection clears any label subscription. Approve each reply in Client inbox. Projects linked to Gmail messages use local analysis. Keep externally copied Gmail data out of the public AI input. Before production, assess restricted-scope approval, retention, disclosures and processor terms against the [Workspace API user data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy). Gmail data is excluded from automatic external inference and model training in this implementation.
- Optional push requires a dedicated topic in the OAuth project. Grant Gmail publish permission. Set GMAIL_PUBSUB_TOPIC and GMAIL_PUSH_SUBSCRIPTION to fully qualified resource names. Use an authenticated push subscription to BRIEFREADY_PUBLIC_ORIGIN/api/hooks/gmail and the same URL for its audience. Set GMAIL_PUSH_SERVICE_ACCOUNT to the verified service account email. Configure one label subscription per mailbox. After a full label scan, history uses a transactional cursor. Notifications wake the sync worker. Watches renew within one day of expiry. Expired history restarts the scan. Removing the subscription stops local intake, and the Google watch can expire naturally. [Gmail push](https://developers.google.com/workspace/gmail/api/guides/push) · [History](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.history/list) · [Push authentication](https://cloud.google.com/pubsub/docs/authenticate-push-subscriptions)
- For Meta replies set WHATSAPP_ACCESS_TOKEN and WHATSAPP_GRAPH_VERSION to your approved account token and supported Graph version. Use the signed inbound configuration above. The inbox offers a reviewed reply to the original sender within 24 hours of the selected inbound timestamp. Confirm opt-in. Outside the available window use an approved template through Meta. Unset the access token to disable outbound. Remove the channel credentials and restart to disable inbound. [Meta messages](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages)
- Rotate provider secrets through server configuration, restart and reconnect. Disconnect Gmail before rotating its encryption key. Keep backup copies of old keys separately for restores. A provider or hosting account can incur charges. Check the operator's actual plan. Review **Integrations → Diagnostics** for workspace job counts.
- POST /api/work/demo creates an owner-scoped fixture. GET /api/work/projects/{id} includes the proposed checks and up to 30 recent runs. POST /api/work/project/{id} accepts the current revision and operations batch (assigned message IDs), demo-reply (synthetic project only) and proof (version, authorized=true, target=local-checkout, method API or Browser, build checkout-1 through checkout-3). POST /api/work/reply requires the original message id, exact recipient, text and approved=true. GET /api/work/diagnostics is authenticated. API errors include a correlation ID.
- Schema 5 adds proof_jobs, gmail_watches and outgoing. Proof jobs retain results for BRIEFREADY_PROOF_DAYS (default 90). Projects, shared report snapshots and original messages have separate lifetimes. Deleting a project cascades to its tests and links. Deleting a source message removes its reply log. A reviewed project can retain source copies. A single Node instance claims one proof job at a time with three attempts, a 25-second process limit and 24 starts per workspace per rolling hour. Keep a single process per database. The provided container supports API verification. Browser mode requires a separately provisioned, sandbox-capable Chrome installation. No external test host is supported.

## Deployment and privacy

Use the supplied Dockerfile or a Node 24 service behind HTTPS with a persistent disk. Mount `/data` for the container. Keep one application instance on the SQLite volume. Preserve the public origin and avoid logging authorization query parameters, client link paths, or request bodies at the HTTPS proxy. Restrict backups and database access, and configure registration, proxy throttling, and retention before taking real clients. The rate limiter is process-local and sees the direct connection address. Public Quick Analyse opens at `/`; authenticated work opens at `/business`.

External AI processing sends the selected request to the configured provider. Exact source matching helps detect unsupported quotations. A person still reviews interpretation, changes, client answers, and acceptance criteria. Secure links are bearer-access URLs. Anyone with a valid link can view its selected content. Client names are self-reported. Acknowledgement is a response tied to one displayed version.

## Tests

```powershell
$env:BRIEFREADY_TEST_BROWSER='1'
npm test
node tests/journey.mjs
```

The test suite runs an isolated HTTP service with SQLite. Run `node tests/journey.mjs` with Chrome installed to exercise judge access, the checkout challenge and client review.

## Dependencies

Quick Analyse uses React, Vite, TypeScript, Tailwind CSS, Lucide and locally bundled fonts. The Node server uses Node SQLite, jose (MIT) for verifying push tokens and playwright-core (Apache-2.0) for Chrome automation. Google, Meta, and OpenAI are optional external services. See the [third-party notices](dist/THIRD-PARTY-NOTICES.txt).
