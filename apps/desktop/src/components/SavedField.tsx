import { TextArea, TextField } from "@antigravity-agent/ui";
import { type KeyboardEvent, useEffect, useState } from "react";

/** Text that is saved when the user leaves the field or presses Enter. Escape goes back
 * to what was saved. */
export function SavedField({ value, required, lines, onSave, ...rest }: {
  /** Read aloud. What is seen is next to the field. */
  label: string;
  value: string;
  required?: boolean;
  /** More than one line. */
  lines?: number;
  onSave: (value: string) => void;
  type?: string;
  inputMode?: "decimal";
  placeholder?: string;
  maxLength?: number;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const props = {
    ...rest,
    hideLabel: true,
    value: text,
    onChange: (event: { target: { value: string } }) => setText(event.target.value),
    onBlur: () => {
      const next = text.trim();
      if (required && !next) setText(value);
      else if (next !== value) onSave(next);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape") setText(value);
      if (event.key === "Enter" && !lines && !event.nativeEvent.isComposing) event.currentTarget.blur();
    },
  };
  return lines ? <TextArea rows={lines} {...props} /> : <TextField {...props} />;
}
