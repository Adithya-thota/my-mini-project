-- AssignTrack private objects are accessed only through the authenticated
-- assigntrack-storage Edge Function, which checks Firebase/Firestore access
-- before issuing a short-lived signed upload or download URL.
-- This restrictive policy denies direct Storage API access to this bucket,
-- even if a broader permissive policy is added later.
create policy "AssignTrack files require trusted authorization"
on storage.objects
as restrictive
for all
to anon, authenticated
using (bucket_id <> 'assigntrack-files')
with check (bucket_id <> 'assigntrack-files');
