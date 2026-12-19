"use client";

import Link from "next/link";
import StageCost from "./stage-cost";
import StageRequests from "./stage-requests";

import ApprovalPanel from "./approval";
import StageRoute from "./stage-route";
import ProposalsPanel, { RaiseRequest } from "../../proposals";
import PlaybookCard from "./playbook-card";
import CommentsPanel from "./comments";
import ReviewPanel from "./review";
import type { ReviewFlags } from "./diagrams";
import StageFilesPanel from "./files";
import ConfidentialityGate from "../../confidentiality-gate";
import Watermark from "./watermark";
import InterviewPanel from "./interview";
import { t, dateLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ApiError, api } from "@/lib/api";
import {
  explainError, isPlanMessage, stageFiles, type StageFile, originLabels, statusTone, type Content, type Design, type Journey, type Offer, type SiteCheck, type QualityReport, type StageDetail, type Sitemap, CustomerPaths, type Catalog,
} from "@/lib/journey";
import { ContentEditor, DesignPicker, FieldsForm } from "./editors";
import { SpecialistsPanel, SuggestionsPanel } from "./specialists";
import ChangesPanel from "./changes";
import QualityReportView from "./quality-report";
import QualityProfilePicker from "./quality-profile-picker";
import BrowserCheckPanel from "./browser-check";
import StarterCodePanel from "./starter-code";
import AppCodePanel from "./app-code";
import AgentPanel from "./agent-panel";
import NetworkAgentPanel from "./network-agent-panel";
import { TimesheetPanel } from "./timesheet";
import { ScheduleEditor, type Schedule } from "./schedule-editor";
import { TechPlanView, type TechPlan } from "./techplan-view";
import { ArchitectureEditor, type ArchitectureDesign } from "./architecture-editor";
import StructuredAiChange from "./structured-ai";
import { designDiff } from "./architecture-changes";
import { contractsDiff, roadmapDiff, testplanDiff } from "./engineering-changes";
import { applyArchFix } from "./architecture-changes";
import { ContractsEditor, type Contracts } from "./contracts-editor";
import { RoadmapEditor, type Roadmap } from "./roadmap-editor";
import { TestPlanEditor, type TestPlan } from "./testplan-editor";
import { LaunchEditor, type LaunchChecklist } from "./launch-editor";
import { ModuleEditor, type ModuleWork } from "./module-editor";
import { ProcessEditor, blankProcess, type BusinessProcess } from "./process-editor";
import ProcessAiChange from "./process-ai";
import StagePassport from "./passport";
import { applyFix, type AutoFix } from "./process-changes";
import { SitemapEditor, blankSitemap } from "./sitemap-editor";
import { PathsEditor } from "./paths-editor";
import { ConceptShare } from "./concept-share";
import { IdeaEditor, blankIdea, type IdeaReview } from "./idea-editor";
import { SuggestionsEditor, type Suggestions } from "./suggestions-editor";
import { ConceptDocumentView, ConceptDownloads, ConceptEditor, blankConcept, withOwnerParts, type Concept, type ConceptDocument } from "./concept-editor";
import { CatalogEditor } from "./catalog-editor";
import { FeaturesEditor, HandoffView, PrototypeView, ScreensEditor, blankFeatures, blankScreens, type AppFeatures, type AppScreens } from "./webapp-editors";
import { formatTenge } from "@/lib/money";
import styles from "../../../journey.module.css";
import AppHeader from "../../../../app-header";

type SaveAs = "one_off" | "stage_rule" | "project_rule";
const defaultDesign: Design = { palette: "forest", font: "modern", corners: "rounded", heroLayout: "centered" };
const blankContent: Content = {
  sections: [
    { key: "hero", type: "hero", title: "", text: "", items: [], buttonLabel: t("Связаться") },
    { key: "contacts", type: "contacts", title: t("Контакты"), text: "", items: [], buttonLabel: t("Связаться") },
  ],
  seo: { title: "", description: "" },
};

function summarize(key: string, content: unknown): string {
  if (!content) return "";
  if (key === "paths") { const value = content as { paths?: Array<{ who: string }> }; return (value.paths ?? []).map((path) => path.who).filter(Boolean).join(", "); }
  if (key === "story") { const story = content as Record<string, string | null>; return [story.name, story.essence].filter(Boolean).join(" — "); }
  if (key === "goal") { const brief = content as Record<string, string | null>; return [brief.businessName, brief.whatYouDo].filter(Boolean).join(" — "); }
  if (key === "offer") return t("Услуг: {0}", [(content as Offer).services.length]);
  if (key === "content") return t("Блоков: {0}", [(content as Content).sections.length]);
  if (key === "design") return t("Стиль выбран");
  if (key === "techplan") return t("План версии {0}", [(content as TechPlan).planVersion]);
  if (key === "schedule") { const schedule = content as Schedule; return t("Услуг для записи: {0}, мастеров: {1}", [schedule.services.length, schedule.masters.length]); }
  return "";
}

type SpecFound = { summary: boolean; roles: number; features: number; acceptance: number; requirements: number; limits: number; questions: number };

export default function StagePage() {
  const router = useRouter();
  const { projectId, stageKey } = useParams<{ projectId: string; stageKey: string }>();
  const [detail, setDetail] = useState<StageDetail | null>(null);
  const [draft, setDraft] = useState<unknown>(null);
  const [dirty, setDirty] = useState(false);
  // The draft was filled by the platform, the person has not changed anything yet: nothing of theirs can be lost.
  const [prefilled, setPrefilled] = useState(false);
  const [error, setError] = useState("");
  // A specialist whose confidentiality terms wait for acceptance sees them instead of the project.
  const [gated, setGated] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [instruction, setInstruction] = useState("");
  const [saveAs, setSaveAs] = useState<SaveAs>("one_off");
  const [importText, setImportText] = useState("");
  // «Есть своё ТЗ?»: documents of the stage to lay out, and what the last import found.
  const [importDocs, setImportDocs] = useState<StageFile[] | null>(null);
  const [importReport, setImportReport] = useState<{ found: SpecFound; issues: string[] } | null>(null);
  type ImportResult = { status: string; issues: Array<{ message: string }>; found?: SpecFound };
  const afterImport = (result: ImportResult) => {
    if (result.found) setImportReport({ found: result.found, issues: result.issues.map((issue) => issue.message) });
    setMessage(result.status === "imported" ? t("Материалы добавлены, этап засчитан. Следующие этапы открыты.") : t("Материалы добавлены как черновик. Проверьте его и дополните то, чего не хватает."));
  };
  const loadImportDocs = async () => {
    try { setImportDocs((await stageFiles.list(projectId, stageKey)).files.filter((file) => ["pdf", "docx", "text"].includes(file.kind))); } catch (caught) { setError(explainError(caught)); }
  };
  const [preview, setPreview] = useState<string | null>(null);
  // Multi-page sites: the pages the preview can switch between, and which one is shown.
  const [previewPages, setPreviewPages] = useState<Array<{ path: string; title: string }>>([]);
  const [previewPage, setPreviewPage] = useState("/");
  const [previewVersion, setPreviewVersion] = useState<string | undefined>(undefined);
  const [nextStageKey, setNextStageKey] = useState<string | null>(null);
  const [requestPrice, setRequestPrice] = useState<number | null>(null);
  const [spendLimit, setSpendLimit] = useState<{ amount: number; left: number; percent: number; warn: boolean; blocked: boolean } | null>(null);
  const loadBudget = useCallback(() => {
    // Specialists don't see project money; the request just fails quietly for them.
    api<{ perRequest: number | null; limit: typeof spendLimit }>(`/projects/${projectId}/budget`).then((budget) => { setRequestPrice(budget.perRequest); setSpendLimit(budget.limit ?? null); }).catch(() => undefined);
  }, [projectId]);
  useEffect(() => { loadBudget(); }, [loadBudget]);

  const [proposalsVersion, setProposalsVersion] = useState(0);
  const [teamVersion, setTeamVersion] = useState(0);
  const load = useCallback(async () => {
    try {
      const next = await api<StageDetail>(`/projects/${projectId}/stages/${stageKey}`);
      setDetail(next);
      // The story from the project's start fills «своими словами», so the owner does not retell it.
      const intro = next.options.brief?.intro;
      if (intro && next.stage.artifactType !== "story") setInstruction((current) => current || intro.slice(0, 1000));
      const type = next.stage.artifactType;
      // An app's plan accepted before designs were editable starts from the first design the platform prepared.
      const previewDesign = type === "techplan" ? next.options.techplan?.preview?.design ?? null : null;
      const current = next.current?.content && previewDesign && !(next.current.content as { design?: unknown }).design ? { ...(next.current.content as object), design: previewDesign } : next.current?.content;
      setDraft(current ?? (type === "story" ? { name: next.options.story?.name ?? "", story: next.options.brief?.intro ?? null } : type === "brief" ? {} : type === "offer" ? { services: [], hours: null } : type === "design" ? defaultDesign : type === "schedule" ? next.options.schedule?.template ?? null : type === "contracts" ? next.options.contracts?.template ?? null : type === "roadmap" ? next.options.roadmap?.template ?? null : type === "testplan" ? next.options.testplan?.template ?? null : type === "launch" ? { items: [] } : type === "module" ? { summary: "" } : type === "techplan" ? { ownerNotes: null, ...(next.options.techplan?.preview?.design ? { design: next.options.techplan.preview.design } : {}) } : null));
      setPrefilled(!next.current);
      // A first style choice or the prefilled schedule is a ready-to-save draft: offer «Сохранить» right away.
      setDirty(!next.current && ((type === "story" && Boolean(next.options.brief?.intro)) || type === "design" || type === "schedule" || (type === "contracts" && Boolean(next.options.contracts?.template)) || (type === "roadmap" && Boolean(next.options.roadmap?.template)) || (type === "testplan" && Boolean(next.options.testplan?.template)) || type === "launch" || type === "module" || (type === "techplan" && Boolean(next.options.techplan?.preview))) && next.stage.canEdit);
      return next;
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) { router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`); return null; }
      if (caught instanceof ApiError && caught.message === "CONFIDENTIALITY_NOT_ACCEPTED") { setGated(true); return null; }
      setError(explainError(caught));
      return null;
    }
  }, [projectId, stageKey, router]);

  useEffect(() => { void load(); }, [load]);
  const reopenGate = useCallback(() => { setGated(false); void load(); }, [load]);

  useEffect(() => {
    if (!dirty || prefilled) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, prefilled]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setError(""); setMessage("");
    try { await action(); } catch (caught) { setError(explainError(caught)); } finally { setBusy(""); }
  }

  const edit = (next: unknown) => { setDraft(next); setDirty(true); setPrefilled(false); };

  async function saveDraft(): Promise<StageDetail | null> {
    const saved = await api<{ versionNumber: number; changed: string[] }>(`/projects/${projectId}/stages/${stageKey}/draft`, {
      method: "PUT", body: JSON.stringify({ content: draft, baseVersionId: detail?.current?.id ?? null }),
    });
    const next = await load();
    setMessage(saved.changed.length ? t("Сохранено — версия {0}. Изменённые вами места защищены от перезаписи ИИ.", [saved.versionNumber]) : t("Изменений нет."));
    return next;
  }

  async function askAi(options: { instruction?: string; targetKey?: string; saveAs?: SaveAs }) {
    if (dirty) await saveDraft();
    const result = await api<{ versionNumber: number; provider: string }>(`/projects/${projectId}/stages/${stageKey}/generate`, {
      method: "POST",
      body: JSON.stringify({ ...(options.instruction ? { instruction: options.instruction, saveAs: options.saveAs ?? "one_off" } : {}), ...(options.targetKey ? { targetKey: options.targetKey } : {}) }),
    });
    await load();
    setPreview(null);
    setMessage(result.provider === "template"
      ? t("Готов черновик по шаблону (версия {0}). Замените места в [квадратных скобках] своими данными.", [result.versionNumber])
      : t("ИИ подготовил версию {0}. Проверьте её — если что-то не так, напишите, что поменять.", [result.versionNumber]));
  }

  async function showPreview(versionId?: string, page = "/") {
    if (dirty) await saveDraft();
    const query = new URLSearchParams({ ...(versionId ? { versionId } : {}), ...(page !== "/" ? { page } : {}) }).toString();
    const data = await api<{ html: string; pages?: Array<{ path: string; title: string }> }>(`/projects/${projectId}/preview${query ? `?${query}` : ""}`);
    setPreview(data.html);
    setPreviewPages(data.pages ?? []);
    setPreviewPage(page);
    setPreviewVersion(versionId);
  }

  async function toggleLock(key: string, locked: boolean) {
    await run("lock", async () => {
      const data = await api<{ lockedKeys: string[] }>(`/projects/${projectId}/stages/${stageKey}/locks`, { method: "POST", body: JSON.stringify({ key, locked }) });
      setDetail((current) => (current ? { ...current, stage: { ...current.stage, lockedKeys: data.lockedKeys } } : current));
    });
  }

  async function accept() {
    if (!detail?.current) return;
    await run("accept", async () => {
      const journey = await api<Journey>(`/projects/${projectId}/stages/${stageKey}/accept`, { method: "POST", body: JSON.stringify({ versionId: detail.current!.id }) });
      await load();
      setNextStageKey(journey.nextAction.stageKey);
      setMessage(journey.nextAction.stageKey ? t("Этап принят. Дальше: «{0}».", [journey.nextAction.title]) : t("Этап принят. Все этапы проекта готовы — скачайте результат на странице проекта."));
    });
  }

  async function submit() {
    if (!detail?.current) return;
    await run("submit", async () => {
      await api(`/projects/${projectId}/stages/${stageKey}/submit`, { method: "POST", body: JSON.stringify({ versionId: detail.current!.id }) });
      await load();
      setMessage(t("Отправлено владельцу на приёмку. Пока он проверяет, этап нельзя менять."));
    });
  }

  async function approve() {
    if (!detail?.current) return;
    const comment = window.prompt(t("Одобрить версию {0}? Можно оставить комментарий (необязательно).", [detail.current.versionNumber]), "");
    if (comment === null) return;
    await run("approve", async () => {
      const next = await api<StageDetail>(`/projects/${projectId}/stages/${stageKey}/approve`, { method: "POST", body: JSON.stringify({ versionId: detail.current!.id, comment: comment.trim() || null }) });
      await load();
      setMessage(next.stage.status === "approved" ? t("Одобрено. Набраны все нужные одобрения — этап принят.") : t("Одобрено: {0} из {1}.", [next.stage.approval.approved ?? 0, next.stage.approval.required ?? 0]));
    });
  }

  async function requestChanges() {
    const note = window.prompt(t("Что нужно доработать? Специалист увидит этот комментарий."));
    if (!note || note.trim().length < 2) return;
    await run("changes", async () => {
      await api(`/projects/${projectId}/stages/${stageKey}/request-changes`, { method: "POST", body: JSON.stringify({ note: note.trim() }) });
      await load();
      setMessage(t("Этап возвращён на доработку с вашим комментарием."));
    });
  }

  const [skipReason, setSkipReason] = useState<string | null>(null);
  async function skip() {
    const reason = (skipReason ?? "").trim();
    if (reason.length < 10) { setError(t("Напишите причину — хотя бы 10 символов.")); return; }
    await run("skip", async () => {
      const journey = await api<Journey>(`/projects/${projectId}/stages/${stageKey}/skip`, { method: "POST", body: JSON.stringify({ reason }) });
      setSkipReason(null);
      await load();
      setNextStageKey(journey.nextAction.stageKey);
      setMessage(t("Этап пропущен. Следующие этапы открыты, к этому можно вернуться в любой момент."));
    });
  }

  async function reopen() {
    if (detail?.stage.status === "skipped") {
      await run("reopen", async () => {
        await api(`/projects/${projectId}/stages/${stageKey}/reopen`, { method: "POST" });
        await load();
        setMessage(t("Этап снова открыт — можно заполнить его."));
      });
      return;
    }
    if (!window.confirm(t("Изменить принятый этап? Этапы, которые построены на нём, нужно будет проверить ещё раз."))) return;
    await run("reopen", async () => {
      await api(`/projects/${projectId}/stages/${stageKey}/reopen`, { method: "POST" });
      await load();
      setMessage(t("Этап снова открыт для изменений."));
    });
  }

  if (error && !detail && !gated) return <Shell projectId={projectId} title=""><p className={`${styles.notice} ${styles.error}`} role="alert">{error}{isPlanMessage(error) && <> <Link href="/account/plan" style={{ color: "inherit", fontWeight: 700 }}>{t("Открыть тариф →")}</Link></>}</p></Shell>;
  if (gated) return <Shell projectId={projectId} title=""><ConfidentialityGate projectId={projectId} onAccepted={reopenGate} /></Shell>;
  if (!detail) return <Shell projectId={projectId} title=""><p className={styles.muted}>{t("Загружаем этап…")}</p></Shell>;

  const { stage, ai } = detail;
  const tone = statusTone[stage.status];
  const accepted = stage.status === "approved" || stage.status === "imported";
  // The owner decides how a lead changes the stage (only by hand, only through the AI, or both); the server checks it too.
  const editMode = detail.access?.editMode ?? "both";
  const canType = stage.canEdit && editMode !== "ai_only";
  const canAi = stage.canEdit && editMode !== "manual_only";
  // An application's architecture as saved: what «Исправить» and «Изменить через ИИ» start from.
  // Contracts, plan and test plan: «Изменить через ИИ» with a preview listed by name.
  const engineering = stage.artifactType === "contracts" ? { diff: contractsDiff, intro: t("Напишите, что поменять в контрактах. ИИ покажет, какие модули, операции, события и интеграции добавит, изменит и уберёт, а проверка — не стали ли права шире ТЗ. Сохраните, только если всё устраивает."), placeholder: t("Например: добавь отмену записи с возвратом денег") }
    : stage.artifactType === "roadmap" ? { diff: roadmapDiff, intro: t("Напишите, что поменять в плане. ИИ покажет, какие модули, задачи и риски изменит; срок и критический путь пересчитаются сами. Сохраните, только если всё устраивает."), placeholder: t("Например: перенеси отчёты во второй выпуск") }
    : stage.artifactType === "testplan" ? { diff: testplanDiff, intro: t("Напишите, что добавить или поменять в плане проверки. ИИ покажет новые и изменённые кейсы — его кейсы помечены «от ИИ». Сохраните, только если всё устраивает."), placeholder: t("Например: добавь типичные для нашей отрасли злоупотребления клиентов") }
    : null;
  const currentDesign = stage.artifactType === "techplan" ? ((detail.current?.content as { design?: ArchitectureDesign | null } | undefined)?.design ?? null) : null;
  const aiUsable = ai.level !== "none" && ai.configured && canAi && stage.inputsReady;
  const issueKeys = detail.issues.map((issue) => issue.key);
  const siteChecks = stage.artifactType === "site" || stage.artifactType === "handoff" ? ((detail.current?.content as { checks?: SiteCheck[] } | undefined)?.checks ?? []) : [];
  const quality = stage.artifactType === "site" ? ((detail.current?.content as { quality?: QualityReport | null } | undefined)?.quality ?? null) : null;
  const failedRequired = [...siteChecks.filter((check) => check.required && check.status === "failed"),
    ...(stage.artifactType === "site" && detail.current && (!quality || quality.status === "failed") ? [{ id: "quality", status: "failed" as const, title: t("Проверка перед публикацией"), details: "", required: true }] : [])];
  const specialist = detail.viewer.kind === "specialist";
  const policy = Boolean(stage.approval?.policy);
  const assignment = detail.viewer.assignments.find((item) => item.stageKey === stage.key) ?? null;
  const submitBlocked = dirty || !stage.canSubmit || detail.issues.length > 0 || !stage.inputsReady;
  const submitReason = stage.changesPending ? t("Сначала решите по изменению предыдущего этапа (вверху страницы).") : dirty ? t("Сначала сохраните изменения.") : !detail.current ? t("Сначала сделайте черновик.")
    : !stage.inputsReady ? t("Предыдущие этапы ещё не приняты владельцем.") : detail.issues.length > 0 ? t("Заполните то, чего не хватает (список выше).") : t("Владелец проверит результат и примет этап или вернёт с комментарием.");
  const sectionTargets = stage.artifactType === "content" && detail.current
    ? (detail.current.content as Content).sections.map((section) => ({ key: section.key, label: section.title || detail.options.sectionTypes[section.type] })) : [];
  const acceptBlocked = dirty || !stage.canAccept || detail.issues.length > 0 || failedRequired.length > 0;
  const impactText = stage.impact?.willNotify.length ? t("Этапы {0} получат уведомление об изменении.", [stage.impact.willNotify.map((item) => `«${item.title}»`).join(", ")]) : stage.impact?.opens.length ? t("Откроется: {0}.", [stage.impact.opens.map((item) => `«${item.title}»`).join(", ")]) : "";
  const reviewBlocked = detail.review?.uncoveredBlocking.length ?? 0;
  // Review findings by the place they are about, for the diagrams; none while there are unsaved edits (they would be stale).
  const reviewFlags: ReviewFlags = {};
  if (!dirty && detail.review) {
    for (const finding of detail.review.findings) if (finding.target && !finding.overridden) (reviewFlags[finding.target] ??= []).push({ id: finding.id, severity: finding.severity, where: finding.where, message: finding.message, fix: finding.fix, advice: false });
    for (const finding of detail.review.ai?.findings ?? []) if (finding.target) (reviewFlags[finding.target] ??= []).push({ id: finding.id, severity: finding.severity, where: finding.where, message: finding.message, fix: finding.fix, advice: true });
  }
  const outputsMissing = (detail.outputs?.items ?? []).filter((item) => item.level === "required" && !item.met).length;
  // Accepting the stage also accepts specialists' time nobody has reviewed: the owner sees it before pressing «Принять».
  const pendingTimeText = stage.pendingTime ? t("Вместе с этапом будет принято непроверенное время специалистов: {0} мин (вручную внесено {1} мин), к оплате добавится {2}. Проверьте записи в табеле этапа.", [stage.pendingTime.minutes, stage.pendingTime.manualMinutes, formatTenge(stage.pendingTime.amount)]) : "";
  const acceptReason = stage.blockingComments ? t("Есть открытые блокирующие замечания — их нужно закрыть до приёмки.") : outputsMissing ? t("Этап ещё не отдаёт следующим этапам всё обязательное — смотрите «Что получит следующий этап».") : reviewBlocked ? t("Проверка качества нашла блокирующие замечания — исправьте их или объясните, почему этап можно принять.") : stage.waitingBranches?.length ? t("Ждём решения по изменениям (вверху страницы).") : stage.changesPending ? t("Сначала решите по изменению предыдущего этапа (вверху страницы).") : dirty ? t("Сначала сохраните изменения.")
    : !stage.inputsReady ? t("Сначала примите предыдущие этапы.")
      : detail.issues.length > 0 ? t("Заполните то, чего не хватает (список выше).")
        : failedRequired.length > 0 ? t("Исправьте непройденные проверки.")
          : !detail.current ? t("Сначала сделайте черновик.") : [stage.acceptExplanation, impactText, pendingTimeText].filter(Boolean).join(" ");

  return (
    <Shell projectId={projectId} title={stage.title}>
      {detail.watermark && <Watermark label={detail.watermark} />}
      <div className={styles.split}>
      <div className={styles.work}>
      <StageRoute projectId={projectId} stageKey={stageKey} />
      <div className={styles.workHead}>
        <h1 className={styles.h1}>{stage.title}</h1>
        <span className={`${styles.chip} ${styles[tone]}`} title={stage.statusExplanation}>{stage.statusLabel}</span>
      </div>
      {stage.statusExplanation && <p className={styles.small} style={{ margin: "0 0 16px" }}>{stage.statusExplanation}</p>}
      {/* The stage passport: open while the stage is new, folded once there is a result. */}
      <StagePassport purpose={stage.purpose} outcome={stage.outcome} guide={stage.guide} inputs={detail.inputs} acceptance={stage.acceptance} open={!detail.current} />
      {stage.artifactType === "site" && detail.options.technology === "developer" && (
        <p className={`${styles.notice} ${styles.info}`}>{t("Выбран свой стек у разработчика: сайт он делает и размещает сам, проверки и публикация BuildPath к нему не применяются. Сборка с ИИ ниже сделает сайт на технологиях BuildPath — это удобно как образец для разработчика.")}{" "}<Link href={`/projects/${projectId}/choices/technologies`}>{t("Изменить решение →")}</Link></p>
      )}
      {stage.artifactType === "site" && detail.options.technology === "constructor" && (
        <p className={`${styles.notice} ${styles.info}`}>{t("Выбран конструктор сайтов: сайт соберёте там, перенеся тексты вручную. Сборка с ИИ сделает сайт на технологиях BuildPath — как образец того, что получится.")}{" "}<Link href={`/projects/${projectId}/choices/technologies`}>{t("Изменить решение →")}</Link></p>
      )}
      {stage.artifactType === "site" && detail.options.technology === null && (
        <p className={styles.small} style={{ margin: "-6px 0 14px" }}>{t("Сборка делается на технологиях BuildPath. Нужен свой стек или конструктор?")}{" "}<Link href={`/projects/${projectId}/choices/technologies`}>{t("Сравнить варианты →")}</Link></p>
      )}

      {specialist && assignment && (
        <p className={`${styles.notice} ${styles.info}`}>
          {assignment.status === "completed"
            ? t("Владелец принял этап. Менять его больше нельзя, смотреть можно ещё несколько дней.")
            : assignment.role === "lead"
              ? t("Вы ведущий этого этапа: направляйте ИИ, правьте результат и отправьте его владельцу на приёмку.{0}", [assignment.aiBudget !== null ? t(" Запросов к ИИ: {0} из {1}.", [assignment.aiUsed, assignment.aiBudget]) : ""])
              : t("Вы консультант этого этапа: смотрите результат и предлагайте правки — ведущий или владелец отправит их ИИ.")}
        </p>
      )}
      {stage.status === "changes_requested" && stage.reviewNote && (
        <p className={`${styles.notice} ${styles.warn}`}><strong>{policy ? t("Просят доработать:") : t("Владелец просит доработать:")}</strong> {stage.reviewNote}</p>
      )}
      {stage.status === "in_review" && policy && (
        <p className={`${styles.notice} ${styles.info}`}>{stage.approval.canApprove ? t("Этап ждёт вашей проверки. Посмотрите результат: одобрите версию или верните с комментарием.") : t("Этап на проверке. Пока проверяющие смотрят, менять его нельзя.")}</p>
      )}
      {stage.status === "in_review" && !policy && (
        <p className={`${styles.notice} ${styles.info}`}>{stage.canRequestChanges ? t("Специалист отправил этап вам на приёмку. Посмотрите результат и примите его или верните с комментарием.") : t("Этап на приёмке у владельца. Пока он проверяет, менять его нельзя.")}</p>
      )}

      <ChangesPanel projectId={projectId} stageKey={stageKey} onChange={() => void load()} />

      {stage.contract && (
        <section className={`${styles.card} ${styles.contractCard}`} aria-label={t("Контракт")}>
          <p className={styles.kicker}>{t("Контракт этапов")}</p>
          <p style={{ margin: "0 0 8px" }}>{stage.contract.explanation}</p>
          {stage.impact && stage.impact.opens.length > 1 && <p className={styles.small} style={{ margin: 0 }}>{t("После утверждения одновременно откроются:")}{" "}{stage.impact.opens.map((item) => `«${item.title}»`).join(", ")}.</p>}
        </section>
      )}
      {stage.waitingBranches && stage.waitingBranches.length > 0 && (
        <div className={`${styles.notice} ${styles.warn}`}>
          {[...new Set(stage.waitingBranches.map((item) => item.sourceTitle))].map((source) => (
            <p key={source} style={{ margin: "0 0 6px" }}>
              {t("Изменился этап «")}{source}{t("». Ждём решения этапов:")}{" "}{stage.waitingBranches!.filter((item) => item.sourceTitle === source).map((item, index) => (
                <span key={item.stageKey}>{index > 0 ? ", " : ""}<Link href={`/projects/${projectId}/stages/${item.stageKey}`}>«{item.title}»</Link></span>
              ))}.
            </p>
          ))}
          <span>{t("Пока они не решат, этот этап нельзя собрать и принять — иначе части сайта будут сделаны по разным версиям.")}</span>
        </div>
      )}



      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}{isPlanMessage(error) && <> <Link href="/account/plan" style={{ color: "inherit", fontWeight: 700 }}>{t("Открыть тариф →")}</Link></>}</p>}
      {message && (
        <p className={`${styles.notice} ${styles.success}`} role="status">{message}
          {nextStageKey && accepted && <><br /><Link className={styles.back} href={`/projects/${projectId}/stages/${nextStageKey}`}>{t("Перейти к следующему этапу →")}</Link></>}
        </p>
      )}

      {stage.status === "locked" && (
        <div className={`${styles.notice} ${styles.info}`}>
          {t("Этот этап откроется, когда будут приняты:")}{" "}{detail.inputs.filter((input) => !input.satisfied).map((input) => `«${input.title}»`).join(", ")}.
          <br /><Link className={styles.back} href={`/projects/${projectId}`}>{t("← К списку этапов")}</Link>
        </div>
      )}


      {stage.status === "stale" && <p className={`${styles.notice} ${styles.warn}`}>{t("Предыдущий этап изменился. Посмотрите, что изменилось, вверху страницы и решите: обновить этот этап или оставить его как есть.")}</p>}
      {!stage.inputsReady && stage.status !== "locked" && !accepted && (
        <p className={`${styles.notice} ${styles.info}`}>{t("Можно готовить этап заранее, но принять его получится после того, как будут приняты предыдущие этапы.")}</p>
      )}

      {/* «Разговор»: form stages are filled by talking; on the process and the ТЗ the AI composes the stage from the talk */}
      {((stage.artifactType === "story" || stage.artifactType === "brief" || stage.artifactType === "offer") && stage.fields || stage.artifactType === "process" || stage.artifactType === "features") && canAi && (
        <InterviewPanel projectId={projectId} stageKey={stageKey} fields={stage.fields ?? undefined} story={detail.options.brief?.intro ?? null} requestPrice={requestPrice}
          onApplied={async () => { setDirty(false); await load(); loadBudget(); }} />
      )}

      {/* Starting point for an empty content stage */}
      {stage.artifactType === "content" && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Как начнём тексты?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ пишет тексты…") : t("✨ Пусть ИИ напишет тексты")}</button>
            )}
            {!ai.configured && ai.templateAvailable && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Сделать черновик по шаблону")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit(blankContent)}>{t("Написать самому с чистого листа")}</button>}
          </div>
          {!stage.inputsReady && <p className={styles.small}>{t("Черновик от ИИ или по шаблону станет доступен, когда будет принят паспорт проекта. Свои тексты можно вставить уже сейчас (ниже).")}</p>}
        </section>
      )}

      {/* Starting point for an empty business process */}
      {stage.artifactType === "process" && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Как начнём описывать процесс?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ описывает процесс…") : t("✨ Пусть ИИ опишет процесс")}</button>
            )}
            {!ai.configured && ai.templateAvailable && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Взять типичный процесс")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit(blankProcess)}>{t("Описать самому с чистого листа")}</button>}
          </div>
          {!stage.inputsReady && <p className={styles.small}>{t("Черновик от ИИ станет доступен, когда будет принят паспорт проекта. Описать процесс самому можно уже сейчас.")}</p>}
        </section>
      )}
      {/* Starting point for an empty catalogue */}
      {stage.artifactType === "catalog" && !detail.current && draft === null && stage.canEdit && detail.options.catalog && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Как начнём каталог?")}</p>
          <p className={styles.small} style={{ marginTop: 0 }}>{t("Если список товаров уже есть, вставьте его ниже, в «У меня уже есть готовое». Или заполните каталог по одному товару.")}</p>
          {canType && <button className={styles.button} onClick={() => edit(detail.options.catalog!.template)}>{t("Заполнить вручную")}</button>}
        </section>
      )}
      {stage.artifactType === "catalog" && stage.status !== "locked" && draft !== null && detail.options.catalog && (
        <CatalogEditor projectId={projectId} value={draft as Catalog} onChange={edit} options={detail.options.catalog} disabled={!canType}
          issues={dirty ? [] : detail.issues.map((issue) => issue.message)} />
      )}
      {/* Web application: functions and roles, screens */}
      {(stage.artifactType === "features" || stage.artifactType === "screens") && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{stage.artifactType === "features" ? t("Как начнём функции?") : t("Как начнём экраны?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ думает…") : stage.artifactType === "features" ? t("✨ Пусть ИИ предложит роли и функции") : t("✨ Пусть ИИ предложит экраны")}</button>
            )}
            {!ai.configured && ai.templateAvailable && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{stage.artifactType === "features" ? t("Взять из бизнес-процесса") : t("Сделать экраны по функциям")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit(stage.artifactType === "features" ? blankFeatures() : blankScreens())}>{t("Описать самому с чистого листа")}</button>}
          </div>
          {!stage.inputsReady && <p className={styles.small}>{t("Черновик станет доступен, когда будут приняты предыдущие этапы.")}</p>}
        </section>
      )}
      {stage.artifactType === "features" && stage.status !== "approved" && (detail.options.backlogNext?.length ?? 0) > 0 && (
        <section className={styles.notice} aria-label={t("Что взять в новую версию")}>
          <strong>{t("Новая версия {0}: добавьте в ТЗ", [detail.options.backlogNext![0].version ?? 2])}</strong>
          <ul className={styles.list} style={{ margin: "6px 0 0" }}>
            {detail.options.backlogNext!.map((item) => <li key={item.id}>{item.title}{item.details ? <span className={styles.small}>{" — "}{item.details}</span> : null}</li>)}
          </ul>
          <p className={styles.small} style={{ margin: "6px 0 0" }}>{t("Когда новое ТЗ будет принято, следующие этапы получат уведомления об изменениях — переделывать придётся только то, что затронуто.")}</p>
        </section>
      )}
      {stage.artifactType === "features" && stage.status !== "locked" && draft !== null && (
        <FeaturesEditor value={draft as AppFeatures} onChange={edit} disabled={!canType} issues={dirty ? [] : detail.issues.map((issue) => issue.message)} spec={detail.options.features}
          process={(detail.inputs.find((input) => input.key === "process")?.content as BusinessProcess | null) ?? null}
          dataOptions={[{ key: "user", name: t("Пользователь") }, ...((detail.inputs.find((input) => input.key === "process")?.content as BusinessProcess | null)?.data ?? []).filter((entity) => entity.key !== "user").map((entity) => ({ key: entity.key, name: entity.name }))]} />
      )}
      {stage.artifactType === "screens" && stage.status !== "locked" && draft !== null && (
        <ScreensEditor value={draft as AppScreens} onChange={edit} features={(detail.inputs.find((input) => input.key === "features")?.content as AppFeatures | null) ?? null}
          disabled={!canType} issues={dirty ? [] : detail.issues.map((issue) => issue.message)}
          dataNames={((detail.options as { screens?: { dataNames?: Record<string, string> } } | undefined)?.screens?.dataNames) ?? {}} />
      )}
      {stage.artifactType === "screens" && detail.current && !dirty && <PrototypeView projectId={projectId} version={detail.current.versionNumber} />}
      {stage.artifactType === "handoff" && stage.status !== "locked" && (
        <HandoffView projectId={projectId} content={(detail.current?.content as Parameters<typeof HandoffView>[0]["content"]) ?? null} canBuild={stage.canEdit} inputsReady={stage.inputsReady}
          onBuilt={async () => { await load(); setMessage(t("Пакет собран. Посмотрите проверки и скачайте архив.")); }} />
      )}
      {stage.artifactType === "handoff" && stage.status !== "locked" && <StarterCodePanel projectId={projectId} packageBuilt={Boolean(detail.current)} key={detail.current?.versionNumber ?? 0} />}
      {stage.artifactType === "handoff" && stage.status !== "locked" && <AgentPanel projectId={projectId} packageBuilt={Boolean(detail.current)} canEdit={stage.canEdit} key={`agent-${detail.current?.versionNumber ?? 0}`} />}
      {stage.artifactType === "handoff" && stage.status !== "locked" && <NetworkAgentPanel projectId={projectId} />}
      {stage.artifactType === "handoff" && stage.status !== "locked" && <AppCodePanel projectId={projectId} packageBuilt={Boolean(detail.current)} key={`ai-${detail.current?.versionNumber ?? 0}`} />}

      {/* Requests between stages: what holds this stage, and what later stages are waiting for from it */}
      {(stage.requests?.outgoing ?? []).filter((item) => item.blocking).map((item) => (
        <p key={item.id} className={`${styles.notice} ${styles.warn}`} role="status">
          <strong>{t("Этап ждёт: ")}</strong>{t("{0} к этапу «{1}» — «{2}». Пока не ответят или не исправят, этап нельзя принять.", [item.kind === "question" ? t("вопрос") : t("запрос на изменение"), t(item.targetTitle), item.text.slice(0, 140)])}{" "}
          <Link href={`/projects/${projectId}/stages/${item.targetStageKey}`}>{t("Открыть «{0}»", [t(item.targetTitle)])}</Link>
        </p>
      ))}
      {(stage.requests?.incoming ?? []).some((item) => item.blocking && item.status === "open") && (
        <p className={`${styles.notice} ${styles.warn}`} role="status">{t("Следующие этапы ждут ответа от этого этапа — см. «Запросы между этапами» ниже.")}</p>
      )}
      {/* Optional stage: why it can be skipped, and the skip with a written reason */}
      {stage.status === "skipped" && (
        <div className={`${styles.notice} ${styles.info}`}>
          <strong>{t("Этап пропущен.")}</strong>{stage.reviewNote ? <> {t("Причина: {0}", [stage.reviewNote])}</> : null}
          <br />{t("Следующие этапы идут без него. Если понадобится — вернитесь и заполните.")}
        </div>
      )}
      {stage.optional && stage.canSkip && !detail.current && draft === null && (
        <section className={styles.card} aria-label={t("Этап необязательный")}>
          <p className={styles.cardTitle}>{t("Этот этап необязательный")}</p>
          <p className={styles.small}>{stage.optional}</p>
          {skipReason === null ? (
            <button type="button" className={styles.ghost} onClick={() => setSkipReason("")}>{t("Пропустить этап")}</button>
          ) : (
            <div style={{ display: "grid", gap: 10 }}>
              <label className={styles.field}><span className={styles.label}>{t("Почему пропускаете")}</span>
                <span className={styles.why}>{t("Причина сохранится в проекте — команда увидит, почему этап пропущен.")}</span>
                <textarea className={styles.textarea} style={{ minHeight: 64 }} value={skipReason} maxLength={500} autoFocus placeholder={t("Например: бизнес работает пять лет, идея проверена")} onChange={(event) => setSkipReason(event.target.value)} /></label>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button type="button" className={styles.button} disabled={Boolean(busy) || skipReason.trim().length < 10} onClick={skip}>{busy === "skip" ? t("Пропускаем…") : t("Пропустить")}</button>
                <button type="button" className={styles.ghost} onClick={() => setSkipReason(null)}>{t("Отмена")}</button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Product concept: the document as the reader gets it, the owner's parts and the downloads */}
      {stage.artifactType === "concept" && stage.status !== "locked" && detail.options.concept && (
        <>
          {!detail.current && draft === null && stage.canEdit && (
            <section className={styles.card} aria-label={t("Как начать")}>
              <p className={styles.cardTitle}>{t("Документ уже собран из ваших этапов")}</p>
              <p className={styles.small}>{t("Осталось написать «в двух словах», проверить словарь и открытые вопросы.")}</p>
              <div style={{ display: "grid", gap: 10 }}>
                {ai.configured && canAi && stage.inputsReady && (
                  <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ пишет…") : t("✨ Пусть ИИ подготовит мои части")}</button>
                )}
                {!ai.configured && ai.templateAvailable && stage.inputsReady && (
                  <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Подготовить по моим этапам")}</button>
                )}
                {canType && <button className={styles.secondary} onClick={() => edit(blankConcept())}>{t("Написать самому")}</button>}
              </div>
            </section>
          )}
          {draft !== null && <ConceptEditor value={draft as Concept} onChange={edit} disabled={!canType} issues={dirty ? [] : detail.issues.map((issue) => issue.message)} />}
          <ConceptDownloads projectId={projectId} saved={Boolean(detail.current)} dirty={dirty} title={detail.options.concept.title} />
          <ConceptShare projectId={projectId} saved={Boolean(detail.current)} canManage={stage.canAccept} />
          <section className={styles.card} aria-label={t("Документ")}>
            <ConceptDocumentView document={draft !== null ? withOwnerParts(detail.options.concept as ConceptDocument, { ...blankConcept(), ...(draft as Concept) }) : detail.options.concept as ConceptDocument} />
          </section>
        </>
      )}

      {/* Starting point for empty feature suggestions */}
      {stage.artifactType === "suggestions" && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Что обычно бывает в таких продуктах?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ подбирает…") : t("✨ Пусть ИИ подберёт и объяснит")}</button>
            )}
            {!ai.configured && ai.templateAvailable && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Подобрать по моему процессу")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit({ items: [] })}>{t("Составить список самому")}</button>}
          </div>
          <p className={styles.small}>{t("Ничего не попадёт в продукт без вашего решения: по каждому предложению вы выберете «в первую версию», «потом» или «не нужно».")}</p>
        </section>
      )}
      {stage.artifactType === "suggestions" && stage.status !== "locked" && draft !== null && (
        <SuggestionsEditor value={draft as Suggestions} onChange={edit} disabled={!canType} issues={dirty ? [] : detail.issues.map((issue) => issue.message)} estimates={detail.options.estimate} />
      )}
      {stage.artifactType === "suggestions" && detail.current && detail.options.processSteps?.available && (detail.options.processSteps.added.length > 0 || detail.options.processSteps.skipped.length > 0) && (
        <section className={styles.card} aria-labelledby="process-steps-title">
          <p id="process-steps-title" className={styles.cardTitle}>{t("Новые шаги процесса")}</p>
          <p className={styles.small}>{t("Выбранное в первую версию меняет то, как идёт работа. Эти шаги можно добавить в бизнес-процесс — тогда их увидят схема, концепция и архитектура.")}</p>
          {dirty && <p className={`${styles.notice} ${styles.info}`}>{t("Сначала сохраните решения — список считается по сохранённой версии.")}</p>}
          {detail.options.processSteps.added.length > 0 && (
            <ul className={styles.list}>
              {detail.options.processSteps.added.map((item, index) => (
                <li key={index}>{t("«{0}»: в сценарии «{1}» после шага «{2}» — {3}: {4}", [item.suggestion, item.scenario, item.after, item.actor, item.action])}</li>
              ))}
            </ul>
          )}
          {detail.options.processSteps.skipped.length > 0 && (
            <>
              <p className={styles.small} style={{ marginBottom: 4 }}>{t("Не добавится:")}</p>
              <ul className={styles.list}>{detail.options.processSteps.skipped.map((item, index) => <li key={index}>{item.suggestion} — {item.reason}</li>)}</ul>
            </>
          )}
          {detail.options.processSteps.canAdd && !dirty && (
            <>
              <p className={styles.small}>{detail.options.processSteps.processStatus === "approved" || detail.options.processSteps.processStatus === "imported"
                ? t("Принятый процесс откроется с новыми шагами; посмотрите их и примите процесс снова. Этапы после него продолжат работать на принятой версии.")
                : t("Шаги добавятся в черновик процесса; посмотрите их и примите процесс.")}</p>
              <button type="button" className={styles.button} disabled={Boolean(busy)} onClick={() => run("steps", async () => {
                await api(`/projects/${projectId}/suggested-steps`, { method: "POST" });
                window.location.href = `/projects/${projectId}/stages/process`;
              })}>{busy === "steps" ? t("Добавляем…") : t("Добавить в процесс")}</button>
            </>
          )}
        </section>
      )}

      {/* Starting point for an empty idea review */}
      {stage.artifactType === "idea" && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Как начнём разбор идеи?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ разбирает идею…") : t("✨ Пусть ИИ разберёт идею и найдёт дыры")}</button>
            )}
            {!ai.configured && ai.templateAvailable && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Начать с паспорта проекта")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit(blankIdea())}>{t("Заполнить самому")}</button>}
          </div>
          <p className={styles.small}>{t("ИИ не придумывает за вас: чего вы не говорили, останется пустым и станет вопросом.")}</p>
        </section>
      )}
      {stage.artifactType === "idea" && stage.status !== "locked" && draft !== null && (
        <IdeaEditor value={draft as IdeaReview} onChange={edit} disabled={!canType} issues={dirty ? [] : detail.issues.map((issue) => issue.message)} />
      )}

      {/* Starting point for an empty sitemap */}
      {stage.artifactType === "sitemap" && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Как начнём карту сайта?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ подбирает страницы…") : t("✨ Пусть ИИ предложит страницы")}</button>
            )}
            {detail.options.sitemap?.template && canType && (
              <button className={ai.configured ? styles.secondary : styles.button} onClick={() => edit(detail.options.sitemap!.template)}>{t("Взять типовой набор: главная, услуги, о нас, вопросы, контакты")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit(blankSitemap())}>{t("Собрать самому, начиная с главной")}</button>}
          </div>
          {!stage.inputsReady && <p className={styles.small}>{t("Предложение от ИИ станет доступно, когда будут приняты паспорт проекта и услуги.")}</p>}
        </section>
      )}
      {stage.artifactType === "sitemap" && stage.status !== "locked" && draft !== null && detail.options.sitemap && (
        <SitemapEditor value={draft as Sitemap} onChange={edit} options={detail.options.sitemap} sectionTypes={detail.options.sectionTypes} disabled={!canType}
          issues={dirty ? [] : detail.issues.map((issue) => issue.message)} />
      )}
      {/* Starting point for empty customer paths */}
      {stage.artifactType === "paths" && !detail.current && draft === null && stage.canEdit && (
        <section className={styles.card} aria-label={t("Как начать")}>
          <p className={styles.cardTitle}>{t("Как начнём путь клиента?")}</p>
          <div style={{ display: "grid", gap: 10 }}>
            {ai.configured && canAi && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{busy === "ai" ? t("ИИ проходит сайт глазами клиентов…") : t("✨ Пусть ИИ предложит пути клиентов")}</button>
            )}
            {!ai.configured && ai.templateAvailable && stage.inputsReady && (
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Начать с групп клиентов из разбора идеи")}</button>
            )}
            {canType && <button className={styles.secondary} onClick={() => edit({ paths: [] })}>{t("Описать самому")}</button>}
          </div>
          <p className={styles.small}>{t("Пройдите сайт глазами клиента: откуда он пришёл, что ищет, что его может остановить и чем всё заканчивается.")}</p>
        </section>
      )}
      {stage.artifactType === "paths" && stage.status !== "locked" && draft !== null && detail.options.paths && (
        <PathsEditor value={draft as CustomerPaths} onChange={edit} options={detail.options.paths} disabled={!canType}
          issues={dirty ? [] : detail.issues.map((issue) => issue.message)} />
      )}
      {stage.artifactType === "process" && stage.status !== "locked" && draft !== null && detail.options.process && (
        <ProcessEditor value={draft as BusinessProcess} onChange={edit} options={detail.options.process} disabled={!canType}
          issues={dirty ? [] : detail.issues.map((issue) => issue.message)} flags={reviewFlags} />
      )}

      {/* Editors */}
      {stage.status !== "locked" && stage.fields && (stage.artifactType === "story" || stage.artifactType === "brief" || stage.artifactType === "offer") && draft !== null && (
        <section className={styles.card}>
          <p className={styles.cardTitle}>{stage.artifactType === "story" ? t("Паспорт идеи") : stage.artifactType === "brief" ? t("Паспорт проекта") : t("Услуги")}</p>
          {stage.artifactType === "story" && detail.options.story && (
            <p className={styles.small} style={{ marginTop: 0 }}>{t("Тип проекта: {0}. Его выбрали при создании проекта по вашему рассказу.", [detail.options.story.typeTitle])}</p>
          )}
          <FieldsForm fields={stage.fields} value={draft as Record<string, unknown>} onChange={edit} issueKeys={issueKeys} disabled={!canType}
            lockedKeys={stage.lockedKeys} onToggleLock={toggleLock} canLock={canType && Boolean(detail.current)} />
        </section>
      )}
      {stage.artifactType === "content" && draft !== null && (
        <ContentEditor projectId={projectId} content={draft as Content} onChange={edit} sectionTypes={detail.options.sectionTypes} disabled={!canType} pages={detail.options.pages ?? null}
          aiAvailable={aiUsable && Boolean(detail.current)} issueKeys={issueKeys}
          onAskAi={(targetKey, text) => run("ai", () => askAi({ instruction: text, targetKey }))}
          lockedKeys={stage.lockedKeys} onToggleLock={toggleLock} canLock={canType && Boolean(detail.current)} />
      )}
      {stage.artifactType === "design" && stage.status !== "locked" && draft !== null && (
        <section className={styles.card}>
          <DesignPicker design={draft as Design} onChange={edit} options={detail.options} disabled={!canType} />
        </section>
      )}

      {stage.artifactType === "schedule" && stage.status !== "locked" && draft !== null && detail.options.schedule && (
        <ScheduleEditor value={draft as Schedule} onChange={edit} options={detail.options.schedule} disabled={!canType}
          offerServices={((detail.inputs.find((input) => input.key === "offer")?.content as Offer | null)?.services ?? []).map((service) => service.name)}
          issues={dirty ? [] : detail.issues.map((issue) => issue.message)} />
      )}

      {stage.artifactType === "techplan" && stage.status !== "locked" && detail.options.techplan && (() => {
        const overview = (
        <TechPlanView plan={(detail.options.techplan.outdated || !detail.current ? detail.options.techplan.preview : detail.current.content as TechPlan) ?? null}
          outdated={detail.options.techplan.outdated} notes={((draft as { ownerNotes?: string | null } | null)?.ownerNotes) ?? ""} disabled={!canType}
          onNotes={(value) => edit({ ...((draft as object | null) ?? {}), ownerNotes: value })} busy={busy === "plan"}
          onRefresh={stage.canEdit ? () => run("plan", async () => { await saveDraft(); setMessage(t("Архитектура обновлена по принятым этапам. Проверьте и примите её.")); }) : null}  flags={reviewFlags} />
        );
        // An application's architecture is edited: the design in tabs, the computed plan as «Обзор».
        const design = (draft as { design?: ArchitectureDesign } | null)?.design;
        return design ? (
          <ArchitectureEditor value={design} disabled={!canType} overview={overview}
            onChange={(next) => edit({ ...(draft as object), design: next })}
            findings={(detail.review?.findings ?? []).map((finding) => ({ target: finding.target ?? null, message: finding.message }))} />
        ) : overview;
      })()}

      {stage.artifactType === "contracts" && stage.status !== "locked" && detail.options.contracts && (
        draft !== null ? (
          <ContractsEditor value={draft as Contracts} onChange={edit} options={detail.options.contracts} disabled={!canType} dirty={dirty}
            findings={(detail.review?.findings ?? []).map((finding) => ({ target: finding.target ?? null, message: finding.message, severity: finding.severity }))}
            onRebuild={canType && detail.current ? () => edit(detail.options.contracts!.template) : null} />
        ) : (
          <section className={styles.card} aria-label={t("Контракты")}>
            <p className={styles.small} style={{ margin: 0 }}>{detail.options.contracts.missing === "design"
              ? t("В принятой архитектуре нет схемы данных. Откройте «Архитектуру», проверьте схему и примите её заново — тогда здесь появится черновик.")
              : t("Контракты строятся из принятых ТЗ и архитектуры. Примите их, чтобы начать.")}</p>
          </section>
        )
      )}

      {stage.artifactType === "roadmap" && stage.status !== "locked" && detail.options.roadmap && (
        draft !== null ? (
          <RoadmapEditor projectId={projectId} value={draft as Roadmap} onChange={edit} options={detail.options.roadmap} disabled={!canType}
            findings={(detail.review?.findings ?? []).map((finding) => ({ target: finding.target ?? null, message: finding.message }))}
            onRebuild={canType && detail.current ? () => edit(detail.options.roadmap!.template) : null} />
        ) : (
          <section className={styles.card} aria-label={t("План реализации")}>
            <p className={styles.small} style={{ margin: 0 }}>{t("План строится из принятых ТЗ, архитектуры и контрактов. Примите их, чтобы начать.")}</p>
          </section>
        )
      )}

      {stage.artifactType === "testplan" && stage.status !== "locked" && detail.options.testplan && (
        draft !== null ? (
          <TestPlanEditor projectId={projectId} value={draft as TestPlan} onChange={edit} options={detail.options.testplan} disabled={!canType}
            findings={(detail.review?.findings ?? []).map((finding) => ({ target: finding.target ?? null, message: finding.message }))}
            onRebuild={canType && detail.current ? () => edit(detail.options.testplan!.template) : null} />
        ) : (
          <section className={styles.card} aria-label={t("План проверки")}>
            <p className={styles.small} style={{ margin: 0 }}>{t("Кейсы строятся из принятых ТЗ, архитектуры, контрактов и плана реализации. Примите их, чтобы начать.")}</p>
          </section>
        )
      )}

      {stage.artifactType === "launch" && stage.status !== "locked" && detail.options.launch && draft !== null && (
        <LaunchEditor projectId={projectId} value={draft as LaunchChecklist} onChange={edit} options={detail.options.launch} disabled={!canType} />
      )}

      {stage.artifactType === "module" && detail.options.module && (stage.status !== "locked" ? draft !== null && (
        <ModuleEditor projectId={projectId} value={draft as ModuleWork} onChange={edit} options={detail.options.module} disabled={!canType} />
      ) : (
        <section className={styles.card} aria-label={t("Модуль")}>
          <p className={styles.small} style={{ margin: 0 }}>{t("Модуль откроется, когда будут приняты контракты, план реализации и план проверки: агенту и специалисту нужно знать, что считается «готово».")}</p>
        </section>
      ))}

      {/* Build stage */}
      {stage.artifactType === "site" && stage.status !== "locked" && (
        <section className={styles.card} aria-label={t("Сборка")}>
          <p className={styles.cardTitle}>{t("Сборка сайта")}</p>
          <p className={styles.small} style={{ marginTop: 0 }}>{t("Платформа соберёт страницу из принятых текстов и стиля и проверит её. Это занимает секунду.")}</p>
          {stage.canEdit && (
            <button className={`${styles.button} ${styles.block}`} disabled={Boolean(busy) || !stage.inputsReady}
              onClick={() => run("build", async () => {
                await api(`/projects/${projectId}/build`, { method: "POST" });
                const next = await load();
                if (next?.current) await showPreview(next.current.id);
                setMessage(t("Сайт собран. Посмотрите результат и проверки ниже."));
              })}>{busy === "build" ? t("Собираем…") : detail.current ? t("Собрать заново") : t("Собрать сайт")}</button>
          )}
          {siteChecks.length > 0 && (
            <>
              <p className={styles.cardTitle} style={{ marginTop: 16 }}>{t("Проверки")}</p>
              <ul className={styles.checks}>
                {siteChecks.map((check) => (
                  <li key={check.id}>
                    <span className={`${styles.checkIcon} ${styles[check.status]}`} aria-hidden="true">{check.status === "passed" ? "✓" : check.status === "warning" ? "!" : "✕"}</span>
                    <span><strong>{check.title}</strong>{check.required ? "" : t(" (рекомендация)")}<br /><span className={styles.small}>{check.details}</span></span>
                  </li>
                ))}
              </ul>
              <p className={styles.small}>{t("Это автоматические проверки содержимого. Они не заменяют просмотр сайта на вашем телефоне.")}</p>
              <QualityReportView report={quality} />
              <QualityProfilePicker projectId={projectId} />
              {detail.current && <BrowserCheckPanel key={detail.current.id} projectId={projectId} versionId={detail.current.id} />}
            </>
          )}
          {detail.current && !preview && <button className={styles.ghost} style={{ marginTop: 10 }} onClick={() => run("preview", () => showPreview(detail.current!.id))}>{t("Показать сайт")}</button>}
        </section>
      )}

      {/* Preview for content/design drafts */}
      {(stage.artifactType === "content" || stage.artifactType === "design") && detail.current && !preview && (
        <button className={`${styles.ghost} ${styles.block}`} style={{ marginBottom: 14 }} onClick={() => run("preview", () => showPreview())}>{t("👁 Посмотреть, как это выглядит на телефоне")}</button>
      )}
      {preview && (
        <section className={styles.card} aria-label={t("Предпросмотр")}>
          <div className={styles.row} style={{ marginBottom: 10 }}>
            <p className={styles.cardTitle} style={{ margin: 0 }}>{t("Предпросмотр")}</p><div className={styles.spacer} />
            <button className={styles.ghost} style={{ minHeight: 40 }} onClick={() => setPreview(null)}>{t("Скрыть")}</button>
          </div>
          {previewPages.length > 1 && (
            <div className={styles.chips} role="tablist" aria-label={t("Страницы сайта")} style={{ marginBottom: 10 }}>
              {previewPages.map((page) => (
                <button key={page.path} type="button" role="tab" aria-selected={page.path === previewPage} className={page.path === previewPage ? styles.button : styles.ghost}
                  style={{ minHeight: 40, padding: "4px 12px" }} disabled={Boolean(busy)} onClick={() => run("preview", () => showPreview(previewVersion, page.path))}>{page.title}</button>
              ))}
            </div>
          )}
          <div className={styles.phone}><iframe title={t("Предпросмотр сайта")} sandbox="" srcDoc={preview} /></div>
          {previewPages.length > 1 && <p className={styles.small}>{t("В предпросмотре меню не переходит по страницам — переключайте их кнопками выше.")}</p>}
          {stage.artifactType !== "site" && <p className={styles.small}>{t("Это черновик: здесь видны последние сохранённые версии этапов, даже не принятые.")}</p>}
        </section>
      )}

      {/* What is missing */}
      {detail.current && detail.issues.length > 0 && stage.artifactType !== "site" && (
        <section className={`${styles.notice} ${styles.warn}`} aria-label={t("Чего не хватает")}>
          <strong>{t("Чего не хватает, чтобы принять этап:")}</strong>
          <ul className={styles.list}>{[...new Set(detail.issues.map((issue) => issue.message))].map((text) => <li key={text}>{text}</li>)}</ul>
        </section>
      )}

      {/* What the stages built on this one get from it */}
      {detail.outputs && detail.outputs.items.length > 0 && !dirty && (
        <section className={styles.card} aria-labelledby="outputs-title">
          <p id="outputs-title" className={styles.cardTitle}>{t("Что получит следующий этап")}</p>
          <p className={styles.small} style={{ marginTop: 0 }}>{detail.outputs.for.length
            ? t("Это нужно этапам: {0}. Обязательное должно быть готово до приёмки, желательное делает следующие этапы лучше.", [detail.outputs.for.join(", ")])
            : t("Обязательное должно быть готово до приёмки, желательное делает результат лучше.")}</p>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
            {detail.outputs.items.map((item) => (
              <li key={item.key} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                <span aria-hidden style={{ fontWeight: 800, color: item.met ? "#128a5e" : item.level === "required" ? "#b3261e" : "#a86a12", minWidth: 18 }}>{item.met ? "✓" : item.level === "required" ? "✗" : "○"}</span>
                <span>
                  {item.text}
                  <span className={styles.small} style={{ display: "block", margin: 0 }}>{item.met ? t("готово") : item.level === "required" ? t("обязательно — пока не готово") : t("желательно")}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Quality review: findings, AI fix, own remark, override with a reason */}
      {detail.current && detail.review && !dirty && stage.status !== "locked" && (
        <ReviewPanel projectId={projectId} stageKey={stageKey} versionId={detail.current.id} review={detail.review}
          canFix={canAi && stage.inputsReady && ai.level !== "none"} aiConfigured={ai.configured}
          canOverride={Boolean(stage.canOverrideReview) && !accepted}
          onAutoFix={(stage.artifactType === "process" || (stage.artifactType === "techplan" && currentDesign)) && canType ? async (fix: AutoFix) => {
            // The platform makes the change itself and saves it; the server checks the new version again.
            const content = fix.kind === "arch_add"
              ? { ownerNotes: (detail.current!.content as TechPlan).ownerNotes ?? null, design: applyArchFix(currentDesign!, fix) }
              : applyFix(detail.current!.content as BusinessProcess, fix);
            const saved = await api<{ versionNumber: number }>(`/projects/${projectId}/stages/${stageKey}/draft`, { method: "PUT", body: JSON.stringify({ content, baseVersionId: detail.current!.id }) });
            await load(); setPreview(null);
            setMessage(t("Исправлено — версия {0}. Проверка запущена заново.", [saved.versionNumber]));
          } : undefined}
          onChanged={async (text) => { await load(); setPreview(null); setMessage(text); }} />
      )}
      {detail.review && dirty && <p className={styles.small}>{t("Проверка качества обновится после сохранения.")}</p>}

      {/* AI instruction panel */}
      {stage.artifactType === "process" && ai.configured && detail.current && canAi && stage.inputsReady && !dirty && (
        <ProcessAiChange projectId={projectId} stageKey={stageKey} base={detail.current.content as BusinessProcess} baseFindings={detail.review?.findings.map((finding) => finding.id) ?? []} requestPrice={requestPrice}
          onApplied={async (text) => { await load(); setMessage(text); loadBudget(); }} />
      )}
      {stage.artifactType === "techplan" && currentDesign && ai.configured && detail.current && canAi && stage.inputsReady && !dirty && (
        <StructuredAiChange projectId={projectId} stageKey={stageKey} baseFindings={detail.review?.findings.map((finding) => finding.id) ?? []} requestPrice={requestPrice}
          diffOf={(content) => { const next = (content as { design?: ArchitectureDesign | null }).design; return next ? designDiff(currentDesign, next) : null; }}
          intro={t("Напишите, что поменять в архитектуре. ИИ покажет, что добавит, изменит и уберёт, — сохраните, только если всё устраивает. Сценарии и контракт API платформа пересчитает сама.")}
          placeholder={t("Например: добавь хранение фото к заказу")}
          examples={[t("Добавь угрозы для оплаты и меры против них"), t("Добавь в заказ поле «способ доставки» со статусами"), t("Добавь рассылку SMS-напоминаний"), t("Опиши решение, где хранить резервные копии")]}
          applied={t("Изменения ИИ сохранены — версия {0}. Сценарии и контракт API пересчитаны, проверка качества обновлена.")}
          onApplied={async (text) => { await load(); setMessage(text); loadBudget(); }} />
      )}
      {engineering && ai.configured && detail.current && canAi && stage.inputsReady && !dirty && (
        <StructuredAiChange key={stageKey} projectId={projectId} stageKey={stageKey} baseFindings={detail.review?.findings.map((finding) => finding.id) ?? []} requestPrice={requestPrice}
          diffOf={(content) => engineering.diff(detail.current!.content as Record<string, unknown>, content as Record<string, unknown>)}
          intro={engineering.intro} placeholder={engineering.placeholder} examples={ai.instructionExamples ?? []}
          applied={t("Изменения ИИ сохранены — версия {0}. Проверка качества обновлена.")}
          onApplied={async (text) => { await load(); setMessage(text); loadBudget(); }} />
      )}
      {ai.level !== "none" && stage.artifactType !== "brief" && stage.artifactType !== "story" && !(stage.artifactType === "process" && ai.configured) && !(stage.artifactType === "techplan" && ai.configured) && !(engineering && ai.configured) && detail.current && canAi && (
        <section className={styles.card} aria-label={t("Инструкция для ИИ")}>
          <p className={styles.cardTitle}>{t("✨ Попросить ИИ")}</p>
          {!ai.configured && <p className={styles.small} style={{ marginTop: 0 }}>{t("ИИ пока не подключён к платформе — правьте вручную.")}</p>}
          {ai.configured && (
            <>
              <p className={styles.small} style={{ marginTop: 0 }}>{ai.whatItDoes}{" "}{t("Защищённые места ИИ не тронет.")}{requestPrice !== null ? t(" Один запрос к ИИ стоит около {0}.", [formatTenge(requestPrice)]) : ""}</p>
              <textarea className={styles.textarea} value={instruction} maxLength={1000} aria-label={t("Инструкция для ИИ")} placeholder={t("Напишите, что изменить")} onChange={(event) => setInstruction(event.target.value)} />
              {ai.instructionExamples.length > 0 && (
                <div className={styles.chips} style={{ margin: "10px 0" }} aria-label={t("Примеры")}>
                  {ai.instructionExamples.map((example) => <button key={example} type="button" className={styles.exampleChip} onClick={() => setInstruction(example)}>{example}</button>)}
                </div>
              )}
              <fieldset style={{ border: 0, padding: 0, margin: "8px 0 12px" }}>
                <legend className={styles.label} style={{ marginBottom: 6 }}>{t("Запомнить эту просьбу?")}</legend>
                {([["one_off", t("Нет, только сейчас")], ["stage_rule", t("Да, для этого этапа")], ...(specialist ? [] : [["project_rule", t("Да, для всего проекта")]] as const)] as const).map(([value, label]) => (
                  <label key={value} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 36 }}>
                    <input type="radio" name="saveAs" checked={saveAs === value} onChange={() => setSaveAs(value)} /> {label}
                  </label>
                ))}
                <p className={styles.why}>{t("Запомненные правила ИИ будет учитывать каждый раз, например «пиши без канцелярита».")}</p>
              </fieldset>
              {spendLimit?.blocked ? (
                <p className={`${styles.notice} ${styles.error}`} role="alert">{t("Лимит расходов на ИИ по проекту исчерпан. Владелец может увеличить его на странице проекта, в карточке «Смета и расход».")}</p>
              ) : spendLimit?.warn ? (
                <p className={`${styles.notice} ${styles.warn}`} role="status">{t("Потрачено {0}% лимита на ИИ — осталось {1}.", [spendLimit.percent, formatTenge(spendLimit.left)])}</p>
              ) : null}
              <button className={`${styles.button} ${styles.block}`} disabled={Boolean(busy) || instruction.trim().length < 2 || Boolean(spendLimit?.blocked)}
                onClick={() => run("ai", async () => { try { await askAi({ instruction: instruction.trim(), saveAs }); setInstruction(""); setSaveAs("one_off"); } finally { loadBudget(); } })}>{busy === "ai" ? t("ИИ работает…") : t("Попросить ИИ")}</button>
              <p className={styles.small}>{ai.budget && ai.budget.limit !== null ? t("Ваших запросов к ИИ: {0} из {1}", [ai.budget.used, ai.budget.limit]) : ai.month ? t("Запросов к ИИ в этом месяце осталось: {0} из {1}", [ai.month.left, ai.month.limit]) : t("Осталось запросов сегодня: {0}", [ai.remainingToday])}</p>
            </>
          )}
          {!ai.configured && ai.templateAvailable && stage.inputsReady && (
            <button className={styles.ghost} disabled={Boolean(busy)} onClick={() => run("ai", () => askAi({}))}>{t("Обновить черновик по шаблону")}</button>
          )}
        </section>
      )}

      <SuggestionsPanel projectId={projectId} stageKey={stageKey} suggestions={detail.suggestions} canSuggest={stage.canSuggest} canResolve={stage.canEdit}
        aiReady={ai.configured && stage.inputsReady} targets={sectionTargets} onChanged={load} onError={setError} onMessage={setMessage} />


      {stage.canImport && canType && stage.importHint && (
        <details className={`${styles.card} ${styles.details}`} open={!detail.current && stage.artifactType !== "brief" && stage.artifactType !== "story"}
          onToggle={(event) => { if (stage.artifactType === "features" && (event.target as HTMLDetailsElement).open && importDocs === null) void loadImportDocs(); }}>
          <summary>{stage.artifactType === "features" ? t("У меня уже есть ТЗ") : t("У меня уже есть готовое")}</summary>
          <p className={styles.small}>{stage.importHint}</p>
          {stage.artifactType === "features" && (
            <div style={{ margin: "0 0 12px" }}>
              <p className={styles.label} style={{ margin: "0 0 6px" }}>{t("Из файла")}</p>
              {importDocs && importDocs.length > 0 ? (
                <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 6 }}>
                  {importDocs.map((file) => (
                    <li key={file.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span style={{ flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>{file.name}</span>
                      <button type="button" className={styles.secondary} disabled={Boolean(busy)} onClick={() => run("import", async () => {
                        const result = await api<ImportResult>(`/projects/${projectId}/stages/${stageKey}/import`, { method: "POST", body: JSON.stringify({ fileId: file.id }) });
                        await load(); afterImport(result);
                      })}>{t("Разобрать")}</button>
                    </li>
                  ))}
                </ul>
              ) : <p className={styles.small} style={{ margin: 0 }}>{t("Загрузите ТЗ в PDF, Word или TXT в «Файлы этапа» — после проверки файл появится здесь.")}{" "}<button type="button" className={styles.linkButton} onClick={() => void loadImportDocs()}>{t("Обновить")}</button></p>}
              <p className={styles.label} style={{ margin: "14px 0 6px" }}>{t("Или вставьте текст")}</p>
            </div>
          )}
          <textarea className={styles.textarea} style={{ minHeight: 140 }} value={importText} maxLength={20000} aria-label={t("Ваши материалы")} onChange={(event) => setImportText(event.target.value)} />
          <button className={styles.secondary} style={{ marginTop: 10 }} disabled={Boolean(busy) || importText.trim().length < 2}
            onClick={() => run("import", async () => {
              const result = await api<ImportResult>(`/projects/${projectId}/stages/${stageKey}/import`, { method: "POST", body: JSON.stringify({ text: importText }) });
              await load(); setImportText(""); afterImport(result);
            })}>{stage.artifactType === "features" ? t("Разобрать текст") : t("Добавить мои материалы")}</button>
        </details>
      )}
      {importReport && stage.artifactType === "features" && (
        <section className={styles.card} aria-labelledby="import-report-title" role="status">
          <p id="import-report-title" className={styles.cardTitle}>{t("Что нашли в вашем ТЗ")}</p>
          <ul className={styles.list} style={{ margin: 0 }}>
            <li>{importReport.found.summary ? t("Описание продукта — есть") : t("Описание продукта — не нашли")}</li>
            <li>{t("Ролей: {0}", [importReport.found.roles])}{importReport.found.roles === 0 ? t(" — поставили «Клиент», поправьте") : ""}</li>
            <li>{t("Функций: {0}, условий «готово»: {1}", [importReport.found.features, importReport.found.acceptance])}</li>
            <li>{t("Требований: {0}, ограничений: {1}, открытых вопросов: {2}", [importReport.found.requirements, importReport.found.limits, importReport.found.questions])}</li>
          </ul>
          {importReport.issues.length > 0 && <>
            <p className={styles.label} style={{ margin: "10px 0 4px" }}>{t("Чего не хватает")}</p>
            <ul className={styles.list} style={{ margin: 0 }}>{importReport.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
          </>}
          <div className={styles.row} style={{ marginTop: 12 }}>
            {ai.configured && importReport.issues.length > 0 && canAi && (
              <button type="button" className={styles.button} disabled={Boolean(busy)} onClick={() => run("ai", async () => {
                await askAi({ instruction: t("Дополни ТЗ: допиши недостающие условия «готово», распредели функции по ролям, проверь приоритеты первой версии. Ничего не выдумывай сверх того, что уже есть в ТЗ, цели и процессе; чего не хватает — добавь в открытые вопросы."), saveAs: "one_off" });
                setImportReport(null);
              })}>{t("Дополнить пробелы с ИИ")}</button>
            )}
            <button type="button" className={styles.ghost} onClick={() => setImportReport(null)}>{t("Понятно")}</button>
          </div>
        </section>
      )}


      </div>
      <aside className={styles.context} aria-label={t("Об этапе")}>
      {stage.status !== "locked" && (
        <CommentsPanel projectId={projectId} stageKey={stageKey} onChange={() => void load()}
          targetLabel={(key) => (stage.artifactType === "content" ? (detail.current?.content as Content | undefined)?.sections.find((section) => section.key === key)?.title || key : stage.fields?.find((field) => field.key === key)?.label ?? key)} />
      )}
      {stage.status !== "locked" && <StageFilesPanel projectId={projectId} stageKey={stageKey} />}
      {!specialist && <StageCost projectId={projectId} stageKey={stageKey} />}
      {!specialist && stage.status !== "locked" && <ApprovalPanel key={JSON.stringify(stage.approval.policy)} projectId={projectId} stageKey={stageKey} approval={stage.approval} onChange={() => void load()} />}
      {detail.extraReads && detail.extraReads.length > 0 && (
        <details className={`${styles.card} ${styles.details}`}>
          <summary>{t("Дополнительно открыто владельцем ({0})", [detail.extraReads.length])}</summary>
          <ul className={styles.list}>
            {detail.extraReads.map((item) => <li key={item.key}><strong>{t(item.title)}</strong>{t(" (версия {0}): {1}", [item.versionNumber, summarize(item.key, item.content)])}</li>)}
          </ul>
          <p className={styles.small} style={{ margin: 0 }}>{t("Только принятая версия, для чтения. ИИ этапа тоже видит эти материалы.")}</p>
        </details>
      )}
      {detail.access && editMode !== "both" && stage.canEdit && (
        <p className={`${styles.notice} ${styles.info}`}>{editMode === "ai_only"
          ? t("Владелец выбрал для вас работу через ИИ: давайте задания ИИ и принимайте его предложения. Править текст и схемы вручную нельзя.")
          : t("Владелец выбрал для вас работу вручную: ИИ на этом этапе для вас выключен.")}</p>
      )}
      {detail.access && detail.access.hiddenParts.length > 0 && (
        <p className={`${styles.notice} ${styles.info}`}>{t("Владелец скрыл часть данных — вместо них вы и ИИ видите «скрыто владельцем».")}</p>
      )}
      {detail.inputs.length > 0 && stage.status !== "locked" && (
        <details className={`${styles.card} ${styles.details}`}>
          <summary>{t("Что берём из прошлых этапов")}</summary>
          <ul className={styles.list}>
            {detail.inputs.map((input) => (
              <li key={input.key}>
                <strong>{input.title}</strong>{input.satisfied ? t(" (версия {0}): {1}", [input.versionNumber, summarize(input.key, input.content)]) : t(" — ещё не принят")}
                {!input.satisfied && <> · <Link className={styles.back} href={`/projects/${projectId}/stages/${input.key}`}>{t("открыть")}</Link></>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {stage.canEdit && detail.inputs.length > 0 && (
        <RaiseRequest projectId={projectId} stageKey={stageKey} targets={detail.inputs.map((input) => ({ key: input.key, title: input.title }))} onSent={() => { setProposalsVersion((value) => value + 1); void load(); }} />
      )}
      <ProposalsPanel key={proposalsVersion} projectId={projectId} stageKey={stageKey} aiReady={detail.ai.configured} onDecided={() => void load()} />
      {detail.ai.level !== "none" && <PlaybookCard projectId={projectId} stageKey={stageKey} />}
      {stage.canInvite && stage.status !== "locked" && (
        <SpecialistsPanel key={`team-${teamVersion}`} projectId={projectId} stageKey={stageKey} editable={!accepted} />
      )}
      {stage.canInvite && stage.status !== "locked" && (
        <StageRequests projectId={projectId} stageKey={stageKey} editable={!accepted} onChosen={() => { setTeamVersion((value) => value + 1); void load(); }} />
      )}

      {(stage.canInvite || specialist) && (
        <TimesheetPanel key={stage.status} projectId={projectId} stageKey={stageKey} specialistActive={specialist && assignment?.status === "active"} />
      )}

      {detail.rules.length > 0 && (
        <details className={`${styles.card} ${styles.details}`}>
          <summary>{t("Правила для ИИ (")}{detail.rules.filter((rule) => rule.status === "active").length})</summary>
          <ul className={styles.versions}>
            {detail.rules.map((rule) => (
              <li key={rule.id}>
                <div>{rule.text}</div>
                <div className={styles.row}>
                  <span className={styles.small}>{rule.kind === "project_rule" ? t("Для всего проекта") : t("Для этого этапа")} · {rule.status === "active" ? t("действует") : t("выключено")}</span>
                  <div className={styles.spacer} />
                  {!specialist && <button className={styles.ghost} style={{ minHeight: 40 }} disabled={Boolean(busy)}
                    onClick={() => run("rule", async () => { await api(`/projects/${projectId}/rules/${rule.id}/status`, { method: "POST", body: JSON.stringify({ status: rule.status === "active" ? "disabled" : "active" }) }); await load(); })}>
                    {rule.status === "active" ? t("Выключить") : t("Включить")}</button>}
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
      {detail.versions.length > 0 && (
        <details className={`${styles.card} ${styles.details}`}>
          <summary>{t("История версий (")}{detail.versions.length})</summary>
          <p className={styles.small}>{t("Каждое изменение сохраняется. К любой версии можно вернуться.")}</p>
          <ul className={styles.versions}>
            {detail.versions.map((version) => (
              <li key={version.id}>
                <div className={styles.row}>
                  <strong>{t("Версия")}{" "}{version.versionNumber}</strong>
                  {version.accepted && <span className={`${styles.chip} ${styles.done}`} style={{ marginTop: 0 }}>{t("принята")}</span>}
                  {detail.current?.id === version.id && <span className={`${styles.chip} ${styles.active}`} style={{ marginTop: 0 }}>{t("текущая")}</span>}
                </div>
                <div className={styles.small}>{originLabels[version.origin] ?? version.origin} · {new Date(version.createdAt).toLocaleString(dateLocale())}</div>
                {version.provenance?.instruction && <div className={styles.small}>{t("Просьба: «")}{version.provenance.instruction}»{version.provenance.targetKey ? t(" (один блок)") : ""}</div>}
                {version.provenance && version.provenance.rulesApplied > 0 && <div className={styles.small}>{t("Учтено правил:")}{" "}{version.provenance.rulesApplied}</div>}
                {canType && detail.current?.id !== version.id && stage.artifactType !== "site" && (
                  <button className={styles.ghost} style={{ minHeight: 40, marginTop: 6 }} disabled={Boolean(busy)}
                    onClick={() => run("restore", async () => { await api(`/projects/${projectId}/stages/${stageKey}/versions/${version.id}/restore`, { method: "POST" }); await load(); setMessage(t("Вернули версию {0} — она сохранена как новая.", [version.versionNumber])); })}>{t("Вернуть эту версию")}</button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {stage.acceptance.length > 0 && stage.status !== "locked" && (
        <details className={`${styles.card} ${styles.details}`}>
          <summary>{t("Когда этап можно принимать")}</summary>
          <ul className={styles.list}>{stage.acceptance.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      )}
      </aside>
      </div>

      {stage.status !== "locked" && (
        <div className={styles.bottomBar}><div className={styles.bottomInner}>
          {stage.status === "skipped" ? (
            <>
              <span className={styles.bottomText}>{t("Этап пропущен.")}</span>
              {nextStageKey && <Link className={styles.button} href={`/projects/${projectId}/stages/${nextStageKey}`}>{t("Дальше →")}</Link>}
              {stage.canReopen && <button className={styles.ghost} disabled={Boolean(busy)} onClick={reopen}>{t("Вернуться к этапу")}</button>}
            </>
          ) : accepted ? (
            <>
              <span className={styles.bottomText}>{t("Этап принят")}{detail.versions.find((version) => version.accepted) ? t(" (версия {0})", [detail.versions.find((version) => version.accepted)!.versionNumber]) : ""}.</span>
              {nextStageKey && <Link className={styles.button} href={`/projects/${projectId}/stages/${nextStageKey}`}>{t("Дальше →")}</Link>}
              {stage.canReopen && <button className={styles.ghost} disabled={Boolean(busy)} onClick={reopen}>{t("Изменить этап")}</button>}
            </>
          ) : dirty ? (
            <>
              <span className={styles.bottomText}>{prefilled ? t("Мы заполнили черновик за вас. Проверьте его и сохраните.") : t("Есть несохранённые изменения.")}</span>
              {!prefilled && <button className={styles.ghost} disabled={Boolean(busy)} onClick={() => void load()}>{t("Отменить")}</button>}
              <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("save", async () => { await saveDraft(); })}>{busy === "save" ? t("Сохраняем…") : t("Сохранить")}</button>
            </>
          ) : policy && stage.status === "in_review" ? (
            <>
              <span className={styles.bottomText}>{t("Одобрено {0} из {1} нужных.", [stage.approval.approved ?? 0, stage.approval.required ?? 0])}{" "}{stage.approval.approveBlocker === "AUTHOR_CANNOT_APPROVE" ? t("Свою версию одобряют другие.") : stage.approval.approveBlocker === "ALREADY_APPROVED" ? t("Вы уже одобрили.") : ""}</span>
              {stage.canRequestChanges && <button className={styles.ghost} disabled={Boolean(busy)} onClick={requestChanges}>{t("Вернуть на доработку")}</button>}
              {stage.approval.canApprove && <button className={styles.button} disabled={Boolean(busy) || failedRequired.length > 0} onClick={approve}>{busy === "approve" ? t("Одобряем…") : t("Одобрить версию")}</button>}
            </>
          ) : policy ? (
            <>
              <span className={styles.bottomText}>{stage.canSubmit ? submitReason.replace(t("Владелец проверит результат и примет этап или вернёт с комментарием."), t("Проверяющие посмотрят результат и одобрят его или вернут с комментарием.")) : t("Этап принимают проверяющие после отправки на проверку.")}</span>
              {stage.canSubmit && <button className={styles.button} disabled={Boolean(busy) || submitBlocked} onClick={submit}>{busy === "submit" ? t("Отправляем…") : t("Отправить на проверку")}</button>}
            </>
          ) : stage.status === "in_review" && !stage.canRequestChanges ? (
            <span className={styles.bottomText}>{t("На приёмке у владельца проекта.")}</span>
          ) : stage.status === "in_review" ? (
            <>
              <span className={styles.bottomText}>{failedRequired.length > 0 ? t("Есть непройденные проверки.") : t("Примите результат специалиста или верните его с комментарием.")}</span>
              <button className={styles.ghost} disabled={Boolean(busy)} onClick={requestChanges}>{t("Вернуть на доработку")}</button>
              <button className={styles.button} disabled={Boolean(busy) || acceptBlocked} onClick={accept}>{busy === "accept" ? t("Принимаем…") : t("Принять этап")}</button>
            </>
          ) : specialist && assignment?.role === "consultant" ? (
            <span className={styles.bottomText}>{t("Вы консультант: предлагайте правки выше. Принимает этап владелец.")}</span>
          ) : specialist || (stage.canSubmit && !stage.canAccept) ? (
            <>
              <span className={styles.bottomText}>{submitReason}</span>
              <button className={styles.button} disabled={Boolean(busy) || submitBlocked} onClick={submit}>{busy === "submit" ? t("Отправляем…") : t("Отправить на приёмку")}</button>
            </>
          ) : (
            <>
              <span className={styles.bottomText}>{acceptReason}</span>
              <button className={styles.button} disabled={Boolean(busy) || acceptBlocked} onClick={accept}>{busy === "accept" ? t("Принимаем…") : stage.status === "stale" ? t("Подтвердить") : stage.artifactType === "story" ? t("Да, это моя идея") : stage.contract ? t("Утвердить") : t("Принять этап")}</button>
            </>
          )}
        </div></div>
      )}
    </Shell>
  );
}

function Shell({ projectId, title, children }: { projectId: string; title: string; children: React.ReactNode }) {
  return (
    <div className={styles.shell}>
      <AppHeader back={{ href: `/projects/${projectId}`, label: t("← Этапы") }} title={title} />
      <main className={styles.stageMain}>{children}</main>
    </div>
  );
}
