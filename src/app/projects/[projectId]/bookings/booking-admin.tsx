"use client";

import { t, dateLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { explainError } from "@/lib/journey";
import styles from "../../journey.module.css";

type Master = { key: string; name: string };
type Block = { id: string; masterKey: string | null; masterName: string | null; startsAt: string; endsAt: string; note: string | null };
type Conflict = { id: string; serviceName: string; masterName: string; startsAt: string; clientName: string; clientPhone: string };
export type BlocksData = { live: boolean; timezone: string | null; masters: Master[]; services: Array<{ name: string; minutes: number }>; blocks: Block[] };

/** UTC instant of a wall-clock date and time in the schedule's zone (the owner thinks in the place's time, not the phone's). */
export function zonedInstant(day: string, time: string, timeZone: string): Date {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const guess = Date.UTC(year, month - 1, date, hour, minute);
  const offset = (at: number) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
      .formatToParts(new Date(at)).map((part) => [part.type, part.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute)) - Math.floor(at / 60_000) * 60_000;
  };
  return new Date(guess - offset(guess - offset(guess)));
}

/** Today in the zone, as YYYY-MM-DD. */
export function zonedToday(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const addDay = (day: string, count: number) => {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date + count)).toISOString().slice(0, 10);
};
const when = (value: string, timeZone: string) => new Date(value).toLocaleString(dateLocale(), { timeZone, day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
/** «13 декабря» or «13–15 декабря» for whole closed days (stored up to the next midnight); with hours otherwise. */
function span(block: Block, timeZone: string): string {
  const clock = (value: string) => new Date(value).toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  if (clock(block.startsAt) !== "00:00" || clock(block.endsAt) !== "00:00") return `${when(block.startsAt, timeZone)} — ${when(block.endsAt, timeZone)}`;
  const day = (value: Date) => value.toLocaleDateString(dateLocale(), { timeZone, day: "numeric", month: "long" });
  const first = new Date(block.startsAt);
  const last = new Date(new Date(block.endsAt).getTime() - 60_000);
  return day(first) === day(last) ? day(first) : `${day(first)} — ${day(last)}`;
}
const tel = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/**
 * Time nobody can book: a day off, a holiday, a sick day. For one master or the whole place; the site stops offering
 * it at once. Bookings already in that time stay — the owner sees them and calls the clients.
 */
export function TimeOffPanel({ projectId, onChange }: { projectId: string; onChange: () => void }) {
  const [data, setData] = useState<BlocksData | null>(null);
  const [form, setForm] = useState<{ masterKey: string; fromDay: string; toDay: string; wholeDays: boolean; fromTime: string; toTime: string; note: string } | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try { setData(await api<BlocksData>(`/projects/${projectId}/booking-blocks`)); } catch (caught) { setError(explainError(caught)); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  if (!data?.live || !data.timezone) return error ? <p className={`${styles.notice} ${styles.error}`}>{error}</p> : null;
  const zone = data.timezone;

  function open() {
    const today = zonedToday(zone);
    setForm({ masterKey: data!.masters.length === 1 ? data!.masters[0]!.key : "", fromDay: today, toDay: today, wholeDays: true, fromTime: "09:00", toTime: "13:00", note: "" });
    setConflicts([]);
  }

  async function save() {
    if (!form) return;
    const from = form.wholeDays ? zonedInstant(form.fromDay, "00:00", zone) : zonedInstant(form.fromDay, form.fromTime, zone);
    const to = form.wholeDays ? zonedInstant(addDay(form.toDay, 1), "00:00", zone) : zonedInstant(form.toDay, form.toTime, zone);
    if (!(to > from)) { setError(t("Конец должен быть позже начала.")); return; }
    setBusy(true); setError("");
    try {
      const result = await api<{ conflicts: Conflict[] }>(`/projects/${projectId}/booking-blocks`, { method: "POST", body: JSON.stringify({ masterKey: form.masterKey || null, from: from.toISOString(), to: to.toISOString(), note: form.note.trim() || null }) });
      setConflicts(result.conflicts); setForm(null); await load(); onChange();
    } catch (caught) { setError(explainError(caught)); } finally { setBusy(false); }
  }

  async function remove(block: Block) {
    if (!window.confirm(t("Открыть это время для записи снова?"))) return;
    setBusy(true); setError("");
    try { setData(await api<BlocksData>(`/projects/${projectId}/booking-blocks/${block.id}`, { method: "DELETE" })); onChange(); }
    catch (caught) { setError(explainError(caught)); } finally { setBusy(false); }
  }

  return (
    <section className={styles.card} aria-label={t("Закрытое время")}>
      <p className={styles.cardTitle}>{t("Выходные, отпуск, больничный")}</p>
      <p className={styles.small} style={{ marginTop: 0 }}>{t("Закройте время, когда записываться нельзя. Сайт перестанет его предлагать сразу, пересобирать ничего не нужно. Обычные выходные и перерыв задаются в расписании.")}</p>
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
      {data.blocks.length > 0 && (
        <ul className={styles.versions}>
          {data.blocks.map((block) => (
            <li key={block.id}>
              <div className={styles.row}>
                <span style={{ flex: 1 }}>
                  <strong>{block.masterName ?? t("Все мастера")}</strong>{": "}{span(block, zone)}
                  {block.note && <span className={styles.small}>{" · "}{block.note}</span>}
                </span>
                <button className={styles.ghost} disabled={busy} onClick={() => void remove(block)}>{t("Открыть")}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {conflicts.length > 0 && (
        <div className={`${styles.notice} ${styles.warn}`} role="status">
          <strong>{t("В это время уже есть записи — они не отменены. Позвоните клиентам или отмените записи ниже:")}</strong>
          <ul className={styles.list}>
            {conflicts.map((item) => <li key={item.id}>{when(item.startsAt, zone)}, {item.serviceName}, {item.masterName}: {item.clientName}, <a href={tel(item.clientPhone)}>{item.clientPhone}</a></li>)}
          </ul>
        </div>
      )}
      {!form ? (
        <button className={styles.secondary} onClick={open}>{t("+ Закрыть время")}</button>
      ) : (
        <div className={styles.item}>
          {data.masters.length > 1 && (
            <label className={styles.field}>
              <span className={styles.label}>{t("Для кого")}</span>
              <select className={styles.input} value={form.masterKey} onChange={(event) => setForm({ ...form, masterKey: event.target.value })}>
                <option value="">{t("Все мастера (заведение закрыто)")}</option>
                {data.masters.map((master) => <option key={master.key} value={master.key}>{master.name}</option>)}
              </select>
            </label>
          )}
          <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
            <input type="checkbox" checked={form.wholeDays} style={{ width: 22, height: 22 }} onChange={(event) => setForm({ ...form, wholeDays: event.target.checked })} />
            {t("Целые дни")}
          </label>
          <div className={styles.row} style={{ flexWrap: "wrap", gap: 8 }}>
            <label className={styles.field} style={{ flex: 1, minWidth: 220 }}>
              <span className={styles.label}>{form.wholeDays ? t("С какого дня") : t("Начало")}</span>
              <input className={styles.input} type="date" value={form.fromDay} onChange={(event) => setForm({ ...form, fromDay: event.target.value, toDay: event.target.value > form.toDay ? event.target.value : form.toDay })} />
              {!form.wholeDays && <input className={styles.input} type="time" step={900} value={form.fromTime} aria-label={t("Время начала")} onChange={(event) => setForm({ ...form, fromTime: event.target.value })} />}
            </label>
            <label className={styles.field} style={{ flex: 1, minWidth: 220 }}>
              <span className={styles.label}>{form.wholeDays ? t("По какой день включительно") : t("Конец")}</span>
              <input className={styles.input} type="date" value={form.toDay} min={form.fromDay} onChange={(event) => setForm({ ...form, toDay: event.target.value })} />
              {!form.wholeDays && <input className={styles.input} type="time" step={900} value={form.toTime} aria-label={t("Время конца")} onChange={(event) => setForm({ ...form, toTime: event.target.value })} />}
            </label>
          </div>
          <label className={styles.field}>
            <span className={styles.label}>{t("Заметка для себя (необязательно)")}</span>
            <input className={styles.input} value={form.note} maxLength={200} placeholder={t("Например: отпуск, праздник")} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </label>
          <p className={styles.small}>{t("Время — по часовому поясу расписания.")}</p>
          <div className={styles.row}>
            <button className={styles.button} disabled={busy} onClick={() => void save()}>{t("Закрыть время")}</button>
            <button className={styles.ghost} disabled={busy} onClick={() => setForm(null)}>{t("Отмена")}</button>
          </div>
        </div>
      )}
    </section>
  );
}

type Slot = { startsAt: string; endsAt: string; masterKeys: string[] };

/** A client who called or came in: the owner picks a free time, and the site stops offering it at once. */
export function OwnerBookingPanel({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const [data, setData] = useState<BlocksData | null>(null);
  const [open, setOpen] = useState(false);
  const [service, setService] = useState("");
  const [master, setMaster] = useState("any");
  const [day, setDay] = useState("");
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [start, setStart] = useState("");
  const [client, setClient] = useState({ name: "", phone: "", comment: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    void api<BlocksData>(`/projects/${projectId}/booking-blocks`).then((loaded) => {
      setData(loaded);
      if (loaded.timezone) setDay(zonedToday(loaded.timezone));
      if (loaded.services[0]) setService(loaded.services[0].name);
    }).catch(() => undefined);
  }, [projectId]);

  useEffect(() => {
    if (!open || !service || !day) return;
    setSlots(null); setStart("");
    void api<{ slots: Slot[] }>(`/projects/${projectId}/booking-slots?${new URLSearchParams({ service, master, day })}`)
      .then((result) => setSlots(result.slots)).catch((caught) => { setSlots([]); setError(explainError(caught)); });
  }, [open, projectId, service, master, day]);

  if (!data?.live || !data.timezone || !data.services.length) return null;
  const zone = data.timezone;

  async function save() {
    setBusy(true); setError("");
    try {
      await api(`/projects/${projectId}/bookings`, { method: "POST", body: JSON.stringify({ service, master, start, name: client.name.trim(), phone: client.phone.trim(), comment: client.comment.trim() || null }) });
      setDone(t("{0} записан(а): {1}, {2}.", [client.name.trim(), service, when(start, zone)]));
      setOpen(false); setClient({ name: "", phone: "", comment: "" }); setStart(""); onDone();
    } catch (caught) { setError(explainError(caught)); } finally { setBusy(false); }
  }

  return (
    <section className={styles.card} aria-label={t("Записать клиента")}>
      {done && <p className={`${styles.notice} ${styles.success}`} role="status">{done}</p>}
      {!open ? (
        <button className={styles.secondary} onClick={() => { setOpen(true); setDone(""); }}>{t("+ Записать клиента по телефону")}</button>
      ) : (
        <>
          <p className={styles.cardTitle}>{t("Записать клиента")}</p>
          <p className={styles.small} style={{ marginTop: 0 }}>{t("Для тех, кто позвонил или пришёл сам. Время займётся на сайте сразу. Напоминание клиенту не отправляется.")}</p>
          {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
          <div className={styles.row} style={{ flexWrap: "wrap", gap: 8 }}>
            <label className={styles.field} style={{ flex: 1, minWidth: 160 }}>
              <span className={styles.label}>{t("Услуга")}</span>
              <select className={styles.input} value={service} onChange={(event) => setService(event.target.value)}>
                {data.services.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            {data.masters.length > 1 && (
              <label className={styles.field} style={{ flex: 1, minWidth: 160 }}>
                <span className={styles.label}>{t("Мастер")}</span>
                <select className={styles.input} value={master} onChange={(event) => setMaster(event.target.value)}>
                  <option value="any">{t("Любой свободный")}</option>
                  {data.masters.map((item) => <option key={item.key} value={item.key}>{item.name}</option>)}
                </select>
              </label>
            )}
            <label className={styles.field} style={{ flex: 1, minWidth: 160 }}>
              <span className={styles.label}>{t("День")}</span>
              <input className={styles.input} type="date" value={day} min={zonedToday(zone)} onChange={(event) => setDay(event.target.value)} />
            </label>
          </div>
          <p className={styles.label} style={{ margin: "8px 0 4px" }}>{t("Свободное время")}</p>
          {slots === null ? <p className={styles.muted}>{t("Загружаем…")}</p> : slots.length === 0 ? <p className={styles.small}>{t("В этот день свободного времени нет.")}</p> : (
            <div className={styles.chips}>
              {slots.map((slot) => (
                <button key={slot.startsAt} type="button" className={styles.chip} aria-pressed={start === slot.startsAt} onClick={() => setStart(slot.startsAt)}>
                  {new Date(slot.startsAt).toLocaleTimeString(dateLocale(), { timeZone: zone, hour: "2-digit", minute: "2-digit" })}
                </button>
              ))}
            </div>
          )}
          <div className={styles.row} style={{ flexWrap: "wrap", gap: 8, marginTop: 8 }}>
            <label className={styles.field} style={{ flex: 1, minWidth: 160 }}>
              <span className={styles.label}>{t("Имя клиента")}</span>
              <input className={styles.input} value={client.name} maxLength={80} onChange={(event) => setClient({ ...client, name: event.target.value })} />
            </label>
            <label className={styles.field} style={{ flex: 1, minWidth: 160 }}>
              <span className={styles.label}>{t("Телефон")}</span>
              <input className={styles.input} type="tel" value={client.phone} maxLength={30} onChange={(event) => setClient({ ...client, phone: event.target.value })} />
            </label>
          </div>
          <label className={styles.field}>
            <span className={styles.label}>{t("Комментарий (необязательно)")}</span>
            <input className={styles.input} value={client.comment} maxLength={300} onChange={(event) => setClient({ ...client, comment: event.target.value })} />
          </label>
          <div className={styles.row}>
            <button className={styles.button} disabled={busy || !start || client.name.trim().length < 2 || client.phone.replace(/\D/g, "").length < 5} onClick={() => void save()}>{t("Записать")}</button>
            <button className={styles.ghost} disabled={busy} onClick={() => setOpen(false)}>{t("Отмена")}</button>
          </div>
        </>
      )}
    </section>
  );
}
