// The devices page's data: one project read, assembled into rows once per change of its inputs
// (§3.1), not on every render.
import { useMemo } from "react";
import { ApiError } from "../api/client";
import { rowsOf, useDeviceTypes, useExpectedDefrost, useLatest, useSiteStatus } from "../api/devices";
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

  const failed = (e: unknown) => (e instanceof ApiError && e.status === 403 ? "forbidden" : "failed");
  const decl: DeclState = types.isPending
    ? "loading"
    : types.isError
      ? failed(types.error)
      : latest.isError
        ? failed(latest.error)
        : latest.isPending && ids.length > 0
          ? "loading"
          : "ready";

  return {
    status,
    rows,
    types: types.data ?? new Map(),
    latest: latest.data ?? new Map(),
    decl,
    retryReadings: () => {
      if (types.isError) void types.refetch();
      if (latest.isError) void latest.refetch();
    },
  };
}
