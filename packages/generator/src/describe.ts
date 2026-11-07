import { existsSync, readFileSync } from 'node:fs';
import { basename, extname, relative, resolve } from 'node:path';
import { parseCopybook } from '@legacy-bridge/adapter-copybook';
import { parseODataMetadata } from '@legacy-bridge/adapter-odata';
import { parseRfcSignature } from '@legacy-bridge/adapter-rfc';
import { parseWsdl } from '@legacy-bridge/adapter-soap';
import type { BridgeIR } from '@legacy-bridge/ir';

export type Format = 'odata' | 'soap' | 'rfc' | 'copybook';

export interface DescribeOptions {
  systemId?: string;
  cwd?: string;
  /** Adapter settings of the target (bridge.config.json → adapter), e.g. a copybook's batchInput. */
  adapterConfig?: Record<string, unknown>;
  /** Directory that relative paths in adapterConfig are relative to (the generated server directory). */
  configDir?: string;
}

/** Copybook batch-input mode: adapter.batchInput.copybook names the change-record copybook. */
function batchInputOf(o: DescribeOptions, cwd: string) {
  const b = o.adapterConfig?.batchInput as
    { copybook?: unknown; keyField?: unknown; stamp?: unknown; maxRecords?: unknown } | undefined;
  if (!b || typeof b.copybook !== 'string') return undefined;
  const file = resolve(o.configDir ?? cwd, b.copybook);
  if (!existsSync(file))
    throw new Error(
      `adapter.batchInput.copybook points to ${file}, which does not exist. Fix the path in bridge.config.json (relative to the generated server directory).`,
    );
  return {
    text: readFileSync(file, 'utf8'),
    sourceFile: relative(cwd, file),
    ...(typeof b.keyField === 'string' ? { keyField: b.keyField } : {}),
    ...(b.stamp && typeof b.stamp === 'object'
      ? { stamp: b.stamp as { approvalId?: string; correlationId?: string } }
      : {}),
    ...(typeof b.maxRecords === 'number' ? { maxRecords: b.maxRecords } : {}),
  };
}

type Parser = (text: string, file: string, o: DescribeOptions) => BridgeIR;

const parsers = new Map<Format, Parser>([
  [
    'odata',
    (text, file, o) =>
      parseODataMetadata(text, {
        ...(o.systemId ? { systemId: o.systemId } : {}),
        sourceFile: relative(o.cwd ?? process.cwd(), file),
      }),
  ],
  [
    'soap',
    (text, file, o) =>
      parseWsdl(text, {
        ...(o.systemId ? { systemId: o.systemId } : {}),
        sourceFile: relative(o.cwd ?? process.cwd(), file),
      }),
  ],
  [
    'rfc',
    (text, file, o) =>
      parseRfcSignature(text, {
        ...(o.systemId ? { systemId: o.systemId } : {}),
        sourceFile: relative(o.cwd ?? process.cwd(), file),
      }),
  ],
  [
    'copybook',
    (text, file, o) => {
      const batchInput = batchInputOf(o, o.cwd ?? process.cwd());
      return parseCopybook(text, {
        ...(o.systemId ? { systemId: o.systemId } : {}),
        sourceFile: relative(o.cwd ?? process.cwd(), file),
        ...(batchInput ? { batchInput } : {}),
      });
    },
  ],
]);

/** Adapters for other formats register their parser here (keeps the generator free of format specifics). */
export function registerParser(format: Format, p: Parser): void {
  parsers.set(format, p);
}

/** Detects the description format from file name and content. */
export function detectFormat(file: string, text: string): Format {
  const ext = extname(file).toLowerCase();
  if (/<(\w+:)?Edmx\b/.test(text)) return 'odata';
  if (/<(\w+:)?definitions\b[^>]*wsdl|<wsdl:definitions\b/i.test(text) || ext === '.wsdl') return 'soap';
  if (basename(file).toLowerCase().endsWith('.rfc.json') || /"functionModule"\s*:/.test(text)) return 'rfc';
  if (['.cpy', '.cbl', '.cob', '.copy'].includes(ext) || /^\s*\d{2}\s+[A-Z0-9-]+(\s+PIC\b|\s*\.)/im.test(text))
    return 'copybook';
  throw new Error(
    `Cannot tell what ${basename(file)} describes. Supported: OData $metadata (.edmx/.xml), WSDL (.wsdl), RFC signature (.rfc.json), COBOL copybook (.cpy).`,
  );
}

/** Reads a legacy description and returns Bridge IR. */
export function describeFile(file: string, o: DescribeOptions = {}): { format: Format; ir: BridgeIR; source: string } {
  const source = readFileSync(file, 'utf8');
  const format = detectFormat(file, source);
  const parse = parsers.get(format);
  if (!parse) throw new Error(`The ${format} adapter is not installed yet.`);
  return { format, ir: parse(source, file, o), source };
}
