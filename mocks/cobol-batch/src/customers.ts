/**
 * Invented customers of the customer master. No real companies, people, addresses or bank accounts:
 * IBANs use the non-existent country code XX, mail domains are .example, phone numbers use +99.
 * Customers 1000-1002 also have Haunted Post shipments (mocks/haunted-post).
 */
export interface QuarterSales {
  quarterRevenue: string;
  quarterOrders: number;
}

/** One CUSTOMER-RECORD as JSON (field names from legacy/customer.cpy; the REDEFINES view is derived). */
export interface Customer {
  customerId: number;
  customerName: string;
  customerType: 'C' | 'P';
  customerStatus: 'A' | 'B' | 'X';
  /** YYYYMMDD */
  customerSince: number;
  postalAddress: { street: string; postalCode: string; city: string; countryCode: string };
  contactEmail: string;
  contactPhone: string;
  bankDetails: { bankAccountHolder: string; bankIban: string; bankBic: string };
  creditLimit: string;
  openBalance: string;
  paymentTermsDays: number;
  quarterSales: QuarterSales[];
}

const q = (...pairs: Array<[string, number]>): QuarterSales[] =>
  pairs.map(([quarterRevenue, quarterOrders]) => ({ quarterRevenue, quarterOrders }));

export const CUSTOMERS: readonly Customer[] = [
  {
    customerId: 1000,
    customerName: 'Ravenmoor Lantern Works Ltd',
    customerType: 'C',
    customerStatus: 'A',
    customerSince: 20190315,
    postalAddress: { street: '13 Lantern Row', postalCode: '66613', city: 'Ravenmoor', countryCode: 'GB' },
    contactEmail: 'morticia.vale@lantern-works.example',
    contactPhone: '+99 555 0100 13',
    bankDetails: {
      bankAccountHolder: 'Ravenmoor Lantern Works Ltd',
      bankIban: 'XX13GHOST00000001000',
      bankBic: 'GHOSXXR1XXX',
    },
    creditLimit: '25000.00',
    openBalance: '1312.50',
    paymentTermsDays: 30,
    quarterSales: q(['4210.00', 12], ['3980.50', 11], ['5120.75', 15], ['2890.00', 9]),
  },
  {
    customerId: 1001,
    customerName: 'Hollowgate Candle Guild',
    customerType: 'C',
    customerStatus: 'A',
    customerSince: 20210701,
    postalAddress: { street: '7 Wick Street', postalCode: '66620', city: 'Hollowgate', countryCode: 'GB' },
    contactEmail: 'orders@candle-guild.example',
    contactPhone: '+99 555 0101 07',
    bankDetails: {
      bankAccountHolder: 'Hollowgate Candle Guild',
      bankIban: 'XX27GHOST00000001001',
      bankBic: 'GHOSXXH2XXX',
    },
    creditLimit: '10000.00',
    openBalance: '0.00',
    paymentTermsDays: 14,
    quarterSales: q(['812.40', 4], ['1045.00', 6], ['990.10', 5], ['1302.95', 7]),
  },
  {
    customerId: 1002,
    customerName: 'Crypt & Keys Locksmiths',
    customerType: 'C',
    customerStatus: 'B',
    customerSince: 20150110,
    postalAddress: { street: '1 Iron Gate', postalCode: '66601', city: 'Ravenmoor', countryCode: 'GB' },
    contactEmail: 'office@crypt-keys.example',
    contactPhone: '+99 555 0102 01',
    bankDetails: {
      bankAccountHolder: 'Crypt and Keys Locksmiths',
      bankIban: 'XX41GHOST00000001002',
      bankBic: 'GHOSXXR1XXX',
    },
    creditLimit: '5000.00',
    openBalance: '-45.20',
    paymentTermsDays: 30,
    quarterSales: q(['310.00', 2], ['0.00', 0], ['-45.20', 1], ['0.00', 0]),
  },
  {
    customerId: 1003,
    customerName: 'Wraithwood Timber Co.',
    customerType: 'C',
    customerStatus: 'A',
    customerSince: 20230228,
    postalAddress: { street: '400 Fog Lane', postalCode: '66650', city: 'Wraithwood', countryCode: 'IE' },
    contactEmail: 'accounts@wraithwood-timber.example',
    contactPhone: '+99 555 0103 40',
    bankDetails: {
      bankAccountHolder: 'Wraithwood Timber Co.',
      bankIban: 'XX55GHOST00000001003',
      bankBic: 'GHOSXXW3XXX',
    },
    creditLimit: '75000.00',
    openBalance: '18250.00',
    paymentTermsDays: 60,
    quarterSales: q(['20100.00', 31], ['18744.25', 28], ['22010.80', 35], ['19876.00', 30]),
  },
  {
    customerId: 1004,
    customerName: 'Banshee Acoustics Ltd',
    customerType: 'C',
    customerStatus: 'X',
    customerSince: 20120905,
    postalAddress: { street: '9 Echo Hill', postalCode: '66677', city: 'Hollowgate', countryCode: 'GB' },
    contactEmail: 'hello@banshee-acoustics.example',
    contactPhone: '+99 555 0104 09',
    bankDetails: {
      bankAccountHolder: 'Banshee Acoustics Ltd',
      bankIban: 'XX69GHOST00000001004',
      bankBic: 'GHOSXXH2XXX',
    },
    creditLimit: '0.00',
    openBalance: '0.00',
    paymentTermsDays: 0,
    quarterSales: q(['0.00', 0], ['0.00', 0], ['0.00', 0], ['0.00', 0]),
  },
];
