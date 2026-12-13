import { useState } from 'react'
import Modal from './Modal'
import Button from './Button'
import Input from './Input'
import Textarea from './Textarea'

/* ============================================================
   InfoModals — About · Contact · Blog · Community · Terms ·
   Privacy · Help
   Secondary content as popups: no separate pages, no new routes.
   NOTE: this file intentionally has NO default export — pages
   import the named exports only.
   ============================================================ */

const CONTACT_EMAIL = 'admin.scriptvision@gmail.com'

/* ============================================================
   ABOUT
   ============================================================ */

const ABOUT_STATS = [
  { value: '3', label: 'Visual styles' },
  { value: '1–50', label: 'Scenes per storyboard' },
  { value: '∞', label: 'Regenerations per scene' },
]

const ABOUT_HIGHLIGHTS = [
  {
    icon: 'bi-stars',
    title: 'AI Scene Analysis',
    text: 'Scripts become scenes with editable visual descriptions.',
  },
  {
    icon: 'bi-images',
    title: 'Image Generation',
    text: 'One AI-generated frame per scene, in your chosen style.',
  },
  {
    icon: 'bi-arrow-repeat',
    title: 'Review & Regenerate',
    text: 'Edit any scene; re-roll any frame until it feels right.',
  },
]

function AboutModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="About ScriptVision" size="lg">
      <div className="sv-about">
        <p className="sv-small sv-text-muted">
          ScriptVision is an <strong>AI-powered script-to-storyboard generator</strong>.
          Paste a story, choose a look, and watch it become a scene-by-scene visual
          storyboard — illustrated, editable, and downloadable.
        </p>

        <div className="sv-about-stats">
          {ABOUT_STATS.map((stat) => (
            <div className="sv-about-stat" key={stat.label}>
              <span className="sv-about-stat-value">{stat.value}</span>
              <span className="sv-about-stat-label">{stat.label}</span>
            </div>
          ))}
        </div>

        <p className="sv-kicker mt-4 mb-2">What it does</p>
        <div className="sv-about-grid">
          {ABOUT_HIGHLIGHTS.map((item) => (
            <div className="sv-about-item" key={item.title}>
              <i className={`bi ${item.icon} sv-about-item-icon`} aria-hidden="true"></i>
              <div>
                <p className="sv-small fw-semibold mb-0">{item.title}</p>
                <p className="sv-caption mb-0">{item.text}</p>
              </div>
            </div>
          ))}
        </div>

        <p className="sv-caption sv-text-muted mb-0 mt-4">
          Built as a Web Technologies project — Version 1 focuses on the core flow:
          script → scene analysis → image generation → storyboard.
        </p>
      </div>
    </Modal>
  )
}

/* ============================================================
   CONTACT
   ============================================================ */

function ContactModal({ open, onClose }) {
  const [form, setForm] = useState({ name: '', email: '', message: '' })
  const [error, setError] = useState(undefined)

  const setField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }))
    setError(undefined)
  }

  const handleCompose = () => {
    if (!form.name.trim() || !form.message.trim()) {
      setError('Please fill in your name and a short message.')
      return
    }
    const subject = encodeURIComponent('ScriptVision — message from the website')
    const body = encodeURIComponent(
      `From: ${form.name}\nReply-to: ${form.email}\n\n${form.message}`,
    )
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${subject}&body=${body}`
  }

  return (
    <Modal open={open} onClose={onClose} title="Contact Us" size="lg">
      <div className="sv-contact">
        <p className="sv-small sv-text-muted">
          Questions, feedback, or a storyboard you want to show us? Get in touch —
          we read everything.
        </p>

        <div className="sv-contact-mailcard">
          <div className="min-w-0">
            <p className="sv-caption text-uppercase fw-semibold mb-1">Contact Admin</p>
            <a href={`mailto:${CONTACT_EMAIL}`} className="sv-contact-email">
              <i className="bi bi-envelope me-2" aria-hidden="true"></i>
              {CONTACT_EMAIL}
            </a>
          </div>
          <i className="bi bi-envelope-paper-fill sv-contact-mailicon" aria-hidden="true"></i>
        </div>

        <p className="sv-kicker mt-4 mb-2">Or write it here</p>
        <form noValidate onSubmit={(event) => event.preventDefault()}>
          <div className="row g-3">
            <div className="col-md-6">
              <Input
                label="Your Name"
                id="contact-name"
                placeholder="Jane Doe"
                value={form.name}
                onChange={setField('name')}
              />
            </div>
            <div className="col-md-6">
              <Input
                label="Your Email"
                type="email"
                id="contact-email"
                placeholder="you@example.com"
                value={form.email}
                onChange={setField('email')}
              />
            </div>
          </div>
          <Textarea
            label="Message"
            id="contact-message"
            rows={4}
            placeholder="Tell us what you think…"
            value={form.message}
            onChange={setField('message')}
            error={error}
            className="mt-3"
          />
          <p className="sv-caption sv-text-muted mt-2 mb-3">
            Opens your email app with the message pre-filled — nothing is sent
            without you.
          </p>
          <Button icon="bi-send" onClick={handleCompose}>
            Compose Email
          </Button>
        </form>
      </div>
    </Modal>
  )
}

/* ============================================================
   BLOG
   ============================================================ */

const BLOG_POSTS = [
  {
    id: 'blog-post-1',
    tag: 'Product',
    title: 'From Script to Storyboard: How Scene Analysis Works',
    date: 'Dec 12, 2025',
    readTime: '5 min read',
    paragraphs: [
      'When you press Generate Story, AI identifies meaningful visual events and transitions. Auto Scenes chooses a suitable count, or you can request an exact manual count from 1 to 50.',
      'Each scene description naturally includes the people, setting, action and atmosphere. Shared internal character and location profiles help keep appearances and landmarks consistent across image prompts.',
      'The result lands in Scene Review before a single image exists — because the best storyboards are shaped before they\u2019re drawn.',
    ],
  },
  {
    id: 'blog-post-2',
    tag: 'Guide',
    title: 'Choosing the Right Visual Style for Your Story',
    date: 'Nov 28, 2025',
    readTime: '4 min read',
    paragraphs: [
      'Cinematic brings film-like lighting and naturalistic composition — the default for short films and pitch material. Anime leans expressive and stylized, ideal for adaptations and younger audiences. 3D Render gives a clean, polished CGI feel that reads well in presentations.',
      'Aspect ratio matters just as much: 16:9 for decks and screenings, 1:1 for social posts, and 9:16 when your storyboard is destined for vertical video.',
      'Whichever you pick, it applies consistently across every scene — one look, start to finish.',
    ],
  },
  {
    id: 'blog-post-3',
    tag: 'Behind the Scenes',
    title: 'Why Regeneration Keeps Your Old Frame',
    date: 'Nov 10, 2025',
    readTime: '3 min read',
    paragraphs: [
      'When you regenerate a scene, only that scene is re-rolled — the rest of your storyboard stays untouched. And your previous image stays visible until the new one is ready, so you never lose the frame you had.',
      'It\u2019s a small detail, but it changes the whole feel of iteration: you can compare takes and keep the better one, instead of hoping the new image lands.',
    ],
  },
]

function BlogModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Blog" size="lg">
      <div className="sv-about">
        <p className="sv-small sv-text-muted">
          Notes from the ScriptVision desk — how the tool works, and the decisions
          behind it.
        </p>

        <div className="accordion sv-faq sv-blog-acc" id="blogAccordion">
          {BLOG_POSTS.map((post) => (
            <div className="accordion-item" key={post.id}>
              <h3 className="accordion-header">
                <button
                  type="button"
                  className="accordion-button collapsed"
                  data-bs-toggle="collapse"
                  data-bs-target={`#${post.id}`}
                  aria-expanded="false"
                  aria-controls={post.id}
                >
                  <span className="sv-blog-head">
                    <span className="sv-blog-tag">{post.tag}</span>
                    <span className="sv-blog-title">{post.title}</span>
                    <span className="sv-blog-meta">
                      {post.date} · {post.readTime}
                    </span>
                  </span>
                </button>
              </h3>
              <div
                id={post.id}
                className="accordion-collapse collapse"
                data-bs-parent="#blogAccordion"
              >
                <div className="accordion-body sv-blog-body">
                  {post.paragraphs.map((paragraph) => (
                    <p key={paragraph.slice(0, 24)}>{paragraph}</p>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>

        <p className="sv-caption sv-text-muted mb-0 mt-3">
          New notes land here as the project grows.
        </p>
      </div>
    </Modal>
  )
}

/* ============================================================
   COMMUNITY
   ============================================================ */

const COMMUNITY_CHANNELS = [
  { icon: 'bi-twitter-x', name: 'X (Twitter)', handle: '@scriptvision' },
  { icon: 'bi-instagram', name: 'Instagram', handle: '@scriptvision.app' },
  { icon: 'bi-youtube', name: 'YouTube', handle: 'ScriptVision' },
  { icon: 'bi-linkedin', name: 'LinkedIn', handle: 'ScriptVision' },
]

function CommunityModal({ open, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Community" size="lg">
      <div className="sv-contact">
        <p className="sv-small sv-text-muted">
          Filmmakers, writers, and students are already storyboarding with
          ScriptVision. Here\u2019s where the conversation lives.
        </p>

        <div className="sv-community-channels">
          {COMMUNITY_CHANNELS.map((channel) => (
            <a
              key={channel.icon}
              className="sv-community-channel"
              href="#"
              onClick={(event) => event.preventDefault()}
              title="Launching with the full release"
            >
              <span className="sv-community-icon">
                <i className={`bi ${channel.icon}`} aria-hidden="true"></i>
              </span>
              <span className="min-w-0">
                <span className="sv-community-name d-block">{channel.name}</span>
                <span className="sv-community-handle d-block text-truncate">
                  {channel.handle}
                </span>
              </span>
              <i className="bi bi-arrow-up-right sv-community-arrow" aria-hidden="true"></i>
            </a>
          ))}
        </div>

        <div className="sv-contact-mailcard mt-4">
          <div className="min-w-0">
            <p className="sv-caption text-uppercase fw-semibold mb-1">
              Start a conversation
            </p>
            <a href={`mailto:${CONTACT_EMAIL}`} className="sv-contact-email">
              <i className="bi bi-envelope me-2" aria-hidden="true"></i>
              {CONTACT_EMAIL}
            </a>
          </div>
          <i className="bi bi-people-fill sv-contact-mailicon" aria-hidden="true"></i>
        </div>

        <p className="sv-caption sv-text-muted mb-0 mt-3">
          Community spaces launch with the full release — until then, email is the
          fastest way in.
        </p>
      </div>
    </Modal>
  )
}

/* ============================================================
   LEGAL — Terms of Service & Privacy Policy
   (Shared renderer; template-grade text for the semester project)
   ============================================================ */

const LEGAL_UPDATED = 'October 2026'

const TERMS_SECTIONS = [
  {
    heading: 'Acceptance of Terms',
    text: 'These Terms of Service ("Terms") govern your use of ScriptVision ("we", "us", "the Service"). By creating an account or using the Service, you agree to be bound by these Terms. If you do not agree, please do not create an account or use the Service.',
  },
  {
    heading: 'Definitions',
    text: 'Throughout these Terms:',
    bullets: [
      '"Service" means the ScriptVision web application — script-to-storyboard generation, including AI scene analysis and image generation.',
      '"Content" means the scripts and text you submit, along with the scene data you create or edit.',
      '"Generated Images" means storyboard images produced by AI from your Content.',
      '"Account" means your registered identity on the Service.',
    ],
  },
  {
    heading: 'The Service',
    text: 'ScriptVision turns written scripts into visual storyboards: your text is analyzed into editable scene descriptions and image prompts, an image is generated for each scene in your chosen style and aspect ratio, and the resulting storyboard can be reviewed, edited, and downloaded. Version 1 covers exactly this flow; additional features may arrive in future versions under updated Terms.',
  },
  {
    heading: 'Your Account',
    text: 'You are responsible for the accuracy of your registration information, for keeping your password confidential, and for all activity under your account. You must be at least 13 years old to create an account. You can delete your account at any time from Settings → Account Actions.',
  },
  {
    heading: 'Your Content',
    text: 'Your scripts remain your property. To provide the Service, you grant us a limited, non-exclusive, revocable license to process your Content — analyzing text and generating images from it. This license exists solely to operate the Service for you and transfers no ownership. Deleting a project or your account removes the associated Content.',
  },
  {
    heading: 'AI-Generated Output',
    text: 'Storyboard images are produced by AI systems and may vary between runs, even for the same scene. We cannot guarantee that Generated Images are unique, accurate, or fit for any particular purpose. You are responsible for reviewing Generated Images before use — especially in commercial or public contexts — and for ensuring that the Content you submit does not infringe any third party\u2019s rights.',
  },
  {
    heading: 'Acceptable Use',
    text: 'You agree not to:',
    bullets: [
      'Use the Service to create unlawful, harmful, threatening, defamatory, or infringing content.',
      'Submit Content you do not have the rights to use.',
      'Attempt to disrupt, overload, or interfere with the Service or its infrastructure.',
      'Reverse-engineer, scrape, or extract the Service\u2019s software, models, or data.',
      'Resell or provide the Service to third parties without permission.',
    ],
  },
  {
    heading: 'Intellectual Property',
    text: 'Apart from your Content and your copies of Generated Images (subject to third-party rights), all intellectual property in the Service — its design, code, branding, and name — remains with ScriptVision. These Terms grant you no rights in our trademarks or platform IP.',
  },
  {
    heading: 'Availability & Modifications',
    text: 'The Service is provided on an "as available" basis. We may add, change, suspend, or remove features at any time — including during ongoing development — and may suspend the Service for maintenance or discontinuation.',
  },
  {
    heading: 'Disclaimers',
    text: 'The Service is provided "as is" and "as available", without warranties of any kind, express or implied — including merchantability, fitness for a particular purpose, and non-infringement. We do not warrant that the Service will be uninterrupted, error-free, or that Generated Images will meet your requirements.',
  },
  {
    heading: 'Limitation of Liability',
    text: 'To the maximum extent permitted by law, ScriptVision and its contributors will not be liable for indirect, incidental, special, consequential, or punitive damages — or for loss of data, profits, or goodwill — arising from use of the Service or its Generated Images. As the Service is provided without charge during this project phase, aggregate liability for any claim is limited to the amount you paid for the Service.',
  },
  {
    heading: 'Termination',
    text: 'You may stop using the Service and delete your account at any time. We may suspend or terminate accounts that violate these Terms, with notice where practical.',
  },
  {
    heading: 'Changes to These Terms',
    text: 'We may update these Terms from time to time; the "Last updated" date above reflects the current version. Continued use of the Service after an update constitutes acceptance of the revised Terms.',
  },
  {
    heading: 'Contact',
    text: `Questions about these Terms can be sent to ${CONTACT_EMAIL}.`,
  },
]

const PRIVACY_SECTIONS = [
  {
    heading: 'Overview',
    text: 'This Privacy Policy explains what information ScriptVision collects, how it is used, and the choices you have. It applies to the ScriptVision web application and its features.',
  },
  {
    heading: 'Information We Collect',
    text: 'We collect the following categories of information:',
    bullets: [
      'Account information: your name and email address, provided at registration.',
      'Content: the scripts you submit and the scene data you create or edit.',
      'Generated Images: storyboard images produced from your Content.',
      'Local preferences: settings, drafts, and session data stored in your browser (see "Browser-Local Storage" below).',
    ],
  },
  {
    heading: 'How We Use Your Information',
    text: 'We use this information solely to operate the Service for you: to authenticate your account, analyze your scripts into scenes, generate storyboard images, save your projects, and remember your workspace preferences. We do not sell your information.',
  },
  {
    heading: 'AI Processing',
    text: 'Scene analysis and image generation rely on third-party AI providers. To produce your storyboard, your script text and the derived scene data are transmitted to these providers only as needed to fulfill your request. Processing is governed by those providers\u2019 policies as well as this one.',
  },
  {
    heading: 'Browser-Local Storage',
    text: 'To keep the app fast and resilient, ScriptVision stores certain data in your browser\u2019s localStorage rather than on a server:',
    bullets: [
      'Unsaved script drafts (auto-save) and the active generation session.',
      'Workspace settings: generation defaults and preferences.',
      'A remembered username, if you tick "Remember me" at sign-in. Your password is never stored.',
    ],
  },
  {
    heading: 'Storage & Security',
    text: 'Content and projects are stored and associated with your account. We apply reasonable technical and organizational measures to protect information, but no system is perfectly secure and we cannot guarantee absolute security.',
  },
  {
    heading: 'Sharing & Third Parties',
    text: 'We share information only with the third parties necessary to run the Service: AI providers for scene analysis and image generation, and image hosting for generated frames. Placeholder imagery from public stock services is used across the site during development. We do not share your information for advertising.',
  },
  {
    heading: 'Data Retention',
    text: 'Your Content and projects are retained until you delete them or delete your account. Deleting your account from Settings removes your profile and locally stored data.',
  },
  {
    heading: 'Your Rights',
    text: 'You have the following controls at all times:',
    bullets: [
      'Access and edit your profile in Settings.',
      'Rename, edit, or delete any project or scene.',
      'Delete your account — including profile and local data — in Settings → Account Actions.',
    ],
  },
  {
    heading: 'Children',
    text: 'ScriptVision is not directed at children under 13, and we do not knowingly collect information from children under 13.',
  },
  {
    heading: 'Changes & Contact',
    text: `We may update this policy from time to time; the "Last updated" date above reflects the current version. Privacy questions can be sent to ${CONTACT_EMAIL}.`,
  },
]

function LegalModal({ open, onClose, title, sections }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="lg"
      footer={<Button onClick={onClose}>I Understand</Button>}
    >
      <p className="sv-caption sv-legal-updated">Last updated: {LEGAL_UPDATED}</p>
      <div className="sv-legal">
        {sections.map((section, index) => (
          <section key={section.heading}>
            <h4 className="mb-1">
              {index + 1}. {section.heading}
            </h4>
            <p className="mb-0">{section.text}</p>
            {section.bullets && (
              <ul className="sv-legal-bullets">
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </Modal>
  )
}

function TermsModal({ open, onClose }) {
  return (
    <LegalModal
      open={open}
      onClose={onClose}
      title="Terms of Service"
      sections={TERMS_SECTIONS}
    />
  )
}

function PrivacyModal({ open, onClose }) {
  return (
    <LegalModal
      open={open}
      onClose={onClose}
      title="Privacy Policy"
      sections={PRIVACY_SECTIONS}
    />
  )
}

/* ============================================================
   HELP CENTER — searchable mini user guide
   ============================================================ */

const HELP_TOPICS = [
  {
    group: 'Getting Started',
    items: [
      {
        id: 'help-create',
        q: 'How do I create my first storyboard?',
        a: 'Open Projects → New Project (or the + button in the top bar on mobile). Give your project a name, paste or write your script, pick a visual style and aspect ratio, choose your scene count — or let Auto decide — then press Generate Story.',
      },
      {
        id: 'help-script',
        q: 'What kind of script should I paste?',
        a: 'Any prose works — a short film script, a story, an ad concept, a chapter outline. Screenplay formatting (INT./EXT. scene headings) is recognized automatically, but plain narrative text is analyzed just as well. Aim for at least a few sentences so every scene has something to work with.',
      },
      {
        id: 'help-styles',
        q: 'Which style and aspect ratio should I choose?',
        a: 'Cinematic suits film-like material, Anime leans stylized and expressive, and 3D Render gives a polished CGI look. For ratios: 16:9 for presentations and screenings, 1:1 for social posts, 9:16 for vertical video. You can set defaults for every new project in Settings → Generation Defaults.',
      },
      {
        id: 'help-auto',
        q: 'What does Auto Scene Detection do?',
        a: 'Instead of fixing a scene count yourself, switch on Auto Scene Detection and the AI derives it from your script — roughly one scene per two sentences, kept between 1 and 20. Longer scripts produce more scenes automatically. The analysis screen will show "Auto scenes" instead of a number.',
      },
    ],
  },
  {
    group: 'Scenes & Generation',
    items: [
      {
        id: 'help-scene-count',
        q: 'How many scenes should I pick?',
        a: 'Between 1 and 20. Your script is distributed evenly across the scenes — a short script with many scenes produces brief scenes, while fewer scenes produce richer ones. Around 6–10 is a comfortable starting point for a short story.',
      },
      {
        id: 'help-edit',
        q: 'Can I edit what the AI extracted?',
        a: 'Yes. Edit scene descriptions in Scene Review before generation. After generation, edit the AI image prompt in the Scene Editor; Regenerate saves your latest prompt before requesting a replacement image.',
      },
      {
        id: 'help-regenerate',
        q: 'I don\u2019t like one image. Do I regenerate everything?',
        a: 'No — regeneration works on a single scene only. Open the storyboard, find the frame, and press Regenerate. Your previous image stays visible until the new one arrives, and nothing else in the storyboard changes.',
      },
      {
        id: 'help-fail',
        q: 'A scene failed to generate. What now?',
        a: 'The run stops at the failed scene so you can decide. Press Retry — finished scenes are kept, and generation resumes from where it stopped. If it keeps failing, check your connection; images are fetched from an image service and need internet.',
      },
    ],
  },
  {
    group: 'Projects & Downloads',
    items: [
      {
        id: 'help-save',
        q: 'Is my work saved?',
        a: 'Scripts auto-save as drafts while you write (you can switch this off in Settings → Preferences). Finished storyboards are saved with the project — reopen it any time from Projects.',
      },
      {
        id: 'help-download',
        q: 'How do I download my storyboard?',
        a: 'Two ways. Download any single frame from its Download button (storyboard or scene editor), or press Download All to get the entire storyboard bundled as a single ZIP archive — one file, every scene inside, named after your project.',
      },
      {
        id: 'help-refresh',
        q: 'What happens if I refresh mid-generation?',
        a: 'Nothing is lost. Every finished scene is saved as it completes, so after a refresh the run simply resumes from the first pending scene. You can also cancel the run at any time — finished scenes are kept.',
      },
      {
        id: 'help-delete',
        q: 'How do I rename or delete a project?',
        a: 'From Projects, open the ⋮ menu on any project card: Rename opens a dialog with the current name pre-filled; Delete asks for confirmation first. Both actions are also available from an open storyboard\u2019s ⋮ menu.',
      },
    ],
  },
  {
    group: 'Account & Sign-In',
    items: [
      {
        id: 'help-login',
        q: 'Why won\u2019t my sign-in work?',
        a: 'Check that your email address and password are correct. Passwords must be at least 8 characters. Field-level messages appear under whichever input needs attention.',
      },
      {
        id: 'help-remember',
        q: 'What does "Remember me" do?',
        a: 'It stores your username in this browser so it\u2019s pre-filled on your next visit. Untick it and sign in, and the stored username is removed. Your password is never stored.',
      },
      {
        id: 'help-account',
        q: 'How do I change my details or delete my account?',
        a: 'Both live in Settings. Account lets you update your name and email — the sidebar updates immediately. Account Actions has Sign Out and Delete Account; deleting removes your profile, projects, and locally stored data.',
      },
    ],
  },
  {
    group: 'Troubleshooting',
    items: [
      {
        id: 'help-images',
        q: 'Storyboard images aren\u2019t loading.',
        a: 'Generated images are served from an image service and need an active internet connection. Check your connection and refresh. If a single scene fails, regenerate just that scene — your other frames are unaffected.',
      },
      {
        id: 'help-mobile',
        q: 'Can I use ScriptVision on my phone or tablet?',
        a: 'Yes — the workspace adapts fully. On small screens the sidebar becomes a drawer behind the menu button, grids collapse to a single column, and the scene editor shows the image first. Everything, including downloads, works from the browser.',
      },
      {
        id: 'help-keyboard',
        q: 'Are there keyboard shortcuts?',
        a: 'A few useful ones: Tab reaches every control (with a "Skip to content" link at the top of pages); Escape closes any dialog or drawer; and in the fullscreen scene viewer, the left and right arrow keys move between scenes.',
      },
    ],
  },
]

function HelpModal({ open, onClose }) {
  const [query, setQuery] = useState('')
  // Contact hand-off state lives HERE (not inside a link that
  // unmounts when Help closes) so the Contact modal survives.
  const [contactOpen, setContactOpen] = useState(false)

  const q = query.trim().toLowerCase()
  const groups = HELP_TOPICS.map((group) => ({
    ...group,
    items: q
      ? group.items.filter(
          (item) =>
            item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q),
        )
      : group.items,
  })).filter((group) => group.items.length > 0)

  return (
    <>
      <Modal open={open} onClose={onClose} title="Help Center" size="lg">
        <div className="sv-about">
          <p className="sv-small sv-text-muted">
            Quick answers for the whole workflow — search or browse by topic.
          </p>

          {/* Search */}
          <div className="sv-search sv-help-search">
            <i className="bi bi-search sv-search-icon" aria-hidden="true"></i>
            <input
              type="text"
              className="form-control"
              placeholder="Search help topics…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search help topics"
            />
          </div>

          {/* Results */}
          {groups.length === 0 ? (
            <div className="sv-empty">
              <div className="sv-empty-icon">
                <i className="bi bi-search" aria-hidden="true"></i>
              </div>
              <h3 className="sv-section-title mb-2">No answers found</h3>
              <p className="sv-small sv-text-muted mb-0">
                Nothing matches &ldquo;<strong>{query}</strong>&rdquo;. Try another
                word, or contact us below.
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <div key={group.group} className="sv-help-group">
                <p className="sv-kicker mb-2">{group.group}</p>
                <div className="accordion sv-faq sv-help-acc">
                  {group.items.map((item) => (
                    <div className="accordion-item" key={item.id}>
                      <h3 className="accordion-header">
                        <button
                          type="button"
                          className="accordion-button collapsed"
                          data-bs-toggle="collapse"
                          data-bs-target={`#${item.id}`}
                          aria-expanded="false"
                          aria-controls={item.id}
                        >
                          {item.q}
                        </button>
                      </h3>
                      <div
                        id={item.id}
                        className="accordion-collapse collapse"
                        data-bs-parent={`#${item.id}-parent`}
                      >
                        <div className="accordion-body">{item.a}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}

          {/* Footer: contact hand-off — closes Help, opens Contact */}
          <div className="sv-help-footer mt-4">
            <button
              type="button"
              className="sv-help-contact"
              onClick={() => {
                onClose()
                setContactOpen(true)
              }}
            >
              <i className="bi bi-envelope me-2" aria-hidden="true"></i>
              Still stuck? Contact us
            </button>
          </div>
        </div>
      </Modal>

      {/* Contact modal, rendered as a SIBLING — its state lives in
          HelpModal, so it stays mounted when Help closes. */}
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
    </>
  )
}

/* ============================================================
   INFO LINK — the generic popup trigger
   <InfoLink type="blog">Blog</InfoLink> opens that modal
   over the current page, wherever it is rendered.
   ============================================================ */

const MODAL_COMPONENTS = {
  about: AboutModal,
  contact: ContactModal,
  blog: BlogModal,
  community: CommunityModal,
  terms: TermsModal,
  privacy: PrivacyModal,
  help: HelpModal,
}

function InfoLink({ type, children, linkClassName = 'sv-landing-link' }) {
  const [open, setOpen] = useState(false)
  const ModalComponent = MODAL_COMPONENTS[type]

  if (!ModalComponent) {
    return <span className={linkClassName}>{children}</span>
  }

  return (
    <>
      <a
        href="#"
        className={linkClassName}
        onClick={(event) => {
          event.preventDefault()
          setOpen(true)
        }}
      >
        {children}
      </a>
      <ModalComponent open={open} onClose={() => setOpen(false)} />
    </>
  )
}

export {
  InfoLink,
  AboutModal,
  ContactModal,
  BlogModal,
  CommunityModal,
  TermsModal,
  PrivacyModal,
  HelpModal,
}
