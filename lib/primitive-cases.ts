import type { Project } from './primitive-model.ts';
import type { ReferenceFeatures } from './primitive-reference.ts';
import { makePumpProject } from './industrial-pump.ts';
import { makeRadialProject } from './radial-engine.ts';

export type PrimitiveCase = {
  id: string;
  category: string;
  name: string;
  subtitle: string;
  cover: string;
  video: string;
  captions?: string;
  secondsPerStep: number;
  project: Project;
  references?: Record<string, ReferenceFeatures>;
};

function example(
  id: string,
  project: Project,
  subtitle: string,
): PrimitiveCase {
  return {
    id,
    project,
    name: project.snapshots.at(-1)!.model.name,
    category: '工业装配',
    subtitle,
    secondsPerStep: 3,
    cover: './primitive-cases/' + id + '.jpg',
    video: './primitive-cases/' + id + '.mp4',
    captions: './primitive-cases/' + id + '.vtt',
  };
}
export const pumpCase = example(
  'pump',
  makePumpProject(),
  '四级离心泵与驱动电机。切换「内构」查看后弯叶轮、滚动轴承、联轴器与定子绕组。',
);
export const radialCase = example(
  'r9',
  makeRadialProject(),
  '从曲轴箱到九组气缸、弯管和下轴。联动缸筒外径、散热片和管箍，推演装配顺序。',
);
export const primitiveCases: PrimitiveCase[] = [pumpCase, radialCase];
