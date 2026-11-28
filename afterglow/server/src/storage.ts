/**
 * Private object storage. Nothing here is ever served by path — every read goes through
 * an authenticated route. The interface is small enough to back with S3-compatible
 * storage later without touching callers.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  putFile(key: string, sourcePath: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  exists(key: string): Promise<boolean>;
  stream(key: string, range?: { start: number; end: number }): fs.ReadStream;
  size(key: string): Promise<number>;
  remove(key: string): Promise<void>;
  removePrefix(prefix: string): Promise<void>;
  usage(prefix: string): Promise<number>;
  path(key: string): string;
}

export class LocalStorage implements Storage {
  private root: string;
  constructor(root: string) {
    this.root = root;
    fs.mkdirSync(root, { recursive: true });
  }

  path(key: string): string {
    const full = path.resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + path.sep)) throw new Error("Storage key escapes the storage root");
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.path(key);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    const tmp = `${full}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, data, { mode: 0o600 });
    await fsp.rename(tmp, full); // atomic: a crash never leaves a half-written photograph
  }

  /** Move an already-written temporary file into storage without loading it into memory (videos). */
  async putFile(key: string, sourcePath: string): Promise<void> {
    const full = this.path(key);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    try {
      await fsp.rename(sourcePath, full);
    } catch {
      await fsp.copyFile(sourcePath, full);
      await fsp.rm(sourcePath, { force: true });
    }
    await fsp.chmod(full, 0o600);
  }

  get(key: string): Promise<Buffer> {
    return fsp.readFile(this.path(key));
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fsp.access(this.path(key));
      return true;
    } catch {
      return false;
    }
  }

  stream(key: string, range?: { start: number; end: number }): fs.ReadStream {
    return fs.createReadStream(this.path(key), range);
  }

  async size(key: string): Promise<number> {
    return (await fsp.stat(this.path(key))).size;
  }

  async remove(key: string): Promise<void> {
    await fsp.rm(this.path(key), { force: true });
  }

  async removePrefix(prefix: string): Promise<void> {
    if (!prefix || prefix === "." || prefix.includes("..")) throw new Error("Refusing to remove an unscoped prefix");
    await fsp.rm(this.path(prefix), { recursive: true, force: true });
  }

  async usage(prefix: string): Promise<number> {
    let total = 0;
    const walk = async (dir: string) => {
      let entries: fs.Dirent[];
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full);
        else total += (await fsp.stat(full)).size;
      }
    };
    await walk(this.path(prefix));
    return total;
  }
}
