export type LayoutMode = 'point' | 'surface' | 'volume';
export type WorkStage = 'research' | 'design' | 'refine';
export type GeometryDepth = 'concept' | 'structure' | 'detail';
export type DomainTag = '建筑' | '机械' | '生物';

export type ProjectObject = {
  id: string;
  name: string;
  kind: string;
  domains: DomainTag[];
  parentId?: string;
  description: string;
  parameters: Array<{ label: string; value: string }>;
};

export type TaskKind = 'analyze' | 'layout' | 'compare' | 'refine';
export type TaskState = 'idle' | 'running' | 'preview';

export type WorkbenchState = {
  layout: LayoutMode;
  stage: WorkStage;
  depth: GeometryDepth;
  domains: DomainTag[];
  selectedObjectId: string;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  stagePanelOpen: boolean;
  showGrid: boolean;
  showAxes: boolean;
  complexity: number;
  displayQuality: 'standard' | 'high';
  saved: boolean;
};
