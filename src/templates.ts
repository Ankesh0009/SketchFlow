import { boundAnchorPoint, elementCenter } from './binding';
import { createElement } from './elements';
import { normalizePoints } from './geometry';
import type { SketchElement } from './types';

export interface StarterTemplate {
  id: string;
  name: string;
  description: string;
  build: () => SketchElement[];
}

function connectArrow(from: SketchElement, to: SketchElement, strokeColor = '#495057'): SketchElement {
  const start = boundAnchorPoint(from, elementCenter(to), {
    from: elementCenter(to),
    strokeWidth: 2,
  });
  const end = boundAnchorPoint(to, elementCenter(from), {
    from: elementCenter(from),
    strokeWidth: 2,
    arrowTip: true,
  });
  const norm = normalizePoints([start.x, start.y, end.x, end.y]);
  return createElement(
    'arrow',
    { x: norm.offsetX, y: norm.offsetY, width: norm.width, height: norm.height },
    {
      strokeColor,
      strokeWidth: 2,
      roughness: 0,
      points: norm.points,
      startBinding: { elementId: from.id, focus: 0, gap: 0 },
      endBinding: { elementId: to.id, focus: 0, gap: 0 },
    },
  );
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'flowchart',
    name: 'Flowchart',
    description: 'Start, decision diamond, and two outcomes with bound arrows',
    build: () => {
      const start = createElement('ellipse', { x: 260, y: 80, width: 160, height: 64 }, { fillColor: '#a5d8ff', strokeColor: '#1971c2', roughness: 0 });
      const startLabel = createElement('text', { x: 312, y: 98, width: 70, height: 28 }, { text: 'Start', fontSize: 22, strokeColor: '#1e1e1e' });
      const decision = createElement('diamond', { x: 250, y: 210, width: 180, height: 120 }, { fillColor: '#ffec99', strokeColor: '#f08c00', roughness: 0 });
      const decLabel = createElement('text', { x: 300, y: 256, width: 90, height: 28 }, { text: 'Valid?', fontSize: 22, strokeColor: '#1e1e1e' });
      const yesBox = createElement('rectangle', { x: 100, y: 400, width: 170, height: 70 }, { fillColor: '#b2f2bb', strokeColor: '#2f9e44', roughness: 0 });
      const yesLabel = createElement('text', { x: 145, y: 422, width: 90, height: 28 }, { text: 'Publish', fontSize: 22, strokeColor: '#1e1e1e' });
      const noBox = createElement('rectangle', { x: 410, y: 400, width: 170, height: 70 }, { fillColor: '#ffc9c9', strokeColor: '#e03131', roughness: 0 });
      const noLabel = createElement('text', { x: 462, y: 422, width: 80, height: 28 }, { text: 'Retry', fontSize: 22, strokeColor: '#1e1e1e' });

      return [
        start,
        startLabel,
        decision,
        decLabel,
        yesBox,
        yesLabel,
        noBox,
        noLabel,
        connectArrow(start, decision),
        connectArrow(decision, yesBox, '#2f9e44'),
        connectArrow(decision, noBox, '#e03131'),
      ];
    },
  },
  {
    id: 'architecture',
    name: 'System Architecture',
    description: 'Client, API Gateway, Service, and Database diagram',
    build: () => {
      const client = createElement('rectangle', { x: 80, y: 220, width: 150, height: 80 }, { fillColor: '#e9ecef', strokeColor: '#495057', roughness: 0 });
      const clientTxt = createElement('text', { x: 112, y: 247, width: 90, height: 28 }, { text: 'Web App', fontSize: 20, strokeColor: '#1e1e1e' });
      const gateway = createElement('rectangle', { x: 310, y: 220, width: 160, height: 80 }, { fillColor: '#a5d8ff', strokeColor: '#1971c2', roughness: 0 });
      const gwTxt = createElement('text', { x: 332, y: 247, width: 120, height: 28 }, { text: 'API Gateway', fontSize: 20, strokeColor: '#1e1e1e' });
      const service = createElement('rectangle', { x: 550, y: 120, width: 160, height: 80 }, { fillColor: '#d0bfff', strokeColor: '#7048e8', roughness: 0 });
      const svcTxt = createElement('text', { x: 578, y: 147, width: 110, height: 28 }, { text: 'Core API', fontSize: 20, strokeColor: '#1e1e1e' });
      const ws = createElement('rectangle', { x: 550, y: 310, width: 160, height: 80 }, { fillColor: '#b2f2bb', strokeColor: '#2f9e44', roughness: 0 });
      const wsTxt = createElement('text', { x: 578, y: 337, width: 110, height: 28 }, { text: 'WS Relay', fontSize: 20, strokeColor: '#1e1e1e' });
      const db = createElement('ellipse', { x: 790, y: 210, width: 140, height: 96 }, { fillColor: '#ffec99', strokeColor: '#f08c00', roughness: 0 });
      const dbTxt = createElement('text', { x: 822, y: 245, width: 90, height: 28 }, { text: 'Database', fontSize: 20, strokeColor: '#1e1e1e' });

      return [
        client,
        clientTxt,
        gateway,
        gwTxt,
        service,
        svcTxt,
        ws,
        wsTxt,
        db,
        dbTxt,
        connectArrow(client, gateway),
        connectArrow(gateway, service),
        connectArrow(gateway, ws),
        connectArrow(service, db),
        connectArrow(ws, db),
      ];
    },
  },
  {
    id: 'kanban',
    name: 'Kanban Board',
    description: 'Three frames with starter sticky notes',
    build: () => {
      const f1 = createElement('frame', { x: 80, y: 100, width: 250, height: 420 }, { label: 'To Do', roughness: 0 });
      const f2 = createElement('frame', { x: 360, y: 100, width: 250, height: 420 }, { label: 'In Progress', roughness: 0 });
      const f3 = createElement('frame', { x: 640, y: 100, width: 250, height: 420 }, { label: 'Done', roughness: 0 });

      const s1 = createElement('sticky', { x: 110, y: 150, width: 190, height: 110 }, { fillColor: '#ffec99', text: 'Draft user flows', fontSize: 16, frameId: f1.id });
      const s2 = createElement('sticky', { x: 110, y: 280, width: 190, height: 110 }, { fillColor: '#ffc9c9', text: 'Review edge cases', fontSize: 16, frameId: f1.id });
      const s3 = createElement('sticky', { x: 390, y: 150, width: 190, height: 110 }, { fillColor: '#a5d8ff', text: 'Build Stage 2 tools', fontSize: 16, frameId: f2.id });
      const s4 = createElement('sticky', { x: 670, y: 150, width: 190, height: 110 }, { fillColor: '#b2f2bb', text: 'Core canvas live', fontSize: 16, frameId: f3.id });

      return [f1, f2, f3, s1, s2, s3, s4];
    },
  },
  {
    id: 'brainstorm',
    name: 'Brainstorm Map',
    description: 'Central idea surrounded by colorful sticky notes',
    build: () => {
      const center = createElement('ellipse', { x: 340, y: 210, width: 200, height: 110 }, { fillColor: '#d0bfff', strokeColor: '#7048e8', roughness: 0 });
      const centerTxt = createElement('text', { x: 382, y: 252, width: 130, height: 28 }, { text: 'Big Idea', fontSize: 22, strokeColor: '#1e1e1e' });

      const n1 = createElement('sticky', { x: 100, y: 80, width: 170, height: 100 }, { fillColor: '#ffec99', text: 'Who is it for?', fontSize: 16 });
      const n2 = createElement('sticky', { x: 610, y: 80, width: 170, height: 100 }, { fillColor: '#a5d8ff', text: 'Key differentiator', fontSize: 16 });
      const n3 = createElement('sticky', { x: 100, y: 360, width: 170, height: 100 }, { fillColor: '#b2f2bb', text: 'Fastest MVP path', fontSize: 16 });
      const n4 = createElement('sticky', { x: 610, y: 360, width: 170, height: 100 }, { fillColor: '#ffc9c9', text: 'Biggest risk', fontSize: 16 });

      return [
        n1,
        n2,
        n3,
        n4,
        center,
        centerTxt,
        connectArrow(center, n1, '#7048e8'),
        connectArrow(center, n2, '#7048e8'),
        connectArrow(center, n3, '#7048e8'),
        connectArrow(center, n4, '#7048e8'),
      ];
    },
  },
];

