import { readFileSync } from 'node:fs';
import { parseWsdl, SoapAdapter } from '@legacy-bridge/adapter-soap';
import { describe, expect, it } from 'vitest';
import {
  compareNames,
  createContractMock,
  createPayeeCheck,
  DEMO_IBANS,
  ibanChecksumValid,
  NAMESPACE,
  SERVICE_PATH,
  seedAccounts,
  WSDL_FILE,
} from '../src/index.ts';

const BASE = 'http://localhost:4730';
const soap = (body: string) =>
  `<?xml version="1.0"?><e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/" xmlns:h="${NAMESPACE}"><e:Body>${body}</e:Body></e:Envelope>`;
const verify = (iban: string, name: string) =>
  soap(
    `<h:VerifyPayeeRequest><h:iban>${iban}</h:iban><h:accountHolderName>${name}</h:accountHolderName></h:VerifyPayeeRequest>`,
  );
const post = (
  app: { fetch: (r: Request) => Response | Promise<Response> },
  body: string,
  headers: Record<string, string> = {},
) =>
  app.fetch(
    new Request(`${BASE}${SERVICE_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'text/xml; charset=utf-8', ...headers },
      body,
    }),
  );

describe('Payee Check SOAP mock', () => {
  it('serves its WSDL (the same file as legacy/payee-check.wsdl)', async () => {
    const { app } = createPayeeCheck();
    const res = await app.fetch(new Request(`${BASE}${SERVICE_PATH}?wsdl`));
    expect(res.headers.get('content-type')).toMatch(/text\/xml/);
    expect(await res.text()).toBe(readFileSync(WSDL_FILE, 'utf8'));
  });

  it('only holds invented accounts with checksum-valid XX IBANs', () => {
    for (const a of seedAccounts()) {
      expect(a.iban).toMatch(/^XX\d{2}/);
      expect(ibanChecksumValid(a.iban)).toBe(true);
    }
    for (const iban of Object.values(DEMO_IBANS)) expect(ibanChecksumValid(iban)).toBe(true);
  });

  it.each([
    ['MATCH', DEMO_IBANS.match, 'Jane Example', undefined],
    ['MATCH (case, accents and spaces ignored)', DEMO_IBANS.match, '  jane  EXÁMPLE ', undefined],
    ['CLOSE_MATCH', DEMO_IBANS.closeMatch, 'John Sample', 'Jon Sample'],
    ['CLOSE_MATCH (swapped words)', DEMO_IBANS.match, 'Example, Jane', 'Jane Example'],
    ['NO_MATCH', DEMO_IBANS.noMatch, 'Jane Example', undefined],
    ['NO_MATCH (unknown account)', 'XX36TBNK999999999999', 'Jane Example', undefined],
    ['NOT_POSSIBLE', DEMO_IBANS.notPossible, 'Jane Example', undefined],
  ])('answers %s', async (label, iban, name, suggested) => {
    const result = label.split(' ')[0]!;
    const m = createPayeeCheck();
    const res = await post(m.app, verify(iban, name), { soapaction: `"${NAMESPACE}#VerifyPayee"` });
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('<pc:checkId>VOP000001</pc:checkId>');
    expect(xml).toContain(`<pc:result>${result}</pc:result>`);
    if (suggested) expect(xml).toContain(`<pc:suggestedName>${suggested}</pc:suggestedName>`);
    else expect(xml).not.toContain('suggestedName');
    expect(m.checks).toEqual([{ checkId: 'VOP000001', result }]);
  });

  it.each([
    ['a wrong check digit', 'XX57TBNK000010000001', /check digits do not match/],
    ['a malformed IBAN', 'NOT-AN-IBAN', /must start with a two-letter country code/],
    ['an empty IBAN', '', /The IBAN is empty/],
  ])('refuses %s with a plain-English SOAP fault that does not quote the value', async (_n, iban, message) => {
    const res = await post(createPayeeCheck().app, verify(iban, 'Jane Example'));
    expect(res.status).toBe(500);
    const xml = await res.text();
    expect(xml).toContain('<faultcode>soap:Client</faultcode>');
    expect(xml).toContain('<pc:code>INVALID_IBAN</pc:code>');
    expect(xml).toMatch(message);
    if (iban) expect(xml).not.toContain(iban);
  });

  it('refuses an empty account holder name', async () => {
    const xml = await (await post(createPayeeCheck().app, verify(DEMO_IBANS.match, ' '))).text();
    expect(xml).toContain('<pc:code>INVALID_INPUT</pc:code>');
  });

  it('checks SOAPAction, content type, the envelope and the operation', async () => {
    const { app } = createPayeeCheck();
    const body = verify(DEMO_IBANS.match, 'Jane Example');
    expect(await (await post(app, body, { soapaction: `"${NAMESPACE}#Other"` })).text()).toContain('WRONG_ACTION');
    expect(await (await post(app, body, { 'content-type': 'application/json' })).text()).toContain(
      'soap:VersionMismatch',
    );
    expect(await (await post(app, '<notsoap/>')).text()).toContain('MALFORMED');
    expect(await (await post(app, soap('<h:PayNow/>'))).text()).toContain('UNKNOWN_OPERATION');
  });

  it('requires basic auth when credentials are configured', async () => {
    const { app } = createPayeeCheck({ credentials: { user: 'u', password: 'p' } }); // bridge-guard-ignore
    const body = verify(DEMO_IBANS.match, 'Jane Example');
    expect((await post(app, body)).status).toBe(401);
    const auth = `Basic ${Buffer.from('u:p').toString('base64')}`;
    expect((await post(app, body, { authorization: auth })).status).toBe(200);
  });

  it('compares names: exact, swapped or two typing differences are close, anything else is no match', () => {
    expect(compareNames('Jane Example', 'Jane Example')).toBe('MATCH');
    expect(compareNames('Jane Exmaple', 'Jane Example')).toBe('CLOSE_MATCH');
    expect(compareNames('Jane Doe', 'Jane Example')).toBe('NO_MATCH');
    expect(compareNames('Al', 'Ali')).toBe('NO_MATCH'); // short names never count as close
  });

  it('answers the generated SOAP adapter end to end (all four results)', async () => {
    const ir = parseWsdl(readFileSync(WSDL_FILE, 'utf8'), { systemId: 'payee-check' });
    const op = ir.operations.find((o) => o.toolName === 'payee_check_verify_payee')!;
    expect(op).toBeDefined();
    const mock = createContractMock();
    const adapter = new SoapAdapter(ir, { fetch: (u, i) => mock.fetch(new Request(u, i)) });
    const results: unknown[] = [];
    for (const [iban, accountHolderName] of [
      [DEMO_IBANS.match, 'Jane Example'],
      [DEMO_IBANS.closeMatch, 'John Sample'],
      [DEMO_IBANS.noMatch, 'Jane Example'],
      [DEMO_IBANS.notPossible, 'Jane Example'],
    ])
      results.push((await adapter.invoke(op, { iban, accountHolderName })).data);
    expect(results).toEqual([
      expect.objectContaining({ result: 'MATCH' }),
      expect.objectContaining({ result: 'CLOSE_MATCH', suggestedName: 'Jon Sample' }),
      expect.objectContaining({ result: 'NO_MATCH' }),
      expect.objectContaining({ result: 'NOT_POSSIBLE' }),
    ]);
  });
});
