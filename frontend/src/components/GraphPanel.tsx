import { useEffect, useRef, useState, type JSX } from "react";
import * as d3 from "d3";
import type {
  D3DragEvent,
  D3ZoomEvent,
  DragBehavior,
  Selection,
  SimulationLinkDatum,
  SimulationNodeDatum,
  ZoomBehavior,
} from "d3";
import { useStore } from "../store";
import { useTheme } from "@/hooks/useTheme";
import type { GraphNode } from "@/types";

const SELECTED_FILL = "#3b82f6";
const ACTIVE_FILL = "#f59e0b";
const LABEL_SELECTED_COLOR = "#3b82f6";
const LABEL_ACTIVE_COLOR = "#f59e0b";
const LINK_SELECTED_COLOR = "rgba(59,130,246,0.55)";
const LARGE_GRAPH_LABEL_LIMIT = 180;
const ACTIVE_CLASS_TIMEOUT_MS = 4000;

const folderKey = (id: string): string => {
  const parts = id.split("/");
  if (parts.length <= 2) return parts[0] || "root";
  return `${parts[0]}/${parts[1]}`;
};

const hueFor = (key: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 360;
};

const folderFill = (hue: number, isLight: boolean): string =>
  isLight ? `oklch(0.46 0.07 ${hue})` : `oklch(0.78 0.045 ${hue})`;

type SimNode = GraphNode & SimulationNodeDatum & { r: number; baseFill: string };
type SimLink = SimulationLinkDatum<SimNode>;
type TooltipViewState = {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  path: string;
  imports: number;
};

const getLinkNodeId = (node: string | number | SimNode): string => {
  if (typeof node === "object") return node.id;
  return String(node);
};

const readGraphTheme = (): {
  graphBg: string;
  nodeFill: string;
  nodeStroke: string;
  nodeHover: string;
  edgeColor: string;
  labelColor: string;
  labelHover: string;
  gradC1: string;
  gradC2: string;
} => {
  const style = getComputedStyle(document.documentElement);
  return {
    graphBg: style.getPropertyValue("--graph-bg").trim(),
    nodeFill: style.getPropertyValue("--graph-node-fill").trim(),
    nodeStroke: style.getPropertyValue("--graph-node-stroke").trim(),
    nodeHover: style.getPropertyValue("--graph-node-hover").trim(),
    edgeColor: style.getPropertyValue("--graph-edge").trim(),
    labelColor: style.getPropertyValue("--graph-label").trim(),
    labelHover: style.getPropertyValue("--graph-label-hover").trim(),
    gradC1: style.getPropertyValue("--graph-gradient-c1").trim(),
    gradC2: style.getPropertyValue("--graph-gradient-c2").trim(),
  };
};

const GraphPanel = (): JSX.Element => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const graphData = useStore((s) => s.graphData);
  const activeNodes = useStore((s) => s.activeNodes);
  const selectedFile = useStore((s) => s.selectedFile);
  const setSelectedFile = useStore((s) => s.setSelectedFile);
  const { theme } = useTheme();
  const entranceDoneRef = useRef<boolean>(false);
  const selectedFileRef = useRef<string | null>(selectedFile);
  const activeNodesRef = useRef<string[]>(activeNodes);
  const [tooltip, setTooltip] = useState<TooltipViewState>({
    x: 0,
    y: 0,
    visible: false,
    label: "",
    path: "",
    imports: 0,
  });

  const totalNodes = graphData.nodes.length;
  const totalEdges = graphData.edges.length;

  useEffect((): void => {
    selectedFileRef.current = selectedFile;
  }, [selectedFile]);

  useEffect((): void => {
    activeNodesRef.current = activeNodes;
  }, [activeNodes]);

  useEffect((): (() => void) | void => {
    if (!svgRef.current || !graphData.nodes.length) return;

    entranceDoneRef.current = false;
    const svg: Selection<SVGSVGElement, unknown, null, undefined> = d3.select(svgRef.current);
    svg.interrupt();
    svg.selectAll("*").remove();

    const { graphBg, nodeStroke, nodeHover, edgeColor, labelColor, labelHover, gradC1, gradC2 } = readGraphTheme();
    const width = svgRef.current.clientWidth || 800;
    const height = svgRef.current.clientHeight || 600;

    const defs = svg.append("defs");
    const radialGradient = defs.append("radialGradient").attr("id", "graphBg").attr("cx", "50%").attr("cy", "50%").attr("r", "45%");
    radialGradient.append("stop").attr("offset", "0%").attr("stop-color", gradC1);
    radialGradient.append("stop").attr("offset", "100%").attr("stop-color", gradC2);

    const glow = defs.append("filter").attr("id", "nodeGlow").attr("x", "-50%").attr("y", "-50%").attr("width", "200%").attr("height", "200%");
    glow.append("feGaussianBlur").attr("stdDeviation", "4").attr("result", "blur");
    const glowMerge = glow.append("feMerge");
    glowMerge.append("feMergeNode").attr("in", "blur");
    glowMerge.append("feMergeNode").attr("in", "SourceGraphic");

    const pulseGlow = defs.append("filter").attr("id", "nodePulseGlow").attr("x", "-80%").attr("y", "-80%").attr("width", "360%").attr("height", "360%");
    pulseGlow.append("feGaussianBlur").attr("stdDeviation", "6").attr("result", "blur");
    const pulseMerge = pulseGlow.append("feMerge");
    pulseMerge.append("feMergeNode").attr("in", "blur");
    pulseMerge.append("feMergeNode").attr("in", "SourceGraphic");

    svg.append("rect").attr("width", "100%").attr("height", "100%").attr("fill", graphBg);
    svg.append("rect").attr("width", "100%").attr("height", "100%").attr("fill", "url(#graphBg)");

    const degree = new Map<string, number>();
    graphData.edges.forEach((edge) => {
      degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
      degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    });

    const isLight = theme === "light";
    const largeGraph = graphData.nodes.length > 180;
    const folders = [...new Set(graphData.nodes.map((node) => folderKey(node.id)))];
    const columns = Math.max(1, Math.ceil(Math.sqrt(folders.length)));
    const gap = largeGraph ? 260 : 140;
    const centers = new Map<string, { x: number; y: number }>();
    folders.forEach((folder, index) => {
      centers.set(folder, {
        x: (index % columns) * gap,
        y: Math.floor(index / columns) * gap,
      });
    });

    const nodes: SimNode[] = graphData.nodes.map((node, index) => {
      const folder = folderKey(node.id);
      const center = centers.get(folder) ?? { x: 0, y: 0 };
      const angle = index * 2.399963;
      const spread = 18 + (index % 9) * 7;
      const weight = degree.get(node.id) ?? 0;
      return {
        ...node,
        r: Math.min(9, 2.4 + Math.sqrt(weight) * 0.85),
        baseFill: folderFill(hueFor(folder), isLight),
        x: center.x + Math.cos(angle) * spread,
        y: center.y + Math.sin(angle) * spread,
      };
    });
    const nodeIds = new Set(nodes.map((node) => node.id));
    const links: SimLink[] = graphData.edges
      .filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to))
      .map((edge): SimLink => ({ source: edge.from, target: edge.to }));

    const importCounts = new Map<string, number>();
    graphData.edges.forEach((edge) => {
      importCounts.set(edge.from, (importCounts.get(edge.from) ?? 0) + 1);
    });

    const showLabels = nodes.length <= LARGE_GRAPH_LABEL_LIMIT;

    const linkGroup = svg.append("g").attr("class", "links");
    const nodeGroup = svg.append("g").attr("class", "nodes");
    const labelGroup = svg.append("g").attr("class", "labels");

    const simulation = d3
      .forceSimulation<SimNode>(nodes)
      .force(
        "link",
        d3
          .forceLink<SimNode, SimLink>(links)
          .id((node: SimNode) => node.id)
          .distance(largeGraph ? 34 : 78)
          .strength(largeGraph ? 0.08 : 0.35),
      )
      .force("charge", d3.forceManyBody<SimNode>().strength(largeGraph ? -22 : -170).theta(0.85))
      .force("x", d3.forceX<SimNode>((node) => centers.get(folderKey(node.id))?.x ?? width / 2).strength(largeGraph ? 0.22 : 0.04))
      .force("y", d3.forceY<SimNode>((node) => centers.get(folderKey(node.id))?.y ?? height / 2).strength(largeGraph ? 0.22 : 0.04))
      .force("collision", d3.forceCollide<SimNode>().radius((node) => node.r + (largeGraph ? 1.6 : 10)).iterations(largeGraph ? 1 : 2))
      .force("center", largeGraph ? null : d3.forceCenter(width / 2, height / 2));

    const link: Selection<SVGLineElement, SimLink, SVGGElement, unknown> = linkGroup
      .selectAll<SVGLineElement, SimLink>("line")
      .data(links)
      .join("line")
      .attr("stroke", edgeColor)
      .attr("stroke-opacity", largeGraph ? 0.55 : 1)
      .attr("stroke-width", (item: SimLink) => {
        const sourceId = getLinkNodeId(item.source as string | number | SimNode);
        const targetId = getLinkNodeId(item.target as string | number | SimNode);
        return (degree.get(sourceId) ?? 0) > 12 || (degree.get(targetId) ?? 0) > 12 ? 1.15 : 0.7;
      })
      .attr("stroke-linecap", "round")
      .style("pointer-events", "none")
      .attr("data-source-id", (item: SimLink) => getLinkNodeId(item.source as string | number | SimNode))
      .attr("data-target-id", (item: SimLink) => getLinkNodeId(item.target as string | number | SimNode));

    const node: Selection<SVGCircleElement, SimNode, SVGGElement, unknown> = nodeGroup
      .selectAll<SVGCircleElement, SimNode>("circle")
      .data(nodes)
      .join("circle")
      .attr("r", (item: SimNode) => item.r)
      .attr("fill", (item: SimNode) => item.baseFill)
      .attr("stroke", nodeStroke)
      .attr("stroke-width", largeGraph ? 0.6 : 1.25)
      .attr("data-node-id", (item: SimNode) => item.id)
      .attr("data-fill", (item: SimNode) => item.baseFill)
      .style("cursor", "pointer");

    let label: Selection<SVGTextElement, SimNode, SVGGElement, unknown> | null = null;
    if (showLabels) {
      label = labelGroup
        .selectAll<SVGTextElement, SimNode>("text")
        .data(nodes)
        .join("text")
        .text((item: SimNode) => item.label)
        .attr("font-size", 9)
        .attr("font-family", "JetBrains Mono, monospace")
        .attr("fill", labelColor)
        .attr("text-anchor", "middle")
        .attr("dy", -10)
        .attr("data-label-id", (item: SimNode) => item.id)
        .style("pointer-events", "none")
        .style("user-select", "none");
    }

    const linkStroke = (item: SimLink, nodeId: string, highlighted: boolean): string => {
      const sourceId = getLinkNodeId(item.source as string | number | SimNode);
      const targetId = getLinkNodeId(item.target as string | number | SimNode);
      if (selectedFileRef.current && (sourceId === selectedFileRef.current || targetId === selectedFileRef.current)) return LINK_SELECTED_COLOR;
      if (highlighted && (sourceId === nodeId || targetId === nodeId)) return labelHover;
      return edgeColor;
    };
    const linkOpacity = (item: SimLink, nodeId: string, highlighted: boolean): number => {
      if (!highlighted) return largeGraph ? 0.55 : 1;
      const sourceId = getLinkNodeId(item.source as string | number | SimNode);
      const targetId = getLinkNodeId(item.target as string | number | SimNode);
      return sourceId === nodeId || targetId === nodeId ? 1 : largeGraph ? 0.08 : 0.35;
    };
    const updateConnectedLinks = (nodeId: string, highlighted: boolean): void => {
      if (largeGraph) {
        link
          .attr("stroke", (item: SimLink) => linkStroke(item, nodeId, highlighted))
          .attr("stroke-opacity", (item: SimLink) => linkOpacity(item, nodeId, highlighted));
        return;
      }
      link
        .transition()
        .duration(120)
        .attr("stroke", (item: SimLink) => linkStroke(item, nodeId, highlighted))
        .attr("stroke-opacity", (item: SimLink) => linkOpacity(item, nodeId, highlighted));
    };

    node
      .on("mouseover", function (event: MouseEvent, item: SimNode): void {
        const circle = d3.select<SVGCircleElement, SimNode>(this);
        if (largeGraph) {
          circle.attr("r", item.r + 2.5).attr("fill", nodeHover).attr("stroke", labelHover);
        } else {
          circle.transition().duration(120).attr("r", item.r + 3).attr("fill", nodeHover).attr("stroke", labelHover);
        }

        updateConnectedLinks(item.id, true);

        const [mx, my] = d3.pointer(event, svgRef.current);
        setTooltip({
          visible: true,
          x: mx,
          y: my,
          label: item.label || item.id.split("/").pop() || item.id,
          path: item.id,
          imports: importCounts.get(item.id) ?? 0,
        });
      })
      .on("mousemove", function (event: MouseEvent): void {
        const [mx, my] = d3.pointer(event, svgRef.current);
        setTooltip((prev) => ({ ...prev, x: mx, y: my }));
      })
      .on("mouseout", function (_event: MouseEvent, item: SimNode): void {
        const isSelected = selectedFileRef.current === item.id;
        const isActive = activeNodesRef.current.includes(item.id);

        const resting = d3.select<SVGCircleElement, SimNode>(this);
        const nextRadius = isSelected ? item.r + 2.5 : isActive ? item.r + 3 : item.r;
        const nextFill = isActive ? ACTIVE_FILL : isSelected ? SELECTED_FILL : item.baseFill;
        const nextStroke = isActive ? ACTIVE_FILL : isSelected ? SELECTED_FILL : nodeStroke;
        if (largeGraph) {
          resting.attr("r", nextRadius).attr("fill", nextFill).attr("stroke", nextStroke).attr("filter", null);
        } else {
          resting
            .transition()
            .duration(120)
            .attr("r", nextRadius)
            .attr("fill", nextFill)
            .attr("stroke", nextStroke)
            .attr("filter", isActive ? "url(#nodePulseGlow)" : isSelected ? "url(#nodeGlow)" : null);
        }

        d3.select(svgRef.current)
          .selectAll<SVGTextElement, SimNode>(`text[data-label-id="${CSS.escape(item.id)}"]`)
          .attr("fill", isActive ? LABEL_ACTIVE_COLOR : isSelected ? LABEL_SELECTED_COLOR : labelColor);

        updateConnectedLinks(item.id, false);
        setTooltip((prev) => ({ ...prev, visible: false }));
      });

    let didDrag = false;
    const drag: DragBehavior<SVGCircleElement, SimNode, SimNode | d3.SubjectPosition> = d3
      .drag<SVGCircleElement, SimNode>()
      .on("start", (event: D3DragEvent<SVGCircleElement, SimNode, SimNode>, item: SimNode): void => {
        didDrag = false;
        if (!largeGraph && !event.active) simulation.alphaTarget(0.3).restart();
        item.fx = item.x ?? 0;
        item.fy = item.y ?? 0;
      })
      .on("drag", (event: D3DragEvent<SVGCircleElement, SimNode, SimNode>, item: SimNode): void => {
        didDrag = true;
        item.fx = event.x;
        item.fy = event.y;
        if (!largeGraph) return;
        item.x = event.x;
        item.y = event.y;
        d3.select(event.sourceEvent.target as SVGCircleElement).attr("cx", event.x).attr("cy", event.y);
      })
      .on("end", (event: D3DragEvent<SVGCircleElement, SimNode, SimNode>, item: SimNode): void => {
        if (!largeGraph && !event.active) simulation.alphaTarget(0);
        item.fx = null;
        item.fy = null;
        if (!didDrag) setSelectedFile(item.id);
      });
    node.call(drag);

    node.style("opacity", 1);
    entranceDoneRef.current = true;

    const paintPositions = (): void => {
      link
        .attr("x1", (item: SimLink) => ((item.source as SimNode).x ?? 0))
        .attr("y1", (item: SimLink) => ((item.source as SimNode).y ?? 0))
        .attr("x2", (item: SimLink) => ((item.target as SimNode).x ?? 0))
        .attr("y2", (item: SimLink) => ((item.target as SimNode).y ?? 0));

      node.attr("cx", (item: SimNode) => item.x ?? 0).attr("cy", (item: SimNode) => item.y ?? 0);
      if (label) {
        label.attr("x", (item: SimNode) => item.x ?? 0).attr("y", (item: SimNode) => item.y ?? 0);
      }
    };

    const fit = (): void => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      nodes.forEach((item) => {
        const x = item.x ?? 0;
        const y = item.y ?? 0;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      });
      const dx = Math.max(48, maxX - minX);
      const dy = Math.max(48, maxY - minY);
      const scale = Math.max(0.08, Math.min(2.4, 0.86 / Math.max(dx / width, dy / height)));
      const transform = d3.zoomIdentity
        .translate(width / 2, height / 2)
        .scale(scale)
        .translate(-(minX + maxX) / 2, -(minY + maxY) / 2);
      svg.call(zoom.transform, transform);
    };

    if (largeGraph) {
      simulation.stop();
      const ticks = nodes.length > 900 ? 160 : 200;
      for (let step = 0; step < ticks; step += 1) simulation.tick();
      paintPositions();
    } else {
      simulation.on("tick", paintPositions);
      simulation.on("end", fit);
    }

    const zoom: ZoomBehavior<SVGSVGElement, unknown> = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.08, 6])
      .on("zoom", (event: D3ZoomEvent<SVGSVGElement, unknown>): void => {
        linkGroup.attr("transform", event.transform.toString());
        nodeGroup.attr("transform", event.transform.toString());
        labelGroup.attr("transform", event.transform.toString());
      });
    svg.call(zoom);
    if (largeGraph) fit();
    svg.style("opacity", 1);

    return (): void => {
      simulation.stop();
    };
  }, [graphData, setSelectedFile, theme]);

  useEffect((): (() => void) | void => {
    if (!svgRef.current || !entranceDoneRef.current) return;
    const svg = d3.select(svgRef.current);
    const { nodeStroke, edgeColor, labelColor } = readGraphTheme();

    const activeIds = new Set(activeNodes);
    const manyNodes = svg.selectAll<SVGCircleElement, SimNode>("circle[data-node-id]").size() > 180;

    svg
      .selectAll<SVGCircleElement, SimNode>("circle[data-node-id]")
      .classed("node-pulse-active", (item: SimNode) => !manyNodes && activeIds.has(item.id))
      .attr("fill", (item: SimNode) => (activeIds.has(item.id) ? ACTIVE_FILL : selectedFile === item.id ? SELECTED_FILL : item.baseFill))
      .attr("stroke", (item: SimNode) => (activeIds.has(item.id) ? ACTIVE_FILL : selectedFile === item.id ? SELECTED_FILL : nodeStroke))
      .attr("r", (item: SimNode) => {
        if (activeIds.has(item.id)) return item.r + 3;
        if (selectedFile === item.id) return item.r + 2;
        return item.r;
      })
      .attr("filter", (item: SimNode) => {
        if (manyNodes) return null;
        if (activeIds.has(item.id)) return "url(#nodePulseGlow)";
        if (selectedFile === item.id) return "url(#nodeGlow)";
        return null;
      });

    svg
      .selectAll<SVGTextElement, SimNode>("text[data-label-id]")
      .attr("fill", (item: SimNode) => (activeIds.has(item.id) ? LABEL_ACTIVE_COLOR : selectedFile === item.id ? LABEL_SELECTED_COLOR : labelColor));

    svg
      .selectAll<SVGLineElement, SimLink>("line")
      .attr("stroke", (item: SimLink) => {
        const sourceId = getLinkNodeId(item.source as string | number | SimNode);
        const targetId = getLinkNodeId(item.target as string | number | SimNode);
        return selectedFile && (sourceId === selectedFile || targetId === selectedFile) ? LINK_SELECTED_COLOR : edgeColor;
      })
      .attr("stroke-width", (item: SimLink) => {
        const sourceId = getLinkNodeId(item.source as string | number | SimNode);
        const targetId = getLinkNodeId(item.target as string | number | SimNode);
        return selectedFile && (sourceId === selectedFile || targetId === selectedFile) ? 1.5 : 1;
      });

    if (activeNodes.length === 0) return;
    const timeout = window.setTimeout((): void => {
      const currentSvg = d3.select(svgRef.current);
      currentSvg.selectAll<SVGCircleElement, SimNode>("circle[data-node-id]").classed("node-pulse-active", false);
    }, ACTIVE_CLASS_TIMEOUT_MS);

    return (): void => window.clearTimeout(timeout);
  }, [activeNodes, selectedFile, theme]);

  return (
    <div className="theme-aware relative w-full h-full bg-background overflow-hidden">
      <div className="theme-aware flex items-center justify-between h-10 px-5 bg-background border-b border-border absolute top-0 left-0 right-0 z-10">
        <span className="eyebrow text-muted-foreground">DEPENDENCY GRAPH</span>
        <span className="mono-data text-muted-foreground text-[11px]">{totalNodes} FILES - {totalEdges} IMPORTS</span>
      </div>

      <svg ref={svgRef} width="100%" height="100%" />

      <div
        className="absolute pointer-events-none z-30 rounded-lg border border-border bg-card px-3 py-2 min-w-[160px] shadow-float transition-all duration-200 ease-out"
        style={{ left: tooltip.x + 14, top: tooltip.y - 8, opacity: tooltip.visible ? 1 : 0 }}
      >
        <div className="font-mono text-sm font-medium text-foreground">{tooltip.label}</div>
        <div className="mono-data mt-0.5 max-w-[200px] truncate text-[11px] text-muted-foreground">{tooltip.path}</div>
        <div className="my-2 border-t border-border" />
        <div className="flex items-center gap-3">
          <span className="text-[10px] text-muted-foreground">Imports</span>
          <span className="mono-data text-[10px] text-foreground">{tooltip.imports} imports</span>
        </div>
      </div>

      {!!totalNodes && (
        <div className="absolute bottom-5 left-5 z-10">
          <div className="font-mono text-[32px] font-semibold leading-none tracking-[-0.04em] text-foreground">{totalNodes}</div>
          <div className="eyebrow mt-1 text-muted-foreground">FILES ANALYSED</div>
        </div>
      )}
    </div>
  );
};

export default GraphPanel;
