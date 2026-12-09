-- Sample reports: files the owner uploads (made with Make a report) for
-- anyone to download from the Make a report page. Private bucket: files are
-- served only through /api/public/sample-reports/[id], and the list of them
-- (titles, order) is kept in system_state "sample_reports".
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'sample-reports', 'sample-reports', false, 4194304,
  array['application/pdf', 'application/msword', 'text/plain', 'text/csv']
)
on conflict (id) do nothing;
