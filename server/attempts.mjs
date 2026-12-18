import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function createAttemptStore(directory) {
  async function begin(key) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // The exclusive create is the lock. A crash can leave an empty record,
    // which is still a pending attempt and must never cause a second POST.
    try {
      const lock = await open(join(directory, key), 'wx', 0o600);
      await lock.close();
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return false;
    }
  }

  async function read(key) {
    try {
      const contents = await readFile(join(directory, key), 'utf8');
      return contents ? JSON.parse(contents) : { status: 'pending' };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function save(key, record) {
    const temporary = join(directory, key + '.tmp');
    await writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
    await rename(temporary, join(directory, key));
  }

  return { begin, read, save };
}
