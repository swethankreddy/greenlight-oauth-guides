import { Suspense } from 'react'
import LiveRun from '@/components/LiveRun'
export default function Page() {
  return <main><Suspense><LiveRun /></Suspense></main>
}
