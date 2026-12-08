import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type JSX } from "react";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { Card } from "./ui/Card";
import "./LandingPage.css";

interface Step {
  icon: string;
  label: string;
  time: string;
}

interface LandingPageProps {
  url: string;
  showInput: boolean;
  loading: boolean;
  error: string;
  status: string;
  currentStep: number;
  steps: Step[];
  examples: string[];
  onOpenInput: () => void;
  onUrlChange: (value: string) => void;
  onAnalyse: (event: FormEvent<HTMLFormElement>) => void;
  onExample: (example: string) => void;
}

const PROBLEMS: Array<{ title: string; body: string }> = [
  {
    title: "A repo is a pile of files.",
    body: "Imports hide the real shape. You open ten files before you know which one owns the request.",
  },
  {
    title: "The README stops at the idea.",
    body: "It names the stack. It rarely shows the path from the entry point to the function that actually runs.",
  },
  {
    title: "A generic chatbot guesses.",
    body: "You need an answer tied to a file you can open. Searching for that file is the slow part.",
  },
];

const HOW: Array<{ n: string; title: string; body: string; detail: string }> = [
  {
    n: "01",
    title: "Paste a GitHub URL",
    body: "Public repository, nothing else. A small library is a good first map.",
    detail: "github.com/owner/repo",
  },
  {
    n: "02",
    title: "We draw the imports",
    body: "The backend clones the repo, reads Python and TypeScript imports, and returns nodes and edges.",
    detail: "files → graph",
  },
  {
    n: "03",
    title: "Code becomes searchable",
    body: "Each file is split into short chunks and embedded on the machine running the app. The vectors stay local.",
    detail: "chunks → vectors",
  },
  {
    n: "04",
    title: "Ask, then open the file",
    body: "The answer cites real paths. Those nodes light up. Click one and the source opens beside the chat.",
    detail: "question → file",
  },
];

const GraphSketch = ({ active }: { active: number }): JSX.Element => {
  const scenes = [
    { label: "Scattered files", caption: "Before a map, every file looks equally important." },
    { label: "A path appears", caption: "Imports turn the pile into a route you can follow." },
    { label: "One file answers", caption: "The question lands on the file that owns the behaviour." },
  ];

  return (
    <div className="relative h-[300px] w-full">
      {scenes.map((scene, index) => (
        <div key={scene.label} className={`scene ${index === active ? "is-on" : ""}`}>
          <svg viewBox="0 0 360 210" className="h-[210px] w-full" aria-hidden="true">
            {index === 0 && (
              <>
                <circle className="node-drift" cx="64" cy="36" r="6" fill="#1a1a18" />
                <circle className="node-drift-late" cx="168" cy="28" r="4" fill="#1a1a18" opacity="0.35" />
                <circle className="node-drift" cx="286" cy="48" r="5" fill="#1a1a18" opacity="0.5" />
                <circle className="node-drift-late" cx="108" cy="96" r="5" fill="#1a1a18" opacity="0.3" />
                <circle className="node-drift" cx="220" cy="118" r="7" fill="#1a1a18" opacity="0.7" />
                <circle className="node-drift-late" cx="300" cy="150" r="4" fill="#1a1a18" opacity="0.25" />
                <circle className="node-drift" cx="72" cy="168" r="5" fill="#1a1a18" opacity="0.4" />
              </>
            )}
            {index === 1 && (
              <>
                <line x1="58" y1="48" x2="170" y2="40" stroke="#1a1a18" strokeOpacity="0.25" />
                <line x1="170" y1="40" x2="292" y2="72" stroke="#1a1a18" strokeOpacity="0.25" />
                <line x1="170" y1="40" x2="140" y2="118" stroke="#c4a15a" strokeWidth="1.5" />
                <line x1="140" y1="118" x2="250" y2="168" stroke="#c4a15a" strokeWidth="1.5" />
                <circle cx="58" cy="48" r="5" fill="#1a1a18" opacity="0.35" />
                <circle cx="170" cy="40" r="6" fill="#1a1a18" />
                <circle cx="292" cy="72" r="4" fill="#1a1a18" opacity="0.35" />
                <circle className="pulse-node" cx="140" cy="118" r="7" fill="#c4a15a" />
                <circle cx="250" cy="168" r="5" fill="#1a1a18" />
              </>
            )}
            {index === 2 && (
              <>
                <rect x="48" y="8" width="196" height="36" rx="8" fill="#1a1a18" />
                <text x="62" y="31" fill="#f4f3ef" fontFamily="Inter, sans-serif" fontSize="12">where is the CLI parsed?</text>
                <line x1="146" y1="44" x2="146" y2="68" stroke="#c4a15a" />
                <circle className="pulse-node" cx="90" cy="86" r="7" fill="#c4a15a" />
                <text x="106" y="90" fill="#1a1a18" fontFamily="JetBrains Mono, monospace" fontSize="11">src/click/core.py</text>
                <rect x="48" y="112" width="220" height="58" rx="8" fill="none" stroke="#1a1a18" strokeOpacity="0.2" />
                <text x="64" y="136" fill="#6d6d66" fontFamily="JetBrains Mono, monospace" fontSize="11">class Command:</text>
                <text x="64" y="154" fill="#6d6d66" fontFamily="JetBrains Mono, monospace" fontSize="11">    def parse_args(...)</text>
              </>
            )}
          </svg>
          <p className="landing-kicker mt-2">{scene.label}</p>
          <p className="mt-2 text-[15px] leading-6 text-[#4d4d48] max-w-[280px]">{scene.caption}</p>
        </div>
      ))}
    </div>
  );
};

const Showcase = (): JSX.Element => (
  <div className="landing-frame mx-auto mt-16 max-w-[1080px] overflow-hidden rounded-2xl">
    <div className="flex h-10 items-center justify-between border-b border-white/10 px-4">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full bg-[#3DD68C]" />
        <span className="font-mono text-[11px] text-white/50">pallets/click</span>
      </div>
      <span className="landing-kicker !text-white/40">91 files · 172 imports</span>
    </div>
    <div className="grid min-h-[340px] grid-cols-1 md:grid-cols-[1.1fr_0.9fr_0.9fr]">
      <div className="relative border-b border-white/10 p-6 md:border-b-0 md:border-r">
        <p className="landing-kicker !text-white/35">Graph</p>
        <svg viewBox="0 0 280 220" className="mt-4 w-full" aria-hidden="true">
          <line x1="40" y1="40" x2="140" y2="70" stroke="white" strokeOpacity="0.15" />
          <line x1="140" y1="70" x2="230" y2="46" stroke="white" strokeOpacity="0.15" />
          <line x1="140" y1="70" x2="120" y2="150" stroke="#E8A838" strokeOpacity="0.8" />
          <line x1="120" y1="150" x2="210" y2="170" stroke="white" strokeOpacity="0.15" />
          <circle className="node-drift" cx="40" cy="40" r="5" fill="white" opacity="0.45" />
          <circle className="node-drift-late" cx="230" cy="46" r="4" fill="white" opacity="0.35" />
          <circle cx="140" cy="70" r="6" fill="white" />
          <circle className="pulse-node" cx="120" cy="150" r="7" fill="#E8A838" />
          <circle className="node-drift" cx="210" cy="170" r="5" fill="white" opacity="0.5" />
        </svg>
      </div>
      <div className="border-b border-white/10 p-6 md:border-b-0 md:border-r">
        <p className="landing-kicker !text-white/35">Chat</p>
        <p className="chat-line mt-6 text-[13px] text-white/80">Where is command parsing handled?</p>
        <p className="chat-line-late mt-4 text-[13px] leading-6 text-white/55">
          Argument parsing lives in <span className="text-[#E8A838]">src/click/core.py</span>. The Command class owns parse_args.
        </p>
      </div>
      <div className="p-6">
        <p className="landing-kicker !text-white/35">Source</p>
        <pre className="chat-line-late mt-6 font-mono text-[12px] leading-6 text-white/60">{`class Command:
    def parse_args(self, ctx):
        ...`}</pre>
      </div>
    </div>
  </div>
);

const LandingPage = ({
  url,
  showInput,
  loading,
  error,
  status,
  currentStep,
  steps,
  examples,
  onOpenInput,
  onUrlChange,
  onAnalyse,
  onExample,
}: LandingPageProps): JSX.Element => {
  const [activeProblem, setActiveProblem] = useState<number>(0);
  const problemRefs = useRef<Array<HTMLElement | null>>([]);

  useEffect((): (() => void) => {
    const nodes = problemRefs.current.filter((node): node is HTMLElement => node !== null);
    const observer = new IntersectionObserver(
      (entries): void => {
        entries.forEach((entry): void => {
          if (!entry.isIntersecting) return;
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (!Number.isNaN(index)) setActiveProblem(index);
        });
      },
      { rootMargin: "-35% 0px -45% 0px", threshold: 0.2 },
    );
    nodes.forEach((node) => observer.observe(node));
    return (): void => observer.disconnect();
  }, []);

  const scrollToHow = (): void => {
    document.getElementById("how-it-works")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="landing">
      <header className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-6">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#1a1a18] font-mono text-[9px] font-medium text-[#f4f3ef]">CS</span>
          <span className="text-[14px] tracking-tight text-[#1a1a18]">Codebase Storyteller</span>
        </div>
        <button
          type="button"
          onClick={onOpenInput}
          className="rounded-md border border-[#1a1a18] px-3 py-1.5 text-[13px] text-[#1a1a18] transition-colors duration-200 hover:bg-[#1a1a18] hover:text-[#f4f3ef]"
        >
          Analyse a repo
        </button>
      </header>

      <main className="mx-auto max-w-[1120px] px-6 pb-28">
        <section className="pt-16 text-center md:pt-24">
          <p className="landing-kicker">How a repository becomes a map</p>
          <h1 className="landing-serif mx-auto mt-5 max-w-[16ch] text-[clamp(52px,7.4vw,88px)] text-[#1c1c1a]">
            Read the code by asking it.
          </h1>
          <p className="mx-auto mt-6 max-w-[460px] text-[16px] font-light leading-7 text-[#5e5e58]">
            Paste a GitHub URL. The app draws the import graph, keeps the source beside it, and answers from the files it just read.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenInput}
              className="rounded-md bg-[#1a1a18] px-4 py-2.5 text-[14px] text-[#f4f3ef] transition-transform duration-200 hover:-translate-y-0.5"
            >
              Create a map
            </button>
            <button
              type="button"
              onClick={scrollToHow}
              className="rounded-md border border-[#d7d4cc] bg-white px-4 py-2.5 text-[14px] text-[#1a1a18] transition-colors duration-200 hover:border-[#1a1a18]"
            >
              How it works
            </button>
          </div>

          <div className="mx-auto mt-8 max-w-[640px] text-left">
            {!showInput ? null : (
              <form
                onSubmit={onAnalyse}
                className="flex items-center overflow-hidden rounded-xl border border-[#e4e1d8] bg-white shadow-[0_8px_30px_rgba(40,36,28,0.06)]"
              >
                <Input
                  type="url"
                  placeholder="https://github.com/pallets/click"
                  value={url}
                  onChange={(event: ChangeEvent<HTMLInputElement>): void => onUrlChange(event.target.value)}
                  required
                  autoFocus
                  readOnly={loading}
                  className="flex-1 border-0 bg-transparent px-4 py-3.5 !text-[#1a1a18] outline-none placeholder:!text-[#9a978f] focus:ring-0 dark:!text-[#1a1a18] dark:placeholder:!text-[#9a978f] read-only:!opacity-100"
                />
                <Button
                  type="submit"
                  disabled={loading}
                  className="h-[48px] rounded-none border-y-0 border-r-0 border-l border-[#eceae3] px-5 disabled:!bg-[#1a1a18] disabled:!text-[#f4f3ef] disabled:!opacity-100"
                >
                  {loading ? "Reading…" : "Analyse"}
                </Button>
              </form>
            )}
            {error && <p className="mt-3 font-mono text-[12px] text-[#b42318]">{error}</p>}
            {status && !loading && <p className="mt-3 font-mono text-[12px] text-[#6d6d66]">{status}</p>}
            {loading && (
              <Card title="ingestion.log" className="mt-4 text-left text-xs">
                <div className="space-y-1.5 font-mono text-xs">
                  {steps.map((step, index) => {
                    const state = index < currentStep ? "done" : index === currentStep ? "active" : "pending";
                    return (
                      <div key={step.label} className="flex items-center gap-3 text-[#4d4d48]">
                        <span className="w-12 text-[#8a8a82]">{state === "done" ? "done" : state === "active" ? "…" : "–"}</span>
                        <span>{step.label}</span>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
            <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-2">
              {examples.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={(): void => onExample(example)}
                  className="font-mono text-[12px] text-[#8a8a82] underline decoration-[#e4e1d8] underline-offset-4 transition-colors duration-200 hover:text-[#1a1a18]"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>

          <Showcase />
        </section>

        <section className="mt-28 grid items-start gap-16 md:grid-cols-[1fr_0.9fr]">
          <div>
            <h2 className="landing-serif text-[clamp(42px,5vw,64px)]">problems</h2>
            <div className="mt-10 border-t border-[#e6e3db]">
              {PROBLEMS.map((problem, index) => (
                <article
                  key={problem.title}
                  data-index={index}
                  ref={(node): void => {
                    problemRefs.current[index] = node;
                  }}
                  className="border-b border-[#e6e3db] py-8 pl-4"
                  style={{
                    boxShadow: index === activeProblem ? "inset 3px 0 0 #1a1a18" : "inset 3px 0 0 transparent",
                    transition: "box-shadow 240ms ease, color 240ms ease",
                  }}
                >
                  <h3
                    className="text-[18px] font-medium"
                    style={{ color: index === activeProblem ? "#1a1a18" : "#b7b4ac" }}
                  >
                    {problem.title}
                  </h3>
                  <p
                    className="mt-2 max-w-[420px] text-[15px] leading-7"
                    style={{ color: index === activeProblem ? "#5c5c56" : "#d0cdc6" }}
                  >
                    {problem.body}
                  </p>
                </article>
              ))}
            </div>
          </div>
          <div className="md:sticky md:top-16">
            <GraphSketch active={activeProblem} />
          </div>
        </section>

        <section id="how-it-works" className="mt-28 scroll-mt-8">
          <h2 className="landing-serif text-[clamp(42px,5vw,64px)]">how it works</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {HOW.map((step) => (
              <article key={step.n} className="rounded-xl border border-[#e6e3db] bg-white p-6">
                <div className="flex items-start justify-between">
                  <span className="font-mono text-[13px] text-[#8a8a82]">{step.n}</span>
                  <span className="font-mono text-[11px] text-[#b0ada6]">{step.detail}</span>
                </div>
                <h3 className="mt-8 text-[18px] font-medium text-[#1a1a18]">{step.title}</h3>
                <p className="mt-2 max-w-[420px] text-[15px] leading-7 text-[#5c5c56]">{step.body}</p>
              </article>
            ))}
          </div>
          <p className="landing-serif mt-10 max-w-[18ch] text-[clamp(36px,4vw,56px)] text-[#1a1a18]">
            One URL. The work explains itself.
          </p>
        </section>
      </main>
    </div>
  );
};

export default LandingPage;
