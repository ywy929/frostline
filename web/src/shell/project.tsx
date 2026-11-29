import { createContext, useContext } from "react";
import type { Project } from "../api/hierarchy";

export const ProjectContext = createContext<Project | null>(null);

/** The project the current page is scoped to; null on tenant pages. */
export function useProject(): Project | null {
  return useContext(ProjectContext);
}

export const projectKey = (tenant: string) => `frostline.project.${tenant}`;
