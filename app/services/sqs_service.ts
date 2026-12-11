import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs'
import logger from '@adonisjs/core/services/logger'
import env from '#start/env'
import type ProjectFile from '#models/project_file'

/**
 * Whether the slicer should save an STL copy for the quote page's 3D viewer:
 * only on the first slice of a non-STL upload. A re-slice (technology change)
 * finds the key already stored and asks for nothing, so S3 is written once per
 * upload. An .stl original is its own preview.
 */
export function needsPreview(projectFile: ProjectFile): boolean {
  return (
    !projectFile.previewStorageKey && !projectFile.fileStorageKey.toLowerCase().endsWith('.stl')
  )
}

const client = new SQSClient({ region: env.get('AWS_REGION') })

/**
 * Publishes a slicing job for the given project file. No-ops (with a warning)
 * when SQS_SLICING_QUEUE_URL isn't set, since the queue/Lambda infra for the
 * slicer microservice hasn't been provisioned yet.
 */
export async function enqueueSlicingJob(
  projectFile: ProjectFile,
  technology: 'fdm' | 'sla' | 'sls',
  material?: string
) {
  const queueUrl = env.get('SQS_SLICING_QUEUE_URL')
  if (!queueUrl) {
    logger.warn(
      { projectFileUuid: projectFile.uuid },
      'SQS_SLICING_QUEUE_URL is not set, skipping slicing job enqueue'
    )
    return
  }

  await client.send(
    new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify({
        projectFileUuid: projectFile.uuid,
        fileStorageKey: projectFile.fileStorageKey,
        technology,
        needsPreview: needsPreview(projectFile),
        // SLA jobs don't have a material - omit the key entirely rather than
        // sending material: undefined (which JSON.stringify would drop anyway,
        // but being explicit here documents the intent).
        ...(material ? { material } : {}),
      }),
    })
  )
}
