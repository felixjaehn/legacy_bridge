/**
 * The two reference examples of demo mode (`/demo` on `bridge web` and `pnpm demo:stack`). App vocabulary lives here,
 * outside the template core: packages/web only knows the generic `DemoExample` shape.
 *   1. Purchasing: SAP OData $metadata (info records) plus the RFC/BAPI signature of the purchasing BAPIs, run by the
 *      procurement app against the SAP mock (OData in-process fetch, RFC in-process transport).
 *   2. Pay data: a COBOL copybook of the payroll master plus the SOAP verification of payee, run by the payroll app
 *      against a copy of the invented payroll master and the Payee Check mock (in-process fetch).
 * Every value is invented test data. Each run starts from a fresh state directory inside the visitor's demo folder.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAYROLL_MASTER_FILE } from '@legacy-bridge/cobol-batch';
import { createApp as createPayrollApp } from '@legacy-bridge/payroll';
import { DEMO_IBANS, createPayeeCheck } from '@legacy-bridge/payee-check';
import { createApp as createProcurementApp } from '@legacy-bridge/procurement';
import { createSapMock, createSapMockRfc } from '@legacy-bridge/sap-mock';
import type { DemoExample } from '@legacy-bridge/web';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repo = (...p: string[]) => join(ROOT, ...p);

/** Fixed demo date, so prices, delivery dates and effective dates always line up with the mock data. */
export const DEMO_TODAY = '2026-11-06';
/** Approval links in tool results point at the local approval screen; the demo shows the decision itself. */
const APPROVAL_BASE = 'http://localhost:4747';

const inProcess = (app: { fetch: (r: Request) => Response | Promise<Response> }) =>
  ((u: RequestInfo | URL, i?: RequestInit) => Promise.resolve(app.fetch(new Request(u, i)))) as typeof fetch;

export const purchasing: DemoExample = {
  id: 'purchasing',
  title: 'Purchasing',
  summary: 'Price validities and quantity scales in an SAP system, orders through a BAPI test run and a commit.',
  inputLabel: 'SAP OData $metadata + RFC/BAPI signature',
  scenario: {
    agentTask:
      'Alice asks an AI agent to compare supplier prices for 5,000 steel brackets (material RM-1000) across plants and place a replenishment purchase order in SAP.',
    whyGuard:
      'Letting an AI agent call SAP directly risks wrong prices, wrong plants or unchecked financial commitments with no audit trail. Legacy Bridge generates typed MCP tools from the descriptions below, forces a BAPI TESTRUN dry run, blocks Alice from approving her own order, requires Bob to decide and records every step in a tamper-evident SHA-256 chain.',
    demoFlow:
      'Self-contained demo with invented SAP data and in-process mocks. Next you run the real generator on these two files (Step 3), then inspect the structured price breakdown and approve or disallow the order yourself in the full approval dashboard (Step 4).',
  },
  descriptions: [
    {
      file: repo('legacy/inforecord.edmx'),
      shownAs: 'legacy/inforecord.edmx',
      format: 'SAP OData V2 $metadata (EDMX, XML)',
      about:
        'The service document an SAP OData service publishes: entity types, keys, fields and functions. Self-authored, modelled on API_INFORECORD_PROCESS_SRV.',
      excerpt: { from: 15, lines: 30 },
      systemId: 'inforecord',
      adapter: { baseUrl: 'http://localhost:4710', servicePath: '/sap/opu/odata/sap/API_INFORECORD_PROCESS_SRV' },
    },
    {
      file: repo('legacy/purchasing.rfc.json'),
      shownAs: 'legacy/purchasing.rfc.json',
      format: 'RFC/BAPI signature (JSON)',
      about: 'Import, export and table parameters of the purchasing BAPIs, as an RFC SDK metadata dump lists them.',
      excerpt: { from: 1, lines: 30 },
      systemId: 'purchasing',
      adapter: { transportModule: '@legacy-bridge/sap-mock/rfc', transportOptions: {} },
    },
  ],
  requester: { id: 'alice', groups: ['procurement-buyers'], name: 'Alice (demo)' },
  approver: { id: 'bob', name: 'Bob (demo)' },
  async start(home) {
    mkdirSync(home, { recursive: true });
    const sapMock = createSapMock({ dbFile: join(home, 'sap-mock.sqlite'), today: DEMO_TODAY });
    const rfc = createSapMockRfc({ db: sapMock.db, today: () => DEMO_TODAY.replace(/-/g, '') });
    const app = await createProcurementApp({
      home,
      approvalBaseUrl: APPROVAL_BASE,
      adapters: { inforecord: { fetch: inProcess(sapMock.app) }, purchasing: { transport: rfc.transport } },
      today: () => DEMO_TODAY,
    });
    return { factory: app.factory, env: app.env, close: () => sapMock.db.close() };
  },
  script: {
    read: {
      tool: 'procurement_compare_prices',
      args: { material: 'RM-1000', quantity: 5000 },
      says: 'The agent compares the prices of material RM-1000 for 5000 pieces. A read passes because a Cedar policy permits it.',
    },
    write: {
      tool: 'procurement_propose_purchase_order',
      args: () => ({
        supplier: '17300001',
        purchasingOrganization: '1010',
        items: [{ material: 'RM-1000', plant: '1010', quantity: 5000, deliveryDate: '2026-11-20' }],
        bridge_intent: 'Weekly replenishment of steel brackets.',
      }),
      says: 'The agent proposes an order of 575.00 EUR. The BAPI runs in TESTRUN mode only; the order waits for a second person.',
    },
    commit: {
      tool: 'procurement_commit_purchase_order',
      says: 'With the approval the BAPI runs for real and BAPI_TRANSACTION_COMMIT returns the order number.',
    },
  },
};

export const payData: DemoExample = {
  id: 'pay-data',
  title: 'Pay data',
  summary: 'Bank details in a COBOL payroll master, checked by a SOAP verification of payee before anyone approves.',
  inputLabel: 'COBOL copybook + SOAP WSDL',
  scenario: {
    agentTask:
      'Alice asks an AI agent to look up an employee in a 1987-style fixed-width COBOL payroll file and update their salary bank account (IBAN) after the employee switched banks.',
    whyGuard:
      'Payroll files hold sensitive personal data (names, IBANs, salaries) and bank changes are a prime fraud target. Legacy Bridge replaces all personal values with session-bound placeholders like [[IBAN_20c2]] so the AI model never sees clear PII, verifies the new IBAN over SOAP first, blocks self-approval and logs every action without leaking personal data.',
    demoFlow:
      'Self-contained demo with invented employees, fake XX-IBANs and in-process mocks. Next you run the real generator on the COBOL copybook and WSDL below (Step 3), then review the masked bank-change request and decide on it yourself in the full approval dashboard (Step 4).',
  },
  descriptions: [
    {
      file: repo('legacy/payroll.cpy'),
      shownAs: 'legacy/payroll.cpy',
      format: 'COBOL copybook (fixed-length record layout)',
      about:
        'The record layout of a mainframe file: level numbers, PIC clauses, packed decimals (COMP-3). The batch-input copybook legacy/payroll-change.cpy adds the change records.',
      excerpt: { from: 1, lines: 40 },
      systemId: 'payroll',
      adapter: {
        dataFile: PAYROLL_MASTER_FILE,
        encoding: 'ascii',
        batchInput: {
          copybook: repo('legacy/payroll-change.cpy'),
          file: repo('.bridge', 'demo-never-written', 'PAYCHG.DAT'),
          stamp: { approvalId: 'APPROVAL-REF', correlationId: 'CORRELATION-ID' },
          maxRecords: 20,
        },
        recordSeparator: 'none',
        knownValueCategories: ['person-name', 'bank-account'],
      },
      confirmations: repo('generated/payroll/enrichment.confirmed.json'),
    },
    {
      file: repo('legacy/payee-check.wsdl'),
      shownAs: 'legacy/payee-check.wsdl',
      format: 'SOAP WSDL 1.1 with XSD',
      about: 'The contract of a SOAP service: messages, types and the operation that compares an IBAN with a name.',
      excerpt: { from: 1, lines: 30 },
      systemId: 'payee-check',
      adapter: { baseUrl: 'http://localhost:4730' },
      confirmations: repo('generated/payee-check/enrichment.confirmed.json'),
    },
  ],
  requester: { id: 'alice', groups: ['payroll-clerks'], name: 'Alice (demo)' },
  approver: { id: 'bob', name: 'Bob (demo)' },
  async start(home) {
    mkdirSync(home, { recursive: true });
    const master = join(home, 'PAYMAST.DAT');
    copyFileSync(PAYROLL_MASTER_FILE, master);
    const payee = createPayeeCheck();
    const app = await createPayrollApp({
      home,
      approvalBaseUrl: APPROVAL_BASE,
      adapters: {
        payroll: { dataFile: master, batchInput: { file: join(home, 'PAYCHG.DAT') } },
        'payee-check': { baseUrl: 'http://payee-check.invalid', fetch: inProcess(payee.app) },
      },
      today: () => DEMO_TODAY,
    });
    return { factory: app.factory, env: app.env };
  },
  script: {
    read: {
      tool: 'payroll_find_employee',
      args: { query: 'Jane Example' },
      says: 'The agent looks up an employee by name. Names, IBANs and salaries come back as placeholders only.',
    },
    write: {
      tool: 'payroll_propose_bank_change',
      args: (read) => {
        const employees = (read.structured?.employees ?? []) as Array<{ employee?: string }>;
        return {
          employee: employees[0]?.employee ?? '',
          newIban: DEMO_IBANS.match,
          newBic: 'TBNKXXP1XXX',
          effectiveDate: '2026-12-01',
          bridge_intent: 'The employee moved the salary account to a new bank.',
        };
      },
      says: 'The agent proposes a new bank account, using the placeholder it got. The SOAP check compares IBAN and name first; the change waits for a second person.',
    },
    commit: {
      tool: 'payroll_apply_change',
      says: 'With the approval one fixed-length change record is appended to the batch-input file; its document number comes back.',
    },
  },
};

export const examples: DemoExample[] = [purchasing, payData];
export default examples;
