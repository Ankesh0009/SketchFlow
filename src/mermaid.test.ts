import { describe, expect, it } from 'vitest';
import { mermaidGraphToElements, parseMermaid } from './mermaid';

describe('mermaid', () => {
  it('parses flowchart direction, shapes, chained edges, and labels', () => {
    const input = `
      %% comment
      flowchart LR
        A[Start] --> B{Valid?} -->|Yes| C((Done))
        B -.-> D(Retry)
    `;
    const res = parseMermaid(input);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.graph.direction).toBe('LR');
    expect(res.graph.nodes.map((n) => n.shape)).toEqual([
      'rectangle',
      'diamond',
      'ellipse',
      'ellipse',
    ]);
    expect(res.graph.edges).toHaveLength(3);
    expect(res.graph.edges[1].label).toBe('Yes');
    expect(res.graph.edges[2].style).toBe('dashed');
  });

  it('generates editable shapes and bound arrows', () => {
    const res = parseMermaid('flowchart TD\n  A[One] --> B[Two]');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const elements = mermaidGraphToElements(res.graph, 100, 100);
    const shapes = elements.filter((e) => e.type === 'rectangle');
    const arrows = elements.filter((e) => e.type === 'arrow');
    const labels = elements.filter((e) => e.type === 'text');

    expect(shapes).toHaveLength(2);
    expect(arrows).toHaveLength(1);
    expect(labels).toHaveLength(2);
    expect(arrows[0].startBinding?.elementId).toBe(shapes[0].id);
    expect(arrows[0].endBinding?.elementId).toBe(shapes[1].id);
  });

  it('rejects empty or invalid input cleanly', () => {
    expect(parseMermaid('').ok).toBe(false);
    expect(parseMermaid('%%% only comments').ok).toBe(false);
  });
});

