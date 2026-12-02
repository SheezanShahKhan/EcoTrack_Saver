/**
 * Carbon + eco-point rules. All values are ROUGH, configurable estimates,
 * not scientific measurements. co2PerUnit = kg CO2e avoided per 1 unit of
 * quantity (unit is fixed per category: km, kWh, litres, kg).
 * Assumptions: walking/cycling replace a car trip (~0.17 kg/km);
 * transit/carpool save a share of that; 1 kWh ~ 0.4 kg; water ~ 0.0003 kg/L;
 * recycling/composting ~ 0.5-1.5 kg per kg diverted from landfill.
 */
const RULES = {
  transportation: { unit: 'km', types: {
    walking: { co2PerUnit: 0.17, points: 15 }, cycling: { co2PerUnit: 0.17, points: 20 },
    public_transport: { co2PerUnit: 0.08, points: 12 }, carpooling: { co2PerUnit: 0.06, points: 10 } } },
  energy: { unit: 'kWh', types: {
    lights_off: { co2PerUnit: 0.4, points: 15 }, reduced_electricity: { co2PerUnit: 0.4, points: 15 },
    efficient_appliance: { co2PerUnit: 0.4, points: 15 } } },
  water: { unit: 'litres', types: {
    conservation: { co2PerUnit: 0.0003, points: 10 }, rainwater: { co2PerUnit: 0.0003, points: 10 },
    reduced_wastage: { co2PerUnit: 0.0003, points: 10 } } },
  waste: { unit: 'kg', types: {
    recycling: { co2PerUnit: 0.9, points: 10 }, reuse: { co2PerUnit: 0.6, points: 10 },
    composting: { co2PerUnit: 0.5, points: 10 }, reduce_plastic: { co2PerUnit: 1.5, points: 10 } } },
  food: { unit: 'kg', types: {
    reduce_food_waste: { co2PerUnit: 2.5, points: 10 }, local_food: { co2PerUnit: 0.5, points: 10 },
    reduce_packaging: { co2PerUnit: 0.3, points: 10 } } },
};
const CATEGORIES = Object.keys(RULES);
function calculate(category, type, quantity) {
  const rule = RULES[category] && RULES[category].types[type];
  if (!rule) return null;
  return { co2Saved: +(rule.co2PerUnit * quantity).toFixed(3), ecoPoints: rule.points };
}
module.exports = { RULES, CATEGORIES, calculate };
