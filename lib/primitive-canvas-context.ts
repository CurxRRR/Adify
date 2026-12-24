import type { ApplyEdit } from '@/components/primitive-inspector';
import type { BuildRecord, Model } from './primitive-model';

export type PrimitiveChatContext = {
  projectId: string;
  snapshotId: string;
  model: Model;
  build?: BuildRecord;
  draft?: boolean;
  showProposal?: (model: Model | null) => void;
  ids: string[];
  groupName?: string;
  groupId?: string;
  apply: ApplyEdit;
};
