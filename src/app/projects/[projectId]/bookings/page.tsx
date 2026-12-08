"use client";

import { t, dateLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ApiError, api } from "@/lib/api";
import { explainError } from "@/lib/journey";
import styles from "../../journey.module.css";
import { MastersPanel } from "./masters-panel";
import { OwnerBookingPanel, TimeOffPanel } from "./booking-admin";
import AppHeader from "../../../app-header";

type Booking = {
  id: string; serviceName: string; minutes: number; price: string | null; masterName: string; startsAt: string; endsAt: string; timezone: string;
  clientName: string; clientPhone: string; comment: string | null; status: "booked" | "cancelled_by_client" | "cancelled_by_owner" | "done" | "no_show"; telegramStatus: string; createdAt: string;
  reminderStatus: "pending" | "sending" | "sent" | "failed" | "skipped" | null; reminderAt: string | null; source?: "site" | "owner";
};
type Data = { bookings: Booking[]; live: boolean; siteUrl: string | null; siteName: string; emailReminders: boolean };
/** After a cancellation: whether the client got an e-mail, otherwise whom to call. */
type CancelNotice = { emailed: boolean; clientName: string; clientPhone: string };

const statusText: Record<Booking["status"], string> = {
  booked: t("записан"), cancelled_by_client: t("отменил клиент"), cancelled_by_owner: t("вы отменили"), done: t("пришёл"), no_show: t("не пришёл"),
};

/** Times are shown in the zone of the schedule, so the owner sees the same time as the client. */
const dayOf = (booking: Booking) => {
  const text = new Date(booking.startsAt).toLocaleDateString(dateLocale(), { timeZone: booking.timezone, weekday: "long", day: "numeric", month: "long" });
  return text.charAt(0).toUpperCase() + text.slice(1);
};
/** WhatsApp wants the number in international form without «+»; Kazakh numbers written from 8 become 7. */
function whatsappNumber(phone: string): string | null {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("8")) digits = `7${digits.slice(1)}`;
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

function reminderText(booking: Booking, siteName: string): string {
  const day = new Date(booking.startsAt).toLocaleDateString(dateLocale(), { timeZone: booking.timezone, weekday: "long", day: "numeric", month: "long" });
  return t("Здравствуйте, {0}! Напоминаем о записи в «{1}»: {2}, {3} в {4}. Мастер: {5}. Если планы изменились, напишите нам, пожалуйста.", [booking.clientName, siteName, booking.serviceName, day, clock(booking.startsAt, booking.timezone), booking.masterName]);
}

const reminderLabel = (booking: Booking): string | null => {
  if (booking.reminderStatus === "pending" && booking.reminderAt) return t("Напоминание на почту: {0}", [new Date(booking.reminderAt).toLocaleString(dateLocale(), { timeZone: booking.timezone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })]);
  if (booking.reminderStatus === "sent") return t("Напоминание на почту отправлено");
  if (booking.reminderStatus === "failed") return t("Напоминание на почту не отправилось — напомните сами");
  return null;
};

/** A message for the client the owner cancelled, ready to send in WhatsApp. */
function cancelText(booking: Booking, siteName: string, reason: string | null): string {
  const day = new Date(booking.startsAt).toLocaleDateString(dateLocale(), { timeZone: booking.timezone, weekday: "long", day: "numeric", month: "long" });
  return t("Здравствуйте, {0}! К сожалению, «{1}» отменяет вашу запись: {2}, {3} в {4}.{5} Давайте подберём другое время?", [booking.clientName, siteName, booking.serviceName, day, clock(booking.startsAt, booking.timezone), reason ? ` ${reason}.` : ""]);
}

const clock = (value: string, timeZone: string) => new Date(value).toLocaleTimeString(dateLocale(), { timeZone, hour: "2-digit", minute: "2-digit" });

export default function BookingsPage() {
  const router = useRouter();
  const { projectId } = useParams<{ projectId: string }>();
  const [scope, setScope] = useState<"upcoming" | "past">("upcoming");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try { setData(await api<Data>(`/projects/${projectId}/bookings?scope=${scope}`)); }
    catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) { router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`); return; }
      setError(explainError(caught));
    }
  }, [projectId, scope, router]);
  useEffect(() => { setData(null); void load(); }, [load]);

  const [cancelling, setCancelling] = useState<{ id: string; reason: string } | null>(null);
  const [notice, setNotice] = useState<(CancelNotice & { text: string }) | null>(null);

  async function mark(booking: Booking, status: "cancelled_by_owner" | "done" | "no_show", reason: string | null = null) {
    setBusy(booking.id); setError(""); setNotice(null);
    try {
      const result = await api<Data & { cancelNotice?: CancelNotice | null }>(`/projects/${projectId}/bookings/${booking.id}/status`, { method: "POST", body: JSON.stringify(reason ? { status, reason } : { status }) });
      if (result.cancelNotice) setNotice({ ...result.cancelNotice, text: cancelText(booking, data?.siteName ?? "", reason) });
      setCancelling(null); await load();
    } catch (caught) { setError(explainError(caught)); } finally { setBusy(""); }
  }

  const groups = new Map<string, Booking[]>();
  for (const booking of data?.bookings ?? []) groups.set(dayOf(booking), [...(groups.get(dayOf(booking)) ?? []), booking]);
  const now = Date.now();

  return (
    <div className={styles.shell}>
      <AppHeader back={{ href: `/projects/${projectId}`, label: t("← Проект") }} title={t("Записи")} />
      <main className={styles.container}>
        <p className={styles.kicker}>{t("Онлайн-запись")}</p>
        <h1 className={styles.h1}>{t("Записи клиентов")}</h1>
        <p className={styles.small} style={{ margin: "0 0 12px" }}>
          {t("Новые записи и отмены приходят вам в Telegram. Если вы отмените запись, клиент, оставивший почту, получит письмо; остальным мы подскажем позвонить или написать.")}
          {data && (data.emailReminders
            ? t(" Клиенты, которые оставили почту, получат напоминание перед визитом (обычно за сутки). Остальным можно напомнить в WhatsApp кнопкой у записи.")
            : t(" Напомнить клиенту о визите можно в WhatsApp кнопкой у записи — текст подставится сам."))}
          {data?.siteUrl && <> <a href={`${data.siteUrl}/book`} target="_blank" rel="noopener">{t("Открыть запись на сайте →")}</a></>}
        </p>
        <div className={styles.viewToggle} role="group" aria-label={t("Какие записи")}>
          <button type="button" aria-pressed={scope === "upcoming"} onClick={() => setScope("upcoming")}>{t("Предстоящие")}</button>
          <button type="button" aria-pressed={scope === "past"} onClick={() => setScope("past")}>{t("Прошедшие")}</button>
        </div>
        {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
        {notice && (
          <div className={`${styles.notice} ${notice.emailed ? styles.success : styles.warn}`} role="status">
            {notice.emailed
              ? t("Запись отменена. {0} получит письмо об отмене со ссылкой, чтобы выбрать другое время.", [notice.clientName])
              : <>
                {t("Запись отменена. {0} не оставил(а) почту и об отмене не знает — сообщите сами:", [notice.clientName])}{" "}
                <a href={`tel:${notice.clientPhone.replace(/[^\d+]/g, "")}`}>{notice.clientPhone}</a>
                {whatsappNumber(notice.clientPhone) && <>{" · "}<a href={`https://wa.me/${whatsappNumber(notice.clientPhone)}?text=${encodeURIComponent(notice.text)}`} target="_blank" rel="noopener">{t("Написать в WhatsApp")}</a></>}
              </>}
          </div>
        )}
        {data?.live && scope === "upcoming" && <OwnerBookingPanel projectId={projectId} onDone={() => void load()} />}
        {!data && !error && <p className={styles.muted}>{t("Загружаем…")}</p>}
        {data && !data.live && <div className={`${styles.notice} ${styles.info}`}>{t("Сайт не опубликован, поэтому новых записей не будет. Опубликуйте его на странице проекта.")}</div>}
        {data && data.bookings.length === 0 && <div className={`${styles.notice} ${styles.info}`}>{scope === "upcoming" ? t("Предстоящих записей нет.") : t("Прошедших записей нет.")}</div>}
        {[...groups.entries()].map(([day, items]) => (
          <section key={day} aria-label={day}>
            <h2 className={styles.cardTitle} style={{ margin: "18px 0 8px" }}>{day}</h2>
            {items.map((booking) => {
              const active = booking.status === "booked";
              const started = new Date(booking.startsAt).getTime() <= now;
              return (
                <article key={booking.id} className={styles.card} style={{ opacity: booking.status.startsWith("cancelled") ? 0.6 : 1 }}>
                  <div className={styles.row}>
                    <strong style={{ fontSize: 18 }}>{clock(booking.startsAt, booking.timezone)}–{clock(booking.endsAt, booking.timezone)}</strong>
                    <div className={styles.spacer} />
                    <span className={styles.small}>{statusText[booking.status]}</span>
                  </div>
                  <p style={{ margin: "6px 0 2px" }}><strong>{booking.serviceName}</strong>{booking.price ? ` · ${booking.price}` : ""}</p>
                  <p className={styles.small} style={{ margin: 0 }}>{t("Мастер:")}{" "}{booking.masterName}{booking.source === "owner" ? ` · ${t("записали вы")}` : ""}</p>
                  <p style={{ margin: "6px 0" }}>{booking.clientName} · <a href={`tel:${booking.clientPhone.replace(/[^\d+]/g, "")}`} style={{ color: "var(--brand-ink)", fontWeight: 700 }}>{booking.clientPhone}</a></p>
                  {booking.comment && <p className={styles.small} style={{ margin: "0 0 6px", whiteSpace: "pre-wrap" }}>«{booking.comment}»</p>}
                  {active && !started && reminderLabel(booking) && <p className={styles.small} style={{ margin: "0 0 6px" }}>{reminderLabel(booking)}</p>}
                  <div className={styles.row} style={{ flexWrap: "wrap" }}>
                    <a className={styles.secondary} href={`tel:${booking.clientPhone.replace(/[^\d+]/g, "")}`}>{t("Позвонить")}</a>
                    {active && !started && whatsappNumber(booking.clientPhone) && data && (
                      <a className={styles.secondary} href={`https://wa.me/${whatsappNumber(booking.clientPhone)}?text=${encodeURIComponent(reminderText(booking, data.siteName))}`} target="_blank" rel="noopener">{t("Напомнить в WhatsApp")}</a>
                    )}
                    {active && !started && cancelling?.id !== booking.id && <button className={styles.danger} disabled={Boolean(busy)} onClick={() => setCancelling({ id: booking.id, reason: "" })}>{t("Отменить")}</button>}
                    {started && ["booked", "done", "no_show"].includes(booking.status) && (
                      <>
                        <button className={styles.ghost} aria-pressed={booking.status === "done"} disabled={Boolean(busy)} onClick={() => void mark(booking, "done")}>{t("Пришёл")}</button>
                        <button className={styles.ghost} aria-pressed={booking.status === "no_show"} disabled={Boolean(busy)} onClick={() => void mark(booking, "no_show")}>{t("Не пришёл")}</button>
                      </>
                    )}
                  </div>
                  {cancelling?.id === booking.id && (
                    <div className={styles.item} style={{ marginTop: 8 }}>
                      <label className={styles.field}>
                        <span className={styles.label}>{t("Причина для клиента (необязательно)")}</span>
                        <input className={styles.input} value={cancelling.reason} maxLength={300} placeholder={t("Например: мастер заболел")} onChange={(event) => setCancelling({ id: booking.id, reason: event.target.value })} />
                      </label>
                      <p className={styles.small} style={{ margin: 0 }}>{t("Время снова станет свободным.")}</p>
                      <div className={styles.row}>
                        <button className={styles.danger} disabled={Boolean(busy)} onClick={() => void mark(booking, "cancelled_by_owner", cancelling.reason.trim() || null)}>{t("Отменить запись")}</button>
                        <button className={styles.ghost} disabled={Boolean(busy)} onClick={() => setCancelling(null)}>{t("Не отменять")}</button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        ))}
        {data?.live && <TimeOffPanel projectId={projectId} onChange={() => void load()} />}
        <MastersPanel projectId={projectId} />
      </main>
    </div>
  );
}
