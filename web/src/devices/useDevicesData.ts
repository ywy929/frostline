// The devices page's data: one project read, assembled into rows once per change of its inputs
// (§3.1), not on every render.
import { useMemo } from "react";
import { ApiError } from "../api/client";
import { rowsOf, useDeviceTypes, useExpectedDefrost, useLatest, useSiteStatus, type DeviceType } from "../api/devices";
import type { Project } from "../api/hierarchy";
import type { DeclState } from "./Readings";

export function useDevicesData(project: Project) {
  const status = useSiteStatus(project.id);
  const types = useDeviceTypes();
  const ids = useMemo(() => (status.data?.devices ?? []).map((d) => d.id), [status.data]);
  const latest = useLatest(project.id, ids);
  const expected = useExpectedDefrost(project.timezone);

  const rows = useMemo(
    () =>
      status.data
        ? rowsOf(status.data, types.data ?? new Map(), latest.data ?? new Map(), expected.data ?? new Map())
        : [],
    [status.data, types.data, latest.data, expected.data],
  );

  // A failed poll after a good load keeps the last good data and says so (§3.22); only a read
  // that never succeeded leaves the readings "not loaded".
  const failed = (e: unknown) => (e instanceof ApiError && e.status === 403 ? "forbidden" : "failed");
  const decl: DeclState =
    types.data === undefined
      ? types.isError
        ? failed(types.error)
        : "loading"
      : latest.data === undefined && ids.length > 0
        ? latest.isError
          ? failed(latest.error)
          : "loading"
        : "ready";
  const readingsStale = decl === "ready" && (types.isError || latest.isError);

  return {
    status,
    /** The status read failed after a good load: the rows are the last good ones. */
    statusStale: status.isError && status.data !== undefined,
    readingsStale,
    typesReady: types.data !== undefined,
    rows,
    types: types.data ?? new Map<string, DeviceType>(),
    latest: latest.data ?? new Map(),
    decl,
    retryReadings: () => {
      if (types.isError) void types.refetch();
      if (latest.isError) void latest.refetch();
    },
  };
}
