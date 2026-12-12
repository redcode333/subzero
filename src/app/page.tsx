import Link from "next/link";

const GITHUB_URL = "https://github.com/redcode333/subzero";
const DEMO_URL = "https://youtu.be/DHO9RafE1mU";

export default function Landing() {
  return (
    <div className="landing">
      <header className="nav">
        <Link href="/" className="logo">
          Sub<span>Zero</span>
        </Link>
        <nav>
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
          <a href={DEMO_URL} target="_blank" rel="noreferrer">Demo</a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">GitHub</a>
        </nav>
        <Link href="/app" className="nb-btn yellow">Launch App</Link>
      </header>

      <section className="hero">
        <span className="tag">Built on OpenUI · No chat walls</span>
        <h1>
          Burn the subscriptions <mark>you forgot.</mark>
        </h1>
        <p>
          SubZero reads your statement or Gmail receipts, finds every recurring charge, and answers with screens you can act on:
          tables, timelines, savings sliders and calendar reminders.
        </p>
        <div className="hero-cta">
          <Link href="/app" className="nb-btn yellow lg">Find my subscriptions →</Link>
          <Link href="/app" className="nb-btn lg">Try with sample data</Link>
          <a href={DEMO_URL} target="_blank" rel="noreferrer" className="nb-btn lg">Watch the 75s demo ▶</a>
        </div>
      </section>

      <section className="preview">
        <div className="nb-card mock-chat">
          <div className="mock-title">AI Assistant</div>
          <div className="bubble user">What can I cut to save money?</div>
          <div className="mock-status">✓ Built a savings screen · 10 subscriptions</div>
          <div className="bubble user">Remind me before every renewal over ₹500</div>
          <div className="mock-status">✓ 4 reminders · 1 already in calendar</div>
        </div>
        <div className="nb-card mock-canvas">
          <div className="mock-title">Your money, this month</div>
          <div className="stats">
            <div className="nb-card stat tone-bad"><div className="stat-label">Per month</div><div className="stat-value">₹5,779</div></div>
            <div className="nb-card stat tone-warn"><div className="stat-label">Per year</div><div className="stat-value">₹69,343</div></div>
            <div className="nb-card stat tone-good"><div className="stat-label">You could save</div><div className="stat-value">₹2,339</div></div>
          </div>
          <div className="mock-rows">
            {[
              ["ChatGPT Plus", "₹1,999/mo", "in 23d"],
              ["Cult.fit", "₹1,499/mo", "in 1d"],
              ["Netflix", "₹649/mo ↑", "in 4d"],
            ].map(([n, a, d]) => (
              <div key={n} className="mock-row">
                <strong>{n}</strong>
                <span className="mono">{a}</span>
                <span className="muted">{d}</span>
                <span className="mini-btns"><i>Keep</i><i className="red">Cancel</i><i className="yellow">⏰</i></span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="features" className="features">
        <h2>Why SubZero?</h2>
        <div className="feature-grid">
          <div className="nb-card feature c1">
            <div className="f-ico">◎</div>
            <h3>Finds hidden charges</h3>
            <p>Spots monthly, quarterly and yearly charges, even when the price quietly went up.</p>
          </div>
          <div className="nb-card feature c2">
            <div className="f-ico">▦</div>
            <h3>Screens, not paragraphs</h3>
            <p>Every answer is generated UI with real buttons: keep, cancel, simulate savings, follow up.</p>
          </div>
          <div className="nb-card feature c3">
            <div className="f-ico">⏰</div>
            <h3>Never miss a renewal</h3>
            <p>One-tap reminders in Google Calendar or any calendar app, with no duplicates.</p>
          </div>
        </div>
      </section>

      <section id="how" className="how">
        <h2>How it works</h2>
        <div className="steps-grid">
          {[
            ["Connect", "Upload a bank CSV or scan Gmail receipts. Everything is processed in your browser."],
            ["Ask", "“What renews this week?” “What can I cut?” SubZero builds the right screen for the question."],
            ["Act", "Mark what to cancel, follow the cancel steps, and add renewal reminders."],
          ].map(([t, d], i) => (
            <div key={t} className="nb-card step">
              <span className="step-n big">{i + 1}</span>
              <h3>{t}</h3>
              <p>{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="cta nb-card">
        <h2>Ready to stop paying for things you don’t use?</h2>
        <Link href="/app" className="nb-btn yellow lg">Start the audit</Link>
      </section>

      <footer className="foot">
        <span className="logo small">Sub<span>Zero</span></span>
        <span>Built with Next.js, OpenUI and Neubrutalism.</span>
      </footer>
    </div>
  );
}
