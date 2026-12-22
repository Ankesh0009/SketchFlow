import { boundAnchorPoint, elementCenter } from './binding';
import { createElement } from './elements';
import { estimateTextSize, normalizePoints } from './geometry';
import type { SketchElement } from './types';

export type MermaidDirection = 'TD' | 'BT' | 'LR' | 'RL';
export type MermaidNodeShape = 'rectangle' | 'diamond' | 'ellipse';

export interface MermaidNode {
  id: string;
  label: string;
  shape: MermaidNodeShape;
}

export interface MermaidEdge {
  from: string;
  to: string;
  label?: string;
  style: 'solid' | 'dashed';
}

export interface MermaidGraph {
  direction: MermaidDirection;
  nodes: MermaidNode[];
  edges: MermaidEdge[];
}

export type MermaidParseResult =
  | { ok: true; graph: MermaidGraph }
  | { ok: false; error: string };

const MAX_INPUT = 20_000;
const MAX_NODES = 80;
const MAX_EDGES = 160;

const NODE_TOKEN_RE = /^([A-Za-z0-9_-]+)\s*(\(\(([^)]+)\)\)|\(\[([^\]]+)\]\)|\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\})?$/;
const EDGE_SPLIT_RE = /\s*(-\.->|-->|==>|---)\s*(?:\|([^|]*)\|\s*)?/;

const SHAPE_COLORS: Record<MermaidNodeShape, { fill: string; stroke: string }> = {
  rectangle: { fill: '#a5d8ff', stroke: '#1971c2' },
  diamond: { fill: '#ffec99', stroke: '#f08c00' },
  ellipse: { fill: '#b2f2bb', stroke: '#2f9e44' },
};

function parseNodeToken(raw: string): MermaidNode | null {
  const trimmed = raw.trim().replace(/;$/, '');
  if (!trimmed) return null;
  const m = NODE_TOKEN_RE.exec(trimmed);
  if (!m) return null;

  const id = m[1];
  if (m[3] !== undefined) return { id, label: m[3].trim(), shape: 'ellipse' };
  if (m[4] !== undefined) return { id, label: m[4].trim(), shape: 'ellipse' };
  if (m[5] !== undefined) return { id, label: m[5].trim(), shape: 'rectangle' };
  if (m[6] !== undefined) return { id, label: m[6].trim(), shape: 'ellipse' };
  if (m[7] !== undefined) return { id, label: m[7].trim(), shape: 'diamond' };
  return { id, label: id, shape: 'rectangle' };
}

/**
 * Pure client-side Mermaid flowchart parser (zero external dependencies).
 * Supports flowchart/graph headers (TD/TB/BT/LR/RL), node shapes ([], (), ([]), (()), {}),
 * chained edges (A --> B --> C), edge labels (|Yes|), dashed arrows (-.->), and comments (%%).
 */
export function parseMermaid(input: string): MermaidParseResult {
  if (input.length > MAX_INPUT) {
    return { ok: false, error: 'Mermaid input is too large (max 20,000 characters).' };
  }

  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('%%'));

  if (lines.length === 0) {
    return { ok: false, error: 'Paste a Mermaid flowchart to preview it.' };
  }

  let direction: MermaidDirection = 'TD';
  let startIdx = 0;

  const headerMatch = /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i.exec(lines[0]);
  if (headerMatch) {
    const dir = headerMatch[1].toUpperCase();
    direction = dir === 'TB' ? 'TD' : (dir as MermaidDirection);
    startIdx = 1;
  }

  const nodeMap = new Map<string, MermaidNode>();
  const edges: MermaidEdge[] = [];

  const upsertNode = (node: MermaidNode) => {
    const existing = nodeMap.get(node.id);
    if (!existing) {
      if (nodeMap.size >= MAX_NODES) return;
      nodeMap.set(node.id, node);
    } else if (node.label !== node.id || node.shape !== 'rectangle') {
      nodeMap.set(node.id, node);
    }
  };

  for (let i = startIdx; i < lines.length; i++) {
    const line = lines[i].replace(/;$/, '').trim();
    if (!line || line.startsWith('subgraph ') || line === 'end' || line.startsWith('style ') || line.startsWith('classDef ')) {
      continue;
    }

    // Split chained edges while capturing arrow tokens & optional |label|.
    const parts: string[] = [];
    const operators: { style: 'solid' | 'dashed'; label?: string }[] = [];
    let rest = line;
    while (rest.length > 0) {
      const m = EDGE_SPLIT_RE.exec(rest);
      if (!m || m.index === undefined) {
        parts.push(rest);
        break;
      }
      parts.push(rest.slice(0, m.index));
      operators.push({
        style: m[1] === '-.->' ? 'dashed' : 'solid',
        label: m[2]?.trim() || undefined,
      });
      rest = rest.slice(m.index + m[0].length);
    }

    if (parts.length === 1) {
      const single = parseNodeToken(parts[0]);
      if (single) upsertNode(single);
      continue;
    }

    for (let j = 0; j < parts.length - 1; j++) {
      const fromNode = parseNodeToken(parts[j]);
      const toNode = parseNodeToken(parts[j + 1]);
      if (!fromNode || !toNode) continue;
      upsertNode(fromNode);
      upsertNode(toNode);
      if (edges.length < MAX_EDGES) {
        edges.push({
          from: fromNode.id,
          to: toNode.id,
          label: operators[j].label,
          style: operators[j].style,
        });
      }
    }
  }

  if (nodeMap.size === 0) {
    return {
      ok: false,
      error: 'No valid nodes found. Try: flowchart TD\\n  A[Start] --> B{Decision}',
    };
  }

  return {
    ok: true,
    graph: {
      direction,
      nodes: Array.from(nodeMap.values()),
      edges,
    },
  };
}

/**
 * Convert a parsed MermaidGraph into editable Sketchflow elements with
 * layered auto-layout, centered labels, and bound arrows.
 */
export function mermaidGraphToElements(
  graph: MermaidGraph,
  originX = 0,
  originY = 0,
): SketchElement[] {
  const { direction, nodes, edges } = graph;
  const horizontal = direction === 'LR' || direction === 'RL';
  const reversed = direction === 'BT' || direction === 'RL';

  // Compute topological depth (rank) using BFS.
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const rank = new Map<string, number>();
  const queue = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id);
  if (queue.length === 0 && nodes.length > 0) queue.push(nodes[0].id);

  for (const id of queue) rank.set(id, 0);
  const visited = new Set<string>(queue);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currRank = rank.get(curr) ?? 0;
    for (const next of adj.get(curr) ?? []) {
      const candidate = currRank + 1;
      if (candidate > (rank.get(next) ?? -1) && candidate < nodes.length + 2) {
        rank.set(next, candidate);
      }
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  for (const n of nodes) {
    if (!rank.has(n.id)) rank.set(n.id, 0);
  }

  // Group nodes by layer.
  const layers = new Map<number, MermaidNode[]>();
  let maxRank = 0;
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0;
    if (r > maxRank) maxRank = r;
    const list = layers.get(r) ?? [];
    list.push(n);
    layers.set(r, list);
  }

  const layerGap = horizontal ? 240 : 165;
  const nodeGap = horizontal ? 150 : 210;

  const shapeById = new Map<string, SketchElement>();
  const labelElements: SketchElement[] = [];

  for (const [r, layerNodes] of layers.entries()) {
    const layerIdx = reversed ? maxRank - r : r;
    const span = (layerNodes.length - 1) * nodeGap;
    layerNodes.forEach((node, idx) => {
      const measured = estimateTextSize(node.label, 16, false, false);
      const baseW = Math.max(136, measured.width + 44);
      const baseH = node.shape === 'diamond' ? Math.max(92, measured.height + 54) : Math.max(64, measured.height + 34);
      const width = node.shape === 'diamond' ? Math.max(baseW, 152) : baseW;
      const height = baseH;

      const cx = horizontal ? layerIdx * layerGap : idx * nodeGap - span / 2;
      const cy = horizontal ? idx * nodeGap - span / 2 : layerIdx * layerGap;
      const palette = SHAPE_COLORS[node.shape];

      const shapeEl = createElement(
        node.shape,
        { x: originX + cx - width / 2, y: originY + cy - height / 2, width, height },
        {
          fillColor: palette.fill,
          strokeColor: palette.stroke,
          strokeWidth: 2,
          roughness: 0,
        },
      );
      shapeById.set(node.id, shapeEl);

      const textEl = createElement(
        'text',
        {
          x: originX + cx - measured.width / 2,
          y: originY + cy - measured.height / 2,
          width: measured.width,
          height: measured.height,
        },
        {
          text: node.label,
          fontSize: 16,
          strokeColor: '#1e1e1e',
          textAlign: 'center',
        },
      );
      labelElements.push(textEl);
    });
  }

  const arrowElements: SketchElement[] = [];
  for (const edge of edges) {
    const fromEl = shapeById.get(edge.from);
    const toEl = shapeById.get(edge.to);
    if (!fromEl || !toEl) continue;

    const start = boundAnchorPoint(fromEl, elementCenter(toEl), {
      from: elementCenter(toEl),
      strokeWidth: 2,
    });
    const end = boundAnchorPoint(toEl, elementCenter(fromEl), {
      from: elementCenter(fromEl),
      strokeWidth: 2,
      arrowTip: true,
    });
    const norm = normalizePoints([start.x, start.y, end.x, end.y]);

    const arrow = createElement(
      'arrow',
      { x: norm.offsetX, y: norm.offsetY, width: norm.width, height: norm.height },
      {
        strokeColor: '#495057',
        strokeWidth: 2,
        strokeStyle: edge.style,
        roughness: 0,
        points: norm.points,
        startBinding: { elementId: fromEl.id, focus: 0, gap: 0 },
        endBinding: { elementId: toEl.id, focus: 0, gap: 0 },
      },
    );
    arrowElements.push(arrow);

    if (edge.label) {
      const m = estimateTextSize(edge.label, 14, false, false);
      const midX = (start.x + end.x) / 2;
      const midY = (start.y + end.y) / 2;
      labelElements.push(
        createElement(
          'text',
          { x: midX - m.width / 2, y: midY - m.height / 2 - 12, width: m.width, height: m.height },
          { text: edge.label, fontSize: 14, strokeColor: '#495057', textAlign: 'center' },
        ),
      );
    }
  }

  return [...shapeById.values(), ...arrowElements, ...labelElements];
}

