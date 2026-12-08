import { useEffect, useMemo, useState, type FormEvent, type JSX } from "react";
import GraphPanel from "./components/GraphPanel";
import ChatPanel from "./components/ChatPanel";
import MonacoPanel from "./components/MonacoPanel";
import ThemeToggle from "@/components/ThemeToggle";
import { useStore } from "./store";
import type { AppView, GraphData, IngestResponse, StatusResponse } from "@/types";
import { Button } from "./components/ui/Button";
import { Badge } from "./components/ui/Badge";
import LandingPage from "./components/LandingPage";
import { apiUrl } from "./api";

const POLL_INTERVAL_MS = 2000;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const STEPS: Array<{ icon: string; label: string; time: string }> = [
  { icon: ">", label: "Cloning repository", time: "0.0s" },
  { icon: ">", label: "Building import graph", time: "1.2s" },
  { icon: ">", label: "Opening workspace", time: "3.1s" },
  { icon: ">", label: "Indexing chat in background", time: "8.4s" },
];

const EXAMPLES: string[] = ["pallets/click", "tiangolo/fastapi", "pydantic/pydantic", "encode/httpx"];

const secondaryText = "text-muted-foreground";
const border = "border-border";
const primaryButton = "bg-foreground text-background";

const parseRepoName = (value: string): string => {
  try {
    return new URL(value).pathname.replace(/^\//, "").replace(/\.git$/, "") || "repository";
  } catch {
    return value.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "") || "repository";
  }
};

const App = (): JSX.Element => {
  const [view, setView] = useState<AppView>("landing");
  const [url, setUrl] = useState<string>("");
  const [showInput, setShowInput] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [indexProgress, setIndexProgress] = useState<string | null>(null);

  const storedRepoName = useStore((s) => s.repoName);
  const graphData = useStore((s) => s.graphData);
  const setRepoId = useStore((s) => s.setRepoId);
  const setRepoName = useStore((s) => s.setRepoName);
  const setGraphData = useStore((s) => s.setGraphData);
  const reset = useStore((s) => s.reset);

  const repoName = useMemo((): string => parseRepoName(url), [url]);
  const workspaceRepoName = storedRepoName ?? repoName;
  const nodeCount = graphData.nodes.length;
  const edgeCount = graphData.edges.length;

  useEffect((): (() => void) | void => {
    if (!loading) {
      setCurrentStep(0);
      return;
    }
    const interval = window.setInterval((): void => {
      setCurrentStep((prev) => Math.min(prev + 1, STEPS.length - 1));
    }, 2600);
    return (): void => window.clearInterval(interval);
  }, [loading]);

  const watchIndexing = (id: string): void => {
    const tick = async (): Promise<void> => {
      try {
        const response = await fetch(apiUrl(`/api/repo/${id}`));
        if (!response.ok) return;
        const data = (await response.json()) as StatusResponse;
        if (data.status === "done") {
          setIndexProgress(null);
          return;
        }
        if (data.status === "ready") {
          setIndexProgress(data.progress || "Indexing chat in background…");
          window.setTimeout(() => {
            void tick();
          }, POLL_INTERVAL_MS);
        }
      } catch {
        // Keep the workspace usable even if progress polling fails.
      }
    };
    void tick();
  };

  const pollRepoStatus = async (id: string): Promise<GraphData> => {
    while (true) {
      const response = await fetch(apiUrl(`/api/repo/${id}`));

      if (!response.ok) {
        const payload = (await response.json()) as { detail?: string; error?: string };
        throw new Error(payload.detail || payload.error || "Status check failed");
      }

      const data = (await response.json()) as StatusResponse;

      if (data.status === "ready" || data.status === "done") {
        const graph = data.graph ?? { nodes: [], edges: [] };
        setGraphData(graph);
        if (data.status === "ready") {
          setIndexProgress(data.progress || "Indexing chat in background…");
          setStatus(
            `Graph ready - ${graph.nodes.length} files, ${graph.edges.length} imports. Chat indexing continues in the background.`,
          );
          watchIndexing(id);
        } else {
          setIndexProgress(null);
          setStatus(`Done - ${graph.nodes.length} files, ${graph.edges.length} imports.`);
        }
        return graph;
      }

      if (data.status === "failed") {
        throw new Error(data.error || "Ingest failed");
      }

      setStatus(data.progress || "Cloning and building the import graph…");
      await sleep(POLL_INTERVAL_MS);
    }
  };

  const runAnalyse = async (nextUrl: string): Promise<void> => {
    if (!nextUrl.trim() || loading) return;

    const cleanUrl = nextUrl.trim();
    const nextRepoName = parseRepoName(cleanUrl);
    setLoading(true);
    setError("");
    setIndexProgress(null);
    setGraphData({ nodes: [], edges: [] });
    setStatus("Starting analysis...");

    try {
      const response = await fetch(apiUrl("/api/ingest"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: cleanUrl }),
      });

      if (!response.ok) {
        const payload = (await response.json()) as {
          detail?: string | Array<{ msg?: string }>;
          error?: string;
        };
        const detail = payload.detail ?? payload.error;
        const message = Array.isArray(detail)
          ? detail.map((item) => item.msg || String(item)).join(", ")
          : detail || payload.error || "Ingest failed";
        throw new Error(message);
      }

      const data = (await response.json()) as IngestResponse;
      setRepoId(data.repo_id);
      setRepoName(nextRepoName);

      if (data.status === "ready" || data.status === "done") {
        setGraphData(data.graph);
        if (data.status === "ready") {
          setIndexProgress("Indexing chat in background…");
          watchIndexing(data.repo_id);
          setStatus(
            `Graph ready - ${data.graph.nodes.length} files, ${data.graph.edges.length} imports.`,
          );
        } else {
          setIndexProgress(null);
          setStatus(`Done - ${data.graph.nodes.length} files, ${data.graph.edges.length} imports.`);
        }
        setView("workspace");
        return;
      }

      setStatus("Analysis started. Building the graph first…");
      await pollRepoStatus(data.repo_id);
      setView("workspace");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unexpected error");
      setStatus("");
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyse = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await runAnalyse(url);
  };

  const handleExampleClick = async (example: string): Promise<void> => {
    const fullUrl = `https://github.com/${example}`;
    setShowInput(true);
    setUrl(fullUrl);
    await runAnalyse(fullUrl);
  };

  const handleNewRepo = (): void => {
    reset();
    setView("landing");
    setUrl("");
    setShowInput(false);
    setError("");
    setStatus("");
    setLoading(false);
    setCurrentStep(0);
    setIndexProgress(null);
  };

  if (view === "workspace") {
    return (
      <div className="theme-aware flex h-screen flex-col overflow-hidden bg-background">
        <div className="theme-aware z-20 flex h-11 flex-shrink-0 items-center justify-between border-b border-border bg-card px-5">
          <div className="flex items-center gap-3">
            <div className={`theme-aware w-6 h-6 rounded-md ${primaryButton} flex items-center justify-center`}>
              <span className="font-mono text-[9px] font-bold tracking-[-0.05em]">CS</span>
            </div>
            <span className="theme-aware w-px h-3 bg-black/[0.14] dark:bg-white/[0.14]" />
            <span className={`text-sm ${secondaryText}`}>Codebase Storyteller</span>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="success" className="animate-pulse flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              <span>{workspaceRepoName}</span>
            </Badge>
            <Badge variant="muted">
              {nodeCount} files - {edgeCount} imports
            </Badge>
            {indexProgress && (
              <Badge variant="muted" className="max-w-[280px] truncate" title={indexProgress}>
                {indexProgress}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-1">
            <ThemeToggle className="mx-1" />
            <span className="theme-aware w-px h-3 bg-black/[0.14] dark:bg-white/[0.14] mx-1" />
            <Button
              variant="secondary"
              onClick={handleNewRepo}
              className="px-3 py-1.5 text-sm h-8"
            >
              Back to new repo
            </Button>
          </div>
        </div>

        <div className="grid flex-1 overflow-hidden" style={{ gridTemplateColumns: "42% 33% 25%" }}>
          <div className={`theme-aware border-r ${border} overflow-hidden`}>
            <GraphPanel />
          </div>
          <div className={`theme-aware border-r ${border} overflow-hidden`}>
            <ChatPanel />
          </div>
          <div className="overflow-hidden">
            <MonacoPanel />
          </div>
        </div>
      </div>
    );
  }

  return (
    <LandingPage
      url={url}
      showInput={showInput}
      loading={loading}
      error={error}
      status={status}
      currentStep={currentStep}
      steps={STEPS}
      examples={EXAMPLES}
      onOpenInput={(): void => setShowInput(true)}
      onUrlChange={setUrl}
      onAnalyse={(event): void => {
        void handleAnalyse(event);
      }}
      onExample={(example): void => {
        void handleExampleClick(example);
      }}
    />
  );
};

export default App;
