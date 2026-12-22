import { useState } from 'react';
import { FILL_COLORS, FONT_OPTIONS, FONT_SIZES, STROKE_COLORS, STROKE_WIDTHS } from '../elements';
import { useBoard } from '../store';
import type { ElementStyle, Roughness, StrokeStyle, TextAlign, TextAnimation } from '../types';

const DRAWING_TOOLS = new Set([
  'rectangle',
  'ellipse',
  'diamond',
  'line',
  'arrow',
  'freedraw',
  'text',
  'sticky',
  'frame',
]);

const STROKE_STYLE_OPTIONS: { value: StrokeStyle; label: string; dash?: string }[] = [
  { value: 'solid', label: 'Solid stroke' },
  { value: 'dashed', label: 'Dashed stroke', dash: '4 3' },
  { value: 'dotted', label: 'Dotted stroke', dash: '1.5 2.5' },
];

const ROUGHNESS_OPTIONS: { value: Roughness; label: string; title: string }[] = [
  { value: 0, label: 'Clean', title: 'Clean geometric' },
  { value: 1, label: 'Sketch', title: 'Hand-drawn sketch style' },
];

const ALIGN_OPTIONS: { value: TextAlign; label: string; icon: React.ReactNode }[] = [
  {
    value: 'left',
    label: 'Align left',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 6h16M4 12h10M4 18h14" />
      </svg>
    ),
  },
  {
    value: 'center',
    label: 'Align center',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 6h16M7 12h10M5 18h14" />
      </svg>
    ),
  },
  {
    value: 'right',
    label: 'Align right',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="M4 6h16M10 12h10M6 18h14" />
      </svg>
    ),
  },
];

const LASER_COLORS = ['#fa5252', '#fd7e14', '#fab005', '#40c057', '#339af0', '#e64980'] as const;
const LASER_SIZES = [
  { value: 4, label: 'Thin' },
  { value: 7, label: 'Med' },
  { value: 11, label: 'Thick' },
] as const;
const LASER_FADES = [
  { value: 350, label: 'Fast' },
  { value: 650, label: 'Normal' },
  { value: 1000, label: 'Slow' },
] as const;

const ERASER_SIZES = [
  { value: 10, label: 'Small' },
  { value: 16, label: 'Med' },
  { value: 26, label: 'Large' },
] as const;

function GearIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
    </svg>
  );
}

function PanelHeader({ title, onMinimize }: { title: string; onMinimize: () => void }) {
  return (
    <div className="panel-header">
      <span className="panel-title">{title}</span>
      <button
        type="button"
        className="panel-min-btn"
        aria-label="Minimize settings panel"
        title="Minimize"
        onClick={onMinimize}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M5 12h14" />
        </svg>
      </button>
    </div>
  );
}

function MorphShell({
  label,
  isOpen,
  onOpen,
  children,
}: {
  label: string;
  isOpen: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  return (
    <aside
      className={`panel-morph ${isOpen ? 'is-open' : 'is-collapsed'}`}
      aria-label={label}
    >
      <button
        type="button"
        className="panel-morph-gear"
        aria-label={`Open ${label}`}
        title={label}
        tabIndex={isOpen ? -1 : 0}
        onClick={onOpen}
      >
        <GearIcon />
      </button>
      <div className="panel-morph-body" aria-hidden={!isOpen} inert={!isOpen ? true : undefined}>
        {children}
      </div>
    </aside>
  );
}

export function StylePanel() {
  const tool = useBoard((s) => s.tool);
  const selectedIds = useBoard((s) => s.selectedIds);
  const elements = useBoard((s) => s.elements);
  const defaultStyle = useBoard((s) => s.defaultStyle);
  const applyStyle = useBoard((s) => s.applyStyle);
  const laserSettings = useBoard((s) => s.laserSettings);
  const setLaserSettings = useBoard((s) => s.setLaserSettings);
  const eraserSettings = useBoard((s) => s.eraserSettings);
  const setEraserSettings = useBoard((s) => s.setEraserSettings);

  // Laser & Eraser start minimized (icon only); other tools start expanded (can be minimized).
  const [utilityOpen, setUtilityOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);

  if (tool === 'eraser') {
    return (
      <MorphShell
        label="Eraser settings"
        isOpen={utilityOpen}
        onOpen={() => setUtilityOpen(true)}
      >
        <PanelHeader title="Eraser" onMinimize={() => setUtilityOpen(false)} />
        <section className="style-group">
          <span className="style-label">Eraser size</span>
          <div className="segmented-row">
            {ERASER_SIZES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="seg-button seg-text"
                aria-label={`Eraser size ${opt.label}`}
                aria-pressed={eraserSettings.size === opt.value}
                onClick={() => setEraserSettings({ size: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section className="style-group">
          <div className="style-label-row">
            <span className="style-label">Confirm alert</span>
            <button
              type="button"
              className="seg-button seg-text"
              style={{ width: 58, height: 26 }}
              aria-label="Toggle erase confirmation"
              aria-pressed={eraserSettings.confirmBeforeErase}
              onClick={() =>
                setEraserSettings({ confirmBeforeErase: !eraserSettings.confirmBeforeErase })
              }
            >
              {eraserSettings.confirmBeforeErase ? 'On' : 'Off'}
            </button>
          </div>
        </section>

        <section className="style-group">
          <div className="style-label-row">
            <span className="style-label">Auto select</span>
            <button
              type="button"
              className="seg-button seg-text"
              style={{ width: 58, height: 26 }}
              aria-label="Toggle auto switch to select"
              aria-pressed={eraserSettings.autoSelectAfterErase}
              onClick={() =>
                setEraserSettings({ autoSelectAfterErase: !eraserSettings.autoSelectAfterErase })
              }
            >
              {eraserSettings.autoSelectAfterErase ? 'On' : 'Off'}
            </button>
          </div>
        </section>
      </MorphShell>
    );
  }

  if (tool === 'laser') {
    return (
      <MorphShell
        label="Laser pointer settings"
        isOpen={utilityOpen}
        onOpen={() => setUtilityOpen(true)}
      >
        <PanelHeader title="Laser" onMinimize={() => setUtilityOpen(false)} />
        <section className="style-group">
          <span className="style-label">Laser color</span>
          <div className="swatch-row">
            {LASER_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className="swatch"
                style={{ backgroundColor: color }}
                aria-label={`Laser color ${color}`}
                aria-pressed={laserSettings.color === color}
                onClick={() => setLaserSettings({ color })}
              />
            ))}
          </div>
        </section>

        <section className="style-group">
          <span className="style-label">Trail size</span>
          <div className="segmented-row">
            {LASER_SIZES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="seg-button seg-text"
                aria-label={`Laser trail ${opt.label}`}
                aria-pressed={laserSettings.size === opt.value}
                onClick={() => setLaserSettings({ size: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section className="style-group">
          <span className="style-label">Fade speed</span>
          <div className="segmented-row">
            {LASER_FADES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="seg-button seg-text"
                aria-label={`Laser fade ${opt.label}`}
                aria-pressed={laserSettings.fadeMs === opt.value}
                onClick={() => setLaserSettings({ fadeMs: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section className="style-group">
          <div className="style-label-row">
            <span className="style-label">Glow effect</span>
            <button
              type="button"
              className="seg-button seg-text"
              style={{ width: 58, height: 26 }}
              aria-label="Toggle laser glow"
              aria-pressed={laserSettings.glow}
              onClick={() => setLaserSettings({ glow: !laserSettings.glow })}
            >
              {laserSettings.glow ? 'On' : 'Off'}
            </button>
          </div>
        </section>
      </MorphShell>
    );
  }

  if (tool === 'hand') return null;

  const selectedElements = selectedIds
    .map((id) => elements[id])
    .filter((el) => el && !el.isDeleted);

  const hasSelection = selectedElements.length > 0;
  const visible = hasSelection || DRAWING_TOOLS.has(tool);
  if (!visible) return null;

  const active: ElementStyle = hasSelection
    ? {
        strokeColor: selectedElements[0].strokeColor,
        fillColor: selectedElements[0].fillColor,
        strokeWidth: selectedElements[0].strokeWidth,
        strokeStyle: selectedElements[0].strokeStyle,
        opacity: selectedElements[0].opacity,
        roughness: selectedElements[0].roughness,
        fontSize: selectedElements[0].fontSize,
        fontFamily: selectedElements[0].fontFamily ?? 'sans',
        fontBold: Boolean(selectedElements[0].fontBold),
        fontItalic: Boolean(selectedElements[0].fontItalic),
        fontUnderline: Boolean(selectedElements[0].fontUnderline),
        textAlign: selectedElements[0].textAlign ?? 'left',
        textAnimation: selectedElements[0].textAnimation ?? 'none',
      }
    : defaultStyle;

  // Logical visibility: only show controls that actually affect the active tool/selection.
  const activeTypes = hasSelection ? new Set(selectedElements.map((el) => el.type)) : new Set([tool]);

  const onlyImages = hasSelection && activeTypes.size === 1 && activeTypes.has('image');
  const hasText = activeTypes.has('text') || activeTypes.has('sticky');
  const hasShapeStroke =
    activeTypes.has('rectangle') ||
    activeTypes.has('ellipse') ||
    activeTypes.has('diamond') ||
    activeTypes.has('line') ||
    activeTypes.has('arrow') ||
    activeTypes.has('freedraw') ||
    activeTypes.has('frame');
  const hasColor = hasShapeStroke || activeTypes.has('text');
  const hasFill =
    activeTypes.has('rectangle') ||
    activeTypes.has('ellipse') ||
    activeTypes.has('diamond') ||
    activeTypes.has('sticky') ||
    activeTypes.has('frame');
  const hasRoughness =
    activeTypes.has('rectangle') ||
    activeTypes.has('ellipse') ||
    activeTypes.has('diamond') ||
    activeTypes.has('line') ||
    activeTypes.has('arrow');

  const canGroup = selectedElements.length >= 2;
  const canUngroup = selectedElements.some((el) => el.groupIds && el.groupIds.length > 0);

  return (
    <MorphShell
      label="Style controls"
      isOpen={!minimized}
      onOpen={() => setMinimized(false)}
    >
      <PanelHeader title="Style" onMinimize={() => setMinimized(true)} />
      {hasColor && !onlyImages && (
        <section className="style-group">
          <span className="style-label">{hasText && !hasShapeStroke ? 'Color' : 'Stroke'}</span>
          <div className="swatch-row">
            {STROKE_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className="swatch"
                style={{ backgroundColor: color }}
                aria-label={`Color ${color}`}
                aria-pressed={active.strokeColor === color}
                onClick={() => applyStyle({ strokeColor: color })}
              />
            ))}
          </div>
        </section>
      )}

      {hasFill && (
        <section className="style-group">
          <span className="style-label">Background</span>
          <div className="swatch-row">
            {FILL_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className={`swatch ${color === 'transparent' ? 'swatch-transparent' : ''}`}
                style={{ backgroundColor: color === 'transparent' ? undefined : color }}
                aria-label={color === 'transparent' ? 'Transparent fill' : `Fill color ${color}`}
                aria-pressed={active.fillColor === color}
                onClick={() => applyStyle({ fillColor: color })}
              />
            ))}
          </div>
        </section>
      )}

      {hasShapeStroke && (
        <>
          <section className="style-group">
            <span className="style-label">Stroke width</span>
            <div className="segmented-row">
              {STROKE_WIDTHS.map((width) => (
                <button
                  key={width}
                  type="button"
                  className="seg-button"
                  aria-label={`Stroke width ${width}px`}
                  aria-pressed={active.strokeWidth === width}
                  onClick={() => applyStyle({ strokeWidth: width })}
                >
                  <span className="width-line" style={{ height: `${width}px` }} />
                </button>
              ))}
            </div>
          </section>

          <section className="style-group">
            <span className="style-label">Stroke style</span>
            <div className="segmented-row">
              {STROKE_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="seg-button"
                  aria-label={opt.label}
                  aria-pressed={active.strokeStyle === opt.value}
                  onClick={() => applyStyle({ strokeStyle: opt.value })}
                >
                  <svg width="24" height="10" viewBox="0 0 24 10" aria-hidden="true">
                    <line
                      x1="2"
                      y1="5"
                      x2="22"
                      y2="5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeDasharray={opt.dash}
                    />
                  </svg>
                </button>
              ))}
            </div>
          </section>
        </>
      )}

      {hasRoughness && (
        <section className="style-group">
          <span className="style-label">Style</span>
          <div className="segmented-row segmented-row-2">
            {ROUGHNESS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className="seg-button seg-text"
                title={opt.title}
                aria-label={opt.title}
                aria-pressed={active.roughness === opt.value || (opt.value === 1 && active.roughness === 2)}
                onClick={() => applyStyle({ roughness: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {hasText && (
        <>
          <section className="style-group">
            <span className="style-label">Font</span>
            <div className="segmented-row segmented-row-4">
              {FONT_OPTIONS.map((font) => (
                <button
                  key={font.value}
                  type="button"
                  className="seg-button seg-text"
                  aria-label={`Font ${font.label}`}
                  aria-pressed={active.fontFamily === font.value}
                  onClick={() => applyStyle({ fontFamily: font.value })}
                >
                  {font.label}
                </button>
              ))}
            </div>
          </section>

          <section className="style-group">
            <span className="style-label">Size & Format</span>
            <div className="segmented-row">
              {FONT_SIZES.map((fs, i) => (
                <button
                  key={fs}
                  type="button"
                  className="seg-button seg-text"
                  aria-label={`Font size ${fs}px`}
                  aria-pressed={active.fontSize === fs}
                  onClick={() => applyStyle({ fontSize: fs })}
                >
                  {['S', 'M', 'L'][i]}
                </button>
              ))}
            </div>
            <div className="segmented-row segmented-row-6">
              <button
                type="button"
                className="seg-button seg-text"
                style={{ fontWeight: 700 }}
                aria-label="Bold text"
                title="Bold"
                aria-pressed={active.fontBold}
                onClick={() => applyStyle({ fontBold: !active.fontBold })}
              >
                B
              </button>
              <button
                type="button"
                className="seg-button seg-text"
                style={{ fontStyle: 'italic' }}
                aria-label="Italic text"
                title="Italic"
                aria-pressed={active.fontItalic}
                onClick={() => applyStyle({ fontItalic: !active.fontItalic })}
              >
                I
              </button>
              <button
                type="button"
                className="seg-button seg-text"
                style={{ textDecoration: 'underline' }}
                aria-label="Underline text"
                title="Underline"
                aria-pressed={active.fontUnderline}
                onClick={() => applyStyle({ fontUnderline: !active.fontUnderline })}
              >
                U
              </button>
              {ALIGN_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="seg-button"
                  aria-label={opt.label}
                  title={opt.label}
                  aria-pressed={active.textAlign === opt.value}
                  onClick={() => applyStyle({ textAlign: opt.value })}
                >
                  {opt.icon}
                </button>
              ))}
            </div>
          </section>

          {activeTypes.has('text') && (
            <section className="style-group">
              <div className="style-label-row">
                <label className="style-label" htmlFor="text-motion-select">
                  Animation
                </label>
                <select
                  id="text-motion-select"
                  className="compact-select"
                  value={active.textAnimation}
                  onChange={(e) => applyStyle({ textAnimation: e.target.value as TextAnimation })}
                >
                  <option value="none">None</option>
                  <option value="fade">Fade</option>
                  <option value="float">Float</option>
                  <option value="typewriter">Typewriter</option>
                </select>
              </div>
            </section>
          )}
        </>
      )}

      <section className="style-group">
        <div className="style-label-row">
          <label className="style-label" htmlFor="opacity-slider">
            Opacity
          </label>
          <span className="style-value">{active.opacity}%</span>
        </div>
        <input
          id="opacity-slider"
          type="range"
          min={10}
          max={100}
          step={5}
          value={active.opacity}
          aria-label="Opacity"
          onChange={(e) => applyStyle({ opacity: Number(e.target.value) })}
          className="opacity-slider"
        />
      </section>

      {hasSelection && (
        <section className="style-group style-actions">
          <span className="style-label">Actions</span>
          <div className="action-row">
            <button
              type="button"
              className="action-button"
              aria-label="Duplicate selected"
              title="Duplicate (Ctrl+D)"
              onClick={() => useBoard.getState().duplicateSelected()}
            >
              Copy
            </button>
            <button
              type="button"
              className="action-button"
              aria-label="Bring to front"
              title="Bring to front (Ctrl+])"
              onClick={() => useBoard.getState().bringToFront()}
            >
              Front
            </button>
            <button
              type="button"
              className="action-button"
              aria-label="Send to back"
              title="Send to back (Ctrl+[)"
              onClick={() => useBoard.getState().sendToBack()}
            >
              Back
            </button>
          </div>
          {(canGroup || canUngroup) && (
            <div className="action-row action-row-2">
              <button
                type="button"
                className="action-button"
                disabled={!canGroup}
                aria-label="Group selected"
                title="Group (Ctrl+G)"
                onClick={() => useBoard.getState().groupSelected()}
              >
                Group
              </button>
              <button
                type="button"
                className="action-button"
                disabled={!canUngroup}
                aria-label="Ungroup selected"
                title="Ungroup (Ctrl+Shift+G)"
                onClick={() => useBoard.getState().ungroupSelected()}
              >
                Ungroup
              </button>
            </div>
          )}
        </section>
      )}
    </MorphShell>
  );
}
