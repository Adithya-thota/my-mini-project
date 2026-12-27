# Subject and assignment architecture migration

## Firestore schema

New subject records use `subjectName`, `subjectCode`, `departmentId`, `academicYear`, numeric `semester`, boolean `active`, and Firestore timestamps `createdAt` and `updatedAt`. Admin subject writes no longer create faculty ownership fields.

Assignments retain their assignment-level ownership and academic context: `subjectId`, `departmentId`, `facultyId`, `academicYear`, and numeric `semester`, plus the existing title, deadline, marks and draft/published/closed fields. New text fields are `description` and `questions`; `attachments` is an array of private metadata maps shaped as `{ path, fileName, contentType, size }`. A metadata path is a private object key such as `assignments/<uid>/<assignment-id>/<object-id>`, never a public URL.

## Legacy subject fields

The application no longer queries or authorizes subjects by `facultyUids` or `facultyIds`. Existing fields are intentionally left in place and ignored. The subject update rule tolerates those legacy fields so an admin can edit an older document without deleting unrelated stored data. New subject creates reject those fields.

If the organization later wants to remove legacy fields, first export/backup the affected subject documents, list documents containing either field, review the list with an administrator, and run a separately approved, auditable migration that deletes only those two named fields. Do not delete subject documents, subject code reservations, users, or assignment records as part of this migration. No migration is run by this application change.

## Supabase attachment setup status

The repository prepares private Storage requests with the signed-in Firebase ID token and documents the Supabase third-party Firebase integration in `supabase/config.toml`. Local `.env` currently has no Supabase URL or publishable key. The repository includes an Auth `onCreate` trigger that can add Firebase's `role: "authenticated"` claim, but the current registration/login paths do not wait for it and the Storage Edge Function does not require it; the function independently verifies Firebase tokens and uses Firestore profiles and records for authorization. Live bucket settings, claim-trigger deployment and Storage authorization have not been verified here. The UI keeps assignment attachment creation unavailable when Storage configuration is incomplete; if settings are present but Storage denies the operation, the UI reports the Storage error. PDF validation is 10 MB and Firestore stores only metadata and the private path.

Supabase Storage RLS cannot read Firestore to verify assignment ownership, student academic profile, publication state, or deadline. Do not use broad authenticated-user policies. Before enabling live file operations, add a trusted authorization path or trusted ACL mirror and test policies for each file action. Exact steps and current limits are in `supabase/README.md`.

## Deployment

After reviewing the changes and deploying to the intended Firebase project, deploy rules and indexes with:

```powershell
firebase deploy --only firestore:rules,firestore:indexes --project assigntrack-portal
```

The subject indexes are: (1) `active ASC, departmentId ASC, academicYear ASC, semester ASC, subjectName ASC` for student discovery and (2) `active ASC, departmentId ASC, subjectName ASC` for faculty discovery. The previous faculty array-contains index was removed. The existing department/year subject-code duplicate lookup index remains. Assignment indexes were preserved.

## Manual checks

1. As admin, create, edit, and deactivate a subject; confirm no faculty selector or faculty count is shown.
2. As approved faculty, browse subjects and filter by year, semester, and subject name/code; confirm the department is fixed to the faculty profile.
3. Open a subject and create a text assignment. Verify the Firestore assignment stores the subject, department, faculty UID, year and semester.
4. Edit a draft, publish it, and close a published assignment. Sign in as another faculty member and confirm the first faculty member's assignment is unavailable.
5. As a student, open a matching subject and confirm only published matching assignments appear. Try an out-of-profile subject and assignment ID to confirm Firestore denies access.
6. Confirm the attachment picker rejects unsupported files and files larger than 20 MB, and that selecting a supported file clearly reports that upload is unavailable until Supabase is configured. Do not treat this as a successful upload test.
