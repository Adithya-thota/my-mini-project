# AssignTrack signed-in workflow verification

## Scope and prerequisites

Use existing approved accounts and an authorized non-production environment for write tests. Do not create accounts, change claims or permissions, or deploy. If only production is available, limit the walkthrough to authorized read-only checks and record write tests as pending. Use separate browser sessions for each role and avoid recording credentials or private files in test evidence.

## Workflow checks

| Workflow | Existing account needed | Checks and expected results | Dependency |
| --- | --- | --- | --- |
| Admin dashboard and departments | Approved admin | Open overview and compare counts with visible records. Open Departments, search and filter, then inspect a department. In non-production, save an authorized test department change and confirm it persists after reload. Check subject filters and department association. | Blocked until the existing admin can sign in. |
| Faculty dashboard and assignment creation | Approved faculty with an active subject | Check subject and assignment counts, open the catalog, create a draft with instructions, deadline and marks, then publish in non-production. Confirm the assignment appears in management and details. Check attachment display and draft editing. | Can run independently of admin sign-in if a matching subject already exists. |
| Student dashboard and submission | Active student matching the assignment term and department | Check dashboard counts and deadlines, search and filter assignments, open details and download an available PDF. In non-production submit an approved test PDF and verify status and the file after reload. | Requires an existing matching published assignment and student. |
| Faculty evaluation and marks | Faculty owner and a matching submission | Open the submission, verify the PDF, save marks and feedback as a draft, then release in non-production. Confirm the student sees the released marks and feedback. | Requires the faculty and student workflows or existing matching records. |
| Student history and notifications | Same student; faculty for submission notification | Check history search, status filters, latest file and released marks. Open the notification dropdown, follow the evaluation link, and confirm read status persists after reload. Check the faculty submission notification separately. | Can inspect existing records read-only; new events require authorized non-production writes. |

## Cross-cutting checks

At desktop, tablet and mobile widths, verify navigation, readable cards and tables, dialogs, form controls, notification placement and absence of horizontal page overflow. Record loading, empty and error states, and any browser console errors. Record each check as passed, failed or blocked with the observed result.

## Deployment readiness gates

1. Confirm the existing admin can access the admin workspace through the normal sign-in flow. Obtain an authorized existing faculty and student session for their checks.
2. Complete the read-only checks and the authorized non-production write checks above. Verify persistence and cross-role visibility using the existing Firebase and Supabase integrations.
3. Resolve any failed checks and repeat the affected workflows, including responsive layouts and PDF access.
4. Run `npm run build` and `npm test` on the final revision. Review the build's bundle-size warning and confirm the intended deployment environment and rollback procedure with the project owner before any release.
