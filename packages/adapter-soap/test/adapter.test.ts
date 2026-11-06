import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHauntedPost } from '@necro/haunted-post';
import { describe, expect, it } from 'vitest';
import { parseWsdl, SoapAdapter, SoapFaultError, type SoapAdapterConfig } from '../src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const ir = parseWsdl(readFileSync(join(here, '../../../legacy/haunted-post.wsdl'), 'utf8'), {
  systemId: 'haunted-post',
});
const op = (id: string) => ir.operations.find((o) => o.id === id)!;
const ctx = { principal: 'alice' };

function setup(cfg: Partial<SoapAdapterConfig> = {}, mock: Parameters<typeof createHauntedPost>[0] = {}) {
  const hp = createHauntedPost({ today: () => '2026-11-06', ...mock });
  const requests: Request[] = [];
  const adapter = new SoapAdapter(ir, {
    fetch: async (u, i) => {
      const r = new Request(u, i);
      requests.push(r.clone());
      return hp.app.fetch(r);
    },
    ...cfg,
  });
  return { adapter, requests, hp };
}

describe('SOAP adapter against the Haunted Post mock (contract, Req 3)', () => {
  it('tracks a shipment with typed values, nested address and events', async () => {
    const { adapter, requests } = setup();
    const r = await adapter.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000001' }, ctx);
    expect(r.documentNumber).toBeUndefined();
    expect(r.data).toMatchObject({
      shipment: {
        trackingNumber: 'HP0000000001',
        customerId: '1000',
        status: 'IN_TRANSIT',
        pieces: 2,
        weightKg: '12.500',
        insured: true,
        shippedOn: '2026-11-02',
        deliveryAddress: { street: '13 Lantern Row', city: 'Ravenmoor', country: 'GB' },
      },
    });
    const events = (r.data as { shipment: { event: Array<{ description?: string }> } }).shipment.event;
    expect(events).toHaveLength(2);
    expect(events[1]!.description).toBe('Sorted & loaded <night run>');
    expect(requests[0]!.url).toBe('http://localhost:4720/haunted-post/TrackingService');
    expect(requests[0]!.headers.get('soapaction')).toBe('"urn:necro:haunted-post:tracking:1#TrackShipment"');
    expect(requests[0]!.headers.get('content-type')).toMatch(/^text\/xml/);
  });

  it('lists the shipments of customer 1000, newest first, and filters by status', async () => {
    const { adapter } = setup();
    const all = (await adapter.invoke(op('ListShipmentsByCustomer'), { customerId: '1000' }, ctx)).data as {
      shipment: Array<{ trackingNumber: string; event: unknown[] }>;
    };
    expect(all.shipment.map((s) => s.trackingNumber)).toEqual(['HP0000000003', 'HP0000000001', 'HP0000000002']);
    const one = (
      await adapter.invoke(
        op('ListShipmentsByCustomer'),
        { customerId: '1000', status: 'DELIVERED', maxResults: 5 },
        ctx,
      )
    ).data as { shipment: Array<{ trackingNumber: string }> };
    expect(one.shipment.map((s) => s.trackingNumber)).toEqual(['HP0000000002']);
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
      .invoke(op('TrackShipment'), { trackingNumber: 'HP0000000999' }, ctx)
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(SoapFaultError);
    expect((e as Error).message).toBe(
      'Haunted Post rejected TrackShipment [NOT_FOUND]: Shipment HP0000000999 is unknown. Check the input values (for example the number or date you passed) and try again.',
    );
  });

  it('turns a Server fault into "try again later"', async () => {
    const { adapter } = setup();
    await expect(adapter.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000666' }, ctx)).rejects.toThrow(
      'Haunted Post could not process TrackShipment [SORTING_OFFICE_DOWN]: The sorting office is haunted, tracking data is unavailable. The problem is on the Haunted Post side; try again later',
    );
  });

  it('checks enumerations and patterns before anything is sent', async () => {
    const { adapter, requests } = setup();
    await expect(
      adapter.invoke(op('ListShipmentsByCustomer'), { customerId: '1000', status: 'LOST' }, ctx),
    ).rejects.toThrow('Field status: "LOST" is not allowed. Use one of: CREATED, IN_TRANSIT');
    await expect(adapter.invoke(op('TrackShipment'), { trackingNumber: 'XX1' }, ctx)).rejects.toThrow(
      'does not have the expected format (HP[0-9]{10})',
    );
    expect(requests).toHaveLength(0);
  });

  it('records the confirmation number of a write as the document number', async () => {
    const { adapter, hp } = setup();
    const r = await adapter.invoke(
      op('RequestRedelivery'),
      { trackingNumber: 'HP0000000001', preferredDate: '2026-11-10', note: 'Back door, "please" & thanks' },
      ctx,
    );
    expect(r).toEqual({ data: { confirmationNumber: 'RD000001', accepted: true }, documentNumber: 'RD000001' });
    expect(hp.redeliveries[0]).toMatchObject({ note: 'Back door, "please" & thanks' });
  });

  it('dry run validates locally and never sends a request', async () => {
    const { adapter, requests, hp } = setup();
    const ok = await adapter.dryRun(
      op('RequestRedelivery'),
      { trackingNumber: 'HP0000000001', preferredDate: '2026-11-10' },
      ctx,
    );
    expect(ok).toMatchObject({ ok: true, check: 'local' });
    const bad = await adapter.dryRun(
      op('RequestRedelivery'),
      { trackingNumber: 'HP0000000001', preferredDate: '10.11.2026' },
      ctx,
    );
    expect(bad).toMatchObject({ ok: false, message: expect.stringContaining('expected a date like 2026-12-01') });
    expect(requests).toHaveLength(0);
    expect(hp.redeliveries).toHaveLength(0);
  });

  it('sends its own technical user (never the agent token) and explains rejected credentials', async () => {
    const secrets: Record<string, string> = { HP_USER: 'necro-bridge', HP_PASSWORD: 'test-only-pw' }; // necro-guard-ignore
    const credentials = { user: 'necro-bridge', password: 'test-only-pw' }; // necro-guard-ignore
    const good = setup({ userEnv: 'HP_USER', passwordEnv: 'HP_PASSWORD', secret: (n) => secrets[n]! }, { credentials });
    await expect(
      good.adapter.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000004' }, ctx),
    ).resolves.toBeDefined();
    expect(good.requests[0]!.headers.get('authorization')).toMatch(/^Basic /);
    const bad = setup({}, { credentials });
    await expect(bad.adapter.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000004' }, ctx)).rejects.toThrow(
      'Haunted Post rejected the credentials for TrackShipment (HTTP 401). Check the technical user',
    );
  });

  it('honours adapter.baseUrl and explains an unreachable endpoint', async () => {
    const { adapter, requests } = setup({ baseUrl: 'http://127.0.0.1:9999' });
    await adapter.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000004' }, ctx);
    expect(requests[0]!.url).toBe('http://127.0.0.1:9999/haunted-post/TrackingService');
    const down = new SoapAdapter(ir, {
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(down.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000004' }, ctx)).rejects.toThrow(
      'Could not reach Haunted Post at http://localhost:4720 (fetch failed). Start the service',
    );
  });

  it('refuses a non-SOAP answer with a hint to the endpoint', async () => {
    const html = new SoapAdapter(ir, { fetch: async () => new Response('<html>502</html>', { status: 502 }) });
    await expect(html.invoke(op('TrackShipment'), { trackingNumber: 'HP0000000004' }, ctx)).rejects.toThrow(
      'Haunted Post answered TrackShipment with HTTP 502 and no SOAP envelope. Check that adapter.endpoint points to the SOAP service.',
    );
  });
});
