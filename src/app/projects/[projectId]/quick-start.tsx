"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dateLocale, t } from "@/lib/i18n";
import { api } from "@/lib/api";
import { explainError } from "@/lib/journey";
import styles from "../journey.module.css";
import quick from "./quick-start.module.css";

type Hours = { from: string; to: string; breakFrom?: string; breakTo?: string };
type Facts = {
  businessName: string; whatYouDo: string; audience: string; city: string | null; phone: string | null;
  services: Array<{ name: string; price: number | null; minutes: number }>;
  week: Array<Hours | null>; timezone: string; cancel: string | null;
};
type Issue = { key: keyof Facts; need: "booking" | "site"; message: string };
export type QuickStartView = {
  state: "draft" | "in_stages" | "assembled"; canEdit: boolean; canTry: boolean; canAssemble: boolean;
  facts: Facts; issues: Issue[]; timezones: Array<{ id: string; label: string }>; weekdays: string[];
  services: Array<{ name: string; minutes: number; price: string | null }>; timezone: string;
  trials: Array<{ id: string; service: string; startsAt: string; endsAt: string }>;
  cancelOptions: Array<{ value: string; label: string }>; assumptions: string[];
  stages: Array<{ key: string; title: string; action: "fill" | "accept" | "skip" }>;
};
export type StoppedStage = { key: string; title: string };
type Slots = { days: string[]; day: string | null; timezone: string; slots: Array<{ startsAt: string; endsAt: string }> };

const durations = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240];
const minutesText = (minutes: number) => (minutes < 60 ? t("{0} мин", [minutes]) : minutes % 60 ? t("{0} ч {1} мин", [Math.floor(minutes / 60), minutes % 60]) : t("{0} ч", [minutes / 60]));
const emptyService = () => ({ name: "", price: null, minutes: 60 });
const clock = (value: string, timeZone: string) => new Date(value).toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
const dayText = (value: string, timeZone: string) => new Date(value).toLocaleDateString(dateLocale(), { timeZone, weekday: "short", day: "numeric", month: "long" });

/**
 * The short path of a booking site: what only the owner knows on the left, what a client sees on the right. A trial
 * booking shows that it works before anything is published; one button then fills the usual stages from the same facts.
 */
export default function QuickStart({ projectId, view, onAssembled, onStopped }: { projectId: string; view: QuickStartView; onAssembled: () => void; onStopped: (stage: StoppedStage) => void }) {
  const [facts, setFacts] = useState<Facts>(() => ({ ...view.facts, services: view.facts.services.length ? view.facts.services : [emptyService()] }));
  const [issues, setIssues] = useState(view.issues);
  const [side, setSide] = useState<"setup" | "client">("setup");
  const [saving, setSaving] = useState<"saved" | "pending" | "failed">("saved");
  const [error, setError] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const [assembling, setAssembling] = useState(false);
  const latest = useRef(facts);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));

  // One save at a time, always with the newest facts: a slow answer never brings back older ones.
  const flush = useCallback((): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    queue.current = queue.current.then(async () => {
      if (!dirty.current) return true;
      dirty.current = false;
      try {
        const result = await api<{ issues: Issue[] }>(`/projects/${projectId}/quick-start`, { method: "PUT", body: JSON.stringify(latest.current) });
        setIssues(result.issues);
        setError("");
        if (!dirty.current) setSaving("saved");
        setSavedCount((value) => value + 1);
        return true;
      } catch (caught) {
        dirty.current = true;
        setSaving("failed");
        setError(explainError(caught));
        return false;
      }
    });
    return queue.current;
  }, [projectId]);

  function change(patch: Partial<Facts>) {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setFacts(next);
    dirty.current = true;
    setSaving("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  }
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current) { void flush(); event.preventDefault(); } };
    const hide = () => { if (document.visibilityState === "hidden") void flush(); };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", hide);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("visibilitychange", hide); void flush(); };
  }, [flush]);

  const setService = (index: number, patch: Partial<Facts["services"][number]>) => change({ services: facts.services.map((service, i) => (i === index ? { ...service, ...patch } : service)) });
  const hours = facts.week.find(Boolean) ?? { from: "10:00", to: "19:00" };
  const setHours = (next: Hours) => change({ week: facts.week.map((day) => (day ? next : null)) });
  const sameHours = facts.week.every((day) => !day || JSON.stringify(day) === JSON.stringify(hours));
  const bookingIssue = issues.find((issue) => issue.need === "booking");
  const siteIssues = issues.filter((issue) => issue.need === "site");

  async function showClient() {
    if (await flush()) { setSide("client"); document.getElementById("quick-client")?.scrollIntoView({ block: "start" }); }
  }

  async function assemble() {
    if (!(await flush())) return;
    setAssembling(true); setError("");
    try {
      const result = await api<{ built: boolean; stopped: StoppedStage | null }>(`/projects/${projectId}/quick-start/assemble`, { method: "POST" });
      if (result.stopped) onStopped(result.stopped); else onAssembled();
    } catch (caught) { setError(explainError(caught)); } finally { setAssembling(false); }
  }

  const issueFor = (key: keyof Facts) => issues.find((issue) => issue.key === key && issue.need === "site");
  const textField = (key: "businessName" | "whatYouDo" | "audience" | "city" | "phone", label: string, max: number, hint?: string) => (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <input className={styles.input} type={key === "phone" ? "tel" : "text"} autoComplete={key === "phone" ? "tel" : undefined} maxLength={max} value={facts[key] ?? ""} disabled={!view.canEdit} placeholder={hint}
        aria-invalid={Boolean(issueFor(key)) && Boolean(facts[key]) ? true : undefined} onChange={(event) => change({ [key]: event.target.value })} />
    </label>
  );

  return (
    <section className={quick.root} aria-labelledby="quick-title">
      <div className={quick.head}>
        <h2 id="quick-title" className={styles.h2} style={{ margin: 0 }}>{view.state === "draft" ? t("Соберём вашу страницу записи") : t("Проверьте запись как клиент")}</h2>
        {view.canEdit && <span className={styles.small} role="status">{saving === "saved" ? t("Сохранено") : saving === "pending" ? t("Сохраняем…") : t("Не сохранено")}</span>}
      </div>
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}{saving === "failed" && <> <button type="button" className={styles.linkButton} onClick={() => void flush()}>{t("Повторить")}</button></>}</p>}

      {view.canEdit && (
        <div className={quick.switch} role="group" aria-label={t("Вид")}>
          <button type="button" aria-pressed={side === "setup"} onClick={() => setSide("setup")}>{t("Настроить")}</button>
          <button type="button" aria-pressed={side === "client"} onClick={() => void showClient()}>{t("Как видит клиент")}</button>
        </div>
      )}

      <div className={quick.columns} data-side={view.canEdit ? side : "client"} data-single={view.canEdit ? undefined : "true"}>
        {view.canEdit && (
          <div className={quick.setup}>
            <h3 className={quick.step}>{t("Услуги")}</h3>
            <div className={quick.services}>
              {facts.services.map((service, index) => (
                <div key={index} className={quick.service} role="group" aria-label={t("Услуга {0}", [index + 1])}>
                  <label className={quick.name}><span className={styles.label}>{t("Название")}</span>
                    <input className={styles.input} value={service.name} maxLength={80} placeholder={t("Например, маникюр")} onChange={(event) => setService(index, { name: event.target.value })} /></label>
                  <label><span className={styles.label}>{t("Цена, ₸")}</span>
                    <input className={styles.input} inputMode="numeric" value={service.price ?? ""} placeholder="—" onChange={(event) => { const digits = event.target.value.replace(/\D/g, "").slice(0, 8); setService(index, { price: digits ? Math.min(Number(digits), 10_000_000) : null }); }} /></label>
                  <label><span className={styles.label}>{t("Длится")}</span>
                    <select className={styles.select} value={service.minutes} onChange={(event) => setService(index, { minutes: Number(event.target.value) })}>
                      {[...new Set([...durations, service.minutes])].sort((a, b) => a - b).map((minutes) => <option key={minutes} value={minutes}>{minutesText(minutes)}</option>)}
                    </select></label>
                  {facts.services.length > 1 && <button type="button" className={quick.remove} aria-label={t("Убрать услугу {0}", [service.name || index + 1])} onClick={() => change({ services: facts.services.filter((_, i) => i !== index) })}>×</button>}
                </div>
              ))}
            </div>
            {facts.services.length < 12 && <button type="button" className={styles.ghost} onClick={() => change({ services: [...facts.services, emptyService()] })}>{t("+ Ещё услуга")}</button>}

            <h3 className={quick.step}>{t("Часы работы")}</h3>
            <div className={quick.days} role="group" aria-label={t("Рабочие дни")}>
              {view.weekdays.map((name, index) => (
                <button key={name} type="button" aria-pressed={Boolean(facts.week[index])} onClick={() => change({ week: facts.week.map((day, i) => (i === index ? (day ? null : { ...hours }) : day)) })}>{name}</button>
              ))}
            </div>
            <div className={quick.hours}>
              <input className={styles.input} type="time" step={900} aria-label={t("Начало дня")} value={hours.from} onChange={(event) => event.target.value && setHours({ ...hours, from: event.target.value })} />
              <span>–</span>
              <input className={styles.input} type="time" step={900} aria-label={t("Конец дня")} value={hours.to} onChange={(event) => event.target.value && setHours({ ...hours, to: event.target.value })} />
              <select className={styles.select} aria-label={t("Часовой пояс")} value={facts.timezone} onChange={(event) => change({ timezone: event.target.value })}>
                {view.timezones.map((zone) => <option key={zone.id} value={zone.id}>{zone.label}</option>)}
              </select>
            </div>
            {!sameHours && <p className={styles.small}>{t("У дней разные часы. Если изменить время здесь, оно станет одинаковым для всех дней.")}</p>}

            <button type="button" className={`${styles.button} ${quick.toClient}`} disabled={!facts.services.some((service) => service.name.trim())} onClick={() => void showClient()}>{t("Показать страницу записи")}</button>

            <h3 className={quick.step}>{t("О вас")}</h3>
            {textField("businessName", t("Как вы называетесь"), 80)}
            {textField("whatYouDo", t("Чем занимаетесь"), 400, t("Например, маникюр и уход за руками"))}
            {textField("audience", t("Кто ваши клиенты"), 300, t("Например, женщины, которые живут рядом"))}
            <div className={styles.formGrid}>
              {textField("phone", t("Телефон для клиентов"), 30, "+7 700 123 45 67")}
              {textField("city", t("Город (необязательно)"), 80)}
            </div>
            <fieldset className={quick.cancel}>
              <legend className={styles.label}>{t("До какого срока клиент может отменить запись?")}</legend>
              {view.cancelOptions.map((option) => (
                <label key={option.value}><input type="radio" name="quick-cancel" checked={facts.cancel === option.value} onChange={() => change({ cancel: option.value })} /> {option.label}</label>
              ))}
            </fieldset>
          </div>
        )}

        <div className={quick.client} id="quick-client">
          <ClientView projectId={projectId} view={view} blocked={view.canEdit ? bookingIssue?.message ?? (saving === "failed" ? t("Сначала сохраните изменения.") : null) : null} revision={savedCount} />
        </div>
      </div>

      {view.canAssemble && (
        <div className={quick.finish}>
          {view.canEdit && (siteIssues.length > 0 || bookingIssue) ? (
            <div className={styles.small} aria-live="polite">{t("Чтобы собрать сайт, осталось:")}
              <ul className={styles.list}>{issues.map((issue) => <li key={issue.key}>{issue.message}</li>)}</ul>
            </div>
          ) : (
            <details className={styles.details}>
              <summary>{t("Что решим за вас")}</summary>
              <ul className={styles.list}>{view.assumptions.map((text) => <li key={text}>{text}</li>)}</ul>
              <p className={styles.small}>{t("Заполним и примем этапы:")}{" "}{view.stages.filter((stage) => stage.action !== "skip").map((stage) => stage.title).join(", ")}. {t("Любой из них потом можно открыть и изменить.")}</p>
            </details>
          )}
          <button type="button" className={issues.length ? styles.secondary : styles.button} disabled={assembling || (view.canEdit && issues.length > 0)} onClick={() => void assemble()}>{assembling ? t("Собираем сайт…") : t("Собрать сайт")}</button>
          <p className={styles.small} style={{ margin: 0 }}>{t("Бесплатно, запросы к ИИ не тратятся. Без вашего решения сайт не публикуется.")}</p>
        </div>
      )}
    </section>
  );
}

/** The client's side: choose a service, a day and a time, and see the booking arrive to the owner. */
function ClientView({ projectId, view, blocked, revision }: { projectId: string; view: QuickStartView; blocked: string | null; revision: number }) {
  const [current, setCurrent] = useState(view);
  const [service, setService] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slots | null>(null);
  const [start, setStart] = useState("");
  const [booked, setBooked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => { setCurrent(view); }, [view]);
  useEffect(() => {
    if (!revision) return;
    let alive = true;
    api<QuickStartView>(`/projects/${projectId}/quick-start`).then((next) => { if (alive) setCurrent(next); }).catch((caught) => { if (alive) setError(explainError(caught)); });
    return () => { alive = false; };
  }, [projectId, revision, tries]);

  const chosen = current.services.some((item) => item.name === service) ? service : current.services[0]?.name ?? "";
  useEffect(() => {
    if (!chosen || blocked) { setSlots(null); return; }
    let alive = true;
    setError("");
    api<Slots>(`/projects/${projectId}/quick-start/slots?service=${encodeURIComponent(chosen)}${day ? `&day=${day}` : ""}`)
      .then((next) => { if (alive) { setSlots(next); setStart((value) => (next.slots.some((slot) => slot.startsAt === value) ? value : "")); } })
      .catch((caught) => { if (alive) setError(explainError(caught)); });
    return () => { alive = false; };
  }, [projectId, chosen, day, blocked, current, tries]);

  async function act(work: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await work(); } catch (caught) { setError(explainError(caught)); } finally {
      setStart("");
      try { setCurrent(await api<QuickStartView>(`/projects/${projectId}/quick-start`)); } catch { setTries((value) => value + 1); }
      setBusy(false);
    }
  }
  async function showPage() {
    setBusy(true); setError("");
    try { setPage((await api<{ html: string }>(`/projects/${projectId}/quick-start/preview`)).html); } catch (caught) { setError(explainError(caught)); } finally { setBusy(false); }
  }
  // The page is drawn from saved facts, so after a change it is asked for again.
  useEffect(() => { setPage(null); }, [revision]);

  return (
    <>
      <p className={quick.badge}>{t("Так видит клиент · проверка, сайт ещё не опубликован")}</p>
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error} <button type="button" className={styles.linkButton} onClick={() => { setError(""); setTries((value) => value + 1); }}>{t("Повторить")}</button></p>}
      {blocked || !chosen ? (
        <p className={styles.muted}>{blocked ?? t("Добавьте первую услугу.")} {t("Здесь сразу появится свободное время.")}</p>
      ) : (
        <>
          <div className={quick.offers} role="radiogroup" aria-label={t("Услуга")}>
            {current.services.map((item) => (
              <button key={item.name} type="button" role="radio" aria-checked={item.name === chosen} onClick={() => { setService(item.name); setBooked(""); }}>
                <strong>{item.name}</strong><span>{minutesText(item.minutes)}{item.price ? ` · ${item.price}` : ""}</span>
              </button>
            ))}
          </div>
          {!slots && !error && <p className={styles.muted} role="status">{t("Ищем свободное время…")}</p>}
          {slots && !slots.days.length && <p className={styles.muted}>{t("Свободного времени нет. Проверьте часы работы и длительность услуги.")}</p>}
          {slots && slots.days.length > 0 && (
            <>
              <div className={quick.dates} role="radiogroup" aria-label={t("День")}>
                {slots.days.map((item) => <button key={item} type="button" role="radio" aria-checked={item === slots.day} onClick={() => setDay(item)}>{dayText(`${item}T12:00:00Z`, "UTC")}</button>)}
              </div>
              <div className={quick.times} role="radiogroup" aria-label={t("Время")}>
                {slots.slots.map((slot) => <button key={slot.startsAt} type="button" role="radio" aria-checked={slot.startsAt === start} onClick={() => { setStart(slot.startsAt); setBooked(""); }}>{clock(slot.startsAt, slots.timezone)}</button>)}
              </div>
              {view.canTry && (
                <button type="button" className={`${styles.button} ${styles.block}`} disabled={!start || busy}
                  onClick={() => void act(async () => { await api(`/projects/${projectId}/quick-start/trials`, { method: "POST", body: JSON.stringify({ service: chosen, start }) }); setBooked(start); })}>
                  {start ? t("Записаться на {0}", [clock(start, slots.timezone)]) : t("Выберите время")}</button>
              )}
              {booked && <p className={`${styles.notice} ${styles.success}`} role="status" style={{ margin: "12px 0 0" }}>{t("Запись получилась. Это время больше никому не предложат.")}</p>}
            </>
          )}
        </>
      )}
      {current.trials.length > 0 && (
        <div className={quick.owner}>
          <h3 className={quick.step}>{t("А это видите вы")}</h3>
          <ul>
            {current.trials.map((trial) => (
              <li key={trial.id}>
                <span><strong>{dayText(trial.startsAt, current.timezone)}, {clock(trial.startsAt, current.timezone)}</strong><br /><span className={styles.small}>{trial.service} · {t("пробная запись")}</span></span>
                {view.canTry && <button type="button" className={styles.secondary} disabled={busy} onClick={() => { setBooked(""); void act(() => api(`/projects/${projectId}/quick-start/trials/${trial.id}/cancel`, { method: "POST" })); }}>{t("Отменить")}</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {chosen && !blocked && (page
        ? <div className={styles.phone} style={{ marginTop: 16 }}><iframe title={t("Предпросмотр сайта")} sandbox="" srcDoc={page} /></div>
        : <button type="button" className={`${styles.ghost} ${styles.block}`} style={{ marginTop: 12 }} disabled={busy} onClick={() => void showPage()}>{t("Посмотреть весь сайт")}</button>)}
    </>
  );
}
