import "@testing-library/jest-dom/vitest";

// user-event awaits inside act; tell React this environment supports it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
