# AssignTrack

AssignTrack is a React and Vite application for a multi department assignment and evaluation portal. Department and subject catalogs, assignments, submissions, evaluations, and notifications use Firebase Authentication and Firestore.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in the Firebase web app configuration.
4. Run `npm run dev`.
5. Run `npm run build` to produce the production bundle.

Without `.env` values, public pages still render and forms explain that Firebase setup is needed. No Firebase operation is claimed to work until connected to a real Firebase project.

## Firebase setup

1. Create a Firebase project and register a web app. Copy its client configuration into `.env`.
2. Enable Email/Password under **Authentication → Sign-in method**.
3. Create a Cloud Firestore database and deploy `firestore.rules`.
4. Create a Storage bucket and deploy `storage.rules`.
5. Create active department documents in `departments`, using document IDs such as `CSE`, `ECE`, `EEE`, `Mechanical`, `Civil`, and `IT`. Each document should contain `name`, `code`, and `active: true`.
6. Add any Firebase indexes requested by the console after introducing live queries.

The Firebase web configuration is public client configuration, not an admin credential. `.env` is ignored by Git; never put service account JSON or Admin SDK credentials in the frontend.

## Secure initial administrator provisioning

There is no public admin registration. The trusted local script `scripts/provision-initial-admin.mjs` creates the first Firebase Authentication user, preserves its existing claims while setting `admin: true` and Supabase's `role: "authenticated"` claim, and creates `users/{uid}` with `uid`, `name`, `email`, `role: "admin"`, `status: "active"`, and server-generated `createdAt`.

1. Install dependencies with `npm install` (Node.js 20 or newer is required).
2. In Firebase Console for the project configured in `.env`, create a dedicated service account with only the permissions needed to create Authentication users and write Firestore user profiles. Download its JSON key into a protected directory **outside this repository**. Never put the key in the frontend, `.env`, or source control.
3. In PowerShell, point the process at that external key and run the interactive script:

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\secure\assigntrack-adminsdk.json'
   npm run admin:provision
   Remove-Item Env:GOOGLE_APPLICATION_CREDENTIALS
   ```

   Replace the example path with the protected key location. The script checks its `project_id` against `VITE_FIREBASE_PROJECT_ID` from `.env`, rejects keys inside the repository, and prompts for the admin name, email, and password. Password input is hidden and must be entered twice.
4. The script refuses to proceed if any Auth user already has the admin claim, any admin profile already exists, or the selected email already belongs to an Auth account/profile. It does not promote or overwrite an existing account. If profile creation or claim assignment fails, it attempts to remove only the newly created profile and Auth user.
5. Sign in at `/login` with the supplied email/password, then open `/admin`. Login refreshes and checks the custom claim against the Firestore profile. The admin route requires both the profile role and the claim.

Firestore Rules trust the `admin` custom claim, not a client supplied role. Public registration only permits `student` or `faculty`; self profile updates cannot change role, status, or department. Admin data rules require the custom claim. The Admin SDK bypasses Firestore Rules and must remain confined to this trusted local script or a similarly protected backend.

## Data model

- `users/{uid}`: identity, role, approval status, department ID, and role specific student/faculty fields.
- `departments/{departmentId}`: `name`, `code`, and `active` state.
- `departmentCodes/{CODE}`: unique code reservation with its `departmentId`.
- `subjects/{subjectId}`: `subjectName`, `subjectCode`, `departmentId`, `academicYear`, integer `semester`, `active`, and Firestore timestamps. Subjects do not have faculty ownership.
- `subjectCodes/{departmentId__academicYear__SUBJECTCODE}`: unique subject code reservation with its `subjectId`.
- `assignments/{assignmentId}`: `title`, `description`, `questions`, `attachments`, `departmentId`, `subjectId`, `subjectName`, `facultyId`, `facultyName`, `academicYear`, integer `semester`, Firestore Timestamp `deadline`, integer `maxMarks`, boolean `allowResubmission`, boolean `allowLateSubmissions`, `status` (`draft`, `published`, or `closed`), and Firestore timestamps.
- `submissions/{assignmentId}__{studentUid}`: assignment/student IDs, student display fields, department/year/semester, private `filePath`, original PDF filename, size, MIME type, `late`, status, and timestamps. One current submission is kept per student/assignment; replacement is allowed only when configured and before the deadline. Late submissions are accepted only when the assignment permits them and are marked late.
- `evaluations/{assignmentId}__{studentUid}`: `submissionId`, assignment/student IDs, `facultyUid`, department ID, marks, feedback, `released`, `evaluatedAt`, and Firestore timestamps. Students can read only released evaluations for their matching assignment.

Queries must include the same department, semester, and ownership filters enforced by Firestore Rules; rules are not post query filters. Supabase private storage integration, token provisioning, Edge Function authorization and manual live deployment steps are documented in [supabase/README.md](supabase/README.md).

Department codes are globally unique. Subject codes are unique within a department and academic year. The application checks existing catalog records and reserves codes transactionally so concurrent writes cannot claim the same code. If departments or subjects were seeded before the code reservation collections were added, review old records for duplicates; the first edit creates the reservation. Subjects do not own faculty; assignments record their creating faculty member.

Student subject reads query active subjects by `departmentId`, `academicYear == user.year`, and `semester == user.semester`. Faculty reads query active subjects in their registered department. Firestore Rules enforce these filters. Assignment student reads query `assignments` by `status == published`, department, academic year, and semester, then sort by deadline. Faculty assignment lists query by `facultyId` and sort by `updatedAt` descending.

`firestore.indexes.json` defines the required composite indexes for the student subject query, faculty subject query, active department query, student assignment query (`status`, `departmentId`, `academicYear`, `semester`, `deadline`, ascending), and faculty assignment list (`facultyId` ascending, `updatedAt` descending). Deploy rules and indexes to the intended project with `firebase deploy --only firestore:rules,firestore:indexes --project assigntrack-portal`. Verify that the selected project is `assigntrack-portal` before deployment. Indexes can remain in Building status for several minutes after deployment.

Department code reservations (`departmentCodes`) and subject code reservations (`subjectCodes`) are checked with Firestore Rules `getAfter()` during the same transaction as the catalog write. Firebase documents `getAfter()` for validating related documents in an atomic write [here](https://firebase.google.com/docs/firestore/security/rules-conditions). Active department names and codes can be read before login so registration can populate its selector; inactive department metadata and all department writes still require an authenticated administrator.

## Manual Phase 2 verification

1. Deploy `firestore.rules`, configure `.env`, create active department documents, and provision an admin custom claim using the trusted process above.
2. Sign in as admin. Create a department, try its code again with different letter case (it must be rejected), edit the name/code, then deactivate and reactivate it.
3. Create a subject in an active department. Confirm a duplicate subject code is rejected for the same department and academic year but can be used in another department or year. Edit/deactivate the subject without assigning faculty.
4. Sign in as approved faculty and confirm active subjects in the registered department are listed with department, academic year, and semester.
5. Sign in as students in matching and nonmatching department/year/semester profiles. Only matching active subjects should appear; a student with no matching subjects should see the empty state.
6. In a Firestore rules test environment, attempt unauthorized department/subject writes, self role/status/department changes, and subject reads without the required filters. They should be denied.

## Phase 3 assignment workflow

Faculty use `/faculty/assignments` to list records, `/faculty/assignments/new` to create a draft or publish, and the assignment detail route to review, edit a draft, close a published assignment, review submissions, and release evaluations. Active subjects in the faculty member's department appear in the selector. Students use `/student/assignments` to see published assignments for their profile and can filter by subject; assignment details include submission and released evaluation status. Deadline labels are calculated from the current browser time.

Rules allow approved faculty to create assignments only for active subjects in their department. Faculty can read their own records, edit their drafts, publish drafts, and close published records. Active students can read published records only when department, year, and semester match their own profile. Submission writes are limited to the matching active student, published assignment, and deadline; evaluation writes are limited to the assignment's faculty owner. Students can read released evaluations only. Self profile updates still cannot change role, status, or department authorization.

Manual Phase 3 verification (requires a configured Firebase project, deployed rules/indexes, approved faculty, active department subjects, and matching active student profiles):

1. Sign in as approved faculty and choose an active subject in the registered department. Create and save a draft, confirm it appears in the faculty list, edit it, then publish it with a future deadline.
2. Confirm a faculty account from another department cannot select that subject or create a matching assignment through a direct Firestore write. Confirm another faculty account cannot read or update the first faculty member's draft.
3. Sign in as a matching student and confirm the published record appears with the right subject, faculty name, deadline, marks, and dynamic deadline label. Open its detail page.
4. Try an assignment from a different department, year, or semester, plus a draft and a closed assignment; none should be readable to that student. Test the subject filter and the empty state when no assignments match.
5. Close the published record as its faculty owner and confirm students no longer see it. Confirm a student write and a faculty delete are denied. Confirm an admin can manage the record only with the existing admin custom claim.
6. In Firebase Console → Firestore → Indexes, verify both assignment composites are Enabled. Retest `/faculty/assignments` and `/student/assignments` after deployment.

Run `npm test` for PDF, deadline/profile, and marks validation checks. The production bundle uses Vite. Live Firestore operations, deployed Security Rules, and Supabase Storage have not been tested from this workspace.

## Supabase private files

The Firebase Auth `onCreate` function in `functions/index.js` can add the custom claim `role: "authenticated"` for a Supabase JWT/RLS integration. It is not required by the current private Storage flow: registration and login do not wait for this claim, and `assigntrack-storage` manually verifies Firebase ID tokens with Firebase Admin and authorizes from Firestore profiles and records. `src/services/firebaseClaimService.js` contains a bounded wait helper, but the active registration and login paths do not call it. The separate Firebase `admin` claim continues to control admin access. For an integration that uses Firebase tokens directly with Supabase JWT/RLS, the role claim and its registration/login synchronization would need to be explicitly wired and verified. For existing accounts, `npm run auth:sync-supabase-role` can add the claim using an external service-account JSON; it preserves other claims and requires a typed confirmation. Follow [supabase/README.md](supabase/README.md) before using that optional integration.

The assignment attachment and student submission workflows request short-lived signed URLs from a Supabase Edge Function. That function verifies Firebase tokens with Firebase Admin SDK and checks Firestore permissions before using server-side Supabase credentials. Configure its Firebase service-account JSON as a Supabase Edge Function secret, never as a frontend setting. A restrictive Storage migration is present locally; verify that it is applied in the intended Supabase project before enabling private files. Verify the deployed function and migration state in the Firebase and Supabase consoles. Keep `VITE_SUPABASE_STORAGE_ENABLED=false` until those checks and the access matrix tests pass. The custom `role: "authenticated"` claim is not required by this Storage authorization flow.

## Structure

```text
src/
  components/       Reusable UI and route guards
  context/          Auth state and session persistence
  firebase/         Firebase client initialization
  layouts/          Role dashboard shell and navigation
  pages/            Public and role dashboard pages
  services/         Authentication, profile, department, and subject access
  styles.css        Responsive design system and page styling
  phase2.css        Department and subject management styling
firestore.rules     Role and ownership authorization rules
storage.rules       Firebase Storage access rules
```

## Current phase boundaries

Faculty approval and user management screens remain preview pages. Department, subject, Phase 3 assignment management, and Firestore submission/evaluation workflows use Firestore integration. Supabase file access still needs the secure authorization setup described in [supabase/README.md](supabase/README.md). Recharts is installed for future analytics.
