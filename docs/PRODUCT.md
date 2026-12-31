# Product scope

## Purpose

Help households understand shared spending through a receipt-first expense entry
workflow and clear analytics. Receipt scanning is the primary entry method;
manual entry remains available without a receipt or when extraction fails.
The application is Android-first,
using Expo, React Native, TypeScript, Supabase, and PostgreSQL.

## MVP

### Accounts and households

- Users can sign in and sign out.
- Users can create households and join through a controlled invitation flow.
- A user can belong to multiple households and switch the active household.
- Household owners can manage membership. Only current members can access a
  household's data through authorized requests. Removing membership revokes
  future authorized access; previously issued short-lived signed URLs may
  remain usable until expiration.

### Expense tracking

- Members primarily create expenses by scanning receipts, reviewing extracted
  drafts, and confirming the data. Manual entry remains available for users
  without receipts or when extraction fails or is incomplete.
- Members can view household expenses. Regular members can
  edit and delete only expenses they personally created. Household owners can
  manage all household expenses.
- Each expense records an amount, currency, date, merchant or description,
  category, household, and the member who entered it. Notes are optional and
  shared with the household. Choose one category from Groceries, Dining,
  Transportation, Housing, Utilities, Shopping, Health, Entertainment and Other.
- Each household uses one reporting currency for the MVP, defaulting to CAD for
  newly created households. Currency conversion is outside MVP scope.
- Monetary amounts use integer minor units (for example, CAD cents).
- Members can browse expenses and filter by date and category.

### Receipt-first expense entry

- Members scan and upload a receipt image to private, household-scoped Supabase
  Storage. On supported Android builds, local checks can suggest a retake
  for poor lighting, blur or cut-off edges. Only the uploader and household owner can view a photo while
  they are members, even after the expense is shared. Removing the photo
  keeps the expense. Removing the expense keeps the photo for re-confirmation.
- A server-side function authenticates the caller and verifies household and
  receipt access before sending the image to a low-cost vision model. Gemini
  Flash and Flash-Lite are initial candidates.
- The model reads the merchant, transaction date, subtotal, tax, total,
  currency, receipt-wide discount and purchased items. Each line includes
  a name, quantity, full line price after coupons and any identifiable tax.
- Review starts with all units included. Users can correct lines, add missed
  items, exclude personal purchases or share part of a quantity. The screen
  shows the included count and household amount alongside the full receipt.
- Only the uploader and owner can read saved item choices while they belong
  to the household. The expense creator and owner can edit those choices.
  Other members see the confirmed household amount and usual expense fields.
  Only the household share counts toward spending. Deleting the receipt or
  expense removes the saved choices.
- The server validates extracted information and stores it as a draft, never
  as a finalized expense. Invalid or missing values require correction.
  When the sums or printed item count disagree, the server can request one
  additional reading per attempt. Keep the first reading if the second fails
  or cannot reconcile the purchase. Highlight suspicious charges for review.
- Category suggestion is a separate classification step from receipt extraction.
  Prefer consistent household history at the merchant, then a suggestion
  based on the current purchase, then the most recently used category.
  The user can override any suggestion. Each expense has one category.
- Warn about likely repeats before creating an expense. Compare confirmed
  purchases in the selected household, using private receipt details only
  when the caller may see them. Allow legitimate repeats as separate purchases
  while preventing two expenses from linking to the same receipt.
- Users must review, correct as needed, and explicitly confirm the data before
  an expense enters the household ledger.
- Receipt records and confirmed expense records are separate concepts. A
  receipt record holds the image reference and extraction draft; confirmation
  creates a separate expense record linked to the receipt. Unconfirmed drafts
  do not enter the ledger or spending analytics. Manually entered expenses
  do not require a receipt record.
- Failed or incomplete extraction must not prevent manual entry. Users can
  remove receipt attachments they are authorized to manage.

### Spending analytics

- Show total household spending for a selected time period using confirmed
  ledger expenses only.
- Show spending by category, household member, and merchant, plus trends over
  time using saved expenses.
- Attribute spending to the member who entered the expense. Compare purchase
  months over six months and let users inspect the expenses behind each group.
  Keep receipt upload counts separate from spending.
- Keep analytics scoped to the selected household and its reporting currency.

### Security requirements

- Treat the client as untrusted and validate input at trusted boundaries.
- Enforce membership-based authorization and RLS in PostgreSQL on all
  household-owned data, including expense and receipt metadata. Client-side
  filtering alone is insufficient.
- Apply equivalent authorization to private receipt storage. Avoid public
  receipt URLs; use authorized access or short-lived signed URLs. Membership
  removal revokes future authorized access, but previously issued short-lived
  signed URLs may remain usable until expiration.
- Require authenticated, authorized requests for receipt processing. Verify
  household access before privileged server operations.
- Keep service-role credentials and AI API keys exclusively on trusted servers.
  Never ship them in the mobile bundle or public configuration.
- Treat receipt content and AI output as untrusted input. Avoid logging receipt
  contents, credentials, or sensitive expense details.
- Verify that nonmembers cannot read, change, or process another household's
  data or receipts through authorized requests, including after membership
  removal. Account for the expiration window of previously issued short-lived
  signed URLs.

## Non-MVP

The following features are outside the initial release:

- Bank connections, transaction imports, and automatic transaction matching.
- Payments, transfers, debt settlement, and expense-splitting balances.
- Budgets, savings goals, spending alerts, and recurring expense automation.
- Multicurrency households and exchange-rate conversion.
- Separate categories per item and automatic expense approval.
- Offline synchronization and conflict resolution.
- Data export, third-party integrations, and advanced custom reporting.
- Dedicated iOS and web releases; Android is the initial platform target.

## MVP completion criteria

A signed-in user can switch between households, scan a receipt, review and
confirm a validated extraction draft, and see the resulting expense in household
spending summaries. Manual entry works without a receipt and when extraction
fails or is incomplete. Unconfirmed receipt drafts never enter the household
ledger or analytics. Database and storage authorization deny access outside the user's
current memberships, subject to the expiration window of previously issued
short-lived signed URLs. Receipts remain in private storage, and mobile code
contains no server secrets.
