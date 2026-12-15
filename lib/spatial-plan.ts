export type SpatialRect = { x: number; y: number; width: number; depth: number };
export type SpatialPlan = {
  title: string;
  summary: string;
  floors: { id: string; name: string; elevation: number; height: number; footprint: SpatialRect[] }[];
  blocks: (SpatialRect & { id: string; floorId: string; name: string; function: 'living' | 'sleeping' | 'service' | 'circulation' | 'outdoor' })[];
  relations: { from: string; to: string; kind: 'adjacent' | 'connected' | 'vertical'; label: string }[];
  constraints: string[];
};
export type SpatialState = { status: 'pending' | 'planning' | 'ready' | 'not-applicable' | 'error'; plan?: SpatialPlan; message?: string };
