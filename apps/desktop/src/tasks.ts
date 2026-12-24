import type { Task } from "./backend";
import type { Key } from "./i18n";

/** What agy's tools do, in the user's words. Others go by their own name. */
const TOOLS: Record<string, Key> = {
  run_command: "toolRun",
  write_to_file: "toolWrite",
  write_file: "toolWrite",
  edit_file: "toolEdit",
  replace_file_content: "toolEdit",
  multi_replace_file_content: "toolEdit",
  view_file: "toolRead",
  read_file: "toolRead",
  list_dir: "toolRead",
  grep_search: "toolSearch",
  search_web: "toolWeb",
  read_url_content: "toolWeb",
  ask_question: "toolAsk",
  invoke_subagent: "toolHelper",
  schedule: "toolTimer",
};

export const toolName = (tool: string): Key | null => TOOLS[tool] ?? null;

export const waiting = (tasks: Task[]) => tasks.filter((task) => task.state === "waiting");
