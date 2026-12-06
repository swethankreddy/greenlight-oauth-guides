/**
 * An app's real icon (from its own website). Icons are normalised server-side (lib/logo.ts normalizeIcon):
 * a tile icon fills the frame, a bare mark already carries its padding, so the image fills the light tile.
 */
export default function AppIcon({ slug, name, size = 40 }: { slug: string; name: string; size?: number }) {
  return (
    <span className="appicon" style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/logo/${slug}?v=3&name=${encodeURIComponent(name)}`} alt="" width={size} height={size} loading="lazy" decoding="async" />
    </span>
  )
}
