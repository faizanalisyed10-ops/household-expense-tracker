# Household Expense Tracker

Scan a receipt, choose what the household shared and see the confirmed
amount in spending charts. A grocery run can include personal purchases.
You can even share three of four units on a single line. The app calculates
the household portion of taxes and discounts before you confirm.

**Android · React Native · Expo · TypeScript · Kotlin · PostgreSQL · Supabase · Google ML Kit · Gemini**

[Engineering walkthrough](docs/ENGINEERING.md) · [Architecture and verification](docs/ARCHITECTURE.md) · [Product scope](docs/PRODUCT.md) · [Standalone APK build](#standalone-android-test-build)

## How it works

1. **Capture.** A native Kotlin module opens ML Kit's document scanner.
   Camera and gallery input are also available.
2. **Review.** A Supabase Edge Function checks access and sends the private
   image to Gemini. The app flags inconsistent prices and quantities,
   suggests a category and warns about likely duplicates. Manual entry works
   if extraction fails.
3. **Confirm.** PostgreSQL verifies the household share in cents. Only
   confirmed expenses appear in six-month trends and breakdowns by merchant,
   category and the member who entered the purchase.

## Quick start

With Node.js 24 and npm, run these commands from the repository root.
Tests run locally with simulated identities and provider responses.

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run start:go
```

Without Supabase configuration, the app opens a local photo preview.
Use [an Android development build](#build-the-android-development-app) for
the native scanner. For shared expenses, [configure your own Supabase
project](#enable-accounts), apply the [SQL migrations](supabase/migrations)
in timestamp order and [configure receipt reading](#enable-receipt-reading).
Only the Supabase URL and publishable key belong in the mobile configuration.
Use synthetic receipts when testing. Gemini receives the full still image
for extraction. The app does not redact personal information.

## Getting around

After sign-in, the app opens **Home** for your last household on this
device. With one household it opens automatically. If you have several,
choose one the first time. Tap the household name or your initial to
switch, create or join a household, preview a scan locally, or sign out.

| Tab | What you can do |
| --- | --- |
| **Home** | Browse confirmed spending by purchase month. Tap the chart to see a running total, filter the list by category or choose **Add manually**. |
| **Insights** | Compare six months of spending and explore purchases by member, category or merchant. Choose **Uploads** for receipt activity. |
| **Scan** | Tap the lime center button. Scan, take a photo or choose from the gallery. Check the household and photo before uploading. |
| **Receipts** | Search by member name or displayed date. Filter by **Mine** or **This month**. Tap an entry to load the private photo. |
| **Members** | View the roster. Owners can invite or remove members. Other members can leave. |

Home shows confirmed household expenses by purchase month. In an empty
month, tap **Latest expense** to jump to the most recent purchase if there
is one. Use **Back to this month** to return. The category filter only changes
the list. Home and Insights remember their months separately until you
change households or restart the app. Members can see
their own receipt photos and owners can see all photos in their household.
Tap **×** or press Android Back to leave the full-screen scanner. Reopen
**Scan** to resume an unfinished photo in the same household. Switching
households or signing out clears it.

## Review a purchase

The [review function](supabase/migrations/20261229000200_expense_review_owner.sql)
and version 9 of `extract-receipt` are live on the original project with JWT
verification enabled. Reload the development app for the review changes.
For on-device photo checks, install the rebuilt Android development APK over
the old one. Older builds skip that check. No new keys are needed.

1. Choose **Scan** and try a dark, blurry or tightly cropped test photo.
   The phone may suggest a retake before uploading. These checks can miss
   problems or flag good photos. You can keep the photo either way.
2. Upload a clear, synthetic CAD receipt. Check the suggested category and
   tap another to change it. If the last two to five entries for this merchant
   all agree, that household category takes priority. Otherwise the app uses
   the receipt suggestion, then the last category used here. Manual entries
   use household history alone. You can always pick the category yourself.
3. Check the date, quantities and prices. If the math or printed count
   disagrees, the server may send the image to Gemini **one more time**
   within that attempt. This can use extra quota. If the second reading fails
   or leaves discrepancies, you keep the first draft. Check highlighted lines
   against the photo. The app never saves a draft automatically.
4. Confirm once, then try entering the same merchant, date and amount
   manually. Choose **Go back** at the duplicate warning to keep one expense.
   Choose **Save separately** only for a genuine repeat. If the check fails,
   review Home before choosing **Save anyway**. Reopening the original
   confirmed receipt still opens the linked expense.

Warnings can miss duplicates, especially if merchant spellings or shared
amounts differ. A receipt number, time or item match can strengthen the
warning only when you have access to both receipts. Other members' private
items and receipt numbers stay hidden. Existing drafts are reused.

## Explore spending

Open **Insights → Spending** in the development app. No new APK, keys,
packages or migrations are needed on a project with the expense ledger.

1. Choose the same purchase month as Home and compare the CAD totals.
   Only confirmed expenses count. Itemized purchases contribute the saved
   household share. For an empty month use **Latest expense** if available.
2. The chart compares the selected month with the preceding calendar month.
   For the current month it compares spending so far with the full prior
   month. Tap any earlier bar to compare with that month, then **View**
   to open it. A zero baseline has no percentage change.
3. Expand **Recorded by**, **Categories** or **Top merchants** rows to
   inspect the purchases. Tap one to open the existing expense screen.
   **Recorded by** uses the person who entered the expense. The app does
   not track who paid. Merchant names ignore case and extra whitespace.
4. Switch to **Uploads** for the daily chart of visible receipts by upload
   date. An unconfirmed receipt appears here without affecting spending.
   Pull down to refresh after another member makes a change.

For a two-account check, confirm a manual expense and a partially shared
receipt in the same month as different members. Verify both see the same
household totals and the correct per-member amounts. Switch households to
check isolation. The local tests exercise these rules with simulated data.
The new interface still needs Android device verification.

## Choose household items

The [item migration](supabase/migrations/20261216000300_receipt_items.sql)
is applied on the original project.
New readings default to one unit per charge unless Gemini provides a matching
quantity marker. When Gemini reads a printed item count, **Household items**
warns if it differs from the sum of all quantities, including personal items.
The warning updates as you edit. Check the photo before confirming, even
when the dollar total matches. Existing itemized drafts are reused.
For ambiguous two-digit dates, the server prefers a single recent reading
when the receipt gives no format clues. Check the purchase date, especially
on older receipts. Enter it manually if blank. The revised prompt still
needs a phone test with a new receipt.

1. Upload a synthetic CAD receipt. Check the count in **Household items**.
   Uncheck personal purchases or use **−** and **+** to share only some units.
   The amount at the top updates while you scroll.
2. Tap the pencil to correct a product, quantity, full line price or tax.
   For two $5 cartons enter quantity 2 and line price $10. Sharing one
   carton adds $5 before tax and receipt-wide discounts. Weighed goods
   count as one line with the weight in the name.
3. Check **Edit total, tax & discount** against the original receipt. Enter
   0 tax on exempt items. Blank line tax shares unassigned tax by value.
   Apply item coupons to line prices and enter only additional discounts
   at receipt level. If totals disagree, correct the lines or enter a
   manual household amount before saving.
4. Choose a category and confirm. Reopen the expense to check the saved
   choices. Only the uploader and owner can see the list. Verify another
   member sees just the usual expense fields and the reduced total.

For an older unconfirmed CAD draft without items, tap **Read items with Gemini**
or **Add items by hand**. Previously confirmed receipts stay unchanged.
You can add items manually from **Receipts → Review expense** if you have edit
access. Unsaved choices last until you close review.

## Enable receipt reading

The original project has all seven migrations. Start at step 4 below.
Receipt reading itself needs no new Android binary or mobile environment variable.

**Use synthetic or fully redacted receipts for free-tier testing.**
[Google's terms](https://ai.google.dev/gemini-api/terms) say to keep personal,
confidential and sensitive information out of unpaid services. Human review
is possible. Google receives the full still image, including details outside
the requested fields. The function excludes data appended after the primary
JPEG, such as a motion clip. There is no automatic redaction. Use **Add manually**
for sensitive purchases. The local scanner preview alone never calls Gemini.

For another approved development project, start with the first three
migrations for households, receipts and expenses. Then follow these steps.

1. In [Google AI Studio](https://aistudio.google.com/apikey), select a
   free-tier project without billing and create a Gemini API key. Check the
   project's quota. Keep the key out of chat, Expo, source files and logs.
2. In Supabase **Edge Functions → Secrets**, add `GEMINI_API_KEY`.
   [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite)
   is the default. Only for [eligible older projects](https://ai.google.dev/gemini-api/docs/deprecations),
   set the optional server secret `GEMINI_MODEL` to `gemini-2.5-flash-lite`.
   Billing follows the Google project. There is no automatic model fallback.
3. Confirm the CLI is linked to the intended project and review
   `npx supabase db push --remote --dry-run`. With the first three migrations
   applied, expect [receipt extraction](supabase/migrations/20261216000200_receipt_extraction.sql)
   followed by the item migration, expense review and its Storage column fix.
   The original project should have no pending migrations.
   With deployment approval, run `npx supabase db push --remote` followed by
   `npx supabase functions deploy extract-receipt --use-api`. Keep JWT verification on.
4. Upload a synthetic receipt showing a clear CAD total and date. Check the
   editable draft, subtotal and tax. Close without saving and check Home is
   unchanged. Reopen via **Receipts → Review expense**, correct the fields,
   pick a category and confirm. Verify one expense appears. Other unconfirmed
   photos are read on review, with no background processing of your library.
5. Check a second regular member cannot request the first member's draft,
   including by ID. Check an owner can. Remove a test member and verify loss
   of access. Test an unreadable photo and manual confirmation. Local tests
   simulate Gemini, Auth and Storage. See the [hosted checks](docs/ARCHITECTURE.md#status-and-goals)
   for what has been verified separately.

### If a receipt fails to read

Open **Receipts → Review expense** to use the saved image. A fresh attempt
can show a specific error, such as an unsupported image, Gemini access
problem or quota limit. Reopening a failed attempt shows a generic message
until you tap **Try again with Gemini**. The app allows three attempts per
receipt and 30 per user in a rolling hour. You can enter details manually
at any time. Confirming stops further automatic reads for that expense.

If a photo is too large, use **Scan receipt** or choose a smaller photo.
Keep the entire upload within 10 MiB and the still image within 40 megapixels
and 16,000 pixels per side. For an incomplete JPEG, try a fresh scan.

## Enable expenses

The [Milestone 5 migration](supabase/migrations/20261216000100_expenses.sql)
is applied on the original hosted project's main database. On that
project, pull down on Home to refresh. On another development project
with the two previous migrations, run this file
once in the Supabase SQL Editor after reviewing it. For a new project, apply
the first three files in `supabase/migrations` in timestamp order. Reload the app
or pull down on Home. If the expense table is missing, Home continues to
show receipt activity. No new keys or APK are required for this update.

1. In **Scan**, upload a test receipt. Review opens automatically. You can
   also open a saved photo in **Receipts**. Complete the fields and tap
   **Confirm expense**. Check the saved row.
2. On **Home**, choose **Add manually** for purchases without a receipt.
   Enter a positive CAD total with up to two decimal places, a purchase
   date (YYYY-MM-DD), a merchant or description, one category and optional
   shared notes. Check that Home opens the purchase month after saving.
3. Reopen the same receipt. It should lead to the existing expense. For
   an interrupted manual save, retry in the same form to reuse its request ID.
   If you already closed the form, check Home before starting another.
4. Verify with two members and an owner. Members can read all household
   expenses and edit or delete their own. The owner can manage all of them.
   An unrelated account should see none. A second member should see the
   expense but have no access to the first member's photo.
5. With test data, check that removing a photo preserves spending. Deleting
   an expense retains its photo and allows a fresh confirmation.

## Enable accounts

1. Install the updated Android development APK using the steps below. The
   milestone 1.5 APK lacks the native Expo SecureStore module.
2. In a Supabase development project, enable the email provider, new signups
   and **Confirm email**. Set the minimum password length to at least eight
   characters on the server. Set the **Site URL** to a trusted landing page
   you control for successful confirmations. Users return to the app manually.
3. Copy the project URL and **publishable** key from the project's Connect
   dialog into an ignored `.env.local` file in the repository root.

   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   ```

   Replace both placeholders. Only hosted project URLs and publishable keys
   are supported. Expo public variables are visible in the app. Never put
   secret, service-role or AI keys here.
4. Restart `npm.cmd start` and reload the app. Select **Create an account**.
   Enter the password twice. Try a mismatch first and verify signup is blocked.
   Check that login fails before email confirmation. Open the emailed link in a
   browser, then return and sign in. Scan a receipt, restart the app and
   check that the session persists. Sign out, restart, then sign in as a
   second user and check that the first preview is gone.

The project owner confirmed account creation. On Android, check both account
screens with the keyboard open. Tap Next through the fields, try Show
and Hide, and check that Back restores the heading. Reload while signed out
and signed in to check the opening animation leads to sign-in and then to
Home or household selection. Reduced motion skips the timed introduction.
Automated tests use simulated Auth responses. Live email delivery, sign-in, secure
session restoration and sign-out still need testing on a configured device.

## Households

The [migration](supabase/migrations/20261215000100_households.sql) was applied
to the original hosted project. Starting Expo does not apply it to other
projects. Until a development project has the migration,
use **Scan without uploading** on the household screen for a local preview.
The milestone 2 APK works with these changes.

Run `npm test` to check the migration on a fresh in-memory PostgreSQL database
using PGlite. The test creates disposable roles and three simulated identities.
It does not read hosted credentials or send requests. To start the full local
stack on a machine with a Docker-compatible runtime, run `npx supabase start`
from the repo root. The Android client currently accepts hosted HTTPS project
URLs only. Running the CLI does not redirect your phone to the local stack.

On the migrated project, verify the following with two confirmed accounts.

1. Create two households as the first user. Choose a nickname for each.
2. In **Members**, tap **Get invite code**. Long press to copy it before
   leaving the screen. Share privately with the second user.
3. Join as the second user. Check that only the invited household appears,
   the code cannot be reused and owner controls are absent.
4. Choose a photo in **Scan**. Close with **×** and reopen **Scan**.
   Verify the photo is still selected. Switch households and check that
   **Scan** starts empty. Restart the app to check the household selection.
5. As owner, remove the member. Refresh or reopen the second app to check
   that access has disappeared. Repeat with a new code to test leaving.

The hosted API denied anonymous household reads. Signed-in API and phone
checks are outstanding. SQL tests cover denied operations independently of the UI.

## Upload and view receipts

The [receipt migration](supabase/migrations/20261215000200_receipts.sql) is
applied on the original hosted project. For a new project apply the
migrations in timestamp order. The existing development APK already includes
Expo FileSystem. The app uses it to read Android file and content URIs.

1. Sign in, check the household name at the top, then tap **Scan**.
2. Scan or choose a JPEG or PNG up to 10 MiB. Check the image and tap
   **Upload & read receipt**. Retry from the same preview if interrupted.
3. Check the count on **Insights → Uploads**. Open the receipt in **Receipts**, tap the
   photo to zoom, then use Android Back to close it and again to return to
   **Receipts**. Reopen the app and check that the receipt is still listed.
4. Check that the household owner sees a member's upload and another regular
   member cannot. Remove the uploader and check that access ends on refresh.
5. Use **Delete receipt** on a test image and confirm. This removes the
   hosted image, leaving any original on the phone alone.

The redesigned tabs still need a phone check. Compare Home and Insights on
the two accounts, try a month with no uploads and search for a member by
nickname. Check the short Android vibration after a successful upload.
Uploading does not create an expense.

## Try the receipt preview

Use Node.js 24 LTS and npm. Run `npm ci` on a fresh checkout. In Windows
PowerShell, use `npm.cmd` if script execution is restricted.

1. Install the **Household Expenses** development APK (`app-debug.apk`)
   on an ARM64 phone running Android 7.0 or later with Google Play services.
   The APK is generated locally using the [build steps below](#build-the-android-development-app).
   Connect the phone and computer to the same
   network, run `npm start` in this repository and scan the terminal QR code
   with the phone's camera. Open the link in **Household Expenses**. The
   development app needs this local server while you use it.
2. Tap **Scan receipt**. Lay one receipt flat against a contrasting background
   and hold the phone steady. In the scanner, use Auto mode for automatic
   capture. Check the edges, adjust the crop if needed, and finish the scan.
   Google Play services may download the scanner on first use. If unavailable,
   use **Take photo** or **Gallery**.
3. Tap the photo to open the full-screen viewer. Pinch or use **+** and **−**
   to zoom up to 6×. Drag with one finger to read the receipt and tap **Fit**
   to see the whole photo.
4. Tap **×** or press Android Back to return to the capture screen. The photo
   stays selected. Reopening the viewer starts with the whole photo in view.
5. Stop the development server with Ctrl+C when finished.

The app keeps the selected image reference in memory. Only the explicit
household upload sends an image. Discarding a preview clears the
selection. Originals and temporary picker files may remain on the device.
Restarting the app can lose a selection.

For camera and gallery only, run `npm run start:go` with Expo Go for SDK 58.
Expo Go does not include the local Android scanner module. Neither path
requires a Gemini key, Supabase account or cloud build.

## Standalone Android test build

Use this version on an ARM64 Android phone when the PC is turned off.
The APK includes the app bundle, fonts and artwork. You don't need Expo Go,
a QR code or a running Metro server. Keep internet access on for sign-in,
household data, uploads and Gemini. The scanner may need Google Play services
to download its components on first use.

1. Transfer `android/app/build/outputs/apk/release/app-release.apk` to the
   phone. Open it and choose **Update** if you already have the development
   build. Both builds use the same Android application ID and local debug
   signing key. They replace each other. If Android rejects an update,
   check the signing key before removing anything.
2. Open **Household Expenses** from the launcher with the PC disconnected.
   Verify it opens the app directly, then check your household and Home totals.
3. Scan a synthetic receipt, review the draft, confirm once and check the
   purchase month in Insights. Close and reopen the app to check the session.

To rebuild on this Windows workstation, use the local tools described below
and configure the public Supabase values in `.env.local` before running

```powershell
.\scripts\build-android.cmd standalone
```

This runs Gradle's release variant. Changes to code or public configuration
require a new APK and another install. To resume live development, reinstall
the debug APK and run `npm.cmd start`. Keep the test APK private. A public
release needs a dedicated signing key and a separate release process.

## Build the Android development app

For a standard [local Expo development build](https://docs.expo.dev/guides/local-app-development/),
configure JDK 17 and the Android SDK, connect a USB debugging device and run
`npm run android -- --device`. Rebuild after changing native modules. The
generated root `android/` directory is ignored. Keep native scanner changes
in `modules/receipt-scanner/`.

On this Windows workstation, run the following from the repository root to
build an ARM64 APK without connecting a phone.

```powershell
.\scripts\build-android.cmd
```

The [build script](scripts/build-android.cmd) uses this workstation's ignored
`.tools` folder with JDK 17, Android SDK 37.0, Build Tools 37.0.0, NDK
27.1.12297006 and CMake 3.22.1 with [Ninja 1.13.2](https://github.com/ninja-build/ninja/releases/tag/v1.13.2).
It temporarily maps the Gradle cache to an unused `R:` drive. The
[Gradle script](scripts/windows-cmake.gradle) puts intermediate C++ files
for the app and Reanimated under `R:\app-cxx` and `R:\rea-cxx`
and shortens filenames to stay within Windows
path limits. The build script removes the mapping when Gradle returns.
After native configuration changes, run `npx.cmd expo prebuild --platform android --no-install`
before rebuilding an existing Android project.

Transfer `android/app/build/outputs/apk/debug/app-debug.apk` to the phone
and open it to install. With an authorized USB debugging device you can also run
`.\.tools\sdk\platform-tools\adb.exe install -r android/app/build/outputs/apk/debug/app-debug.apk`.
This is a debug build for local testing.

## Verification

The Milestone 10 ARM64 standalone APK built successfully. Its signature
matches the local development APK. Checks verified ZIP alignment, a
non-debuggable launcher, the embedded release bundle, Supabase public
configuration, fonts and artwork. Launching on a phone without Metro
still needs device verification.

The local ARM64 development APK built successfully. Its signature verified
and the package contains the Expo receipt scanner module and the ML Kit
scanner client. The project owner confirmed that scanning works on their phone.

| Command | What it checks |
| --- | --- |
| `npm run lint` | Expo ESLint rules |
| `npm run typecheck` | Strict TypeScript checks |
| `npm test` | Auth, household selection, dashboard queries, receipt filters, expense validation, extraction, totals, capture, zoom, storage and local PostgreSQL authorization |
| `npx expo install --check` | SDK dependency compatibility |
| `npm run build:android` | Android production bundle export to `dist/`. Building an installable APK is separate. |

On a phone, scan a receipt, check the crop and cancel a second scan. Verify
the first image stays selected. Exercise the camera and gallery even if
the scanner is unavailable. Scroll over the thumbnail and verify the page moves. Open the
viewer, pinch, lift either finger and continue dragging with the other. Check
that the photo stays under your finger and the page behind it stays still.
Try both ways of closing the viewer, cancel a replacement and verify the
current preview remains, then replace and discard it. Deny camera permission
and verify the gallery still works. If Android blocks further prompts, use
**Open settings** to restore camera access for the app.

To exercise [Android picker recovery](https://docs.expo.dev/versions/latest/sdk/imagepicker/#imagepickergetpendingresultasync),
temporarily enable **Don't keep activities** in Android developer options,
pick a photo and check that it appears when Android recreates the screen.
Restore the original setting afterward. The full device checklist remains unverified.

## Planned MVP

- Verify draft accuracy and privacy with a hosted test using synthetic data.
- Verify the spending charts and expense details on a physical device.

## Security and scope

[ML Kit Document Scanner](https://developers.google.com/ml-kit/vision/doc-scanner)
runs on the device through Google Play services. The app requests camera
permission only for the regular camera fallback. The scanner returns one JPEG
to the preview. The app accepts local image references and avoids logging
paths or native errors. The native configuration excludes microphone permission.
Expo Go uses its own installed permissions.

The Supabase Auth client uses Expo SecureStore for the session. Sign-out
targets this device. Private Storage uses authenticated downloads. Automated
tests cover receipt RLS with simulated Storage tables and mocked SDK requests.
The local function checks image headers, dimensions and size before extraction.
Keep server keys out of mobile code.

See the [product scope](docs/PRODUCT.md), [proposed architecture](docs/ARCHITECTURE.md)
and [contributor guidance](AGENTS.md).
