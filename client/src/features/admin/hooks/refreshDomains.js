export function refreshDomains(event) {
  const types = new Set(event?.types || (event?.type ? [event.type] : []));
  const broad = !types.size || ['manual', 'sync', 'system', 'click'].some((type) => types.has(type));
  const analyticsOnly = types.size === 1 && types.has('analytics');
  return {
    registrations: broad || analyticsOnly || types.has('registrations') || types.has('jobs'),
    analytics: broad || types.has('analytics') || ['registrations', 'partners', 'vendors', 'delegations', 'offers'].some((type) => types.has(type)),
    partners: broad || analyticsOnly || types.has('partners'),
    vendors: broad || analyticsOnly || types.has('vendors'),
    capacity: broad || analyticsOnly || types.has('registrations') || types.has('settings'),
  };
}
