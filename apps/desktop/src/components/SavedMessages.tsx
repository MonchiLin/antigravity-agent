import { Button, IconButton, Select, Switch, TextField } from "@antigravity-agent/ui";
import { BookmarkPlus, Trash2 } from "lucide-react";
import { useState } from "react";
import { backend, type Problem, type Project, toProblem } from "../backend";
import { useI18n } from "../i18n";
import { useShell } from "../shell";

/** Chooses a saved message, and saves the one in the field. It never opens anything. */
export function SavedMessages({ project, text, onChoose, onProblem }: {
  project: Project;
  text: string;
  onChoose: (text: string) => void;
  onProblem: (problem: Problem | null) => void;
}) {
  const { t } = useI18n();
  const { state } = useShell();
  const [chosen, setChosen] = useState("");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [only, setOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const list = state.messages.filter((m) => m.projectId === null || m.projectId === project.id);
  const current = list.find((m) => m.id === chosen);
  const changed = text.trim() !== "" && text.trim() !== current?.text;

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    onProblem(null);
    try {
      await action();
    } catch (error) {
      onProblem(toProblem(error));
    }
    setBusy(false);
  };
  const save = (id: string | null) =>
    act(async () => {
      const saved =
        id && current
          ? await backend.saveMessage(id, current.name, text, current.projectId)
          : await backend.saveMessage(null, name, text, only ? project.id : null);
      setChosen(saved);
      setNaming(false);
      setName("");
    });
  return (
    <div className="saved-messages">
      {list.length > 0 && (
        <div>
          <Select
            label={t("savedMessages")}
            value={current ? chosen : ""}
            onChange={(event) => {
              const next = list.find((m) => m.id === event.target.value);
              setChosen(next?.id ?? "");
              if (next) onChoose(next.text);
            }}
          >
            <option value="">{t("savedChoose")}</option>
            {list.map((m) => (
              <option key={m.id} value={m.id}>
                {m.projectId === null ? m.name : t("savedOnlyHere", { name: m.name })}
              </option>
            ))}
          </Select>
          {current && (
            <IconButton
              name={t("removeNamed", { name: current.name })}
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await backend.removeMessage(current.id);
                  // The text stays in the field, so it can be saved again.
                  setChosen("");
                })
              }
            >
              <Trash2 />
            </IconButton>
          )}
        </div>
      )}
      {naming ? (
        <div className="saved-new">
          <TextField
            data-autofocus=""
            label={t("savedName")}
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              // Enter in this field must not open the project.
              event.preventDefault();
              if (name.trim()) save(null);
            }}
          />
          <Switch label={t("savedOnly", { name: project.name })} checked={only} onChange={setOnly} />
          <div>
            <Button small disabled={busy} onClick={() => setNaming(false)}>
              {t("cancel")}
            </Button>
            <Button small busy={busy} disabled={!name.trim()} onClick={() => save(null)}>
              {t("save")}
            </Button>
          </div>
        </div>
      ) : (
        changed && (
          <div>
            {current && (
              <Button small busy={busy} onClick={() => save(current.id)}>
                {t("savedChange", { name: current.name })}
              </Button>
            )}
            <Button small kind="quiet" icon={<BookmarkPlus />} disabled={busy} onClick={() => setNaming(true)}>
              {t("savedNew")}
            </Button>
          </div>
        )
      )}
    </div>
  );
}
