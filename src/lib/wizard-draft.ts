// The unfinished «Новый проект» wizard, kept on this device until the project is created. Nothing is sent to the server:
// before a project exists there is nowhere to keep it. The key holds the person and the workspace, so another account on the
// same device never gets this text; an abandoned draft is dropped after a month.
export type WizardDraft = {
  /** The wizard was on screen: a reload opens it again at the same step. */
  open: boolean;
  step: number; story: string; answers: Record<string, unknown>; name: string; siteLocale: "ru" | "en";
  start: string; typeKey: string | null; pickYourself: boolean;
};

const PREFIX = "bp_wizard:";
const KEEP_MS = 30 * 86_400_000;

export function saveWizardDraft(owner: string, draft: WizardDraft): void {
  try { window.localStorage.setItem(PREFIX + owner, JSON.stringify({ v: 1, savedAt: Date.now(), draft })); } catch { /* private mode or no space: the wizard still works */ }
}

export function clearWizardDraft(owner: string): void {
  try { window.localStorage.removeItem(PREFIX + owner); } catch { /* nothing to clear */ }
}

export function readWizardDraft(owner: string): WizardDraft | null {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFIX + owner) ?? "null") as { v?: number; savedAt?: number; draft?: Partial<WizardDraft> } | null;
    if (!raw || raw.v !== 1 || !raw.draft) return null;
    if (Date.now() - (raw.savedAt ?? 0) > KEEP_MS) { clearWizardDraft(owner); return null; }
    const d = raw.draft;
    const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
    return {
      open: d.open === true, step: [1, 2, 3, 4].includes(d.step as number) ? d.step as number : 1,
      story: text(d.story, 1000), answers: d.answers && typeof d.answers === "object" ? d.answers : {}, name: text(d.name, 120),
      siteLocale: d.siteLocale === "en" ? "en" : "ru", start: text(d.start, 40), typeKey: typeof d.typeKey === "string" ? d.typeKey : null,
      pickYourself: d.pickYourself === true,
    };
  } catch { return null; }
}
