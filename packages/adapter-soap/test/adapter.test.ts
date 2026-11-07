import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createParcelTracking } from '@legacy-bridge/parcel-tracking';
import { describe, expect, it } from 'vitest';
import { parseWsdl, SoapAdapter, SoapFaultError, type SoapAdapterConfig } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir = parseWsdl(readFileSync(join(here, '../../../legacy/parcel-tracking.wsdl'), 'utf8'), {
  systemId: 'parcel-tracking',
});
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const ctx = { principal: 'alice' };

function setup(cfg: Partial<SoapAdapterConfig> = {}, mock: Parameters<typeof createParcelTracking>[0] = {}) {
  const pt = createParcelTracking({ today: () => '2026-11-06', ...mock });
  const requests: Request[] = [];
  const adapter = new SoapAdapter(ir, {
    fetch: async (u, i) => {
      const r = new Request(u, i);
      requests.push(r.clone());
      return pt.app.fetch(r);
    },
    ...cfg,
  });
  return { adapter, requests, pt };
}

describe('SOAP adapter against the Parcel Tracking mock (contract, Req 3)', () => {
  it('tracks a shipment with typed values, nested address and events', async () => {
    const { adapter, requests } = setup();
    const r = await adapter.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000001' }, ctx);
    expect(r.documentNumber).toBeUndefined();
    expect(r.data).toMatchObject({
      shipment: {
        trackingNumber: 'PT0000000001',
        customerId: '1000',
        status: 'IN_TRANSIT',
        pieces: 2,
        weightKg: '12.500',
        insured: true,
        shippedOn: '2026-11-02',
        deliveryAddress: { street: '13 Mill Row', city: 'Riverside', country: 'GB' },
      },
    });
    const events = (r.data as { shipment: { event: Array<{ description?: string }> } }).shipment.event;
    expect(events).toHaveLength(2);
    expect(events[1]!.description).toBe('Sorted & loaded <night run>');
    expect(requests[0]!.url).toBe('http://localhost:4720/parcel-tracking/TrackingService');
    expect(requests[0]!.headers.get('soapaction')).toBe('"urn:legacy-bridge:parcel-tracking:1#TrackShipment"');
    expect(requests[0]!.headers.get('content-type')).toMatch(/^text\/xml/);
  });

  it('lists the shipments of customer 1000, newest first, and filters by status', async () => {
    const { adapter } = setup();
    const all = (await adapter.invoke(op('ListShipmentsByCustomer'), { customerId: '1000' }, ctx)).data as {
      shipment: Array<{ trackingNumber: string; event: unknown[] }>;
    };
    expect(all.shipment.map((s) => s.trackingNumber)).toEqual(['PT0000000003', 'PT0000000001', 'PT0000000002']);
    const one = (
      await adapter.invoke(
        op('ListShipmentsByCustomer'),
        { customerId: '1000', status: 'DELIVERED', maxResults: 5 },
        ctx,
      )
    ).data as { shipment: Array<{ trackingNumber: string }> };
    expect(one.shipment.map((s) => s.trackingNumber)).toEqual(['PT0000000002']);
  });

  it('returns an empty list (not a missing field) for a customer without shipments', async () => {
    const { adapter } = setup();
    expect((await adapter.invoke(op('ListShipmentsByCustomer'), { customerId: '4242' }, ctx)).data).toEqual({
      shipment: [],
    });
  });

  it('turns a Client fault into a plain-English error with the action to take', async () => {
    const { adapter } = setup();
    const e = await adapter
      .invoke(op('TrackShipment'), { trackingNumber: 'PT0000000999' }, ctx)
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SoapFaultError);
    expect((e as Error).message).toBe(
      'Parcel Tracking rejected TrackShipment [NOT_FOUND]: Shipment PT0000000999 is unknown. Check the input values (for example the number or date you passed) and try again.',
    );
  });

  it('turns a Server fault into "try again later"', async () => {
    const { adapter } = setup();
    await expect(adapter.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000666' }, ctx)).rejects.toThrow(
      'Parcel Tracking could not process TrackShipment [SORTING_OFFICE_DOWN]: The sorting office is closed, tracking data is unavailable. The problem is on the Parcel Tracking side; try again later',
    );
  });

  it('checks enumerations and patterns before anything is sent', async () => {
    const { adapter, requests } = setup();
    await expect(
      adapter.invoke(op('ListShipmentsByCustomer'), { customerId: '1000', status: 'LOST' }, ctx),
    ).rejects.toThrow('Field status: "LOST" is not allowed. Use one of: CREATED, IN_TRANSIT');
    await expect(adapter.invoke(op('TrackShipment'), { trackingNumber: 'XX1' }, ctx)).rejects.toThrow(
      'does not have the expected format (PT[0-9]{10})',
    );
    expect(requests).toHaveLength(0);
  });

  it('records the confirmation number of a write as the document number', async () => {
    const { adapter, pt } = setup();
    const r = await adapter.invoke(
      op('RequestRedelivery'),
      { trackingNumber: 'PT0000000001', preferredDate: '2026-11-10', note: 'Back door, "please" & thanks' },
      ctx,
    );
    expect(r).toEqual({ data: { confirmationNumber: 'RD000001', accepted: true }, documentNumber: 'RD000001' });
    expect(pt.redeliveries[0]).toMatchObject({ note: 'Back door, "please" & thanks' });
  });

  it('dry run validates locally and never sends a request', async () => {
    const { adapter, requests, pt } = setup();
    const ok = await adapter.dryRun(
      op('RequestRedelivery'),
      { trackingNumber: 'PT0000000001', preferredDate: '2026-11-10' },
      ctx,
    );
    expect(ok).toMatchObject({ ok: true, check: 'local' });
    const bad = await adapter.dryRun(
      op('RequestRedelivery'),
      { trackingNumber: 'PT0000000001', preferredDate: '10.11.2026' },
      ctx,
    );
    expect(bad).toMatchObject({ ok: false, message: expect.stringContaining('expected a date like 2026-12-01') });
    expect(requests).toHaveLength(0);
    expect(pt.redeliveries).toHaveLength(0);
  });

  it('sends its own technical user (never the agent token) and explains rejected credentials', async () => {
    const secrets: Record<string, string> = { PT_USER: 'legacy-bridge', PT_PASSWORD: 'test-only-pw' }; // bridge-guard-ignore
    const credentials = { user: 'legacy-bridge', password: 'test-only-pw' }; // bridge-guard-ignore
    const good = setup({ userEnv: 'PT_USER', passwordEnv: 'PT_PASSWORD', secret: (n) => secrets[n]! }, { credentials });
    await expect(
      good.adapter.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000004' }, ctx),
    ).resolves.toBeDefined();
    expect(good.requests[0]!.headers.get('authorization')).toMatch(/^Basic /);
    const bad = setup({}, { credentials });
    await expect(bad.adapter.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000004' }, ctx)).rejects.toThrow(
      'Parcel Tracking rejected the credentials for TrackShipment (HTTP 401). Check the technical user',
    );
  });

  it('honours adapter.baseUrl and explains an unreachable endpoint', async () => {
    const { adapter, requests } = setup({ baseUrl: 'http://127.0.0.1:9999' });
    await adapter.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000004' }, ctx);
    expect(requests[0]!.url).toBe('http://127.0.0.1:9999/parcel-tracking/TrackingService');
    const down = new SoapAdapter(ir, {
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(down.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000004' }, ctx)).rejects.toThrow(
      'Could not reach Parcel Tracking at http://localhost:4720 (fetch failed). Start the service',
    );
  });

  it('refuses a non-SOAP answer with a hint to the endpoint', async () => {
    const html = new SoapAdapter(ir, { fetch: async () => new Response('<html>502</html>', { status: 502 }) });
    await expect(html.invoke(op('TrackShipment'), { trackingNumber: 'PT0000000004' }, ctx)).rejects.toThrow(
      'Parcel Tracking answered TrackShipment with HTTP 502 and no SOAP envelope. Check that adapter.endpoint points to the SOAP service.',
    );
  });
});
