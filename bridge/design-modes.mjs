export const designModes = [
  { id: 'interface', label: 'Interface Design', units: 'px', detail: 'balanced', symmetry: 'none', geometry: '2D interface', focus: ['UI elements', 'UI layout', 'UI purpose', 'UI style'],
    workflow: 'Define the UI elements, layout, purpose and visual style. Create a flat, front-facing interface with clear hierarchy, readable typography and consistent spacing. Use the creation canvas for screen designs and reference images.' },
  { id: 'architecture', label: 'Architecture Design', units: 'm', detail: 'detailed', symmetry: 'none', geometry: 'Axis-based building drawings', focus: ['Image evidence', 'Axis spacing', 'Wall and opening coordination'],
    workflow: 'For floor plans, recognize the source image first, establish orientation and scale evidence, then define axes and verified axis distances before drawing wall faces, doors and windows. Mark unreadable dimensions for review instead of inventing precision.' },
  { id: 'game', label: 'Game Design', units: 'm', detail: 'blockout', symmetry: 'auto', geometry: 'Modular mesh', focus: ['Readable silhouette', 'Reusable modules', 'Real-time geometry'],
    workflow: 'Block out silhouette and scale first. Separate reusable modules, use consistent origins, and keep geometric complexity economical. Add collision proxies or LODs only if requested and supported.' },
  { id: 'industrial', label: 'Industrial Design', units: 'mm', detail: 'detailed', symmetry: 'auto', geometry: 'Closed solids', focus: ['Precise dimensions', 'Assembly clearances', 'Functional edges'],
    workflow: 'Build main closed bodies, separate assembly parts, then add openings, fillets and functional features. Respect stated wall thicknesses and clearances; mark unprovided manufacturing values as assumptions.' },
  { id: 'fashion', label: 'Fashion Design', units: 'cm', detail: 'balanced', symmetry: 'bilateral', geometry: 'Garment panels', focus: ['Silhouette & drape', 'Seams & layers', 'Body clearance'],
    workflow: 'Establish garment silhouette and body clearance, then separate panels, layers and seams. Use connected mesh panels when available. Do not claim sewing-pattern validity or cloth simulation without executing the required tools.' },
  { id: 'character', label: 'Character Design', units: 'cm', detail: 'balanced', symmetry: 'bilateral', geometry: 'Articulated mesh', focus: ['Anatomical proportions', 'Joint placement', 'Expressive silhouette'],
    workflow: 'Establish major body proportions and articulation, then facial and secondary forms. Use clearly named body parts and a neutral pose unless specified otherwise. Create rigging or animation only when requested and supported.' },
  { id: 'biological', label: 'Biological Design', units: 'mm', detail: 'detailed', symmetry: 'auto', geometry: 'Organic structures', focus: ['Reference scale', 'Branching & repetition', 'Continuous forms'],
    workflow: 'Establish reference scale and primary organic structure, then branching, repeated elements and surface detail. Infer symmetry from the reference; do not impose bilateral symmetry on all organisms. Distinguish a visual model from a scientifically validated structure.' },
  { id: 'wearable', label: 'Wearable Design', units: 'mm', detail: 'detailed', symmetry: 'bilateral', geometry: 'Body-fit assembly', focus: ['Body fit & motion', 'Contact edges', 'Straps & fasteners'],
    workflow: 'Establish the body contact region and supplied measurements, then separate enclosure, support and fastening parts. Consider movement clearance, rounded contact edges and adjustable straps or closures. Identify assumed fit dimensions; do not claim verified comfort, fit or fabrication readiness.' },
];

// Keep legacy definitions for saved projects; temporarily remove their menu entries.
export const availableDesignModes = designModes.filter(mode => !['industrial', 'fashion', 'character', 'biological'].includes(mode.id));
export const isAvailableDesignMode = value => availableDesignModes.some(mode => mode.id === value);

export const designPresetOptions = {
  units: [{ value: 'mm', label: 'Millimeters (mm)' }, { value: 'cm', label: 'Centimeters (cm)' }, { value: 'm', label: 'Meters (m)' }],
  detail: [{ value: 'blockout', label: 'Blockout' }, { value: 'balanced', label: 'Balanced' }, { value: 'detailed', label: 'Detailed' }],
  symmetry: [{ value: 'auto', label: 'From reference' }, { value: 'bilateral', label: 'Bilateral' }, { value: 'radial', label: 'Radial' }, { value: 'none', label: 'Asymmetric' }],
};

// Local saved preferences may come from older app versions. Keep only known values.
export function readDesignPresetOverrides(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(designPresetOptions).flatMap(([key, options]) => options.some(option => option.value === value[key]) ? [[key, value[key]]] : []));
}

export function resolveDesignPreset(id, overrides = {}) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new Error('Invalid design preset');
  const clean = readDesignPresetOverrides(overrides);
  if (Object.keys(clean).length !== Object.keys(overrides).length) throw new Error('Invalid design preset option');
  if (id === undefined || id === '') {
    if (Object.keys(clean).length) throw new Error('A design preset requires a design mode');
    return undefined;
  }
  const mode = designModes.find(item => item.id === id);
  if (!mode) throw new Error('Unknown design mode');
  return { ...mode, ...clean };
}

export const isDesignMode = value => designModes.some(mode => mode.id === value);

export function designModePrompt(prompt, id, overrides) {
  const preset = resolveDesignPreset(id, overrides);
  if (!preset) return prompt;
  if (preset.id === 'interface') return `Design mode: Interface Design.
Create a 2D user interface, using pixels for screen dimensions and spacing.
Design priorities: UI elements; UI layout; UI purpose; UI style.
Workflow: ${preset.workflow}
Do not create 3D geometry, perspective renders, physical objects or CAD operations. Respect the user's explicit requirements and attached UI references.

${prompt}`;
  const detail = { blockout: 'Establish the silhouette and primary forms; defer minor detail.', balanced: 'Include primary and secondary features without unnecessary micro-detail.', detailed: 'Include relevant edges, seams, joints and fine features while keeping the model editable.' };
  const symmetry = { auto: 'Follow the user or reference; infer symmetry only when appropriate.', bilateral: 'Prefer bilateral symmetry for unspecified forms.', radial: 'Prefer radial repetition for unspecified forms.', none: 'Do not impose symmetry.' };
  return `Design mode: ${preset.label}.
Default working units: ${preset.units}. Use these only for dimensions without an explicit unit. Convert every tool argument to the tool's native units: Blender uses meters, BRep uses millimeters, and Rhino uses the queried document units. Never rescale an existing model or change document units merely because the mode changed.
Geometry preference: ${preset.geometry}. Adapt this to the selected engine's supported tools; a BRep engine must still create valid solids.
Detail: ${preset.detail}. ${detail[preset.detail]}
Symmetry: ${preset.symmetry}. ${symmetry[preset.symmetry]}
Design priorities: ${preset.focus.join('; ')}.
Workflow: ${preset.workflow}
The user's explicit dimensions, references, asymmetry and instructions override these defaults. Preserve unrelated existing geometry. Report assumptions and unsupported steps; these presets do not prove simulation, topology or manufacturing validation.

${prompt}`;
}
