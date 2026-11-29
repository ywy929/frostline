import type { ReactElement } from "react";

/** A page whose content a later phase builds; the shell around it is real. */
export function Placeholder({ title }: { title: string }): ReactElement {
  return (
    <section>
      <h1>{title}</h1>
    </section>
  );
}
