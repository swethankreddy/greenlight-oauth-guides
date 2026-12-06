/** Small line icons, one stroke weight, sized to the text around them. */
const PATHS = {
  play: <path d="M5 3.5v9l7.5-4.5z" fill="currentColor" stroke="none" />,
  alert: <><path d="M8 2.2 14.3 13H1.7z" /><path d="M8 6.5v3" /><circle cx="8" cy="11.3" r=".6" fill="currentColor" stroke="none" /></>,
  arrow: <><path d="M3 8h10" /><path d="m9 4 4 4-4 4" /></>,
  check: <path d="m3 8.5 3 3 7-7" />,
} as const

export default function Icon({ name, size = 14 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  )
}
