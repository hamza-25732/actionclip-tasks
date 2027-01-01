import * as FileSystem from 'expo-file-system/legacy';
import { insertQueuedSession, listReferencedAudioUris } from '../db/queries';

/**
 * App-private storage. Needs no storage permission on any API level and is removed with
 * the app, so recordings never leak into the shared media store.
 */
export const RECORDINGS_DIR = `${FileSystem.documentDirectory}recordings/`;

export async function ensureRecordingsDir(): Promise<void> {
  const info = await FileSystem.getInfoAsync(RECORDINGS_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(RECORDINGS_DIR, { intermediates: true });
  }
}

export function recordingPath(id: string): string {
  return `${RECORDINGS_DIR}${id}.m4a`;
}

/** Moves a finished recording out of the cache into durable app storage. */
export async function persistRecording(cacheUri: string, id: string): Promise<string> {
  await ensureRecordingsDir();
  const destination = recordingPath(id);
  await FileSystem.moveAsync({ from: cacheUri, to: destination });
  return destination;
}

export async function deleteRecording(uri: string | null): Promise<void> {
  if (!uri) return;
  await FileSystem.deleteAsync(uri, { idempotent: true });
}

export async function fileSize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists && !info.isDirectory ? info.size : 0;
}

/**
 * Recovers recordings orphaned by a crash or a kill mid-capture: the audio file exists on
 * disk but no SQLite row references it. Re-queues them rather than leaking disk space.
 * Called once at app start.
 */
export async function reconcileOrphans(): Promise<number> {
  await ensureRecordingsDir();

  const [onDisk, referenced] = await Promise.all([
    FileSystem.readDirectoryAsync(RECORDINGS_DIR),
    listReferencedAudioUris(),
  ]);

  const known = new Set(referenced);
  let recovered = 0;

  for (const filename of onDisk) {
    if (!filename.endsWith('.m4a')) continue;

    const uri = `${RECORDINGS_DIR}${filename}`;
    if (known.has(uri)) continue;

    const id = filename.replace(/\.m4a$/, '');
    const size = await fileSize(uri);

    // A file with no audio in it is a failed start, not a lost recording.
    if (size < 1024) {
      await deleteRecording(uri);
      continue;
    }

    await insertQueuedSession({ id, durationMs: 0, audioUri: uri });
    recovered += 1;
  }

  return recovered;
}
