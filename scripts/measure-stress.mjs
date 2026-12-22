import { chromium } from '@playwright/test';

const URL = process.env.STRESS_URL ?? 'http://localhost:5173/?stress=1000';

async function shapeCount(page) {
  return page.evaluate(() => {
    const stage = window.Konva?.stages?.[0];
    if (!stage) return 0;
    return stage.find((node) => Boolean(node.id())).length;
  });
}

async function startFrameCounter(page) {
  await page.evaluate(() => {
    window.__perf = { frames: 0, running: true, longTasks: [] };
    const tick = () => {
      if (!window.__perf.running) return;
      window.__perf.frames += 1;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    try {
      window.__perf.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__perf.longTasks.push(Math.round(entry.duration));
        }
      });
      window.__perf.observer.observe({ type: 'longtask', buffered: false });
    } catch {
      // Long-task observer is not available in every environment.
    }
  });
}

async function stopFrameCounter(page, elapsedMs) {
  return page.evaluate((ms) => {
    window.__perf.running = false;
    window.__perf.observer?.disconnect();
    const frames = window.__perf.frames;
    return {
      frames,
      elapsedMs: ms,
      fps: Number(((frames / ms) * 1000).toFixed(1)),
      longTasks: window.__perf.longTasks,
    };
  }, elapsedMs);
}

async function measureInteraction(page, durationMs, run) {
  await startFrameCounter(page);
  const start = Date.now();
  await run();
  const elapsed = Math.max(1, Date.now() - start);
  const waitLeft = durationMs - elapsed;
  if (waitLeft > 0) await page.waitForTimeout(waitLeft);
  return stopFrameCounter(page, Date.now() - start);
}

async function drag(page, from, to, steps = 24) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

const navStart = Date.now();
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.canvas-host canvas');
await page.waitForFunction(() => {
  const stage = window.Konva?.stages?.[0];
  return Boolean(stage && stage.find((node) => Boolean(node.id())).length >= 50);
});
const initialRenderMs = Date.now() - navStart;
const renderedShapes = await shapeCount(page);

const pan = await measureInteraction(page, 2000, async () => {
  await page.keyboard.press('h');
  await drag(page, { x: 640, y: 400 }, { x: 420, y: 280 }, 40);
  await drag(page, { x: 420, y: 280 }, { x: 700, y: 460 }, 40);
});

await page.keyboard.press('v');
const firstShape = await page.evaluate(() => {
  const stage = window.Konva.stages[0];
  const node = stage.find((n) => Boolean(n.id()))[0];
  const rect = node.getClientRect();
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
});

await page.mouse.click(firstShape.x, firstShape.y);
const dragOne = await measureInteraction(page, 1500, async () => {
  await drag(page, firstShape, { x: firstShape.x + 80, y: firstShape.y + 40 }, 30);
});

const selectAllStart = Date.now();
await page.keyboard.press('Control+a');
await page.waitForFunction(() => {
  const live = document.querySelector('.sr-only[aria-live="polite"]');
  return Boolean(live && /1000 selected/.test(live.textContent ?? ''));
});
const selectAllMs = Date.now() - selectAllStart;
const selectedCount = await page.evaluate(() => {
  const live = document.querySelector('.sr-only[aria-live="polite"]');
  return live?.textContent ?? '';
});

const largeDrag = await measureInteraction(page, 1500, async () => {
  await drag(page, firstShape, { x: firstShape.x + 60, y: firstShape.y + 30 }, 24);
});

await page.keyboard.press('Escape');
await page.keyboard.press('p');
const draw = await measureInteraction(page, 1500, async () => {
  await page.mouse.move(300, 220);
  await page.mouse.down();
  for (let i = 0; i < 40; i++) {
    await page.mouse.move(300 + i * 12, 220 + Math.sin(i / 3) * 40);
  }
  await page.mouse.up();
});

const result = {
  url: URL,
  measuredAt: new Date().toISOString(),
  initialRenderMs,
  renderedShapes,
  pan,
  dragOne,
  selectAllMs,
  selectedCount,
  largeSelectionDrag: largeDrag,
  draw,
};

console.log(JSON.stringify(result, null, 2));
await browser.close();
