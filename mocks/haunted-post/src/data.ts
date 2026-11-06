/** Invented shipments of the Haunted Post carrier. No real people, addresses or customers. */
export type ShipmentStatus = 'CREATED' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'RETURNED';
export const STATUSES: readonly ShipmentStatus[] = [
  'CREATED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURNED',
];

export interface TrackingEvent {
  timestamp: string;
  location: string;
  status: ShipmentStatus;
  description?: string;
}

export interface Shipment {
  trackingNumber: string;
  customerId: string;
  orderReference?: string;
  status: ShipmentStatus;
  pieces: number;
  weightKg: string;
  insured: boolean;
  shippedOn: string;
  estimatedDelivery?: string;
  recipientName: string;
  deliveryAddress: { street: string; postalCode: string; city: string; country: string };
  event: TrackingEvent[];
}

/** Tracking number that makes the mock answer with a Server fault (to demo fault handling). */
export const HAUNTED_TRACKING_NUMBER = 'HP0000000666';

export function seedShipments(): Shipment[] {
  return [
    {
      trackingNumber: 'HP0000000001',
      customerId: '1000',
      orderReference: 'SO-1000-0042',
      status: 'IN_TRANSIT',
      pieces: 2,
      weightKg: '12.500',
      insured: true,
      shippedOn: '2026-11-02',
      estimatedDelivery: '2026-11-09',
      recipientName: 'Morticia Vale',
      deliveryAddress: { street: '13 Lantern Row', postalCode: '66613', city: 'Ravenmoor', country: 'GB' },
      event: [
        {
          timestamp: '2026-11-02T08:15:00Z',
          location: 'Ravenmoor depot',
          status: 'CREATED',
          description: 'Label printed',
        },
        {
          timestamp: '2026-11-03T21:40:00Z',
          location: 'Hollowgate hub',
          status: 'IN_TRANSIT',
          description: 'Sorted & loaded <night run>',
        },
      ],
    },
    {
      trackingNumber: 'HP0000000002',
      customerId: '1000',
      orderReference: 'SO-1000-0037',
      status: 'DELIVERED',
      pieces: 1,
      weightKg: '0.750',
      insured: false,
      shippedOn: '2026-10-20',
      estimatedDelivery: '2026-10-23',
      recipientName: 'Morticia Vale',
      deliveryAddress: { street: '13 Lantern Row', postalCode: '66613', city: 'Ravenmoor', country: 'GB' },
      event: [
        { timestamp: '2026-10-20T09:00:00Z', location: 'Ravenmoor depot', status: 'CREATED' },
        { timestamp: '2026-10-21T22:10:00Z', location: 'Hollowgate hub', status: 'IN_TRANSIT' },
        {
          timestamp: '2026-10-23T11:32:00Z',
          location: 'Ravenmoor',
          status: 'DELIVERED',
          description: 'Handed to recipient',
        },
      ],
    },
    {
      trackingNumber: 'HP0000000003',
      customerId: '1000',
      status: 'OUT_FOR_DELIVERY',
      pieces: 4,
      weightKg: '31.200',
      insured: true,
      shippedOn: '2026-11-04',
      estimatedDelivery: '2026-11-06',
      recipientName: 'Ezra Coffin',
      deliveryAddress: { street: '7 Gallows Hill', postalCode: '66620', city: 'Ravenmoor', country: 'GB' },
      event: [
        { timestamp: '2026-11-04T07:45:00Z', location: 'Ravenmoor depot', status: 'CREATED' },
        { timestamp: '2026-11-06T06:05:00Z', location: 'Ravenmoor depot', status: 'OUT_FOR_DELIVERY' },
      ],
    },
    {
      trackingNumber: 'HP0000000004',
      customerId: '1001',
      orderReference: 'SO-1001-0003',
      status: 'CREATED',
      pieces: 1,
      weightKg: '2.000',
      insured: false,
      shippedOn: '2026-11-05',
      recipientName: 'Lenore Ashgrave',
      deliveryAddress: { street: '1 Mist Lane', postalCode: '13013', city: 'Fogbury', country: 'IE' },
      event: [{ timestamp: '2026-11-05T16:20:00Z', location: 'Fogbury office', status: 'CREATED' }],
    },
    {
      trackingNumber: 'HP0000000005',
      customerId: '1002',
      status: 'RETURNED',
      pieces: 1,
      weightKg: '5.125',
      insured: false,
      shippedOn: '2026-10-01',
      recipientName: 'Silas Marrow',
      deliveryAddress: { street: '99 Crypt Street', postalCode: '40404', city: 'Duskwick', country: 'NL' },
      event: [
        { timestamp: '2026-10-01T10:00:00Z', location: 'Duskwick office', status: 'CREATED' },
        {
          timestamp: '2026-10-08T12:00:00Z',
          location: 'Duskwick office',
          status: 'RETURNED',
          description: 'Recipient unknown',
        },
      ],
    },
    {
      trackingNumber: HAUNTED_TRACKING_NUMBER,
      customerId: '1002',
      status: 'IN_TRANSIT',
      pieces: 1,
      weightKg: '6.660',
      insured: false,
      shippedOn: '2026-10-31',
      recipientName: 'Silas Marrow',
      deliveryAddress: { street: '99 Crypt Street', postalCode: '40404', city: 'Duskwick', country: 'NL' },
      event: [],
    },
  ];
}
