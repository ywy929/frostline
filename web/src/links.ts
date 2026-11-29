// Every address that names an entity is written here (§2.9), so a name is always a link and a
// moved page changes one function.

const seg = encodeURIComponent;

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

export const links = {
  project: (project: string, page = "overview") => `/p/${seg(project)}/${page}`,
  device: (project: string, id: string) => `/p/${seg(project)}/devices/${seg(id)}`,
  /** The device's row in the list, its side panel open. */
  deviceInList: (project: string, id: string) => withQuery(`/p/${seg(project)}/devices`, { device: id }),
  /** The device list narrowed to a service and, optionally, a kind. */
  devicesOf: (project: string, filters: { service?: string; kind?: string }) =>
    withQuery(`/p/${seg(project)}/devices`, { service: filters.service, kind: filters.kind }),
  /** The device list narrowed to one site. */
  devicesAt: (project: string, zoneId: string) => withQuery(`/p/${seg(project)}/devices`, { site: zoneId }),
  site: (project: string, zoneId: string) => withQuery(`/p/${seg(project)}/sites`, { site: zoneId }),
  /** A gateway has no page of its own: its row on the vendors page. */
  gateway: (id: string) => withQuery("/vendors", { gateway: id }),
  model: (id: string) => withQuery("/models", { model: id }),
  events: (project: string, filters: Record<string, string | undefined> = {}) =>
    withQuery(`/p/${seg(project)}/events`, filters),
  energy: (project: string, filters: Record<string, string | undefined> = {}) =>
    withQuery(`/p/${seg(project)}/energy`, filters),
};
