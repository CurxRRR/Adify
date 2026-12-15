type JobResult = { id?: string; status?: string; code?: string; modelFile?: string; executedCount?: number };

export function assertJobCompleted(job: JobResult) {
  if (job.status === 'staged') {
    throw new Error('当前后台是旧版：任务仅进入队列，尚未建模。请关闭旧窗口并重新打开Adify。');
  }
  if (!job.id || !((job.status === 'executed' && (job.executedCount || 0) > 0) || (job.status === 'built' && job.modelFile) || (job.status === 'planned' && job.code?.trim()))) {
    throw new Error('后台未返回已生成的模型或方案，任务尚未完成。');
  }
}
