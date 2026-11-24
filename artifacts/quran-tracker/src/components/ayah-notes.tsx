/**
 * Personal per-ayah notes.
 *
 *   - <AyahNoteSection>   bottom of the Ayah view: collapsed panel with a
 *                         view / edit / delete flow for this ayah's note.
 *   - <PageNotesSection>  bottom of the Reader: collapsed panel listing
 *                         every note on the current page in ayah order.
 *
 * Both read the SAME per-page list query (GET /ayah-notes?pageNumber=N), so
 * a note saved in one view is already in the other's cache.
 *
 * Formatting is a deliberately tiny markdown subset that works the same in
 * Arabic and English: `**bold**` spans and lines starting with "- " (or
 * "* " / "• ") as bullets. It is rendered as React elements — never as
 * HTML — so user text can't inject markup. Every block uses dir="auto" so
 * Arabic lines flow RTL and English lines LTR inside the same note.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  useListAyahNotes,
  useSaveAyahNote,
  useDeleteAyahNote,
  getListAyahNotesQueryKey,
  isOfflineQueued,
  getGetRewardsSummaryQueryKey,
  getListRewardRulesQueryKey,
} from "@workspace/api-client-react";
import type { AyahNote } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { Bold, ChevronDown, List, NotebookPen, Pencil, Trash2 } from "lucide-react";
import { getAyahIndex, type AyahIndexEntry } from "@/lib/ayah-index";
import { SURAHS } from "@/lib/quran-ref";
import { useStudyFontSize, StudyFontSizeControl } from "@/components/study-font-size";

export const NOTE_MAX_LENGTH = 10000;

// ── Rendering ──────────────────────────────────────────────────────────

const BULLET_RE = /^\s*(?:[-*•])\s+/;

// Explicit per-block direction from the first strong character. We can't
// rely on dir="auto" on the <ul>: the algorithm skips descendants that carry
// their own dir, so a list of Arabic items would resolve to LTR and put
// the bullets on the wrong side.
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;
function textDir(text: string): "rtl" | "ltr" | "auto" {
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return "rtl";
    if (LTR_CHAR.test(ch)) return "ltr";
  }
  return "auto";
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  // Split on **...** (non-greedy, no newlines). Unmatched ** stay literal.
  const parts = text.split(/(\*\*[^*\n]+?\*\*)/g);
  return parts.map((part, i) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={`${keyPrefix}-${i}`} className="font-bold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

export function NoteContent({ content, className = "", fontSize }: { content: string; className?: string; fontSize?: number }) {
  const blocks = useMemo(() => {
    const out: ({ kind: "p"; text: string } | { kind: "ul"; items: string[] })[] = [];
    for (const line of content.split("\n")) {
      if (BULLET_RE.test(line)) {
        const item = line.replace(BULLET_RE, "");
        const last = out[out.length - 1];
        if (last && last.kind === "ul") last.items.push(item);
        else out.push({ kind: "ul", items: [item] });
      } else {
        out.push({ kind: "p", text: line });
      }
    }
    return out;
  }, [content]);

  return (
    <div className={`space-y-1 text-sm leading-relaxed text-foreground break-words ${className}`} style={{ fontSize }} data-testid="note-content">
      {blocks.map((b, i) =>
        b.kind === "ul" ? (
          <ul key={i} dir={textDir(b.items.join(" "))} className="list-disc ps-5 space-y-0.5">
            {b.items.map((item, j) => (
              <li key={j} dir={textDir(item)}>
                {renderInline(item, `${i}-${j}`)}
              </li>
            ))}
          </ul>
        ) : b.text.trim() === "" ? (
          <div key={i} className="h-2" aria-hidden />
        ) : (
          <p key={i} dir={textDir(b.text)} className="whitespace-pre-wrap">
            {renderInline(b.text, `${i}`)}
          </p>
        ),
      )}
    </div>
  );
}

// ── Editor ─────────────────────────────────────────────────────────────

function NoteEditor({
  initial,
  saving,
  onSave,
  onCancel,
  fontSize,
}: {
  initial: string;
  saving: boolean;
  onSave: (content: string) => void;
  onCancel?: () => void;
  fontSize: number;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Apply an edit to the textarea, then restore the selection after React
  // re-renders so the user can keep typing where they were.
  const applyEdit = (next: string, selStart: number, selEnd: number) => {
    setValue(next);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(selStart, selEnd);
    });
  };

  const toggleBold = () => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = value.slice(s, e);
    // Unwrap if the selection is already wrapped (inside or including the **).
    if (value.slice(s - 2, s) === "**" && value.slice(e, e + 2) === "**") {
      applyEdit(value.slice(0, s - 2) + selected + value.slice(e + 2), s - 2, e - 2);
      return;
    }
    if (selected.length > 4 && selected.startsWith("**") && selected.endsWith("**")) {
      applyEdit(value.slice(0, s) + selected.slice(2, -2) + value.slice(e), s, e - 4);
      return;
    }
    // Keep surrounding whitespace outside the markers (`** word**` wouldn't parse).
    const lead = selected.match(/^\s*/)?.[0] ?? "";
    const trail = selected.match(/\s*$/)?.[0] ?? "";
    const core = selected.slice(lead.length, selected.length - trail.length);
    const wrapped = `${lead}**${core}**${trail}`;
    const start = s + lead.length + 2;
    applyEdit(value.slice(0, s) + wrapped + value.slice(e), start, start + core.length);
  };

  const toggleBullet = () => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const lineStart = value.lastIndexOf("\n", s - 1) + 1;
    const nl = value.indexOf("\n", e);
    const lineEnd = nl === -1 ? value.length : nl;
    const lines = value.slice(lineStart, lineEnd).split("\n");
    const allBulleted = lines.every((l) => BULLET_RE.test(l));
    const nextLines = allBulleted
      ? lines.map((l) => l.replace(BULLET_RE, ""))
      : lines.map((l) => (BULLET_RE.test(l) ? l : `- ${l}`));
    const block = nextLines.join("\n");
    const next = value.slice(0, lineStart) + block + value.slice(lineEnd);
    applyEdit(next, lineStart + block.length, lineStart + block.length);
  };

  // Enter on a bullet line continues the list; Enter on an empty bullet ends it.
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
      e.preventDefault();
      toggleBold();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      if (value.trim()) onSave(value);
      return;
    }
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const { selectionStart: s, selectionEnd: end } = el;
    if (s !== end) return;
    const lineStart = value.lastIndexOf("\n", s - 1) + 1;
    const line = value.slice(lineStart, s);
    const m = line.match(/^(\s*[-*•]\s+)/);
    if (!m) return;
    e.preventDefault();
    if (line.trim() === m[1].trim()) {
      // Empty bullet → remove the marker and stop the list.
      applyEdit(value.slice(0, lineStart) + value.slice(s), lineStart, lineStart);
      return;
    }
    const insert = `\n${m[1]}`;
    applyEdit(value.slice(0, s) + insert + value.slice(s), s + insert.length, s + insert.length);
  };

  const tooLong = value.length > NOTE_MAX_LENGTH;

  return (
    <div className="space-y-2" data-testid="note-editor">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2.5"
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleBold}
          aria-label={t("notes.bold")}
          title={`${t("notes.bold")} (Ctrl+B)`}
          data-testid="note-bold"
        >
          <Bold className="w-4 h-4" />
          <span className="ms-1 text-xs">{t("notes.bold")}</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 px-2.5"
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleBullet}
          aria-label={t("notes.bullet")}
          title={t("notes.bullet")}
          data-testid="note-bullet"
        >
          <List className="w-4 h-4" />
          <span className="ms-1 text-xs">{t("notes.bullet")}</span>
        </Button>
      </div>
      <Textarea
        ref={ref}
        dir="auto"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t("notes.placeholder")}
        rows={5}
        className="text-base leading-relaxed min-h-[120px]"
        style={{ fontSize }}
        data-testid="note-textarea"
      />
      <p className="text-[11px] text-muted-foreground">{t("notes.formatHint")}</p>
      {tooLong && (
        <p className="text-xs text-destructive">{t("notes.tooLong", { max: NOTE_MAX_LENGTH })}</p>
      )}
      <div className="flex items-center justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving} data-testid="note-cancel">
            {t("notes.cancel")}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          onClick={() => onSave(value)}
          disabled={saving || !value.trim() || tooLong || value === initial}
          data-testid="note-save"
        >
          {t("notes.save")}
        </Button>
      </div>
    </div>
  );
}

// ── Ayah view section ──────────────────────────────────────────────────

export function AyahNoteSection({ globalAyahNumber, pageNumber, focusEditor = false }: { globalAyahNumber: number; pageNumber: number; focusEditor?: boolean }) {
  const { t, i18n } = useTranslation();
  const noteFont = useStudyFontSize("tadabborFontSize");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const params = { pageNumber };
  const queryKey = getListAyahNotesQueryKey(params);
  const notesQuery = useListAyahNotes(params, { query: { queryKey, enabled: pageNumber > 0 } });
  const note = notesQuery.data?.find((n) => n.globalAyahNumber === globalAyahNumber) ?? null;

  const [open, setOpen] = useState(focusEditor);
  const [editing, setEditing] = useState(focusEditor);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Reset local UI state when navigating to another ayah.
  useEffect(() => {
    setEditing(focusEditor);
    setConfirmDelete(false);
    setOpen(focusEditor);
    if (!focusEditor) return;
    const timer = window.setTimeout(() => {
      document.querySelector('[data-testid="ayah-note-section"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
    return () => window.clearTimeout(timer);
  }, [globalAyahNumber, focusEditor]);

  const saveNote = useSaveAyahNote();
  const deleteNote = useDeleteAyahNote();

  const refreshTadabbor = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/tadabbor/today"] });
    queryClient.invalidateQueries({ queryKey: getGetRewardsSummaryQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListRewardRulesQueryKey() });
  };

  const writeCache = (updater: (list: AyahNote[]) => AyahNote[]) => {
    queryClient.setQueryData<AyahNote[]>(queryKey, (prev) => updater(prev ?? []));
  };

  const handleSave = (raw: string) => {
    const content = raw.trim();
    if (!content) return;
    saveNote.mutate(
      { globalAyahNumber, data: { content } },
      {
        onSuccess: (saved) => {
          writeCache((list) =>
            [...list.filter((n) => n.globalAyahNumber !== globalAyahNumber), saved].sort(
              (a, b) => a.globalAyahNumber - b.globalAyahNumber,
            ),
          );
          queryClient.invalidateQueries({ queryKey });
          refreshTadabbor();
          setEditing(false);
          toast({ title: t("notes.saved") });
        },
        onError: (err) => {
          if (isOfflineQueued(err)) {
            const now = new Date().toISOString();
            writeCache((list) =>
              [
                ...list.filter((n) => n.globalAyahNumber !== globalAyahNumber),
                { globalAyahNumber, pageNumber, content, createdAt: note?.createdAt ?? now, updatedAt: now },
              ].sort((a, b) => a.globalAyahNumber - b.globalAyahNumber),
            );
            setEditing(false);
            toast({ title: t("offline.savedLocally") });
            return;
          }
          toast({ title: t("notes.saveFailed"), variant: "destructive" });
        },
      },
    );
  };

  const handleDelete = () => {
    deleteNote.mutate(
      { globalAyahNumber },
      {
        onSuccess: () => {
          writeCache((list) => list.filter((n) => n.globalAyahNumber !== globalAyahNumber));
          queryClient.invalidateQueries({ queryKey });
          refreshTadabbor();
          setConfirmDelete(false);
          toast({ title: t("notes.deleted") });
        },
        onError: (err) => {
          if (isOfflineQueued(err)) {
            writeCache((list) => list.filter((n) => n.globalAyahNumber !== globalAyahNumber));
            setConfirmDelete(false);
            toast({ title: t("offline.savedLocally") });
            return;
          }
          toast({ title: t("notes.deleteFailed"), variant: "destructive" });
        },
      },
    );
  };

  const showEditor = editing || (!note && !notesQuery.isLoading);

  return (
    <Collapsible open={open} onOpenChange={setOpen} data-testid="ayah-note-section">
      <CollapsibleTrigger
        className="flex w-full items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm font-medium hover:bg-muted/70 transition-colors group"
        data-testid="ayah-note-trigger"
      >
        <span className="flex items-center gap-2 text-start">
          <NotebookPen className="w-4 h-4 text-primary shrink-0" />
          <span className="flex flex-col">
            <span className="flex items-center gap-2">
              {t("notes.title")}
              {note && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-primary/10 text-primary border border-primary/20" data-testid="ayah-note-has-note">
                  {t("notes.hasNote")}
                </span>
              )}
            </span>
            <span className="text-xs font-normal text-muted-foreground">{t("notes.ayahSubtitle")}</span>
          </span>
        </span>
        <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent className="rounded-md border border-t-0 px-4 py-3 -mt-px bg-background" data-testid="ayah-note-content">
        <StudyFontSizeControl field="tadabborFontSize" {...noteFont} />
        {notesQuery.isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : notesQuery.isError && !notesQuery.data ? (
          <p className="text-sm text-muted-foreground">{t("notes.loadError")}</p>
        ) : showEditor ? (
          <NoteEditor
            key={`${globalAyahNumber}-${note?.updatedAt ?? "new"}`}
            initial={note?.content ?? ""}
            fontSize={noteFont.size}
            saving={saveNote.isPending}
            onSave={handleSave}
            onCancel={note ? () => setEditing(false) : undefined}
          />
        ) : note ? (
          <div className="space-y-3">
            <NoteContent content={note.content} fontSize={noteFont.size} />
            <div className="flex items-center justify-between gap-2 flex-wrap border-t pt-2">
              <span className="text-[11px] text-muted-foreground">
                {t("notes.updatedAt", { date: new Date(note.updatedAt).toLocaleDateString(i18n.language) })}
              </span>
              {confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{t("notes.deleteConfirm")}</span>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)} disabled={deleteNote.isPending}>
                    {t("notes.cancel")}
                  </Button>
                  <Button size="sm" variant="destructive" onClick={handleDelete} disabled={deleteNote.isPending} data-testid="ayah-note-delete-confirm">
                    {t("notes.delete")}
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)} className="text-muted-foreground hover:text-destructive" data-testid="ayah-note-delete">
                    <Trash2 className="w-3.5 h-3.5 me-1" />
                    {t("notes.delete")}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditing(true)} data-testid="ayah-note-edit">
                    <Pencil className="w-3.5 h-3.5 me-1" />
                    {t("notes.edit")}
                  </Button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  );
}

// ── Reader section ─────────────────────────────────────────────────────

export function PageNotesSection({ pageNumber }: { pageNumber: number }) {
  const { t, i18n } = useTranslation();
  const noteFont = useStudyFontSize("tadabborFontSize");
  const isAr = i18n.language.startsWith("ar");
  const params = { pageNumber };
  const notesQuery = useListAyahNotes(params, {
    query: { queryKey: getListAyahNotesQueryKey(params), enabled: pageNumber > 0 },
  });
  const notes = notesQuery.data ?? [];

  // Surah name + in-surah number for each note's label; the index is
  // memoised app-wide so this is free after the first load.
  const [index, setIndex] = useState<Map<number, AyahIndexEntry> | null>(null);
  useEffect(() => {
    if (notes.length === 0 || index) return;
    let cancelled = false;
    getAyahIndex()
      .then((entries) => {
        if (!cancelled) setIndex(new Map(entries.map((e) => [e.globalAyahNumber, e])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [notes.length, index]);

  return (
    <Collapsible data-testid="reader-notes-section">
      <CollapsibleTrigger
        className="flex w-full items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm font-medium hover:bg-muted/70 transition-colors group"
        data-testid="reader-notes-trigger"
      >
        <span className="flex items-center gap-2 text-start">
          <NotebookPen className="w-4 h-4 text-primary shrink-0" />
          <span>{t("notes.pageTitle")}</span>
          {notes.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-primary/10 text-primary border border-primary/20 tabular-nums" data-testid="reader-notes-count">
              {notes.length}
            </span>
          )}
        </span>
        <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 shrink-0" />
      </CollapsibleTrigger>
      <CollapsibleContent className="rounded-md border border-t-0 -mt-px bg-background" data-testid="reader-notes-content">
        <div className="px-3"><StudyFontSizeControl field="tadabborFontSize" {...noteFont} /></div>
        {notesQuery.isLoading ? (
          <div className="p-3">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : notesQuery.isError && !notesQuery.data ? (
          <p className="p-3 text-sm text-muted-foreground">{t("notes.loadError")}</p>
        ) : notes.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground" data-testid="reader-notes-empty">
            {t("notes.pageEmpty")}
          </p>
        ) : (
          <ol className="divide-y">
            {notes.map((n) => {
              const entry = index?.get(n.globalAyahNumber);
              return (
                <li key={n.globalAyahNumber} className="px-3 py-3 space-y-1.5" data-testid={`reader-note-${n.globalAyahNumber}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-primary">
                      {entry
                        ? t("notes.ayahLabel", {
                            surah: (isAr ? SURAHS[entry.surahNumber - 1]?.arabic : undefined) ?? entry.surahName,
                            n: entry.numberInSurah,
                          })
                        : `#${n.globalAyahNumber}`}
                    </span>
                    <Link
                      href={`/ayahs/${n.globalAyahNumber}`}
                      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                      data-testid={`reader-note-open-${n.globalAyahNumber}`}
                    >
                      <Pencil className="w-3 h-3" />
                      {t("notes.openAyah")}
                    </Link>
                  </div>
                  <NoteContent content={n.content} fontSize={noteFont.size} />
                </li>
              );
            })}
          </ol>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
