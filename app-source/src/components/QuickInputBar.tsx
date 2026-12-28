import React, { useMemo, useRef, useState } from "react";
import { Loader2, Plus } from "../lib/icons";
import { useApp } from "../context/AppContext";
import {
  captureContext,
  parseCapture,
  quickDraft,
  type CaptureDraft,
} from "../agent/parseTask";
import { TaskCapturePreview } from "./TaskCapturePreview";

/**
 * One line to capture a task in plain words, e.g. "Review DCF model Friday 2h #MBA high priority".
 * Enter → the line is parsed (AI, or the built-in rules when there is no key) and shown as a preview.
 * Enter again saves, Esc goes back to the text.
 */
export const QuickInputBar: React.FC<{ defaultCategoryId?: string }> = ({
  defaultCategoryId,
}) => {
  const { tasks, categories, displayCategories, addTask, selectedCategory } =
    useApp();
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(
    null,
  );
  const noteTimer = useRef<number | undefined>(undefined);
  const flash = (text: string, error = false) => {
    setNote({ text, error });
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(
      () => setNote(null),
      error ? 8000 : 4000,
    );
  };
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<CaptureDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const runId = useRef(0);
  const openTasks = useMemo(
    () => tasks.filter((t) => !t.completed && t.itemType !== "habit"),
    [tasks],
  );

  const parse = async () => {
    const line = text.trim();
    if (!line || busy) return;
    const id = ++runId.current;
    const ctx = captureContext(tasks, categories);
    // no #tag: the preview starts on the project open in the sidebar (or the first one), so you see where it goes
    const sidebarCat = selectedCategory !== 'all' && displayCategories.some((c) => c.id === selectedCategory) ? selectedCategory : undefined;
    const fallback = defaultCategoryId || sidebarCat || displayCategories[0]?.id;
    const withProject = (d: CaptureDraft): CaptureDraft => (d.categoryId ? d : { ...d, categoryId: fallback });
    // show the rules draft at once; the AI's reading replaces it when it arrives, unless you already edited it
    const quick = withProject(quickDraft(line, ctx));
    setDraft(quick);
    setBusy(true);
    const d = await parseCapture(line, ctx);
    if (id !== runId.current) return; // the text changed, or the draft was saved or cancelled
    setBusy(false);
    setDraft((cur) => (cur === quick ? withProject(d) : cur));
  };

  const save = async () => {
    if (!draft || !draft.title.trim()) return;
    // no project picked: the one open in the sidebar, so the new task shows up on the board you are looking at
    const sidebarCat =
      selectedCategory !== "all" &&
      displayCategories.some((c) => c.id === selectedCategory)
        ? selectedCategory
        : undefined;
    const categoryId =
      draft.categoryId ||
      defaultCategoryId ||
      sidebarCat ||
      displayCategories[0]?.id;
    try {
      await addTask({
        title: draft.title.trim(),
        categoryId,
        itemType: "reminder",
        status: "todo",
        priority: draft.priority || "medium",
        dueDate: draft.dueDate,
        dueTime: draft.dueDate ? draft.dueTime : undefined,
        duration: draft.duration,
        reminderEnabled: Boolean(draft.dueDate && draft.dueTime),
        frequency: "once",
        dependencies: draft.dependencies,
        energyType: draft.energyType,
      });
    } catch (e: any) {
      flash(`Could not save: ${e?.message || e}`, true);
      return;
    }
    const where =
      displayCategories.find((c) => c.id === categoryId)?.name || "Project";
    flash(
      `Added "${draft.title.trim()}" to ${where}${draft.dueDate ? ` · ${new Date(draft.dueDate + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}` : " · Backlog"}`,
    );
    runId.current++;
    setBusy(false);
    setDraft(null);
    setText("");
    inputRef.current?.focus();
  };

  const cancel = () => {
    runId.current++;
    setBusy(false);
    setDraft(null);
    inputRef.current?.focus();
  };

  return (
    <div className="rounded-[10px] bg-black/[0.03] dark:bg-white/[0.05]">
      <div className="flex items-center gap-2.5 px-3 py-2">
        {busy ? (
          <Loader2 className="w-4 h-4 text-[#8E8E93] animate-spin shrink-0" />
        ) : (
          <Plus className="w-4 h-4 text-[#8E8E93] shrink-0" />
        )}
        <input
          ref={inputRef}
          type="text"
          aria-label="New task"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (draft) setDraft(null); // the preview belongs to the old text
            if (busy) {
              runId.current++;
              setBusy(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              draft ? save() : parse();
            } else if (e.key === "Escape" && draft) {
              e.preventDefault();
              cancel();
            }
          }}
          className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] focus:outline-hidden"
        />
      </div>
      {note && !draft && (
        <div
          className={`px-3 pb-2 -mt-1 pl-9 text-[12px] ${note.error ? "text-red-500" : "text-[#8E8E93]"}`}
        >
          {note.text}
        </div>
      )}
      {draft && (
        <TaskCapturePreview
          draft={draft}
          categories={displayCategories}
          openTasks={openTasks}
          onChange={setDraft}
          onSave={save}
          onCancel={cancel}
        />
      )}
    </div>
  );
};
