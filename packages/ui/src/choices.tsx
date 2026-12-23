import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from "react";

type Choice = {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  disabled?: boolean;
};

/** On or off, and takes effect at once. The switch is at the end of the line. */
export function Switch({ label, hint, onChange, ...rest }: Choice & { onChange: (checked: boolean) => void }) {
  const id = useId();
  return (
    <label className="ui-choice" data-end>
      <span>
        <span id={id}>{label}</span>
        {hint && <small id={`${id}-hint`}>{hint}</small>}
      </span>
      <input
        {...rest}
        type="checkbox"
        role="switch"
        className="ui-switch"
        aria-labelledby={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** One of several things that can be chosen together. */
export function Checkbox({ label, hint, some, hideLabel, onChange, ...rest }: Choice & {
  /** Stands for a group of which only some are chosen. */
  some?: boolean;
  hideLabel?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (box.current) box.current.indeterminate = !!some && !rest.checked;
  }, [some, rest.checked]);
  return (
    <label className="ui-choice">
      <input
        {...rest}
        ref={box}
        type="checkbox"
        className="ui-check"
        aria-labelledby={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={hideLabel ? "ui-hidden" : undefined}>
        <span id={id}>{label}</span>
        {hint && <small id={`${id}-hint`}>{hint}</small>}
      </span>
    </label>
  );
}

/** One of a few, all in sight. The arrow keys move between them. */
export function Radios<T extends string>({ label, value, options, disabled, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode; hint?: ReactNode }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="ui-radios" disabled={disabled}>
      <legend>{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="ui-choice">
          <input
            type="radio"
            className="ui-check"
            name={name}
            checked={option.value === value}
            aria-labelledby={`${name}-${option.value}`}
            aria-describedby={option.hint ? `${name}-${option.value}-hint` : undefined}
            onChange={() => onChange(option.value)}
          />
          <span>
            <span id={`${name}-${option.value}`}>{option.label}</span>
            {option.hint && <small id={`${name}-${option.value}-hint`}>{option.hint}</small>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** One of the colours that tell things apart, by its number. */
export function Hues({ label, value, names, onChange }: {
  label: string;
  value: number;
  /** In the order of the colours. */
  names: string[];
  onChange: (hue: number) => void;
}) {
  const group = useId();
  return (
    <div className="ui-hues" role="radiogroup" aria-label={label}>
      {names.map((name, hue) => (
        <input
          key={name}
          type="radio"
          name={group}
          title={name}
          aria-label={name}
          style={{ "--hue": `var(--ui-hue-${hue})` } as CSSProperties}
          checked={hue === value}
          onChange={() => onChange(hue)}
        />
      ))}
    </div>
  );
}
