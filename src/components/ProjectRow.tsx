import { SquareTerminal, X } from "lucide-react";
import { useState } from "react";
import { type Account, backend, type Project, type RemovedProject } from "../backend";
import { useI18n } from "../i18n";

export function ProjectRow({
  project,
  accounts,
  ready,
  run,
  onRemoved,
}: {
  project: Project;
  accounts: Account[];
  ready: boolean;
  run: (action: () => Promise<unknown>) => Promise<void>;
  onRemoved: (removed: RemovedProject) => void;
}) {
  const { t } = useI18n();
  const [opening, setOpening] = useState(false);
  const account = accounts.find((a) => a.id === project.accountId);

  const open = async () => {
    setOpening(true);
    await run(() => backend.openProject(project.id));
    setOpening(false);
  };

  return (
    <li className="project">
      <div className="project-name">
        <h2>{project.name}</h2>
        <p title={project.path}>{project.path}</p>
      </div>
      <div className="picker" data-color={account?.color}>
        <select
          aria-label={t("accountFor", { name: project.name })}
          value={account?.id ?? ""}
          disabled={accounts.length === 0}
          onChange={(event) => run(() => backend.assignProject(project.id, event.target.value))}
        >
          {!account && (
            <option value="" disabled>
              {t("chooseAccount")}
            </option>
          )}
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </div>
      <button className="button primary" disabled={!ready || !account || opening} onClick={open}>
        <SquareTerminal />
        {t("open")}
      </button>
      <button
        className="icon-button"
        title={t("removeProject", { name: project.name })}
        aria-label={t("removeProject", { name: project.name })}
        onClick={() => run(async () => onRemoved(await backend.removeProject(project.id)))}
      >
        <X />
      </button>
    </li>
  );
}
