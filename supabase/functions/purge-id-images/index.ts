// Edge Function: deletes ID images 7 days after the decision, and uploads
// that were never submitted after 24 hours.
//
// Called daily by pg_cron (public.purge_id_images, through pg_net) with
// {"kind": "purge"} and the x-alert-push-secret header (the same
// ALERT_PUSH_SECRET as the push functions). It lists the due files with
// public.id_images_due_for_purge, deletes them through the Storage API (so
// the bytes are removed, not only the database rows), and then calls
// public.mark_id_images_purged, which keeps each verification row (ID type,
// status, dates, reviewer) and clears its image paths.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { chunk, groupPurgeRows, ID_IMAGE_BUCKET, PURGE_BATCH, type PurgeRow } from '../_shared/idImage.ts'
import { isAuthorized } from '../_shared/pushPayload.ts'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' })
  if (!isAuthorized(req.headers.get('x-alert-push-secret'), Deno.env.get('ALERT_PUSH_SECRET'))) {
    return json(401, { error: 'unauthorized' })
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  const { data, error } = await supabase.rpc('id_images_due_for_purge')
  if (error) return json(500, { error: error.message })
  const { paths, verificationIds } = groupPurgeRows(data as PurgeRow[])

  let filesRemoved = 0
  for (const batch of chunk(paths, PURGE_BATCH)) {
    const { data: removed, error: removeError } = await supabase.storage.from(ID_IMAGE_BUCKET).remove(batch)
    if (removeError) return json(500, { error: removeError.message, files_removed: filesRemoved })
    filesRemoved += removed?.length ?? 0
  }

  // Marks only the verifications whose files are really gone.
  const { data: marked, error: markError } = await supabase.rpc('mark_id_images_purged', { p_ids: verificationIds })
  if (markError) return json(500, { error: markError.message, files_removed: filesRemoved })
  return json(200, { files_removed: filesRemoved, verifications_marked: marked ?? 0 })
})
