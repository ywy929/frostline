// A search box bound to the address (§3.5): it keeps its own text, so the caret and composed
// input survive, writes the trimmed text to the address as the person types, and follows the
// address only when it changes from elsewhere (Back, Forward, a link).
import { useEffect, useRef, useState, type ReactElement } from "react";

export function SearchBox({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (q: string) => void }): ReactElement {
  const [text, setText] = useState(value);
  const written = useRef(value);
  useEffect(() => {
    if (value !== written.current) {
      written.current = value;
      setText(value);
    }
  }, [value]);
  return (
    <label className="search">
      <span className="sr-only">{label}</span>
      <input
        type="search"
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          written.current = e.target.value.trim();
          onChange(written.current);
        }}
      />
    </label>
  );
}
