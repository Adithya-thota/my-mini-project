# AssignTrack private PDF storage

Firebase Authentication and Firestore remain the identity and application database. The browser uses `@supabase/supabase-js` with the current Firebase ID token. A verified Supabase Edge Function checks the Firebase identity and reads the associated Firestore records with that same token before issuing a short lived Storage URL. The service role is used only inside the Edge Function runtime.

## Local browser configuration

The root `.env.local` must contain `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Do not use a Supabase secret or service-role key in Vite. Keep `VITE_SUPABASE_STORAGE_ENABLED=false` until the deployments and access checks below are complete. That flag only controls the UI; it is not an authorization boundary.

The configured bucket is `assigntrack-files`, private, with a 10 MiB maximum and `application/pdf` as its allowed MIME type. Assignment paths are `assignments/{departmentId}/{assignmentId}/{uniqueFileId}.pdf`; submission paths are `submissions/{studentUid}/{assignmentId}/{uniqueFileId}.pdf`. Firestore stores these paths and file metadata, never public URLs.

## Firebase token role

Supabase's Firebase third-party integration requires Firebase ID tokens to contain the custom claim `role: "authenticated"`. AssignTrack application roles stay in Firestore. The only new claim is the Supabase database role; it does not promote anyone to admin or faculty.

New accounts receive the claim from `functions/index.js`, a standard Firebase Authentication `onCreate` trigger. It reads the latest custom claims and adds only `role: "authenticated"`; errors are retried by the event function and logged without user identifiers. No Identity Platform upgrade or blocking function is used. Since the trigger is asynchronous, registration and sign-in force-refresh the token with a bounded retry window and require the claim before opening account access. If it times out, the account remains created and the retry message asks the user to sign in again rather than register again. Storage actions independently refuse to proceed without a verified claim.

For existing accounts, the trusted Admin SDK script merges the claim with all current custom claims and requires an explicit typed confirmation. It reports updated, unchanged and failed counts, plus failure codes without printing account identifiers. Run from the project directory in PowerShell after Firebase/Supabase configuration is reviewed:

```powershell
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\secure-location\assigntrack-service-account.json'
npm run auth:sync-supabase-role
Remove-Item Env:GOOGLE_APPLICATION_CREDENTIALS
```

Store the service-account JSON outside this repository. The script checks its project ID against `.env`, refuses conflicting `role` claims, lists the number of accounts, and makes no changes until the exact confirmation phrase is typed. Users need to sign in again or refresh their Firebase token after the claim is updated. Do not run the initial-admin provisioning script to perform this update.

## Authorization path and policies

`supabase/functions/assigntrack-storage/index.ts` keeps JWT verification enabled and independently verifies Firebase ID tokens with Firebase Admin SDK, including revocation status. It performs these checks before minting any signed URL:

- Firebase issuer, audience, UID, role claim and expiry.
- Current Firestore user profile and approved/active status.
- Active subject and faculty department for assignment attachments.
- Published assignment, matching student academic profile, deadline and replacement settings for submissions.
- Firestore attachment/submission path ownership for downloads and obsolete submission cleanup.

The function needs a server-side `FIREBASE_SERVICE_ACCOUNT_JSON` secret containing a service account for `assigntrack-portal`. Configure it using the Supabase dashboard's Edge Function Secrets page or another secure secret-management workflow. Do not store this JSON in the repository, `.env.local`, or a command committed to shell history. The function reads Firestore records using the verified Firebase user token, so the existing Firestore Security Rules still apply to those reads. Supabase's service-role client is used only to mint/delete the narrowly authorized private objects.

The migration `supabase/migrations/20261220180000_assigntrack_private_storage_deny_direct.sql` denies direct access to this bucket for `anon` and `authenticated`, including any future permissive object policies. Only the Edge Function's service-role client creates the signed URLs after the Firestore checks. This migration has not been applied. Do not add a broad authenticated-user Storage policy.

Deploy only after reviewing Supabase and Firebase project settings:

```powershell
supabase link --project-ref founthzwttfzcsejosri
supabase db push
supabase functions deploy assigntrack-storage
firebase deploy --only functions --project assigntrack-portal
```

The Firebase `onCreate` trigger uses the standard Auth trigger and does not require Identity Platform. Supabase Functions use the platform's server-side service-role configuration; do not put that key in `.env.local` or source control. Confirm the project reference, function JWT verification, Firebase Admin secret, bucket privacy/limits, migration policy, Firebase third-party provider and Edge Function logs in the dashboards. Only then set `VITE_SUPABASE_STORAGE_ENABLED=true` in `.env.local` and restart Vite.

## Manual access tests

Use actual Admin, approved Faculty A, approved Faculty B, matching Student A and a student outside the assignment's department/year/semester:

1. Faculty A creates and saves a draft with text, PDF, then both; verify progress and metadata paths in Firestore. Edit the draft and attach another PDF.
2. Confirm Faculty B cannot attach or download Faculty A's draft/assignment files.
3. Publish a future-deadline assignment and submit as the matching student. Confirm timestamp, UID, filename, size, MIME and path in the Firestore submission record.
4. Confirm a mismatched student cannot list/open/submit/download it; confirm another student cannot read or replace the submission.
5. Confirm Faculty A can download and evaluate a submission on its owned assignment, while Faculty B cannot. Release marks and confirm the student can see only released feedback.
6. Test deadline, late-submission and replacement settings; try a non-PDF, renamed non-PDF and file over 10 MiB. Confirm every denied operation in the Edge Function and Storage logs.
7. Check the bucket stays private and that direct Storage API access is denied even for signed-in users.

No live Firebase/Supabase upload or download has been run as part of this implementation. Code build/tests do not prove remote policies, provider configuration, or project access are correct.
