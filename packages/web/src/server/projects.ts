/**
 * Console projects: one folder per generated system under `<root>/projects/<id>/` with the uploaded description,
 * the generated server and the project's own state directory (BRIDGE_HOME). Nothing is shared between projects.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AuditLog } from '@legacy-bridge/audit-log';
import { describeFile, generate, type GenerateResult } from '@legacy-bridge/generator';
import { BridgeIRSchema, type BridgeIR } from '@legacy-bridge/ir';
import { PROJECT_ID_RE, statePaths } from '@legacy-bridge/runtime';

/** Ids that would collide with console routes (/projects/new). */
const RESERVED_IDS = ['new'];

export interface ProjectRecord {
  id: string;
  name: string;
  kind: string;
  sourceFile: string;
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
}

/** A refusal with an HTTP status and a plain-English message for the person in front of the console. */
export class ConsoleError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
  }
}

export interface ImportInput {
  /** Validated plain file name (see validateUpload). */
  name: string;
  bytes: Uint8Array;
  by: string;
  /** Project (system) id chosen by the person; default: derived from the description. */
  systemId?: string;
  /** Adapter settings for a new bridge.config.json (validated, no secrets). */
  adapter?: Record<string, string>;
}

export class ProjectStore {
  constructor(readonly root: string) {}

  private projectsDir(): string {
    return join(this.root, 'projects');
  }

  dir(id: string): string {
    if (!PROJECT_ID_RE.test(id)) throw new ConsoleError(`No project "${id}".`, 404);
    return join(this.projectsDir(), id);
  }

  generatedDir(id: string): string {
    return join(this.dir(id), 'generated', id);
  }

  /** BRIDGE_HOME of the project: Audit log, approvals, PII vault, tokens, kill switch. */
  home(id: string): string {
    return join(this.dir(id), 'home');
  }

  bookDir(id: string): string {
    return statePaths(this.home(id)).book;
  }

  exists(id: string): boolean {
    return PROJECT_ID_RE.test(id) && existsSync(join(this.dir(id), 'project.json'));
  }

  get(id: string): ProjectRecord | undefined {
    if (!this.exists(id)) return undefined;
    return JSON.parse(readFileSync(join(this.dir(id), 'project.json'), 'utf8')) as ProjectRecord;
  }

  list(): ProjectRecord[] {
    if (!existsSync(this.projectsDir())) return [];
    return readdirSync(this.projectsDir(), { withFileTypes: true })
      .filter((d) => d.isDirectory() && this.exists(d.name))
      .map((d) => this.get(d.name)!)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  readIr(id: string): BridgeIR {
    const file = join(this.generatedDir(id), 'ir.json');
    if (!existsSync(file))
      throw new ConsoleError(`Project ${id} has no generated server yet. Upload its description.`, 404);
    return BridgeIRSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  }

  /**
   * Parses the upload in a staging folder to learn the system id, records the upload in the project's audit
   * log (fail-closed), then stores the file in the project and generates it in process.
   */
  importDescription(
    input: ImportInput,
    o: { isRunning: (id: string) => boolean },
  ): {
    project: ProjectRecord;
    result: GenerateResult;
  } {
    if (input.systemId !== undefined && !PROJECT_ID_RE.test(input.systemId))
      throw new ConsoleError('The project id must start with a letter and use only a-z, 0-9, "_" or "-".', 400);
    const staging = join(this.root, '.staging', randomUUID());
    mkdirSync(staging, { recursive: true });
    let id: string;
    let name: string;
    try {
      const stagedFile = join(staging, input.name);
      writeFileSync(stagedFile, input.bytes);
      try {
        const described = describeFile(stagedFile, {
          cwd: staging,
          ...(input.systemId ? { systemId: input.systemId } : {}),
        });
        id = described.ir.system.id;
        name = described.ir.system.name;
      } catch (e) {
        throw new ConsoleError(`The description could not be read: ${(e as Error).message}`, 400);
      }
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
    if (!PROJECT_ID_RE.test(id) || RESERVED_IDS.includes(id))
      throw new ConsoleError(`The description names the system "${id}", which cannot be used as a project id.`, 400);
    if (o.isRunning(id))
      throw new ConsoleError(
        `The MCP endpoint of project ${id} is running. Stop it on the Host page before uploading a new description.`,
        409,
      );

    const dir = this.dir(id);
    const previous = this.get(id);
    const book = AuditLog.open(this.bookDir(id));
    // No log entry, no action: the upload is on the record before anything is written into the project.
    book.append({
      kind: 'event',
      correlationId: randomUUID(),
      system: id,
      principal: input.by,
      data: {
        type: 'description-uploaded',
        file: input.name,
        bytes: input.bytes.byteLength,
        sha256: createHash('sha256').update(input.bytes).digest('hex'),
        by: input.by,
        replaces: previous ? previous.sourceFile : null,
      },
    });
    mkdirSync(join(dir, 'legacy'), { recursive: true });
    const file = join(dir, 'legacy', input.name);
    writeFileSync(file, input.bytes);
    let result: GenerateResult;
    try {
      result = generate(file, {
        cwd: dir,
        outDir: join(dir, 'generated'),
        systemId: id,
        book,
        ...(input.adapter && Object.keys(input.adapter).length ? { adapter: input.adapter } : {}),
      });
    } catch (e) {
      throw new ConsoleError(`Generate failed: ${(e as Error).message}`, 400);
    }
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id,
      name,
      kind: result.ir.system.kind,
      sourceFile: `legacy/${input.name}`,
      createdBy: previous?.createdBy ?? input.by,
      createdAt: previous?.createdAt ?? now,
      updatedBy: input.by,
      updatedAt: now,
    };
    const tmp = join(dir, 'project.json.tmp');
    writeFileSync(tmp, `${JSON.stringify(project, null, 2)}\n`);
    renameSync(tmp, join(dir, 'project.json'));
    return { project, result };
  }
}
