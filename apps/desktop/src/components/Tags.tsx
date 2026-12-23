import { X } from "lucide-react";
import { useId, useState } from "react";
import { useI18n } from "../i18n";

/** The tags of all accounts, each once. */
export const allTags = (accounts: { tags: string[] }[]) =>
  [...new Set(accounts.flatMap((a) => a.tags))].sort((a, b) => a.localeCompare(b));

/** Tags with a field for more. Enter or a comma ends one. */
export function TagField({
  value,
  known,
  onChange,
}: {
  value: string[];
  /** Offered while typing. */
  known: string[];
  onChange: (tags: string[]) => void;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const list = useId();
  const add = (typed: string) => {
    const tags = typed.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean);
    setText("");
    const fresh = tags.filter((tag) => !value.includes(tag));
    if (fresh.length > 0) onChange([...value, ...fresh]);
  };
  return (
    <div className="tags-field ui-input">
      {value.map((tag) => (
        <span key={tag} className="tag-small">
          {tag}
          <button
            aria-label={t("removeTag", { name: tag })}
            title={t("removeTag", { name: tag })}
            onClick={() => onChange(value.filter((other) => other !== tag))}
          >
            <X />
          </button>
        </span>
      ))}
      <input
        list={list}
        maxLength={20}
        aria-label={t("addTag")}
        placeholder={t("addTag")}
        value={text}
        onChange={(event) => {
          const typed = event.target.value;
          if (/[,，]/.test(typed)) add(typed);
          else setText(typed);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") add(text);
          if (event.key === "Backspace" && !text && value.length > 0) onChange(value.slice(0, -1));
        }}
        onBlur={() => add(text)}
      />
      <datalist id={list}>
        {known
          .filter((tag) => !value.includes(tag))
          .map((tag) => (
            <option key={tag} value={tag} />
          ))}
      </datalist>
    </div>
  );
}
