import { Plus } from "lucide-react";
import type { ReactNode } from "react";

type Pair = readonly [title: string, body: string];

/**
 * Chinese has no spaces, so a browser may break a heading in the middle of a word (獎/勵).
 * This keeps each clause whole and lets lines break only after its punctuation.
 */
export function Phrases({ children }: { children: string }) {
  const clauses = children.match(/[^，、：；。？！]*[，、：；。？！]+|[^，、：；。？！]+/g) ?? [children];
  if (clauses.length < 2) return <>{children}</>;
  return <>{clauses.map((clause, i) => <span key={i} className="ac-phrase">{clause}</span>)}</>;
}

/** A true sequence, so the numbers carry meaning. */
export function Steps({ items }: { items: readonly Pair[] }) {
  return <ol className="ac-steps">{items.map(([title, body], i) => <li key={title}><span aria-hidden>{i + 1}</span><h3>{title}</h3><p>{body}</p></li>)}</ol>;
}

/** Short titled statements in columns. */
export function Points({ items }: { items: readonly Pair[] }) {
  return <dl className="ac-points">{items.map(([title, body]) => <div key={title}><dt>{title}</dt><dd>{body}</dd></div>)}</dl>;
}

export function Faq({ id, title, items }: { id: string; title: string; items: readonly Pair[] }) {
  return <section className="a-section" aria-labelledby={id}>
    <div className="a-wrap ac-faq">
      <h2 id={id} className="a-title"><Phrases>{title}</Phrases></h2>
      <div>{items.map(([q, a]) => <details key={q}><summary>{q}<Plus size={20} aria-hidden/></summary><p>{a}</p></details>)}</div>
    </div>
  </section>;
}

/** Closing band: one line and the next step. */
export function EndBand({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <section className="ac-end" aria-labelledby={id}>
    <div className="a-wrap"><h2 id={id}><Phrases>{title}</Phrases></h2><div className="s-row">{children}</div></div>
  </section>;
}
