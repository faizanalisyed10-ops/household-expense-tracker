# Proposed MVP architecture

## Status and goals

This document proposes an architecture for the Android-first, receipt-first
application defined in [PRODUCT.md](PRODUCT.md).

**Milestone 10, standalone Android testing.** The Windows
[build script](../scripts/build-android.cmd) accepts `standalone` to run
`assembleRelease` for ARM64 with the Expo bundle embedded. The default
`assembleDebug` path still uses Metro. Both variants use the same app ID
and this project's test signing key, so installing one replaces the other.
The standalone app uses the public Supabase configuration available at
build time. It still depends on the hosted services and gets client changes
through a new APK. This milestone changes packaging only. It adds no offline
sync, hosted service, or public distribution credentials.

**Milestone 9, receipt checks.** The original project runs version 9 of
`extract-receipt` with JWT verification enabled. The sixth migration adds
`expense_review`. The [seventh](../supabase/migrations/20261229000200_expense_review_owner.sql)
distinguishes the household owner from the Storage object's owner column.
Hosted checks confirmed authenticated-only grants and HTTP 401 for anonymous
review and missing or invalid function sessions. Local PostgreSQL tests cover
owners, uploaders, other members, outsiders and revoked membership. The APK
build and signature passed. The new photo checks and a live Gemini reading
still need a signed-in device test.

- Android samples a small image locally and measures brightness, contrast
  and edges near the border. Warnings about lighting, focus or framing are
  approximate and optional. Older builds skip this step. Server validation
  still runs independently.
- The server compares line sums, discounts, taxes, subtotal, total and
  printed units in the validated draft. Only a discrepancy can trigger
  one extra Gemini call. It checks receipt visibility again with the caller's
  token and limits the second call to the remaining time budget. Both calls
  count toward provider usage within a single extraction attempt.
  A replacement must reconcile the differences, preserve known purchase
  identifiers, date, merchant, currency, total and printed count, and retain
  known tax, subtotal and discount fields. Otherwise keep the first draft.
  The review screen highlights possible repeated charges and quantity
  mistakes without removing lines.
- Before confirming a new purchase, compare its merchant, date and amount
  with household expenses. Itemized review uses the full basket amount.
  Matching receipt numbers can flag a repeat even if the amount differs.
  Matching times or identical extracted items can explain an amount match.
  Users can go back or explicitly continue, including if the check fails.
  This advisory check can miss simultaneous submissions or different spellings.
  Database uniqueness still protects confirmation of the same receipt.
- The review function runs with elevated database rights to compare private
  drafts. It fixes the search path, takes identity from `auth.uid()`, requires
  current membership and scopes every expense lookup to the household.
  For both receipts independently it requires the uploader or owner and
  a stored object before comparing private details. Other members can match
  only shared expense fields. It returns a category, consistency flag and
  match reason. Receipt numbers and times stay in private draft storage
  and are stripped from both fresh and cached extraction responses.

**Milestone 8, category suggestions.** A separate classification instruction
in the same model request proposes one allowed category. The client asks
`expense_review` about the most recent five confirmed entries for the merchant,
ignoring case and extra whitespace. If at least two are available and all
agree, prefer that category. Otherwise use the validated model suggestion,
then the most recent household choice. Manual entry uses only history.
The user can override any suggestion. A late history response cannot
replace a manual choice. Only confirmation changes spending.

**Milestone 7, spending insights.** Implemented in the local Expo client.
[SpendingInsights](../src/features/households/SpendingInsights.tsx) shares the
selected purchase month's confirmed ledger with the Home query. A second
paged read requests only expense IDs, purchase dates, amounts and currencies
for the preceding five months. Both use the caller's session, household
filter and existing expense RLS. A failed trend request has its own retry
and leaves the selected month's totals available. No extra service,
database migration or private receipt access is needed for spending.

[spending.ts](../src/features/households/spending.ts) groups the saved CAD
cents by creator ID, category and merchant. It folds merchant case and
whitespace while retaining store numbers. Member attribution records entry
of the expense. It cannot establish payment or a balance owed. Percentages
are display values and never feed into ledger math. Trend bars show complete
calendar months except for the current month, which is month-to-date.
Receipt activity is available separately under **Uploads**.

Local tests cover pagination, comparisons, shared amounts and cross-household
denials under PostgreSQL roles. The UI still needs a signed-in device check.

**Milestone 6.5, household items.** The
[migration](../supabase/migrations/20261216000300_receipt_items.sql)
and version 8 of `extract-receipt` were deployed on the original project's
main branch. JWT verification is enabled. Anonymous reads and saves returned
HTTP 401, as did calls to the function with a missing or invalid session.

A rolled-back hosted SQL test used four temporary identities. The uploader
and owner could read the item list. Another member saw only the shared
expense, and an outsider saw neither. Removing the uploader revoked access.
The test verified a $4.83 share, blocked direct item and amount changes,
and rejected a save without a stored photo. The signed-in upload and private
download succeeded on version 3, but extraction failed. Version 4 uses a
built-in Base64 encoder to avoid large argument lists on the worker stack.
It logs a fixed failure code and returns it after the database accepts the
failed attempt. The code distinguishes storage, image checks, provider
failures and unusable readings. No exception text or receipt content is
logged. The reason is not persisted in the database. A successful Gemini
reading and itemized save still need an end-to-end device test. Follow-up
attempts on version 4 stopped at image validation before calling Gemini.

Version 5 walks JPEG segment lengths and compressed scans to find
the primary still's end marker. This skips embedded thumbnails and excludes
appended data such as [Android Motion Photo video](https://developer.android.com/media/platform/motion-photo-format).
The stored original is unchanged. Size limits apply to the full upload.
Separate failure codes identify excessive dimensions, incomplete JPEGs
and mismatched formats. Subsequent scans produced itemized drafts.

Version 6 asks Gemini to check each charge against the image and reconcile
line amounts, discounts and taxes in cents within the same request. Two
identical products can be separate charges, so the app preserves both for
review. The prompt cannot guarantee accuracy. The app and database still
check itemized totals independently.

Version 7 requests the printed unit count and each line's quantity marker
in that same call. For quantities above one the server checks that the
marker contains the matching quantity in an accepted format. Otherwise it
uses one unit and preserves the line price. It discards the marker and keeps
the optional count in the private CAD draft. The model can misread either.
Review compares the count with all purchased units after each edit. A mismatch
warns the user without blocking confirmation or changing household shares.
Earlier itemized drafts have no printed count and are left untouched.

Version 8 provides the current UTC date to Gemini. For unlabeled dates with
three two-digit parts, the server checks year-first, day-first and month-first
interpretations using 20xx years. It accepts a unique valid nonfuture date,
or the sole candidate within the last 365 days when several are possible.
Otherwise the date stays blank for review. Explicit format evidence takes
priority. The server discards the raw date fragment after validation.

- The Gemini adapter requests product names, whole quantities, net line
  prices, identifiable line tax and a receipt-wide discount. The validator
  keeps valid CAD lines and flags incomplete readings. The limit is 150
  lines with 1–999 units each. Weighed purchases count as one unit.
  A user can request another read of a total-only draft. Reopening a saved
  item list reuses it. Confirmed receipts never trigger another model call.
- [ItemReview](../src/features/expenses/ItemReview.tsx) handles edits and
  quantity controls. [items.ts](../src/features/expenses/items.ts) previews
  the count and share. The full receipt must equal net line prices minus
  the receipt-wide discount plus tax. Each selected fraction of a line
  and its explicit tax rounds half up in cents. The discount follows the
  selected share of all line prices. Remaining tax follows the selected
  share of lines with unknown tax. Explicit zero marks an exempt line.
- On confirmation, `save_receipt_items` locks the receipt, checks current
  membership, uploader or owner access, and the caller's right to edit.
  `household_private.shared_cents` independently validates and recalculates
  the amount in PostgreSQL. The same transaction saves a private snapshot
  and a single expense, using `confirm_expense` for new purchases.
- `receipt_selections` inherits access through receipt RLS. Mobile clients
  have no direct writes. A revision detects stale edits and a trigger
  blocks direct changes to an itemized amount. Deleting the receipt or
  expense removes the snapshot. Deleting only the receipt keeps the
  confirmed household total. Local tests exercise these rules with separate
  PostgreSQL identities, simulated Storage and mocked Gemini responses.

**Milestone 6, Gemini drafts.** The
[migration](../supabase/migrations/20261216000200_receipt_extraction.sql)
and [Edge Function](../supabase/functions/extract-receipt/index.ts) are
deployed on the original project's main branch. JWT verification is enabled.
The live function returned HTTP 401 for missing and invalid sessions.
Both extraction routines rejected anonymous API requests. Their grants
allow the service role and exclude anonymous and signed-in clients.
Both private tables have RLS enabled.

A rolled-back hosted SQL test checked the confirmed state for the uploader
and owner, rejection of a late ticket, and denials for another household's
owner and a regular member without photo access. It used a confirmed receipt
reference without reading the image. Local tests simulate Gemini and Storage.
A signed-in phone upload through Gemini still needs end-to-end verification.
See [setup and privacy](../README.md#enable-receipt-reading).

- A verified upload opens review automatically. Reviewing an older receipt
  requests a draft if unconfirmed. Confirmed receipts open the saved expense.
  Manual entry and local preview do not invoke a model.
- The function checks the bearer token with Auth. Only two RPCs use an
  elevated server key. Both verify current membership, owner/uploader access
  and the stored object under a receipt lock. Storage download uses the user's
  token. The server checks JPEG/PNG headers, size (10 MiB), dimensions
  (16,000 per side, 40 MP total) and end markers. These are structural
  checks only. The image is neither fully decoded nor redacted by the server.
- The adapter sends the image inline to Gemini with a 25-second timeout
  and caps the response at 64 KiB. It defaults to `gemini-3.5-flash-lite`.
  A separate validator keeps the requested receipt fields, converts CAD decimal
  strings to cents, checks dates, and warns when subtotal plus tax differs
  from the total. Unknown or foreign currency requires manual CAD entry.
  Category suggestions arrived in Milestone 8. The server persists a draft. Unsaved
  corrections on the phone last only until review closes.
- Private RLS tables deny direct mobile access. A 60-second ticket binds
  each attempt to a caller, receipt and Storage object ID. Ready drafts are
  reused. Failed or expired attempts require a manual retry. A rolling hour
  allows three attempts per receipt and 30 per user. Usage timestamps
  survive receipt deletion and are pruned on subsequent claims. Provider
  quotas are independent. These limits do not guarantee a spending cap.
- Confirmation ends pending attempts in the same transaction. A late ticket
  cannot replace a newer draft or modify an expense. Deleting the receipt
  removes its attempts and drafts. Deleting an expense leaves the receipt
  and any ready draft available for review.

**Milestone 5, confirmed expenses.** The [expense migration](../supabase/migrations/20261216000100_expenses.sql)
is applied on the original hosted project's main database. A rolled-back
SQL test with two simulated identities checked manual confirmation, retry,
member and owner permissions, cross-household denial and access after removal.
The hosted Data API rejected an anonymous expense read. PGlite tests cover
receipt links with simulated Storage tables. Hosted receipt confirmation,
concurrent requests and phone verification remain pending.

The only insert path is `confirm_expense`. This fixed-search-path function
uses definer privileges, locks the caller's membership and derives the
creator and CAD currency. For a receipt it checks current uploader or owner
access, a matching household and a stored object. A composite foreign key
prevents cross-household links. Unique constraints allow one expense per
receipt and one per household, creator and submission ID. Retrying an open
form reuses its ID and displays the saved expense. Closing a manual form
ends that retry window. Separate scans of the same paper remain independent.

Regular queries use RLS and the signed-in user's session. Only current
members see expenses. Only the creator or owner can update purchase fields
or delete the row. Amounts are positive integer cents. The app checks the
local date and the database allows up to tomorrow UTC for time zones ahead.
Deleting a photo detaches it. Deleting an expense preserves the photo and
allows a new confirmation. Former members retain historical attribution by
ID and appear as “Former member” when their nickname is unavailable.

Home pages through confirmed records by purchase month and adds cents locally.
The category filter changes the visible list only. Insights → Uploads shows
receipt activity by upload month. The household screen keeps each tab's selected
month separately in memory and clears both on household changes. An empty
Home month requests just the latest visible purchase date in that household
under RLS to offer a shortcut. The review form accepts manual input with or
without a photo.

**Milestone 4, private receipts.** The [receipt migration](../supabase/migrations/20261215000200_receipts.sql)
is applied on the original project. Household capture reserves a database ID
on explicit upload. Storage restricts inserts to that uploader and generated
path. RLS requires current membership and uploader or owner status for
viewing and deletion. Authenticated downloads supply the zoom viewer.
The bucket limits declared JPEG and PNG uploads to 10 MiB. Client signature
checks improve feedback. The Milestone 6 function adds server checks before AI processing.

History joins visible records to existing objects. Retries reuse the reservation
while the preview remains open and verify the object through history. Separate
scans are independent. Deletion removes bytes through Storage before the
database checks access and removes metadata. Abandoned uploads and interrupted
cleanup can leave hidden metadata. No automated cleanup runs yet.

Local PostgreSQL tests simulate Storage tables. Hosted checks verified bucket
settings, anonymous API denial and receipt reservations under two identities
in a rolled-back transaction. Live file transfer and deletion need device tests.

**Milestone 3, hosted schema.** The [migration](../supabase/migrations/20261215000100_households.sql)
adds households, memberships and invitations. The sole owner is identified by
the household's owner ID and must also be a member. Other members can leave.
Ownership transfer and deletion are deferred. Each membership has a nickname
visible to current members. New households use CAD.

RLS restricts reads through a private membership lookup. Clients cannot write
tables directly. Five database functions use fixed search paths and derive
identity from Auth. Creation and joining are transactional. Only owners may
issue or revoke invitations and remove other users. A new random code replaces
the previous code. The database stores its SHA-256 hash for redemption and
checks a 24-hour expiry. Anyone signed in with the code can redeem it once.
The app clears the displayed code on refresh or navigation. Access is checked
on database requests. The UI refreshes on foreground and household selection.

PGlite tests run the migration under PostgreSQL with simulated Auth identities.
The migration was applied to the original hosted project's main branch.
A rolled-back SQL test checked owner access, invitation creation and revocation,
and denial for a simulated outsider. The Data API denied anonymous reads.
Signed-in API calls, concurrent requests and Android integration remain unverified.

**Milestone 2 client.** With a configured project, Supabase Auth handles email
and password sign-up and sign-in. Confirmation depends on the project's email
settings. Users confirm in a browser and sign in manually. Expo SecureStore
persists the session. Refresh follows the app's foreground state. Signing out
on this device unmounts the preview. Without valid public configuration, the
app offers only local receipt capture. Tests simulate Supabase responses.
The project owner verified account creation. Device session restoration
and sign-out still need verification. Registration checks the two password
entries locally and sends only the original password to Supabase.

**Launch and navigation.** The in-app opening animation runs alongside session
restoration and respects reduced motion. With a configured project, signed-out
users see the account form. For signed-in users, SecureStore remembers the
last household ID per account. The app checks it against the households
returned under RLS before opening Home. With no preference, a single
household opens automatically. A stale preference leads to household
selection. The saved ID grants no access.

**Milestone 4.5, navigation and upload activity.** React state controls five
destinations. Before the expense migration, Home and Insights use the existing `receipt_history` function
under RLS. They query the chosen calendar month in local time, taking the
three newest records first and paging through the remaining dates, receipt
IDs and uploader IDs. Each page includes both sort columns, creation time
and receipt ID. Home shows cumulative upload counts, and Insights shows daily
counts and the breakdown by uploader. Only receipts the caller can read
contribute to these totals. Spending summaries depend on expense confirmation.

Scan opens full screen. Closing it keeps a pending photo and retry reservation
in memory within the household. Switching households or signing out unmounts
the preview. Receipts groups visible uploads by day and filters the returned
metadata locally. The list uses bundled artwork and loads the actual private
image only when opened. Members shows the roster and invitation controls.
The header opens the account and household picker. The redesign still needs
verification on a physical device.

**Milestone 1.5.** The Android development build uses
[a local Expo module](../modules/receipt-scanner/android/src/main/java/expo/modules/receiptscanner/ReceiptScannerModule.kt)
to open Google's on-device ML Kit Document Scanner. Play services handles
document detection, capture and crop review. A single JPEG returns to the
existing zoomable preview through a local file or content URI. The scanner
does not extract expense fields. Camera and gallery selection remain available
independently, including in Expo Go. Canceling a replacement keeps the current
selection. Recovery after Android recreates the activity is best effort.
The project owner confirmed scanning on a physical phone. See the [run instructions](../README.md).

The diagram and workflow describe the target system. The status above
distinguishes local and hosted work.

Keep the MVP in one Expo application and one Supabase project. Use a synchronous
receipt-processing request with explicit retry behavior. No separate backend
service, message queue, or microservices are needed initially.

## Components and responsibilities

```mermaid
flowchart TD
    User[Household member] --> App[Android client: Expo / React Native / TypeScript]
    App -->|Sign in| Auth[Supabase Auth]
    Auth -->|User session token| App
    App -->|User token: normal queries and confirmation RPC| API[Supabase Data API]
    API --> DB[(PostgreSQL: RLS and constraints)]
    App -->|User token: image upload and viewing| Storage[Private Supabase Storage]
    App -->|User token and receipt ID| Edge[Supabase Edge Function]
    Edge -->|Check access and save draft| DB
    Edge -->|Retrieve authorized image| Storage
    Edge --> Adapter[Small vision provider interface]
    Adapter -->|Server-only API key| Vision[Vision provider: evaluate Gemini Flash-Lite]
    Vision -->|Structured extraction| Adapter
```

| Component | Responsibility |
| --- | --- |
| Expo, React Native, TypeScript client | Sign-in UI, household selection, camera/image picker, upload progress, draft review, expense management, and analytics display. Client validation improves usability but does not establish trust. |
| Supabase Auth | Establish user identity and issue session tokens. Store the mobile session using suitable protected device storage; do not log tokens. |
| Supabase Data API | Expose normal database reads and writes using the user's token, with database authorization applied. Provide access to a narrow confirmation database function when an atomic transaction is required. |
| PostgreSQL | Store households, memberships, receipt metadata/drafts, and confirmed expenses. Enforce RLS, field constraints, relationships, transaction boundaries, and uniqueness. |
| Private Supabase Storage | Store receipt image bytes with household-scoped access policies. PostgreSQL holds their object references, not public URLs. |
| Supabase Edge Functions | Authenticate receipt-processing calls, authorize access, validate actual image content, call the provider, validate responses, and persist extraction drafts and processing status. |
| Vision extraction interface | Normalize a provider response into the application's receipt fields and error types. Keep provider-specific request details inside a small server-side adapter. |
| Vision provider | Read the image and suggest structured values. Its output is untrusted and cannot authorize access or create a ledger expense. |

The vision adapter accepts image bytes and a MIME type and returns untrusted
data. The validator is independent of the provider. Evaluate accuracy,
latency and cost on representative synthetic receipts before wider use.

## Identity, authorization, and trust boundaries

Authentication answers **who is calling?** Authorization answers **what may that
person do?** A valid Supabase Auth session does not grant access to every
household. Membership must be checked against current database records.

The client is outside the trusted boundary. A modified app can send arbitrary
household IDs, object paths, creator IDs, monetary values, and API requests.
Selecting a household in the UI is a convenience, never proof of access.

Normal expense queries go directly through Supabase APIs using the publishable
project key and the user's session token. Every household-owned table has RLS
enabled with explicit policies; absent permission means denial. The mobile app
may include a household filter for usability, but RLS is the security boundary.
Supabase documents this combination in its [RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security).

Apply least privilege: give each caller only the permissions its operation
needs. In particular:

- Current members can read their household's confirmed expenses and create
  expenses as themselves. Regular members can edit/delete only their own
  expenses; owners can manage all household expenses.
- Only the uploader and household owner can view the private image, including
  after confirmation. Other members see only shared expense details.
- Enforce creator identity and immutable household ownership in the database.
  A client cannot change an expense's household or creator to bypass policy.
- Restrict processing status and extraction-result writes to the trusted
  processing path. Members can edit review values through a restricted path,
  without impersonating a server extraction or changing processing locks.

Edge Functions verify the session token rather than merely decoding or trusting
it, then check current membership and receipt access. Use a user-scoped database
and Storage client wherever possible so RLS remains active. If a restricted
server write requires an elevated credential, confine that client to the checked
operation and recheck authorization when saving results. Elevated credentials
can bypass RLS; being server-side alone does not make an operation safe. See
[Supabase's data security guidance](https://supabase.com/docs/guides/database/secure-data)
and [Edge Function authentication guidance](https://supabase.com/docs/guides/functions/auth).

Keep AI API keys and any elevated Supabase credentials in Edge Function secrets.
Never place them in Expo public environment variables, application source,
bundles, responses, logs, or version control. The app invokes our authenticated
function; it never calls the vision provider directly. The provider is another
trust boundary: send only the authorized image and necessary extraction
instructions, and treat image text as data rather than executable instructions.

## Complete receipt workflow

1. **Authenticate and select a household.** The app obtains a session through
   Supabase Auth and lists households accessible through RLS. Every subsequent
   operation independently verifies access to the selected household.
2. **Scan, photograph or choose a receipt.** Receipt scanning is the primary entry
   method. Manual entry remains available without a receipt.
3. **Validate and upload privately.** Check supported image type, byte size,
   and dimensions in the UI for quick feedback. Create a household-scoped
   receipt record with a stable upload identifier, then upload to its bound,
   unique object path in a private Supabase Storage bucket. Storage policies
   verify membership, uploader identity, and the receipt/path association.
   Restrict bucket upload types and sizes. The server must also inspect actual
   image content before processing; client MIME claims are insufficient.
4. **Request processing.** The app sends the receipt ID and user token to an
   Edge Function. The function verifies authentication, current household
   membership, and uploader/owner permission. It resolves the image path from
   the authorized receipt record, never from an arbitrary URL supplied by the
   client, and atomically claims the processing attempt.
5. **Retrieve and send the image.** The function downloads the authorized object,
   validates its bytes and limits, and calls the vision adapter with a
   server-only API key. Prefer sending bytes rather than publishing an image
   URL. Apply a provider timeout and bounded response size.
6. **Extract structured fields.** Ask the provider for merchant, transaction
   date, subtotal, tax, total, currency, discount and items. Missing values remain explicitly
   unknown. Category suggestion is a separate classification step; one category
   per expense is sufficient for MVP.
7. **Validate the response.** Check the schema, types, field lengths, date and
   currency formats, numeric bounds, and arithmetic plausibility. Normalize
   amounts to integer minor units using currency precision and decimal-safe
   conversion. Never store floating-point monetary amounts. Flag ambiguous
   dates, currency mismatches, and inconsistent totals for review rather than
   silently inventing corrections. Schema compliance does not prove accuracy.
8. **Persist a draft.** Recheck authorization and the active processing attempt,
   then save the normalized data, warnings and status in a private attempt
   linked to the receipt. Partial usable extraction can be saved with missing-field
   warnings; unusable output records a failure. Neither creates an expense.
9. **Review and correct.** Show the private image alongside the draft. The user
   corrects values and selects or reviews the category. Repeat trusted
   validation on submission because mobile edits are untrusted too.
10. **Confirm into the ledger.** Through the Supabase API, invoke a narrow
    database confirmation function that checks current membership and receipt
    permission, validates the reviewed values, and atomically creates one
    linked expense and records confirmation. Prefer caller privileges with RLS;
    any necessary elevated function must be tightly restricted and explicitly
    authorize the caller. Only confirmed expenses contribute to analytics.

Manual entry uses the same expense validation and authorization rules, without
requiring a receipt or successful extraction. Saving manual values is an explicit
user confirmation, not an automatic consequence of processing failure.

## Data ownership and household isolation

Proposed conceptual records, not a final schema:

- **Household:** reporting currency, default CAD for new households.
- **Membership:** user, household, and owner/member role.
- **Receipt:** household, uploader, immutable storage reference, processing
  status, attempt identifier, extraction draft, review values, and warnings.
- **Receipt selection.** Private reviewed lines, included quantities, tax,
  discount, original receipt total and revision linked to one expense.
- **Expense:** household, creator, merchant/description, transaction date,
  integer minor-unit amount, currency, one category, optional notes, and an
  optional receipt link.

Keep receipts separate because an image may fail extraction, remain unreviewed,
or need correction without representing ledger spending. Manual expenses may
have no image. A receipt's extracted total must never count as a second expense.

Household-owned rows identify the household directly or through a receipt.
RLS checks membership
on each operation, while relational constraints ensure an expense cannot link
to a receipt from another household. Storage paths organize objects by household
and receipt, but path naming alone grants no permission: Storage policies must
check the associated records. Protect memberships against self-promotion or
unauthorized invitations, and avoid recursive membership policies when designing
RLS.

Removing membership revokes future authorized database, processing, and Storage
requests. Previously issued short-lived signed URLs may still work until expiry;
use short lifetimes, avoid logging them, and clear household data from the UI
when access is lost. Already downloaded images cannot be recalled. Private
bucket download options are described in [Supabase Storage documentation](https://supabase.com/docs/guides/storage/buckets/fundamentals).

Analytics query confirmed expenses through the same user-scoped APIs and RLS,
grouping by period, category, creator/member, and merchant. Any future aggregate
view or database function must preserve the caller's household authorization.
Use one reporting currency per household; do not sum mixed currencies or perform
implicit conversion. Resolve receipt currency mismatches before confirmation.

## Errors, retries, and duplicate prevention

Use a small persisted status model such as awaiting upload, ready, processing,
draft ready, failed, and confirmed. Missing values are review warnings rather
than a reason to block manual entry.

- On upload failure, retain the receipt ID and allow retry to its assigned
  object. Do not overwrite an image once processing starts; a replacement must
  invalidate prior attempts and drafts. Reconcile abandoned rows/objects with a
  simple maintenance procedure rather than introducing a background service.
- Return actionable, sanitized errors for invalid images, expired sessions,
  denied access, provider timeouts, rate limits, and invalid model output.
  Preserve user corrections and allow manual entry after any extraction error.
- Use an atomic database status transition and a unique attempt token to claim
  processing. Concurrent requests return the current status or saved result.
  Retry deliberately after transient failure; bound attempts and per-user or
  household usage to limit costs.
- Give attempts an expiry so a crashed request does not lock a receipt forever.
  Save a result only if its attempt token is still current; a late response
  cannot overwrite a newer attempt or a confirmed receipt. A provider may still
  charge for a timed-out call, so this is not a guarantee of exactly-once billing.
- Make confirmation transactional with a database uniqueness rule allowing at
  most one expense per receipt. Repeated taps or network retries return the
  existing confirmation instead of inserting again. Use a stable request ID
  with a uniqueness rule for manual expense submissions too.
- Separate uploads use the Milestone 9 warning. A match never automatically
  rejects a legitimate repeat or exposes a different household's data.
- Log request IDs, status, duration, and sanitized error codes. Avoid image
  contents, extracted personal details, signed URLs, and credentials in logs.

Before release, verify both allowed and denied operations: cross-household IDs,
forged object paths, edits by another member, membership removal during
processing, concurrent retries, and repeated confirmation. These are required
checks for the proposed design, not tests already implemented.

## Tradeoffs and unresolved decisions

- **Direct Supabase access:** less backend code, but RLS and constraints become
  essential application logic. Review policies as carefully as client code.
- **Synchronous extraction:** simplest MVP interaction, but mobile connectivity
  and function/provider timeouts affect reliability. Persist status so the app
  can recover after reconnecting. Revisit asynchronous execution only if measured
  processing times require it.
- **Provider and privacy.** Measure extraction quality and costs. Review
  retention, region, training terms and user disclosures before broader use.
  Keep sensitive data out of unpaid Gemini requests.
- **Validation.** Decide how to handle refunds, tips and discounts beyond the
  current arithmetic warning. Evaluate full image decoding before broader use.
- **Lifecycle.** Decide retention periods and cleanup for abandoned uploads.
- **Suggestions.** Check how often users override merchant history at mixed
  retailers before adjusting how much history to use.
