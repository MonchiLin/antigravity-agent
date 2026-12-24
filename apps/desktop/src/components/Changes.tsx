import { ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import type { ChangedFile, Changes as Found } from "../backend";
import { fromGit } from "../diff";
import { formats } from "../format";
import { useI18n } from "../i18n";
import { usePrivate } from "../privacy";
import { Lines } from "./Diff";

/** The files that were changed, each with its changed lines once it is opened. */
export function Changes({ changes }: { changes: Found }) {
  const { t } = useI18n();
  return (
    <ul className="changes">
      {changes.files.map((file) => (
        <File key={file.path} file={file} />
      ))}
      {changes.more > 0 && <li className="changes-more">{t("moreFiles", { n: changes.more })}</li>}
    </ul>
  );
}

function File({ file }: { file: ChangedFile }) {
  const { t, language } = useI18n();
  const shown = usePrivate();
  const { exact } = formats(language);
  const [open, setOpen] = useState(false);
  const lines = useMemo(() => (open ? fromGit(file.text) : []), [open, file.text]);
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <li>
      <details className="fold" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary title={shown(file.path)}>
          <ChevronRight />
          <span>
            {file.path.slice(cut)}
            <small>{shown(file.path.slice(0, cut))}</small>
          </span>
          <b>
            +{exact(file.added)} −{exact(file.removed)}
          </b>
        </summary>
        {open &&
          (lines.length > 0 ? (
            <Lines lines={lines} shown={shown} />
          ) : (
            <p className="details-note">{t("noLines")}</p>
          ))}
      </details>
    </li>
  );
}
