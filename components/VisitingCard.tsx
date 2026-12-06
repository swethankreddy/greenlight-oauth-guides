import localFont from 'next/font/local'

// The visiting card from the swethank.com brand kit (deck brand kit 08): front and back, 3.5 × 2 inch proportion.
const serif = localFont({ src: [{ path: '../app/fonts/newsreader-latin-500-normal.woff2', weight: '500', style: 'normal' }, { path: '../app/fonts/newsreader-latin-400-italic.woff2', weight: '400', style: 'italic' }], variable: '--vc-serif', display: 'swap' })
const mono = localFont({ src: '../app/fonts/GeistMono-Regular.woff2', variable: '--vc-mono', display: 'swap' })

export default function VisitingCard() {
  return (
    <section className={`maker ${serif.variable} ${mono.variable}`} aria-labelledby="maker-h">
      <h2 id="maker-h" className="label">Built by</h2>
      <div className="cards-pair">
        <figure className="vcard vc-front">
          <div className="vc-photo"><img src="/card/portrait.webp" alt="Portrait of Swethank Reddy" width={544} height={680} loading="lazy" /></div>
          <div className="vc-main">
            <span className="vc-kicker">№ swethank.com</span>
            <div>
              <h3 className="vc-name">Swethank<br />Reddy</h3>
              <p className="vc-role">Research systems and AI products</p>
            </div>
            <span className="vc-foot">IIT Bombay</span>
          </div>
        </figure>
        <figure className="vcard vc-back">
          <span className="vc-kicker">Get in touch</span>
          <table className="vc-rows"><tbody>
            <tr><th scope="row">Email</th><td><a href="mailto:hey@swethank.com"><span className="vc-mark">hey@swethank.com</span></a></td></tr>
            <tr><th scope="row">Web</th><td><a href="https://swethank.com" target="_blank" rel="noreferrer">swethank.com</a></td></tr>
            <tr><th scope="row">LinkedIn</th><td><a href="https://www.linkedin.com/in/swethank-reddy-96375928a" target="_blank" rel="noreferrer">in/swethank-reddy-96375928a</a></td></tr>
            <tr><th scope="row">GitHub</th><td><a href="https://github.com/swethankreddy" target="_blank" rel="noreferrer">swethankreddy</a></td></tr>
            <tr><th scope="row">Instagram</th><td><a href="https://www.instagram.com/swethankreddy" target="_blank" rel="noreferrer">@swethankreddy</a></td></tr>
          </tbody></table>
        </figure>
      </div>
    </section>
  )
}
