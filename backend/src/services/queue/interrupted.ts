import { mockAIJobs, aiJobService } from '../../modules/ai/jobs/ai-job.service.js';
import { mockRenderJobs } from '../../modules/jobs/render-job.service.js';
import { renderWorker } from '../../modules/jobs/render-worker.service.js';
import { mockMediaAssets } from '../../modules/media/media.service.js';

const REASON = 'The server was restarted meanwhile, please start it again';

/** Without Redis the waiting work is gone after a restart: say so and give the credits back. */
export async function failInterruptedJobs(): Promise<number> {
  let count = 0;
  for (const job of [...mockRenderJobs.values()]) {
    if (['completed', 'failed', 'cancelled'].includes(job.status)) continue;
    await renderWorker.handleJobFailure(mockRenderJobs.get(job.id)!, new Error(REASON));
    count++;
  }
  for (const job of [...mockAIJobs.values()]) {
    if (job.status !== 'QUEUED' && job.status !== 'RUNNING') continue;
    await aiJobService.failJob(job.id, REASON);
    count++;
  }
  for (const asset of mockMediaAssets.values()) {
    if (asset.status !== 'PROCESSING') continue;
    asset.status = 'FAILED';
    asset.updatedAt = new Date().toISOString();
    count++;
  }
  return count;
}
