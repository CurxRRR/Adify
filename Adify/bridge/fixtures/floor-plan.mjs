export function floorPlanFixture() {
  const evidence = (id, kind, text) => ({ id, kind, text, printedValue: kind === 'printed-dimension' ? Number(text) : null, imageIndex: 0, bounds: [0.1, 0.1, 0.9, 0.9] });
  const wall = (id, start, end) => ({ id, role: 'exterior', start, end, thickness: 0.2, confidence: 'confirmed', evidence: 'printed solid wall', evidenceIds: [`E_${id}`] });
  return {
    version: 2, sourceUnit: 'mm', coordinateBasis: 'wall-centerline',
    orientation: { rotationDegrees: 0, originDescription: 'lower-left outer face', north: 'unknown' },
    scale: { status: 'confirmed', overallWidth: 4, overallDepth: 3, evidence: ['4000', '3000'] },
    axes: {
      x: [{ id: 'X1', coordinate: 0.1, confidence: 'confirmed' }, { id: 'X2', coordinate: 3.9, spacingFromPrevious: 3.8, confidence: 'confirmed' }],
      y: [{ id: 'Y1', coordinate: 0.1, confidence: 'confirmed' }, { id: 'Y2', coordinate: 2.9, spacingFromPrevious: 2.8, confidence: 'confirmed' }],
    },
    walls: [wall('S', [0.1, 0.1], [3.9, 0.1]), wall('E', [3.9, 0.1], [3.9, 2.9]), wall('N', [3.9, 2.9], [0.1, 2.9]), wall('W', [0.1, 2.9], [0.1, 0.1])],
    openings: [{ id: 'D1', type: 'door', hostWallId: 'S', width: 0.8, offsetFromWallStart: 1, hingeAt: 'start', opensTo: 'left', confidence: 'confirmed', evidenceIds: ['E_D1'] }],
    evidence: [...['S', 'E', 'N', 'W'].map(id => evidence(`E_${id}`, 'printed-wall', 'solid wall')), evidence('E_D1', 'printed-opening', 'visible door'), evidence('E_DX', 'printed-dimension', '4000'), evidence('E_DY', 'printed-dimension', '3000'), evidence('E_B1', 'dashed-overhead', 'H300')],
    elements: [{ id: 'B1', kind: 'overhead', start: [2, 0.2], end: [2, 2.8], confidence: 'confirmed', evidenceIds: ['E_B1'], label: 'H300' }],
    regions: [{ id: 'R1', kind: 'room', label: 'main room', boundaryIds: ['S', 'E', 'N', 'W'], evidenceIds: ['E_S', 'E_N'] }],
    dimensions: [
      { id: 'DX', direction: 'x', side: 'bottom', kind: 'overall', basis: 'outer-face', start: [0, 0], end: [4, 0], value: 4, confidence: 'confirmed', evidenceIds: ['E_DX'] },
      { id: 'DY', direction: 'y', side: 'left', kind: 'overall', basis: 'outer-face', start: [0, 0], end: [0, 3], value: 3, confidence: 'confirmed', evidenceIds: ['E_DY'] },
    ],
    dimensionChains: [], assumptions: [], reviewItems: [],
  };
}

export const passingVisualReview = () => ({ checks: { dimensions: 'pass', outline: 'pass', regions: 'pass', semantics: 'pass', openings: 'pass', sourceCoverage: 'pass' }, issues: [], warnings: [] });
