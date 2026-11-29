// /p/:project/devices: the list (with its panel), and /p/:project/devices/:deviceId, the page.
import type { ReactElement } from "react";
import { Route, Routes } from "react-router-dom";
import { DevicePage } from "./DevicePage";
import { DevicesPage } from "./DevicesPage";

export function DevicesSection(): ReactElement {
  return (
    <Routes>
      <Route index element={<DevicesPage />} />
      <Route path=":deviceId" element={<DevicePage />} />
    </Routes>
  );
}
