# AssignTrack database integration audit

Audit scope: repository implementation and local Firebase configuration. Project config is `assigntrack-portal` in `.env`; `.firebaserc` now selects the same project by default. This report does not claim a live Firebase verification: the available environment failed DNS resolution for `firestore.googleapis.com`, and the SDK surfaced an empty offline result. No database documents were changed.

## Workflow audit

| Feature | Collection | Read operation | Write operation | Security rules | Index status | Build/test status | Remaining issue |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Student registration | `departments`, `users`, Firebase Auth | Public `departments` query where `active == true`; registration writes own user profile | Auth account creation and `users/{uid}` create | Active departments readable without auth; profile create limited to self and student/faculty roles | Active department uses single-field index | Build passed after audit changes; not live-tested | Verify public read and actual active documents in Firebase |
| Faculty registration | `departments`, `users`, Firebase Auth | Same active department query | Auth account plus pending faculty profile | Same public department read; self profile create is restricted to faculty/pending | Active department uses single-field index | Not live-tested | Verify the returned documents use boolean `active`, string `name`, valid string `code` |
| Login, logout, admin claim, protected routes | Firebase Auth, `users/{uid}` | Profile doc and refreshed ID token; login forces token refresh | Sign-in/out only | Admin data access requires `request.auth.token.admin == true`; route also checks admin profile role and claim | No composite index | Build passed; not live-tested | Confirm deployed rules and admin custom claim in target project |
| Forgot password | Firebase Auth | Firebase reset email operation | Sends reset email only | Firebase Auth controls reset flow; response avoids account-existence disclosure | N/A | Build passed; not live-tested | Requires Firebase Auth Email/Password and authorized domain configuration |
| Admin dashboard | `users`, `departments`, `subjects`, `assignments` | Admin collection reads | None | Custom-claim admin read | No composite index for collection reads | Not live-tested | Counts are live client-side counts; no analytics aggregation backend |
| Department management | `departments`, `departmentCodes` | Admin collection read; duplicate code lookup | Transaction writes department and code reservation; edits/activation update both reservation state and department | Admin-only create/update; no deletes; public reads only active docs | No composite for current collection read; retained legacy `departments(active,name)` index is unused by current query | Not live-tested | Verify deployed rules and existing document field types |
| Admin subject management and faculty picker | `subjects`, `subjectCodes`, `departments`, `users` | All subjects/departments; approved faculty query `users` where `role == faculty` and `status == approved` | Subject and code reservation transaction | Subjects writable only by admin; faculty picker read relies on admin custom claim | Added required `users(role ASC,status ASC)` composite; subject catalog indexes include student/faculty and duplicate-code lookup queries | Not live-tested | Permission-denied means rule evaluation; check refreshed token/admin claim and deployed project rules. Index error is distinct and should name the index. Fixed subject code reservation ID mismatch between client and rules |
| Faculty subject list | `subjects`, `departments` | Active, assigned UID, and faculty department filters; order by subject name | None | Approved faculty can read active assigned subjects in their own department | Updated faculty subject composite includes active, departmentId, facultyUids array, subjectName | Not live-tested | Earlier query omitted departmentId required by rules; fixed in source, deploy index/rules as needed |
| Student subject list | `subjects`, `departments` | Active subjects filtered by department, academic year, semester; order by subject name | None | Active student can read only matching active subjects | Student subject composite present | Not live-tested | Confirm profile year/semester types match stored subject values |
| Faculty assignment workflow | `assignments`, `subjects` | Own assignments by `facultyId`; assigned active subject list | Create draft/published, edit draft, close published | Approved faculty, own assignment, assigned active subject; admin can manage | Faculty assignment index present; faculty subject index updated | Implemented, not live-tested | No submission/evaluation UI in this phase |
| Student assignment workflow | `assignments`, `subjects` | Published assignments by department/year/semester ordered by deadline | None | Active student profile must match published assignment | Student assignment composite present | Implemented, not live-tested | Confirm deployed composite status in Console |
| PDF submission and submission history | `submissions`, Storage `submissions/{assignmentId}/{studentUid}/{fileName}` | Rules exist; no application submission service/UI or history query | Rules permit matching active students to write a file before published deadline; no app upload implementation | Firestore ties writes to published matching assignment; Storage read limits student/faculty/admin and write checks profile, assignment, deadline, size/type | No query/index because UI is absent | Not implemented; rules not emulator-tested | Implement UI/service and test Storage/Firestore rules before enabling |
| Marks and feedback | `evaluations` | Rules allow admin, matching student, and assignment faculty reads | Rules constrain faculty target to own assignment/student profile and marks to assignment max; no app evaluation service/UI | Protected by admin claim or approved assigned faculty; student reads own matching evaluation | No query/index because UI is absent | Not implemented; rules not emulator-tested | Build faculty grading and student results UI, then test rules |
| Notifications | `notifications`, `users` | Real-time listener filtered by `recipientUid`, ordered by `createdAt` descending | Admin approval transaction updates faculty status and creates one deterministic approval notification; recipient can mark it read | Custom-claim admins can create only a correctly addressed faculty-approved notification; only recipient can read/update its read flag; no delete | Added `notifications(recipientUid ASC, createdAt DESC)` composite | Build passed; not live-tested | Firebase rules/index deployment and live registration-to-approval test remain |

## Exact query and permission findings

The Create Subject faculty picker queries `users` with `where('role', '==', 'faculty')` and `where('status', '==', 'approved')`. Admin rules grant reads when the Firebase token has the `admin: true` custom claim. Therefore:

- Firebase `permission-denied` is a rules/identity mismatch: the token presented to Firestore lacks the admin claim, or the deployed rules/project do not match the local configuration. It is not evidence of missing faculty records.
- A missing composite index is a separate `failed-precondition` error. The repository previously lacked the exact `users(role ASC, status ASC)` index; it is now included.
- The app uses `assigntrack-portal` from `.env`; `.firebaserc` now selects `assigntrack-portal` as the CLI default. The server-side read could not be completed here because the environment could not resolve Firestore DNS, so the live claim/rules mismatch remains unconfirmed.

On a permission denial, the faculty picker now forces an ID-token refresh and retries once. If the refreshed token still has no admin claim, it tells the user to sign in again/verify provisioning. If the refreshed token has the claim but Firestore still denies the query, it points to deployed rules/project mismatch. Development console logging retains the Firebase error code, message, project ID, and index URL.

## Deploy

Review the selected Firebase project, then deploy rules and indexes:

```powershell
firebase use
firebase deploy --only firestore:rules,firestore:indexes,storage --project assigntrack-portal
```

The command has not been run successfully as part of this audit. Verify the `users` composite and other composites are **Enabled** in Firebase Console → Firestore → Indexes. Storage rules are included in `firebase.json` now.

## Verification performed

- Repository query/rule/index comparison completed.
- Read-only Firestore probe targeted `assigntrack-portal`; DNS resolution to Firestore failed, so no live records or deployed rule behavior were verified.
- No automated test files or test script were found in the repository. `npm run build` passed after the final changes. 


## Pending route and notification checks

The pending route waits for Firebase Auth/profile initialization. An authenticated pending faculty member remains on the review page, is redirected away from /faculty, and can sign out before returning to /login. Authenticated users of other roles are not redirected to the faculty pending page. Faculty approval writes a real-time notification in the same transaction as the status transition. The faculty notification dropdown displays unread state, marks the recipient's own notification read, refreshes the profile, then routes to /faculty.

Manual scenarios still required against Firebase: new faculty registration; refresh while pending; pending sign-out and login; admin approval; real-time notification receipt/open/read; approved faculty dashboard access; student and admin route smoke checks. These were not run here because Firestore DNS was unavailable.

## Submission and evaluation follow-up

The assignment detail pages now include a student PDF submission panel and an assignment-owner faculty submission/evaluation panel. Firestore uses deterministic `submissions/{assignmentId}__{studentUid}` and `evaluations/{assignmentId}__{studentUid}` records. Security Rules validate student academic matching, publication/deadline, PDF metadata and size, evaluation ownership, marks limits, and released-only student evaluation reads. `allowResubmission` and `allowLateSubmissions` are assignment-level booleans and default false for new assignments. Submission and evaluation-release notifications use deterministic IDs and are restricted to the related student/faculty transaction.

Added composite query indexes: `evaluations(assignmentId ASC, studentUid ASC, released ASC)` for student released results; `evaluations(assignmentId ASC, studentUid ASC, facultyUid ASC)` for faculty evaluation lookup; `submissions(assignmentId ASC, studentUid ASC)` for student submission lookup; and `submissions(assignmentId ASC, facultyUid ASC)` for the assignment owner's review list. Existing subject, assignment, and notification indexes remain unchanged. The rules/index changes have not been deployed or tested with the Firebase Emulator Suite.

Supabase setup is incomplete. The current local environment has no Supabase URL/publishable key; no bucket or Storage policies were live-verified. A Firebase-ID-token Storage request client and setup notes are present, but assignment attachments remain disabled and student uploads cannot succeed until a trusted per-assignment authorization path and restrictive RLS policies are deployed. See `supabase/README.md`. Do not treat a build or validation unit tests as live file authorization testing.

Verification after this update: `npm test` passed four pure validation tests; `npm run build` passed. Live Firebase reads/writes, deployed rules, index readiness, Supabase uploads/downloads, and authorization denial scenarios remain unverified.
