import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Brand from '../components/layout/Brand'
import SectionHeading from '../components/common/SectionHeading'
import BlurText from '../components/common/BlurText'
import Reveal from '../components/common/Reveal'
import { InfoLink } from '../components/common/InfoModals'

const NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Features', href: '#features' },
  { label: 'FAQ', href: '#faq' },
  { label: 'CTA', href: '#cta' },
]

const HOW_IT_WORKS = [
  {
    number: '01',
    title: 'Write Your Script',
    text: 'Paste or write your story, then choose how many scenes it should become.',
  },
  {
    number: '02',
    title: 'Pick Your Style',
    text: 'Select Cinematic, Anime, or 3D Render — plus your aspect ratio.',
  },
  {
    number: '03',
    title: 'Generate Scenes',
    text: 'The AI splits your script into scenes with rich, editable descriptions.',
  },
  {
    number: '04',
    title: 'Review & Edit',
    text: 'Fix any scene detail and regenerate any frame you don\u2019t love.',
  },
  {
    number: '05',
    title: 'Download',
    text: 'Save your storyboard images — individually or all at once.',
  },
]

const DEMO_SCRIPT =
  'Maya had one rule: never answer the radio after midnight. But tonight, at 12:04, the old receiver crackled to life on its own…'

const DEMO_FRAMES = [
  { seed: 'sv-hiw-01', caption: 'Scene 01 · The radio speaks', alt: 'A vintage radio glowing in a dark room' },
  { seed: 'sv-hiw-02', caption: 'Scene 02 · Drive through fog', alt: 'Headlights carving a tunnel through night fog' },
  { seed: 'sv-hiw-03', caption: 'Scene 03 · The observatory', alt: 'An observatory dome under a starry sky' },
]

const FEATURE_BLOCKS = [
  {
    id: 'scene-analysis',
    kicker: 'Feature 01',
    title: 'AI Scene',
    accent: 'Analysis',
    description:
      'ScriptVision finds meaningful scene breaks and describes the cast, setting, action and atmosphere naturally. Review and edit each scene description before a single image exists.',
    points: [
      'Automatic scene breakdown from any prose',
      'Editable descriptions with visual story details',
      'Fully editable before images generate',
    ],
  },
  {
    id: 'visual-styles',
    kicker: 'Feature 02',
    title: 'Multiple Visual',
    accent: 'Styles',
    description:
      'One story, many looks. Choose Cinematic for film-like lighting, Anime for stylized expression, or 3D Render for a polished CGI feel — applied consistently across every scene of your storyboard.',
    points: [
      'Cinematic · Anime · 3D Render',
      '16:9 landscape, 1:1 square, 9:16 portrait',
      'Set your defaults once in Settings',
    ],
  },
  {
    id: 'regeneration',
    kicker: 'Feature 03',
    title: 'Unlimited',
    accent: 'Regeneration',
    description:
      'Don\u2019t like a frame? Regenerate just that scene — your previous image stays on screen until the new one arrives, and the rest of the storyboard is never touched. Every scene, as many times as you like.',
    points: [
      'Regenerate one scene at a time',
      'Previous image kept until the new one lands',
      'Download any frame, any time',
    ],
  },
]

const STYLE_TRIO = [
  { label: 'Cinematic', seed: 'sv-style-cinematic' },
  { label: 'Anime', seed: 'sv-style-anime' },
  { label: '3D Render', seed: 'sv-style-3d' },
]

const FAQS = [
  {
    id: 'faq-what',
    question: 'What does ScriptVision do?',
    answer:
      'It turns a written script or story into a visual storyboard. AI creates scene descriptions and detailed image prompts, then generates an image for every scene — giving you a storyboard you can review, edit, and download.',
  },
  {
    id: 'faq-scripts',
    question: 'What kinds of scripts work?',
    answer:
      'Any prose works — short films, stories, ad concepts, chapter outlines. Screenplay formatting (INT./EXT. scene headings) is picked up automatically, but plain narrative text is analyzed just as well.',
  },
  {
    id: 'faq-edit',
    question: 'Can I review or edit the AI\u2019s scene breakdown?',
    answer:
      'Yes. Before any image is generated, you can edit every scene description in Scene Review. After images exist, open the scene editor to edit its AI image prompt and regenerate that scene.',
  },
  {
    id: 'faq-styles',
    question: 'Which visual styles and aspect ratios are available?',
    answer:
      'Three styles — Cinematic, Anime, and 3D Render — and three aspect ratios: 16:9 landscape, 1:1 square, and 9:16 portrait. You can set defaults for new projects in Settings.',
  },
  {
    id: 'faq-regenerate',
    question: 'What if I don\u2019t like a generated image?',
    answer:
      'Regenerate it. Regeneration works on a single scene without touching the rest of the storyboard — and your previous image stays visible until the new one is ready, so you never lose the frame you had.',
  },
  {
    id: 'faq-download',
    question: 'Can I download the storyboard images?',
    answer:
      'Yes — download any individual image from the storyboard or the scene editor, or download the entire set at once with one click.',
  },
]

const MOCK_SCENES = [
  {
    number: '01',
    seed: 'sv-scene-01',
    caption: 'Alex walks the empty street',
    alt: 'A lone figure walking a rain-soaked city street at night',
  },
  {
    number: '02',
    seed: 'sv-scene-02',
    caption: 'The last train pulls away',
    alt: 'A train departing a dimly lit platform',
  },
  {
    number: '03',
    seed: 'sv-scene-03',
    caption: 'A stranger at the bridge',
    alt: 'A silhouetted stranger standing on a bridge at dawn',
  },
  {
    number: '04',
    seed: 'sv-scene-04',
    caption: 'Dawn over the city',
    alt: 'Warm sunrise light over a city skyline',
  },
]

const FOOTER_COLUMNS = [
  {
    heading: 'Product',
    links: [
      { label: 'AI Scene Analysis', href: '#features' },
      { label: 'Image Generation', href: '#features' },
      { label: 'How It Works', href: '#how-it-works' },
      { label: 'FAQ', href: '#faq' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About Us', modal: 'about' },
      { label: 'Contact', modal: 'contact' },
      { label: 'Blog', modal: 'blog' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Help Center', modal: 'help' },
      { label: 'Getting Started', href: '#how-it-works' },
      { label: 'Community', modal: 'community' },
    ],
  },
]

const SOCIALS = [
  { icon: 'bi-twitter-x', label: 'ScriptVision on X (Twitter)' },
  { icon: 'bi-instagram', label: 'ScriptVision on Instagram' },
  { icon: 'bi-youtube', label: 'ScriptVision on YouTube' },
  { icon: 'bi-linkedin', label: 'ScriptVision on LinkedIn' },
]

const FOOTER_POLICIES = [
  { label: 'Terms of Service', modal: 'terms' },
  { label: 'Privacy Policy', modal: 'privacy' },
]

/** Footer link: real anchor, mailto, info-modal trigger, or "coming later". */
function FooterLink({ label, href, mailto, modal }) {
  if (href) {
    return (
      <a className="sv-landing-link" href={href}>
        {label}
      </a>
    )
  }
  if (mailto) {
    return (
      <a className="sv-landing-link" href={`mailto:${mailto}`}>
        {label}
      </a>
    )
  }
  if (modal) {
    return <InfoLink type={modal}>{label}</InfoLink>
  }
  return (
    <a
      className="sv-landing-link"
      href="#"
      onClick={(event) => event.preventDefault()}
      aria-disabled="true"
      title="Coming later"
    >
      {label}
    </a>
  )
}

/* ---------- Header: brand · section links · actions ---------- */
function LandingHeader() {
  const [scrolled, setScrolled] = useState(false)
  const [activeSection, setActiveSection] = useState('home')

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible.length > 0) {
          setActiveSection(visible[0].target.id)
        }
      },
      {
        rootMargin: '-45% 0px -50% 0px',
        threshold: 0,
      },
    )

    NAV_LINKS.forEach(({ href }) => {
      const element = document.getElementById(href.slice(1))
      if (element) observer.observe(element)
    })

    return () => observer.disconnect()
  }, [])

  return (
    <header className={`sv-landing-header${scrolled ? ' is-scrolled' : ''}`}>
      <div className="sv-landing-container sv-landing-header-inner">
        <div className="sv-header-brand">
          <Brand to="/" />
        </div>

        <nav className="sv-header-nav" aria-label="Landing navigation">
          {NAV_LINKS.map((link) => {
            const isActive = activeSection === link.href.slice(1)
            return (
              <a
                key={link.href}
                href={link.href}
                className={`sv-landing-link${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'true' : undefined}
              >
                {link.label}
              </a>
            )
          })}
        </nav>

        <div className="sv-header-actions d-flex align-items-center gap-3">
          <Link to="/login" className="sv-landing-link d-none d-sm-inline-flex">
            Login
          </Link>
          <Link to="/register" className="btn btn-primary btn-sm">
            Get Started
          </Link>
        </div>
      </div>
    </header>
  )
}

/* ---------- Hero mockup: the storyboard, live ---------- */
const HERO_STORYBOARD = [
  { seed: 'sv-hero-sb-1', number: '01' },
  { seed: 'sv-hero-sb-2', number: '02' },
  { seed: 'sv-hero-sb-3', number: '03' },
  { seed: 'sv-hero-sb-4', number: '04' },
  { seed: 'sv-hero-sb-5', number: '05' },
]

const HERO_PROOF = [
  'Cinematic, Anime & 3D styles',
  '16:9 · 1:1 · 9:16 ratios',
  'Download every frame',
]

function HeroMock() {
  return (
    <div
      className="sv-hero-mock sv-mock-window"
      aria-label="ScriptVision storyboard preview"
    >
      <div className="sv-mock-titlebar">
        <span className="sv-mock-dot" aria-hidden="true"></span>
        <span className="sv-mock-dot" aria-hidden="true"></span>
        <span className="sv-mock-dot" aria-hidden="true"></span>
        <span className="sv-mock-url">scriptvision.app/storyboard/the-last-journey</span>
        <span className="sv-mock-dot invisible" aria-hidden="true"></span>
      </div>

      <div className="sv-mock-toolbar">
        <div>
          <p className="sv-mock-project mb-0">The Last Journey</p>
          <p className="sv-caption mb-0">8 scenes · Cinematic · 16:9</p>
        </div>
        <div className="sv-mock-actions" aria-hidden="true">
          <i className="bi bi-arrow-repeat"></i>
          <i className="bi bi-download"></i>
        </div>
      </div>

      <div className="sv-hero-mock-grid">
        {HERO_STORYBOARD.map((scene) => (
          <figure className="sv-hero-mock-scene mb-0" key={scene.number}>
            <img
              src={`https://picsum.photos/seed/${scene.seed}/400/225.jpg`}
              alt={`Generated storyboard frame ${scene.number}`}
              loading="lazy"
            />
            <figcaption>
              <span>Scene {scene.number}</span>
              <i className="bi bi-check-circle-fill" aria-hidden="true"></i>
            </figcaption>
          </figure>
        ))}

        {/* Scene 06 — generating live */}
        <figure className="sv-hero-mock-scene mb-0">
          <div className="sv-hero-mock-gen">
            <span
              className="spinner-border spinner-border-sm"
              role="status"
              aria-hidden="true"
            ></span>
          </div>
          <figcaption>
            <span>Scene 06</span>
            <span>Generating…</span>
          </figcaption>
        </figure>
      </div>
    </div>
  )
}

/* ---------- Hero: split layout — copy left, product right ---------- */
function Hero() {
  return (
    <section id="home" className="sv-hero sv-hero-split">
      <div className="sv-landing-container">
        <div className="sv-hero-grid">
          <div className="sv-hero-copy">
            <BlurText
              as="h1"
              text="Turn Your Script Into a Visual Storyboard"
              accent="Visual Storyboard"
              accentClassName="sv-hero-accent"
              className="sv-hero-title"
              align="left"
            />

            <Reveal as="p" className="sv-hero-lead" delay={400}>
              Paste your story, choose a visual style, and let ScriptVision split it
              into scenes — each one illustrated by AI. Review, refine, and download a
              storyboard that brings your script to life.
            </Reveal>

            <Reveal delay={650}>
              <Link to="/register" className="btn btn-primary btn-lg">
                Get Started
                <i className="bi bi-arrow-right ms-2" aria-hidden="true"></i>
              </Link>
            </Reveal>

            <Reveal delay={850}>
              <ul className="sv-hero-proof">
                {HERO_PROOF.map((item) => (
                  <li className="sv-hero-proof-item" key={item}>
                    <i className="bi bi-check-circle-fill" aria-hidden="true"></i>
                    {item}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>

          <Reveal className="sv-hero-visual" delay={500}>
            <HeroMock />
            
          </Reveal>
        </div>
      </div>
    </section>
  )
}

/* ---------- How It Works: split layout (steps + demo) ---------- */

function HowItWorksDemo() {
  return (
    <Reveal className="sv-hiw-demo" delay={150}>
      <p className="sv-caption fw-semibold text-uppercase mb-2">Your script</p>

      <div className="sv-hiw-input">
        {DEMO_SCRIPT}
        <span className="sv-caret" aria-hidden="true"></span>
      </div>

      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3">
        <span className="sv-caption">Cinematic · 16:9 · 6 scenes</span>
        <Link to="/register" className="btn btn-primary btn-sm">
          <i className="bi bi-magic me-2" aria-hidden="true"></i>
          Generate Story
        </Link>
      </div>

      <div className="sv-hiw-divider" role="separator">
        <i className="bi bi-stars" aria-hidden="true"></i>
        <span>AI-generated scenes</span>
      </div>

      <div className="sv-hiw-frames">
        {DEMO_FRAMES.map((frame) => (
          <figure className="mb-0" key={frame.seed}>
            <img
              src={`https://picsum.photos/seed/${frame.seed}/400/225.jpg`}
              alt={frame.alt}
              loading="lazy"
            />
            <figcaption className="sv-caption text-center mt-1 mb-0">
              {frame.caption}
            </figcaption>
          </figure>
        ))}
      </div>

      <p className="sv-caption text-center mt-3 mb-0">
        Example storyboard frames generated from the script above.
      </p>
    </Reveal>
  )
}

function HowItWorksSection() {
  return (
    <section id="how-it-works" className="sv-section">
      <div className="sv-landing-container">
        <div className="sv-hiw">
          {/* Left: the five steps */}
          <div>
            <SectionHeading
              title="How It"
              accent="Works"
              subtitle="From page to storyboard in five steps."
              align="left"
            />

            <ol className="sv-hiw-list">
              {HOW_IT_WORKS.map((step, index) => (
                <Reveal
                  as="li"
                  className="sv-hiw-step"
                  delay={index * 90}
                  key={step.number}
                >
                  <span className="sv-hiw-num" aria-hidden="true">
                    {step.number}
                  </span>
                  <div className="min-w-0">
                    <h3 className="sv-hiw-title">{step.title}</h3>
                    <p className="sv-small sv-text-muted mb-0">{step.text}</p>
                  </div>
                </Reveal>
              ))}
            </ol>
          </div>

          {/* Right: the live demo panel */}
          <HowItWorksDemo />
        </div>
      </div>
    </section>
  )
}

/* ---------- Feature media ---------- */

function MockWindow() {
  return (
    <div className="sv-mock-window" aria-label="ScriptVision product preview">
      <div className="sv-mock-titlebar">
        <span className="sv-mock-dot" aria-hidden="true"></span>
        <span className="sv-mock-dot" aria-hidden="true"></span>
        <span className="sv-mock-dot" aria-hidden="true"></span>
        <span className="sv-mock-url">scriptvision.app/scene-review</span>
        <span className="sv-mock-dot invisible" aria-hidden="true"></span>
      </div>

      <div className="sv-mock-toolbar">
        <div>
          <p className="sv-mock-project mb-0">The Last Journey</p>
          <p className="sv-caption mb-0">8 scenes · Cinematic · 16:9</p>
        </div>
        <div className="sv-mock-actions" aria-hidden="true">
          <i className="bi bi-arrow-repeat"></i>
          <i className="bi bi-download"></i>
        </div>
      </div>

      <div className="sv-mock-body">
        <div className="sv-mock-script d-none d-md-block">
          <p className="sv-mock-label mb-2">Script</p>
          <div className="sv-mock-script-text">
            <p className="mb-2">
              <strong>INT. DOWNTOWN STREET — NIGHT</strong>
            </p>
            <p className="mb-2">
              Rain taps the pavement. ALEX pulls his collar up and walks on, alone.
            </p>
            <p className="mb-2">
              <strong>EXT. CITY BRIDGE — DAWN</strong>
            </p>
            <p className="mb-0">
              Amber light spills over the rails. A stranger waits at the far end.
            </p>
          </div>
        </div>

        <div className="sv-mock-gridwrap">
          <div className="sv-mock-grid">
            {MOCK_SCENES.map((scene) => (
              <figure className="sv-mock-scene mb-0" key={scene.number}>
                <img
                  src={`https://picsum.photos/seed/${scene.seed}/640/360.jpg`}
                  alt={`Storyboard frame ${scene.number}: ${scene.alt}`}
                  loading="lazy"
                />
                <figcaption>
                  <span className="sv-mock-scene-number">Scene {scene.number}</span>
                  <span className="sv-mock-scene-caption">{scene.caption}</span>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function StyleTrio() {
  return (
    <div className="sv-style-trio" aria-label="The three visual styles">
      {STYLE_TRIO.map((style) => (
        <figure className="mb-0" key={style.label}>
          <img
            src={`https://picsum.photos/seed/${style.seed}/400/540.jpg`}
            alt={`${style.label} style example frame`}
            loading="lazy"
          />
          <figcaption className="sv-caption text-center mt-2 mb-0 fw-semibold">
            {style.label}
          </figcaption>
        </figure>
      ))}
    </div>
  )
}

function RegenShowcase() {
  return (
    <div aria-label="Regenerating a scene, unlimited times">
      <div className="sv-regen-pair">
        <figure className="sv-regen-item mb-0">
          <img
            src="https://picsum.photos/seed/sv-regen-before/520/340.jpg"
            alt="Scene frame before regeneration"
            loading="lazy"
          />
          <span className="sv-regen-tag">Before</span>
        </figure>
        <span className="sv-regen-arrow" aria-hidden="true">
          <i className="bi bi-arrow-right"></i>
        </span>
        <figure className="sv-regen-item mb-0">
          <img
            src="https://picsum.photos/seed/sv-regen-after/520/340.jpg"
            alt="Scene frame after regeneration"
            loading="lazy"
          />
          <span className="sv-regen-tag is-after">After</span>
        </figure>
      </div>

      <div className="sv-regen-versions" aria-label="Scene image versions">
        {[1, 2, 3, 4].map((version) => (
          <figure
            className={`mb-0${version === 4 ? ' is-active' : ''}`}
            key={version}
          >
            <img
              src={`https://picsum.photos/seed/sv-regen-v${version}/200/112.jpg`}
              alt={`Scene image version ${version}`}
              loading="lazy"
            />
            <figcaption className="sv-caption text-center mt-1 mb-0">
              v{version}
            </figcaption>
          </figure>
        ))}
      </div>

      <p className="sv-caption text-center mt-2 mb-0">
        Unlimited regenerations — each new version replaces only that scene.
      </p>
    </div>
  )
}

function FeatureMedia({ block }) {
  if (block.id === 'scene-analysis') return <MockWindow />
  if (block.id === 'visual-styles') return <StyleTrio />
  if (block.id === 'regeneration') return <RegenShowcase />
  return null
}

/* ---------- Features: dark poster band ---------- */
function FeaturesSection() {
  return (
    <section id="features" className="sv-section sv-features-band">
      <div className="sv-landing-container">
        <SectionHeading
          title="Powerful Features"
          accent="Apart"
          subtitle="Built around one flow: create, generate, review, edit, download."
        />

        {FEATURE_BLOCKS.map((block, index) => (
          <Reveal
            className={`sv-feature-block${index % 2 === 1 ? ' is-reversed' : ''}`}
            key={block.id}
          >
            <div className="sv-feature-media">
              <FeatureMedia block={block} />
            </div>

            <div className="sv-feature-content">
              <p className="sv-kicker">{block.kicker}</p>
              <h3 className="sv-feature-title mb-3">
                {block.title}{' '}
                <span className="sv-accent">{block.accent}</span>
              </h3>
              <p className="sv-small sv-text-muted mb-0">{block.description}</p>

              <ul className="sv-feature-points">
                {block.points.map((point) => (
                  <li key={point} className="sv-small">
                    <i className="bi bi-check-circle-fill" aria-hidden="true"></i>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  )
}

/* ---------- FAQ: separated cards ---------- */
function FaqSection() {
  return (
    <section id="faq" className="sv-section">
      <div className="sv-landing-container">
        <SectionHeading
          title="Frequently Asked"
          accent="Questions"
          subtitle="Everything you need to know before your first storyboard."
        />

        <Reveal>
          <div className="accordion sv-faq" id="faqAccordion">
            {FAQS.map((item, index) => {
              const collapsed = index !== 0
              return (
                <div className="accordion-item" key={item.id}>
                  <h3 className="accordion-header">
                    <button
                      type="button"
                      className={`accordion-button${collapsed ? ' collapsed' : ''}`}
                      data-bs-toggle="collapse"
                      data-bs-target={`#${item.id}`}
                      aria-expanded={collapsed ? 'false' : 'true'}
                      aria-controls={item.id}
                    >
                      {item.question}
                    </button>
                  </h3>
                  <div
                    id={item.id}
                    className={`accordion-collapse collapse${collapsed ? '' : ' show'}`}
                    data-bs-parent="#faqAccordion"
                  >
                    <div className="accordion-body">{item.answer}</div>
                  </div>
                </div>
              )
            })}
          </div>
        </Reveal>
      </div>
    </section>
  )
}

/* ---------- Closing CTA ---------- */
function CtaSection() {
  return (
    <section id="cta" className="sv-section">
      <div className="sv-landing-container">
        <div className="sv-cta-big">
          <Reveal>
            <p className="sv-kicker">Get Started</p>
          </Reveal>

          <BlurText
            as="h2"
            text="Ready to Create"
            className="sv-cta-big-title"
          />

          <BlurText
            as="p"
            text="Something Amazing?"
            accent="Something Amazing"
            accentClassName="sv-hero-accent"
            className="sv-cta-big-title sv-cta-big-title-line2"
          />

          <Reveal delay={200}>
            <p className="sv-text-muted mb-4">
              Turn your script into a visual storyboard in minutes.
            </p>
          </Reveal>

          <Reveal delay={350}>
            <Link to="/register" className="btn btn-primary btn-lg">
              Start Creating
              <i className="bi bi-arrow-right ms-2" aria-hidden="true"></i>
            </Link>
          </Reveal>
        </div>
      </div>
    </section>
  )
}

/* ---------- Footer: brand block + CTA card + columns ---------- */
function LandingFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="sv-landing-footer sv-footer-v2">
      <div className="sv-landing-container">
        {/* Top: brand block (left) + CTA card (right) */}
        <Reveal className="sv-footer-top">
          <div className="sv-footer-brand-block sv-footer-card-dark">
            <p className="sv-footer-card-kicker">Script-to-Storyboard AI</p>
            <Brand to="/" />
            <p className="sv-small sv-text-muted mb-0 mt-2">
              Turn written scripts into visual storyboards with the help of AI.
            </p>
            <a href="mailto:admin.scriptvision@gmail.com" className="sv-footer-email">
              <i className="bi bi-envelope" aria-hidden="true"></i>
              admin.scriptvision@gmail.com
            </a>
            <div className="sv-footer-socials">
              {SOCIALS.map((social) => (
                <a
                  key={social.icon}
                  className="sv-footer-social"
                  href="#"
                  onClick={(event) => event.preventDefault()}
                  aria-label={social.label}
                  title="Coming later"
                >
                  <i className={`bi ${social.icon}`} aria-hidden="true"></i>
                </a>
              ))}
            </div>
          </div>

          <div className="sv-footer-cta">
            <p className="sv-footer-cta-kicker mb-2">Start Creating</p>
            <h3 className="sv-footer-cta-title mb-2">
              Ready for your first storyboard?
            </h3>
            <p className="sv-small sv-text-muted mb-3">
              Paste a script and watch it become scenes.
            </p>
            <Link to="/register" className="btn btn-primary btn-sm">
              Get Started
              <i className="bi bi-arrow-up-right ms-1" aria-hidden="true"></i>
            </Link>
          </div>
        </Reveal>

        {/* Middle: link columns in one navy card */}
        <Reveal className="sv-footer-band" delay={120}>
          <div className="sv-footer-colwrap">
            <div className="sv-footer-columns">
              {FOOTER_COLUMNS.map((column) => (
                <nav key={column.heading} aria-label={`${column.heading} links`}>
                  <p className="sv-footer-heading">{column.heading}</p>
                  <ul className="sv-footer-links">
                    {column.links.map((link) => (
                      <li key={link.label}>
                        <FooterLink {...link} />
                      </li>
                    ))}
                  </ul>
                </nav>
              ))}
            </div>
          </div>
        </Reveal>

        {/* Bottom: copyright + policies */}
        <div className="sv-footer-bottom">
          <p className="sv-caption mb-0">
            © {year} ScriptVision. All rights reserved.
          </p>
          <div className="sv-footer-policies">
            {FOOTER_POLICIES.map((policy) => (
              <FooterLink key={policy.label} {...policy} />
            ))}
          </div>
        </div>
      </div>
    </footer>
  )
}

/* ---------- Page ---------- */
function Landing() {
  return (
    <div className="sv-landing">
      <LandingHeader />
      <Hero />
      <HowItWorksSection />
      <FeaturesSection />
      <FaqSection />
      <CtaSection />
      <LandingFooter />
    </div>
  )
}

export default Landing


