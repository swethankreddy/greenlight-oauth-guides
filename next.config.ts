import type { NextConfig } from 'next'
const config: NextConfig = {
  serverExternalPackages: ['playwright-core', 'sharp'],
  outputFileTracingIncludes: { '/**': ['./data/library/**', './data/shots/**', './data/kits/**', './data/runs/**', './data/logos/**','./data/walks/**', './data/monitor/**', './data/evals/results/**'], '/api/**': ['./node_modules/playwright-core/**'], '/api/logo/**': ['./node_modules/sharp/**', './node_modules/@img/**'] },
}
export default config
