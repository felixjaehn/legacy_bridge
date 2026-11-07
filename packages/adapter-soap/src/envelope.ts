/**
 * SOAP 1.1 envelopes: build the request, read the response, translate faults into plain English.
 * Fault texts come from the legacy system and are untrusted data: they are shortened and never interpreted.
 */
import type { Field, BridgeIR } from '@legacy-bridge/ir';
import { encodeFields, escapeXml, textOf, xmlParser, type XmlNode } from './codec.ts';

export const SOAP11_ENV = 'http://schemas.xmlsoap.org/soap/envelope/';

export interface EnvelopeRequest {
  namespace: string;
  element: string;
  /** Local elements are qualified with the target namespace (`elementFormDefault="qualified"`). */
  qualified: boolean;
  fields: Field[];
  input: Record<string, unknown>;
  types: BridgeIR['types'];
}

/** Builds a document/literal SOAP 1.1 request envelope. Throws a plain-English error for invalid input. */
export function buildEnvelope(r: EnvelopeRequest): string {
  const body = encodeFields(r.fields, r.input, { types: r.types, prefix: r.qualified ? 'tns:' : '' });
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<soapenv:Envelope xmlns:soapenv="${SOAP11_ENV}" xmlns:tns="${escapeXml(r.namespace)}">` +
    '<soapenv:Header/>' +
    `<soapenv:Body><tns:${r.element}>${body}</tns:${r.element}></soapenv:Body>` +
    '</soapenv:Envelope>'
  );
}

export interface SoapFault {
  /** Fault code without namespace prefix, e.g. "Client" or "Server.Database". */
  code: string;
  message: string;
  actor?: string;
  /** Short identifier from the fault detail (`<detail><X><code>…</code>`), if the service sends one. */
  detailCode?: string;
}

export type ParsedEnvelope = { fault: SoapFault } | { fault?: undefined; body: XmlNode; element: string | undefined };

const children = (n: XmlNode | undefined): string[] =>
  n && typeof n === 'object' ? Object.keys(n).filter((k) => !k.startsWith('@_') && k !== '#text') : [];

/** Parses a SOAP 1.1 response. Throws when the text is not a SOAP envelope at all. */
export function parseEnvelope(xml: string): ParsedEnvelope {
  let doc: Record<string, XmlNode>;
  try {
    doc = xmlParser.parse(xml) as Record<string, XmlNode>;
  } catch (e) {
    throw new Error(`The response is not well-formed XML (${(e as Error).message.split('\n')[0]}).`, { cause: e });
  }
  const env = doc.Envelope;
  const body = env && typeof env === 'object' ? (env.Body as XmlNode | undefined) : undefined;
  if (!env || typeof env !== 'object' || body === undefined) throw new Error('The response is not a SOAP envelope.');
  const b = typeof body === 'object' ? body : {};
  const fault = b.Fault as XmlNode | undefined;
  if (fault && typeof fault === 'object') {
    const detail = fault.detail as XmlNode | undefined;
    const first = children(detail)[0];
    const detailNode = first && typeof detail === 'object' ? (detail[first] as XmlNode) : undefined;
    const detailCode = textOf((detailNode as Record<string, XmlNode> | undefined)?.code).trim();
    return {
      fault: {
        code:
          textOf(fault.faultcode as XmlNode)
            .trim()
            .replace(/^[^:]*:/, '') || 'Unknown',
        message: textOf(fault.faultstring as XmlNode),
        ...(textOf(fault.faultactor as XmlNode) ? { actor: textOf(fault.faultactor as XmlNode) } : {}),
        ...(/^[A-Za-z0-9_.-]{1,40}$/.test(detailCode) ? { detailCode } : {}),
      },
    };
  }
  const element = children(b)[0];
  return { body: element ? (b[element] as XmlNode) : '', element };
}

/** Shortens untrusted fault text: one line, at most 300 characters. */
export function shortText(s: string): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > 300 ? `${one.slice(0, 297)}...` : one || '(no fault text)';
}

/** SOAP 1.1 fault → an error message that tells the user what to do next. */
export function faultMessage(f: SoapFault, system: string, operation: string): string {
  const text = shortText(f.message);
  const code = f.detailCode ? ` [${f.detailCode}]` : '';
  switch (f.code.split('.')[0]) {
    case 'Client':
      return `${system} rejected ${operation}${code}: ${text}. Check the input values (for example the number or date you passed) and try again.`;
    case 'Server':
      return `${system} could not process ${operation}${code}: ${text}. The problem is on the ${system} side; try again later or ask its operators.`;
    case 'VersionMismatch':
      return `${system} does not accept SOAP 1.1 envelopes (${text}). Check that the endpoint in bridge.config.json points to the SOAP 1.1 port.`;
    case 'MustUnderstand':
      return `${system} requires a SOAP header that Legacy Bridge did not send (${text}). Ask the system owners which header ${operation} needs.`;
    default:
      return `${system} returned SOAP fault ${f.code}${code} for ${operation}: ${text}.`;
  }
}

export class SoapFaultError extends Error {
  constructor(
    readonly fault: SoapFault,
    system: string,
    operation: string,
  ) {
    super(faultMessage(fault, system, operation));
    this.name = 'SoapFaultError';
  }
}
