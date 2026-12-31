# From receipt photo to household spending

A shopper buys four cartons for $20, keeps one for themselves and shares the
other three. A $2 basket discount and $1 of tax bring the full receipt to $19.
The household should see **$14.25**. Another household member should be able
to see that expense without gaining access to the original photo or item list.

This guide follows that purchase through the Android app, the vision service
and PostgreSQL. See [product scope](PRODUCT.md) for user requirements and
[architecture](ARCHITECTURE.md) for implementation history and verification limits.

## System at a glance

```mermaid
flowchart TB
    subgraph Android
        UI["Expo / React Native / TypeScript"]
        Native["Kotlin scanner and image checks"]
        ML["Google ML Kit"]
        Session["SecureStore"]
        UI --> Native --> ML
        UI --> Session
    end
    subgraph Supabase
        Auth["Auth"]
        API["Data API and SQL functions"]
        DB[("PostgreSQL with RLS")]
        Storage["Private receipt bucket"]
        Edge["extract-receipt / Deno"]
        API --> DB
        Edge -->|Claim and finish| API
        Edge -->|Check identity| Auth
        Edge -->|User-authorized download| Storage
    end
    UI -->|Sign in| Auth
    UI -->|Read or confirm| API
    UI -->|Upload or view| Storage
    UI -->|Receipt ID| Edge
    Edge -->|Image and instructions| Model["Gemini"]
    Model -->|Structured response| Edge
```

### Why these components

| Component | Responsibility and tradeoff |
| --- | --- |
| React Native, Expo and TypeScript | Share UI and business logic across screens. Types catch mistakes during development. External JSON still requires runtime checks. |
| Kotlin and Google ML Kit | Access Android's document scanner through an Expo module. Changes to native code require a new APK. |
| Supabase Auth and SecureStore | Establish identity and persist the session on the device. Membership must still be checked on each protected operation. |
| PostgreSQL and PL/pgSQL | Model relationships and enforce constraints, transactions and access rules. Database functions and policies require dedicated tests. |
| Supabase Storage | Store private image bytes separately from searchable metadata. Uploading the object and saving a database record are separate operations. |
| Supabase Edge Functions and Deno | Keep privileged credentials on the server and validate AI output. The synchronous request has a time budget. |
| Gemini Flash-Lite | Read the image and propose structured fields. Model errors, latency, privacy and quota use require safeguards. |

Most reads go through the Supabase JavaScript SDK and its HTTP Data API.
An RPC is a database function called through that API. Operations such as
joining a household and confirming an expense use RPCs so related writes
can succeed or fail together. The Edge Function handles the workflow that
requires a server secret and an external provider. That division keeps the
MVP small enough to run with one app and one Supabase project.

## 1. Open the right household

[App.tsx](../App.tsx) loads the bundled fonts and mounts
[AccountScreen](../src/features/auth/AccountScreen.tsx). Session restoration
runs alongside the launch animation. The [Supabase client](../src/features/auth/client.ts)
uses Expo SecureStore for session persistence. Refresh follows the app's
foreground state. Email confirmation depends on the Auth project settings.

**Authentication** establishes who submitted a request. **Authorization**
determines what that user may do with the requested household or receipt.
A valid session alone gives no access to someone else's household.

[HouseholdScreen](../src/features/households/HouseholdScreen.tsx) checks the
last selected household against the current membership list. A stale selection
returns the user to the picker. This avoids silently sending a scan to another
household. Changing households clears the pending photo.

React props pass the active household and user to child components.
State holds the selected tab, reporting months and current form. Effects
load data and remove listeners on cleanup. Refs track in-flight submissions
and request revisions. A late response from a previous screen should never
replace the result for the active household. At this scale, built-in hooks
keep ownership of each piece of state close to the screen that uses it.

### Database ownership and access

| Table | Responsibility |
| --- | --- |
| `households` | One owner and one reporting currency, currently CAD |
| `household_members` | Many-to-many user membership, with a nickname per household |
| `household_invitations` | A hashed, expiring, single-use invitation per household |
| `receipts` | Uploader, household, image type and reserved private path |
| `expenses` | Confirmed amount, creator, category, date, merchant, optional notes and receipt link |
| `receipt_selections` | Private item choices, computed share and edit revision |
| `household_private.receipt_attempts` | Attempt state, receipt, object, actor, ticket and validated draft |
| `household_private.extraction_usage` | Per-user timestamps for rate limiting |

A composite primary key prevents duplicate memberships. A deferred foreign
key checks that the owner is a member when household creation commits.
A signed-in user can redeem a valid invitation once within 24 hours.
Issuing a new code invalidates the prior one. See the
[household migration](../supabase/migrations/20261215000100_households.sql).

Row Level Security (RLS) makes PostgreSQL evaluate access for each row.
Filtering by household ID on the phone narrows queries for the screen.
A modified client can change filters, so policies check current membership
independently. Members can edit or delete expenses they created. Owners can
manage household expenses. Only the uploader and owner can view a receipt's
photo and item choices while they are members. Removal blocks future
authorized requests. It cannot recall previously downloaded data.

Some SQL functions run with their owner's privileges (`SECURITY DEFINER`).
They restrict execution grants, use a fixed search path, qualify objects by
schema and explicitly check access. Client-facing operations derive the
actor from `auth.uid()`. Only the server can claim extraction work and
write draft results. Those operations receive an actor verified by Auth.

## 2. Capture and store a receipt

The [Kotlin module](../modules/receipt-scanner/android/src/main/java/expo/modules/receiptscanner/ReceiptScannerModule.kt)
opens ML Kit through Android's activity result mechanism. The scanner
detects paper, helps the user crop it and returns a local image URI.
A photo from the camera or gallery works independently of the native scanner.

[Local quality checks](../modules/receipt-scanner/android/src/main/java/expo/modules/receiptscanner/PhotoQuality.kt)
downsample the image, estimate brightness from grayscale pixels and compare
neighboring pixels for sharp changes. Low contrast can indicate blur.
Strong edges near the image boundary can indicate cropped text. Blank
margins and paper color affect the measurements, so the user can keep the
photo. Zoom and pan let them inspect it before uploading.

[Receipt storage](../src/features/receipts/receiptStorage.ts) first reserves a
database record. The database generates the image path from the household
and receipt IDs. Storage policies allow upload to that reservation and
deny overwriting an existing object. If the upload response is lost,
the app can retry with the same reservation and check whether the object
already exists. History requires both metadata and a stored object.

The viewer downloads the selected photo with the user's session. The bucket
is private. Deleting a photo removes its saved selections and leaves the
confirmed expense. Deleting the expense leaves the uploaded photo available
for review. Interrupted uploads can leave unused reservations, so lifecycle
cleanup is an open operational question.

## 3. Extract a draft

```mermaid
sequenceDiagram
    participant Phone
    participant Edge as Edge Function
    participant DB as PostgreSQL
    participant Images as Private Storage
    participant AI as Gemini
    Phone->>Edge: Session, receipt ID and optional retry
    Edge->>DB: Claim after verifying identity
    alt Ready draft for current image
        DB-->>Edge: Reuse validated draft
    else New claim
        DB-->>Edge: Ticket and stored image reference
        Edge->>Images: Download using caller session
        Images-->>Edge: Image
        Edge->>AI: Validated still image
        AI-->>Edge: Structured fields and category suggestion
        opt Arithmetic or unit discrepancy, access and time available
            Edge->>AI: One focused recheck
            AI-->>Edge: Second reading
        end
        Edge->>DB: Finish with current ticket and validated draft
    end
    Edge-->>Phone: Reviewable fields
    Phone->>DB: Explicit confirmation with corrected values
```

This diagram shows the successful paths. An active claim returns a processing
status. Failed attempts, usage limits and already confirmed receipts each
have a separate outcome.

The [handler](../supabase/functions/extract-receipt/handler.ts) checks the
request and verifies the bearer token with Auth. It accepts a receipt ID
and an optional retry flag. The server looks up the authorized path.
The phone never supplies a privileged user identity, provider key or
arbitrary download URL. The mobile bundle contains the Supabase URL and
publishable key. Elevated Supabase credentials and the Gemini key stay
in the function environment.

The server checks JPEG or PNG structure, file size up to 10 MiB, a maximum
of 40 megapixels and 16,000 pixels per side. It excludes data appended
after the main JPEG. These checks do not remove sensitive text in the
image. Use synthetic or fully redacted samples for testing.

### What makes a reading trustworthy enough to review?

- **Structured output.** The [Gemini adapter](../supabase/functions/extract-receipt/gemini.ts)
  requests merchant, date, subtotal, tax, discount, total, currency and
  item lines. It also asks for a printed unit count, transaction time and
  receipt number when available. The handler accepts a small `Vision`
  interface, which lets tests substitute a controlled provider.
- **Runtime validation.** The [validator](../supabase/functions/extract-receipt/validation.ts)
  checks lengths, allowed fields, currency, dates and decimal strings.
  Unknown or foreign amounts require manual CAD entry. A product marked
  “6 pack” alone gives no evidence that six packages were bought.
- **Dates.** With no format label, `26 11 22` could describe November 2022
  or November 2026. In December 2026, only the latter is within the preceding
  365 days. The validator uses a unique recent candidate when appropriate.
  A clearly printed older date is preserved. Unresolved dates need review.
- **Reconciliation.** Compare line prices less discounts plus tax with the
  receipt total. Compare quantities with a printed unit count and check
  item taxes. A discrepancy can trigger one additional model call after a
  fresh access check. A replacement must resolve the discrepancy and
  preserve established purchase details. Otherwise keep the first draft.
  Balanced arithmetic alone cannot prove that every item is correct.
- **Classification.** A separate instruction in the same model request
  suggests one of nine categories. If the last two to five confirmed
  entries at the merchant all agree, household history takes priority.
  Otherwise prefer the model suggestion, then the last category used.
  Manual entry can use history alone. The user's choice takes precedence.

### Retries, access changes and quota

A short transaction locks the receipt while the server claims work. The
database releases the lock before the network call. A 60-second ticket
binds the result to the actor, receipt and stored object. The finish
operation checks membership, object identity, ticket freshness and the
absence of an expense again. If the user confirms manually while Gemini
is running, an insert trigger retires the pending attempt.

A rolling hour allows three attempts per receipt and 30 per user. A
mismatch can use two provider calls within one attempt. The first call
has a 25-second timeout. A recheck has at most 16 seconds, subject to the
remaining time budget. Timeouts and retries can still consume provider
quota. Provider charges can still vary.

## 4. Calculate the household share

Return to the four cartons. The line price already covers all four.
Multiplying it by four again would overstate spending. The reviewer
includes three units. Assume no individual tax information was printed.

| Calculation | Full receipt | Household share |
| --- | ---: | ---: |
| Cartons | $20.00 | $15.00 |
| Discount | −$2.00 | −$1.50 |
| Tax | $1.00 | $0.75 |
| Final amount | **$19.00** | **$14.25** |

[items.ts](../src/features/expenses/items.ts) uses integer cents and rounds
half up. It multiplies with `BigInt` before division so large intermediate
products retain precision. The household receives a share of each line
based on included units. The app allocates basket discounts by value,
applies known taxes by quantity and distributes remaining tax across
lines with unknown tax. An explicit zero means that line has no tax.

The phone provides a live preview. The
[itemized save function](../supabase/migrations/20261216000300_receipt_items.sql)
independently validates up to 150 lines and calculates the share from the
submitted choices. The full basket must reconcile. A user can correct
lines or enter a household amount manually if extraction fails.
The database can verify the arithmetic. The person reviewing the photo
still decides whether the entries reflect the actual purchase.

## 5. Confirm exactly one linked expense

[ExpenseForm](../src/features/expenses/ExpenseForm.tsx) preserves manual
edits when an extraction arrives. The [ledger](../src/features/expenses/ledger.ts)
uses `confirm_expense` for manual and total-only purchases. Itemized
purchases use `save_receipt_items`, which includes confirmation for a new
purchase. The database derives creator and reporting currency from the
session and household. A composite foreign key guarantees that a linked
receipt belongs to that household.

| Failure mode | Safeguard |
| --- | --- |
| Save succeeded but the phone lost the response | The open form reuses its request ID. A unique household, creator and request combination makes the retry idempotent. |
| Two confirmations target the same receipt | A row lock coordinates the writes. A unique receipt reference permits only one linked expense. |
| Item choices fail validation | Confirmation and item selection run in a single transaction. Failure rolls both back. |
| Another editor has already changed the item selection | The expected revision must match. Reopen a stale form before saving again. This version check applies to itemized edits. |
| The same paper receipt is uploaded twice | The [review RPC](../supabase/migrations/20261229000200_expense_review_owner.sql) compares merchant, date and amount. Matching numbers, times or items can add evidence when both receipts are authorized. A legitimate repeat can be saved separately. |

The last check is advisory. Filters cannot catch all spelling differences,
and two simultaneous uploads can pass a pre-save check. Closing and
reopening a manual form also starts a new request ID.

## 6. Read the result on Home and Insights

Only the confirmed **1,425 cents** enter the ledger. The full $19 receipt
and the private selection remain available to the uploader and owner.
The purchase date determines the spending month. The upload timestamp
determines receipt activity. A December upload of a November purchase
therefore appears in different months on the two charts.

The app reads authorized expense rows in stable pages of up to 500,
checking for count changes and duplicate IDs. [Spending groups](../src/features/households/spending.ts)
use maps keyed by member ID, category and normalized merchant. The member
is the person who recorded the expense. Payments and debt balances are
outside scope. Grouping takes one pass over the rows, followed by a sort
of the distinct groups. The six-month trend reads a smaller set of
columns for the previous five months. Percentage change is undefined
when the previous total was zero.

## Testing and delivery

- **Local checks.** Run `npm run typecheck`, `npm run lint`, `npm test`
  and `npm run build:android`. The last command verifies the JavaScript
  export. The [Windows build script](../scripts/build-android.cmd) builds
  the native APK with the project-local Android toolchain.
- **Database checks.** [PGlite tests](../scripts/households.test.mjs)
  execute the migrations under separate PostgreSQL roles with simulated
  Auth identities and Storage tables. They cover membership removal,
  unauthorized reads and writes, private item access and transaction retries.
- **AI checks.** [Extraction tests](../src/features/expenses/extraction.test.ts)
  simulate provider failures, malformed responses, quantity errors and
  second readings. These checks measure deterministic behavior. Real-world
  model accuracy requires a labeled receipt dataset.
- **Android delivery.** Expo Go supports camera and gallery preview. A custom
  development build includes the Kotlin scanner and loads code from Metro.
  The standalone ARM64 APK embeds Hermes bytecode and assets. It uses a test
  signing key and still needs internet for hosted operations. Changes to the
  client require a new APK. Compatible Edge Function changes can ship separately.

## Where the design could change

Measure first. For long-running extractions, a job queue would let users
leave the review screen but would add worker, retry and status management.
If expense history grows, SQL aggregation can reduce mobile data transfer,
provided every aggregate still honors household access. Before a public
release, review provider privacy and retention, separate deployment
environments, test recovery from backups, benchmark extraction accuracy
and verify the signed app on physical devices.

For setup, return to the [README](../README.md). For a deeper code review,
follow the [complete workflow](ARCHITECTURE.md#complete-receipt-workflow)
and [database migrations](../supabase/migrations) in timestamp order.
