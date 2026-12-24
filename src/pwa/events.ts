export const ROUTE_RESOURCE_ERROR_EVENT = 'football-route-resource-error';
export const ROUTE_RESOURCE_SETTLED_EVENT = 'football-route-resource-settled';

const appUpdateBlockers = new Set<string>();

/**
 * A page declares why an automatic update must not refresh it right now: an
 * unsaved team-editor draft, a cloud-save transfer in flight. The pending
 * update reloads once every reason has been withdrawn.
 */
export function setAppUpdateBlocker(reason: string, active: boolean): void {
  if (active) appUpdateBlockers.add(reason);
  else appUpdateBlockers.delete(reason);
}

export function hasAppUpdateBlockers(): boolean {
  return appUpdateBlockers.size > 0;
}
