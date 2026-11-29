"use client";

import Link from "next/link";

import { t, dateLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isPlanMessage, explainError, type Publication } from "@/lib/journey";
import styles from "../journey.module.css";

export default function PublishCard({ projectId, onChange }: { projectId: string; onChange: () => void }) {
  const [state, setState] = useState<Publication | null>(null);
  const [slug, setSlug] = useState("");
  const [check, setCheck] = useState<{ available: boolean; reason: string | null; url: string | null } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [waitingTelegram, setWaitingTelegram] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await api<Publication>(`/projects/${projectId}/publication`);
      setState(next);
      setSlug((current) => current || next.publication?.slug || next.suggestedSlug);
    } catch (caught) { setError(explainError(caught)); }
  }, [projectId]);

  useEffect(() => { void load(); }, [load]);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setError(""); setMessage("");
    try { await action(); } catch (caught) { setError(explainError(caught)); } finally { setBusy(""); }
  }

  async function checkSlug(value: string) {
    if (!value) { setCheck(null); return; }
    const result = await api<{ available: boolean; reason: string | null; url: string | null }>(`/projects/${projectId}/publication/slug-check?slug=${encodeURIComponent(value)}`);
    setCheck(result);
  }

  async function publish() {
    await run("publish", async () => {
      const next = await api<Publication>(`/projects/${projectId}/publication`, { method: "POST", body: JSON.stringify({ slug, confirm: true }) });
      setState(next); setConfirmed(false); onChange();
      setMessage(t("Сайт опубликован. Откройте его по ссылке и проверьте на своём телефоне."));
    });
  }

  async function setChannels(patch: Partial<{ notifyTelegram: boolean; notifyEmail: boolean; formQuestion: boolean }>) {
    if (!state?.publication) return;
    await run("settings", async () => {
      setState(await api<Publication>(`/projects/${projectId}/publication/settings`, {
        method: "POST", body: JSON.stringify({ notifyTelegram: state.publication!.notifyTelegram, notifyEmail: state.publication!.notifyEmail, ...patch }),
      }));
    });
  }

  if (!state) return error ? <p className={`${styles.notice} ${styles.error}`}>{error}{isPlanMessage(error) && <> <Link href="/account/plan" style={{ color: "inherit", fontWeight: 700 }}>{t("Открыть тариф →")}</Link></>}</p> : null;
  const live = state.publication?.status === "live";
  const suffix = `.${state.baseDomain}`;
  const showChannels = Boolean(state.publication || state.acceptedBuild?.hasForm);

  return (
    <section className={styles.card} aria-labelledby="publish-title">
      <p className={styles.kicker}>{t("Публикация")}</p>
      <h2 id="publish-title" className={styles.h2}>{live ? t("Сайт работает в интернете") : t("Опубликовать сайт")}</h2>
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}{isPlanMessage(error) && <> <Link href="/account/plan" style={{ color: "inherit", fontWeight: 700 }}>{t("Открыть тариф →")}</Link></>}</p>}
      {message && <p className={`${styles.notice} ${styles.success}`} role="status">{message}</p>}

      {!state.acceptedBuild && !state.publication && (
        <p style={{ margin: 0 }}>{t("Опубликовать сайт можно после того, как вы примете этап «Сборка и проверка».")}{" "}<Link className={styles.back} href={`/projects/${projectId}/stages/build`}>{t("Открыть этап →")}</Link></p>
      )}

      {live && state.publication && (
        <>
          <p style={{ margin: "0 0 10px" }}>{t("Адрес сайта:")}{" "}<a href={state.publication.url} target="_blank" rel="noopener" style={{ color: "var(--brand-ink)", fontWeight: 700, wordBreak: "break-all" }}>{state.publication.url.replace(/^https?:\/\//, "")}</a></p>
          <div className={styles.row} style={{ marginBottom: 10 }}>
            <a className={styles.button} href={state.publication.url} target="_blank" rel="noopener">{t("Открыть сайт")}</a>
            <button className={styles.ghost} onClick={() => { void navigator.clipboard?.writeText(state.publication!.url); setMessage(t("Ссылка скопирована — можно отправить клиентам.")); }}>{t("Скопировать ссылку")}</button>
          </div>
          {state.publication.domain?.status === "active" && state.publication.domain.url && <p style={{ margin: "0 0 10px" }}>{t("Свой домен:")}{" "}<a href={state.publication.domain.url} target="_blank" rel="noopener" style={{ color: "var(--brand-ink)", fontWeight: 700, wordBreak: "break-all" }}>{state.publication.domain.display}</a></p>}
          {state.publication.domain && state.publication.domain.status !== "active" && <p className={`${styles.notice} ${styles.warn}`}>{t("Домен")}{" "}{state.publication.domain.display}{" "}{t("ещё не подключён: нужно добавить запись у регистратора.")}{" "}<Link href={`/projects/${projectId}/choices/domain`}>{t("Продолжить →")}</Link></p>}
          <p className={styles.small} style={{ margin: "0 0 10px" }}>{t("Опубликована сборка версии")}{" "}{state.publication.publishedVersionNumber}.{!state.publication.domain && state.domainsAvailable && <> <Link href={`/projects/${projectId}/choices/domain`}>{t("Подключить свой домен →")}</Link></>}</p>
          {state.outdated && state.canManage && (
            <div className={`${styles.notice} ${styles.warn}`}>
              {state.rolledBack
                ? t("На сайте сейчас прошлая версия {0}, которую вы вернули. Принятая сборка — версия {1}: вернуть её на сайт можно этой кнопкой.", [state.publication.publishedVersionNumber ?? "—", state.acceptedBuild?.versionNumber ?? "—"])
                : <>{t("Есть новая принятая сборка (версия")}{" "}{state.acceptedBuild?.versionNumber}{t("), которой ещё нет на сайте.")}</>}
              <div style={{ marginTop: 8 }}><button className={styles.button} disabled={Boolean(busy)} onClick={publish}>{busy === "publish" ? t("Обновляем…") : t("Обновить сайт")}</button></div>
            </div>
          )}
          <SiteHistory projectId={projectId} key={`${state.publication.publishedVersionNumber}-${state.acceptedBuild?.versionNumber}`} onRolledBack={(next) => { setState(next); onChange(); setMessage(t("Вернули прошлую версию. На сайте она появится в течение пары минут.")); }} />
          {state.canManage && (
            <button className={styles.danger} disabled={Boolean(busy)} onClick={() => {
              if (!window.confirm(t("Снять сайт с публикации? Он перестанет открываться по ссылке. Заявки и проект сохранятся, опубликовать снова можно в любой момент."))) return;
              void run("unpublish", async () => { setState(await api<Publication>(`/projects/${projectId}/publication/unpublish`, { method: "POST" })); onChange(); setMessage(t("Сайт снят с публикации.")); });
            }}>{t("Снять с публикации")}</button>
          )}
        </>
      )}

      {state.acceptedBuild && state.acceptedBuild.quality?.status !== "passed" && state.canManage && (
        <p className={`${styles.notice} ${styles.warn}`}>
          {state.acceptedBuild.quality ? state.acceptedBuild.quality.summary : t("Принятая сборка сделана до проверки качества. Соберите сайт заново на этапе «Сборка» — без проверки его нельзя опубликовать.")}
          {" "}<Link href={`/projects/${projectId}/stages/build`} style={{ color: "inherit", fontWeight: 700 }}>{t("Открыть сборку →")}</Link>
        </p>
      )}
      {state.acceptedBuild?.quality?.status === "passed" && (
        <p className={styles.small} style={{ margin: "0 0 10px" }}>✓ {t("Проверка перед публикацией пройдена:")}{" "}{state.acceptedBuild.quality.categories.filter((category) => category.status !== "off").map((category) => category.title).join(", ")}.</p>
      )}
      {!live && state.acceptedBuild && state.canManage && state.acceptedBuild.quality?.status === "passed" && (
        <>
          <p style={{ margin: "0 0 12px" }}>{t("Сайт будет доступен всем по короткой ссылке на BuildPath. Это бесплатно, отдельный хостинг и аккаунты не нужны.")}</p>
          <label className={styles.field}>
            <span className={styles.label}>{t("Адрес сайта")}</span>
            <span className={styles.why}>{t("Латинские буквы, цифры и дефис. Мы предложили вариант по названию — можно изменить.")}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <input className={styles.input} style={{ flex: "1 1 160px" }} value={slug} maxLength={40} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                onChange={(event) => { setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")); setCheck(null); }}
                onBlur={() => void checkSlug(slug).catch(() => undefined)} aria-describedby="slug-suffix" />
              <span id="slug-suffix" className={styles.muted}>{suffix}</span>
            </span>
          </label>
          {check && <p className={`${styles.notice} ${check.available ? styles.success : styles.warn}`}>{check.available ? t("Свободен: {0}", [check.url?.replace(/^https?:\/\//, "")]) : check.reason}</p>}
          <ul className={styles.list} style={{ margin: "0 0 12px" }}>
            <li>{t("Сайт увидит любой, у кого есть ссылка, и его смогут найти поисковики.")}</li>
            <li>{t("Снять с публикации можно в любой момент одной кнопкой.")}</li>
            {state.acceptedBuild.hasForm && <li>{t("Начнёт работать форма заявок — заявки придут вам туда, куда выберете ниже.")}</li>}
          </ul>
          <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "0 0 12px" }}>
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} style={{ width: 22, height: 22, flex: "none" }} />
            <span>{t("Я проверил(а) сайт и согласен(на) сделать его доступным всем в интернете")}</span>
          </label>
          <button className={`${styles.button} ${styles.block}`} disabled={Boolean(busy) || !confirmed || slug.length < 3 || check?.available === false} onClick={publish}>
            {busy === "publish" ? t("Публикуем…") : state.publication ? t("Опубликовать снова") : t("Опубликовать")}
          </button>
        </>
      )}
      {!live && state.acceptedBuild && !state.canManage && <p className={styles.small}>{t("Опубликовать сайт может владелец или менеджер проекта.")}</p>}

      {showChannels && (
        <div id="lead-channels" style={{ borderTop: "1px solid var(--line)", marginTop: 16, paddingTop: 14 }}>
          <p className={styles.cardTitle}>{t("Куда присылать заявки с сайта")}</p>
          {!state.acceptedBuild?.hasForm && <p className={styles.small} style={{ marginTop: 0 }}>{t("На сайте сейчас нет формы заявки. Её можно включить на этапе «Цель сайта»: главное действие — «Оставить заявку на сайте».")}</p>}
          <div className={styles.item}>
            <strong>Telegram</strong>
            {!state.channels.telegram.configured && <span className={styles.small}>{t("Бот для уведомлений пока не настроен на платформе.")}</span>}
            {state.channels.telegram.configured && state.channels.telegram.linked && (
              <>
                <span className={styles.small}>{t("Подключён")}{state.channels.telegram.username ? ` (@${state.channels.telegram.username})` : ""}.</span>
                {state.publication && <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 40 }}><input type="checkbox" checked={state.publication.notifyTelegram} disabled={Boolean(busy)} onChange={(event) => void setChannels({ notifyTelegram: event.target.checked })} />{" "}{t("Присылать заявки в Telegram")}</label>}
              </>
            )}
            {state.channels.telegram.configured && !state.channels.telegram.linked && (
              <>
                <span className={styles.small}>{t("Подключите Telegram, чтобы заявки приходили сразу на телефон, а этапы можно было вести прямо в чате с ботом. Откроется бот @")}{state.channels.telegram.botUsername}{" "}{t("— нажмите в нём «Start».")}</span>
                <div className={styles.row}>
                  <button className={styles.secondary} disabled={Boolean(busy)} onClick={() => void run("telegram", async () => {
                    const link = await api<{ deepLink: string }>("/me/telegram/link", { method: "POST" });
                    setWaitingTelegram(true);
                    window.open(link.deepLink, "_blank", "noopener");
                  })}>{t("Подключить Telegram")}</button>
                  {waitingTelegram && <button className={styles.ghost} onClick={() => void load().then(() => setWaitingTelegram(false))}>{t("Я нажал(а) Start")}</button>}
                </div>
              </>
            )}
          </div>
          <div className={styles.item}>
            <strong>Email</strong>
            {state.channels.email.configured
              ? state.publication && <label style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 40 }}><input type="checkbox" checked={state.publication.notifyEmail} disabled={Boolean(busy)} onChange={(event) => void setChannels({ notifyEmail: event.target.checked })} />{" "}{t("Присылать на")}{" "}{state.channels.email.address}</label>
              : <span className={styles.small}>{t("Отправка писем пока не настроена на платформе.")}</span>}
          </div>
          <p className={styles.small}>{t("Все заявки также сохраняются в проекте.")}{" "}<Link className={styles.back} href={`/projects/${projectId}/leads`}>{t("Заявки (")}{state.leadsCount}) →</Link></p>
          {state.publication && (
            <div style={{ marginTop: 10 }}>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", minHeight: 40 }}>
                <input type="checkbox" checked={state.publication.formQuestion} disabled={Boolean(busy) || !state.canManage} onChange={(event) => void setChannels({ formQuestion: event.target.checked })} style={{ width: 20, height: 20, flex: "none" }} />
                <span>{t("Вопрос от спама в формах")}<br /><span className={styles.small}>{t("Посетитель отвечает на простой пример вроде «3 + 4». Включите, если приходят заявки от роботов. Без этого формы и так защищены: слишком быстрые отправки и повторы с одного устройства не принимаются.")}</span></span>
              </label>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

type History = {
  canRollback: boolean;
  versions: Array<{
    versionId: string; versionNumber: number; builtAt: string; lastPublishedAt: string | null; live: boolean; accepted: boolean;
    /** The order in which the build first went live; null for builds published before product versions were recorded. */
    productVersion: number | null;
    changes: Array<{ key: string; title: string; from: number | null; to: number | null }> | null;
  }>;
};

/** Versions that have been on the live site, and putting one of them back — e.g. when the last change did not work out. */
function SiteHistory({ projectId, onRolledBack }: { projectId: string; onRolledBack: (next: Publication) => void }) {
  const [history, setHistory] = useState<History | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { api<History>(`/projects/${projectId}/publication/history`).then(setHistory).catch(() => undefined); }, [projectId]);
  if (!history || !history.versions.length) return null;
  const name = (version: History["versions"][number]) => (version.productVersion ? t("Версия продукта {0}", [version.productVersion]) : t("Сборка {0}", [version.versionNumber]));
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

  async function rollback(versionId: string, label: string) {
    if (!window.confirm(t("Вернуть на сайт «{0}»? Этапы и принятая сборка не изменятся — новую версию можно будет вернуть кнопкой «Обновить сайт».", [label]))) return;
    setBusy(versionId); setError("");
    try { onRolledBack(await api<Publication>(`/projects/${projectId}/publication/rollback`, { method: "POST", body: JSON.stringify({ versionId, confirm: true }) })); }
    catch (caught) { setError(explainError(caught)); } finally { setBusy(""); }
  }

  return (
    <details className={styles.details} style={{ margin: "0 0 12px" }}>
      <summary>{t("Версии продукта")}</summary>
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
      <ul className={styles.versions}>
        {history.versions.map((version) => (
          <li key={version.versionId}>
            <div className={styles.row} style={{ justifyContent: "space-between" }}>
              <span>
                <strong>{name(version)}</strong>
                <span className={styles.small}>{" · "}{t("опубликована {0}", [when(version.lastPublishedAt)])}</span>
                {version.live && <span className={`${styles.chip} ${styles.done}`} style={{ marginLeft: 8 }}>{t("сейчас на сайте")}</span>}
                {version.accepted && !version.live && <span className={`${styles.chip} ${styles.closed}`} style={{ marginLeft: 8 }}>{t("принятая")}</span>}
              </span>
              {history.canRollback && !version.live && <button className={styles.ghost} disabled={Boolean(busy)} onClick={() => void rollback(version.versionId, name(version))}>{busy === version.versionId ? t("Возвращаем…") : t("Вернуть эту версию")}</button>}
            </div>
            {version.changes && (
              <p className={styles.small} style={{ margin: "4px 0 0" }}>
                {version.changes.length ? <>{t("Что изменилось:")}{" "}{version.changes.map((change) => (change.from && change.to ? t("{0} (версия {1} → {2})", [change.title, change.from, change.to]) : change.to ? t("{0} (новый этап)", [change.title]) : t("{0} (убран)", [change.title]))).join(", ")}</> : t("Этапы не менялись — сайт пересобран.")}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className={styles.small}>{t("Вернуть можно только версию, которая уже была на сайте. Меняется лишь то, что видят посетители; заявки и записи не теряются.")}</p>
    </details>
  );
}
