import { faqs, seoSections } from "../content/seoContent";

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: faqs.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
};

export default function SeoSections() {
  return (
    <section className="landing-seo" aria-label="About the Smart Milling System">
      {seoSections.map((s) => (
        <article key={s.id} id={s.id}>
          <h2>{s.title}</h2>
          {s.text.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </article>
      ))}
      <article id="faq">
        <h2>Frequently asked questions</h2>
        {faqs.map((f) => (
          <details key={f.q}>
            <summary>{f.q}</summary>
            <p>{f.a}</p>
          </details>
        ))}
      </article>
      <script type="application/ld+json">{JSON.stringify(faqJsonLd)}</script>
    </section>
  );
}
