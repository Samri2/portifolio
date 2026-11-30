import type { Metadata } from 'next'
import SakuraScene from '@/components/sakura/scene'
import { JOURNEY } from '@/components/sakura/river'
import { PROJECTS, SKILLS } from '@/components/sakura/underwater'

export const metadata: Metadata = {
  title: 'Samrawit Worku — Frontend & Fullstack Developer',
  description:
    'Samrawit Worku builds secure, high-performance web applications for the financial sector with React, Node.js and PostgreSQL.',
}

const EMAIL = 'wsamrawit2@gmail.com'
const PHONE = '+251 916 851 104'
const PHONE_HREF = 'tel:+251916851104'
const LINKS = [
  { label: 'GitHub', href: 'https://github.com/Samri2' },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/samrawit-worku-31368a289' },
  { label: 'Telegram', href: 'https://t.me/Samri128_07' },
]

export default function Page() {
  return (
    <main id="top" className="relative overflow-x-clip bg-[#5f9cf0] text-white">
      <SakuraScene />

      <header className="fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-4 font-mono text-[10px] tracking-[0.08em] text-white uppercase transition-colors duration-500 [text-shadow:0_1px_8px_rgb(0_0_0/0.3)] sm:px-6 sm:py-5 sm:text-xs [html[data-past-journey]_&]:bg-[#0a4553]/55 [html[data-past-journey]_&]:backdrop-blur-md">
        <a href="#top" className="font-serif text-base tracking-normal normal-case sm:text-lg">Samrawit Worku</a>
        <nav className="flex gap-3 sm:gap-6">
          <a href="#river" className="opacity-85 hover:opacity-100">Journey</a>
          <a href="#dive" className="opacity-85 hover:opacity-100">Skills</a>
          <a href="#projects" className="opacity-85 hover:opacity-100">Projects</a>
          <a href="#contact" className="opacity-85 hover:opacity-100">Contact</a>
        </nav>
      </header>

      {/* the 3D journey: its scroll length drives the camera; copy mirrors the canvas text */}
      <div id="journey">
        <section className="h-[150vh]">
          <h1 className="sr-only">Hi, I’m Samrawit Worku</h1>
          <p className="sr-only">Frontend developer and fullstack engineer building secure web apps for the financial sector.</p>
        </section>
        <section className="h-[150vh]"><p className="sr-only">Secure by design.</p></section>
        <section className="h-[130vh]"><p className="sr-only">Built to respond.</p></section>
        <section className="h-[110vh]" />
      </div>

      {/* the river: scrolling scrubs the film; the chapters float by on the water */}
      <section id="river" className="h-[560vh]">
        <h2 className="sr-only">My journey</h2>
        <ol className="sr-only">
          {JOURNEY.map((j) => (
            <li key={j.tag}>
              {j.title}: {j.body.replace(/\n/g, ' ')}
            </li>
          ))}
        </ol>
      </section>

      {/* the dive: scrolling glides through the reef — the skills, then the projects */}
      <section id="dive" className="relative h-[780vh]">
        <h2 className="sr-only">What I work with</h2>
        <ul className="sr-only">
          {SKILLS.map((s) => (
            <li key={s.name}>
              {s.name}: {s.level}%
            </li>
          ))}
        </ul>
        <div id="projects" className="absolute inset-x-0 top-[45%]" aria-hidden="true" />
        <h2 className="sr-only">Things I’ve built</h2>
        <ul className="sr-only">
          {PROJECTS.map((p) => (
            <li key={p.title}>
              {p.title} ({p.kind}, {p.status}): {p.text.replace(/\n/g, ' ')}
            </li>
          ))}
        </ul>
      </section>

      {/* contact: the only thing after the dive, rising over the reef */}
      <footer
        id="contact"
        className="relative z-10 flex min-h-[85dvh] flex-col items-center justify-center bg-gradient-to-b from-transparent via-[#0a4553]/70 to-[#06303b] px-4 pt-[20vh] pb-16 text-center sm:min-h-[90vh] sm:px-6 sm:pt-[30vh] sm:pb-12"
      >
        <p className="font-mono text-xs tracking-[0.14em] text-[#9ff5e6] uppercase">Contact</p>
        <h2 className="mt-3 font-serif text-3xl leading-[0.95] sm:text-4xl md:text-5xl">Let’s connect.</h2>
        <a
          href={`mailto:${EMAIL}`}
          className="mt-8 font-serif text-xl break-all italic underline decoration-[#ff9dbb] decoration-2 underline-offset-8 hover:decoration-[#9ff5e6] sm:text-2xl md:text-3xl"
        >
          {EMAIL}
        </a>
        <a href={PHONE_HREF} className="mt-4 font-mono text-sm tracking-[0.06em] opacity-85 hover:opacity-100">
          {PHONE}
        </a>
        <ul className="mt-8 flex flex-wrap justify-center gap-3 font-mono text-xs tracking-[0.06em] uppercase">
          {LINKS.map((l) => (
            <li key={l.label}>
              <a
                href={l.href}
                target="_blank"
                rel="noopener"
                className="inline-block rounded-full border border-white/30 px-4 py-2 hover:border-white hover:bg-white/10"
              >
                {l.label} ↗
              </a>
            </li>
          ))}
        </ul>
      </footer>
    </main>
  )
}
