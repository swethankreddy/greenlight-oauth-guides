import { getShot } from '@/lib/store'
export const runtime = 'nodejs'
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const b = await getShot((await params).id)
  if (!b) return new Response('not found', { status: 404 })
  return new Response(new Uint8Array(b), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' } })
}
