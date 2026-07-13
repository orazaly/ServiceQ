const SIZE_PRICE_KEY = { sedan: 'sedan', suv: 'suv', truck_van: 'truckVan' };
export const priceFor = (svc, size) => svc.prices[SIZE_PRICE_KEY[size]];
