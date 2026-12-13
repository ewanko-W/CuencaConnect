// Edge Function: a signed URL for one ID image, for admins only.
//
// The admin page (/admin/verifications/:id) calls it with the admin's own
// token and {"verification_id": "...", "side": "front" | "back"}.
// public.id_image_view, run with that token, checks that the caller is an
// admin, refuses purged images ("Image deleted after review"), writes one
// audit_log row per view, and returns the object path. The function then
// signs the path for about 60 seconds with the service role: the
// id-documents bucket has no read policy, so nobody reads it directly.
//
// Secrets: none of its own. SUPABASE_URL, SUPABASE_ANON_KEY, and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  CORS_HEADERS,
  ID_IMAGE_BUCKET,
  ID_IMAGE_URL_SECONDS,
  idImageError,
  parseIdImageRequest,
} from '../_shared/idImage.ts'

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS })
  if (req.method !== 'POST') return reply(405, { error: 'bad_request', message: 'POST only' })

  const authorization = req.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, idImageError('PGRST301').body)
  const request = parseIdImageRequest(await req.json().catch(() => null))
  if (!request) return reply(400, idImageError('22023').body)

  const url = Deno.env.get('SUPABASE_URL')!
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  })
  const { data: path, error } = await asCaller.rpc('id_image_view', {
    p_verification_id: request.verification_id,
    p_side: request.side,
  })
  if (error || typeof path !== 'string') {
    const failure = idImageError(error?.code)
    return reply(failure.status, failure.body)
  }

  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data, error: signError } = await service.storage.from(ID_IMAGE_BUCKET).createSignedUrl(path, ID_IMAGE_URL_SECONDS)
  if (signError || !data?.signedUrl) return reply(500, idImageError(null).body)
  return reply(200, { url: data.signedUrl, expires_in: ID_IMAGE_URL_SECONDS })
})
