"use client";

import Link from "next/link";

import { t, dateLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { HostingConnect, HostingDeploy, type Hosting } from "./hosting-connect";
import { useParams, useRouter } from "next/navigation";
import { ApiError, api } from "@/lib/api";
import { explainError } from "@/lib/journey";
import { makeZip } from "@/lib/zip";
import { GithubConnect } from "./github-connect";
import { SshConnectForm, SshKeyStep } from "./ssh-connect";
import { DomainConnect } from "./domain-connect";
import styles from "../../../journey.module.css";
import AppHeader from "../../../../app-header";

type Step = { key: string; title: string; text: string[]; kind: "manual" | "ssh_key" | "connect" | "download" | "publish" | "push" | "package" | "verify" | "domain" | "hosting_connect" | "hosting_deploy" | "network_agent"; link?: { label: string; url: string } };
type Option = { key: string; requires?: { card: string; option: string | string[]; explanation: string }; title: string; summary: string; pros: string[]; limits: string[]; cost: string; upkeep: string; leaving: string; steps: Step[] };
type Repository = { provider: string; connectedVia?: string; repoPath: string; webUrl: string; defaultBranch: string; isPrivate: boolean; tokenHint: string; verifiedAt: string; lastPushAt: string | null; lastCommitUrl: string | null; lastError: string | null };
type CardState = {
  card: { key: string; title: string; question: string; why: string; checkedAt: string; options: Option[] };
  recommendation: { optionKey: string; reason: string };
  choice: { optionKey: string; reason: string | null; stepsDone: string[]; chosenAt: string; verification: Verification | null } | null;
  repository: Repository | null; canDecide: boolean; connectAvailable: boolean;
  available?: Record<string, boolean>;
  context?: { siteAccepted?: boolean; domainsAvailable?: boolean; publication: { status: string; slug: string; upToDate: boolean; domain?: string | null; domainStatus?: string | null } | null; repository?: { provider: string; repoPath: string; pushedAt: string | null } | null; hosting?: Hosting | null } | null;
};
type Verification = { url: string | null; status: "matches" | "outdated" | "different" | "unreachable" | "not_allowed" | "not_published"; checkedAt: string; httpStatus: number | null };
const verificationText: Record<Verification["status"], string> = {
  matches: t("Сайт открывается, и это последняя принятая версия."),
  outdated: t("Сайт открывается, но это старая версия. Отправьте или загрузите последнюю и проверьте ещё раз."),
  different: t("По этому адресу открывается другая страница. Проверьте адрес и что загружен файл index.html из BuildPath."),
  unreachable: t("Сайт не открылся. Если вы только что всё настроили, подождите несколько минут и проверьте снова."),
  not_allowed: t("Этот адрес проверить нельзя: нужен обычный адрес сайта в интернете, начинающийся с https://."),
  not_published: t("Сайт ещё не опубликован на BuildPath."),
};
type Preview = { branch: string; files: Array<{ path: string; bytes: number }>; siteIncluded: boolean; complete: boolean; ci?: { available: boolean; included: boolean; kind?: "static" | "booking"; secrets: string[]; optional: string[] } };

const errors: Record<string, string> = {
  HOSTING_TOKEN_INVALID: t("Ключ хостинга не подошёл: проверьте, что скопировали его целиком и он не отозван."),
  HOSTING_SITE_NOT_FOUND: t("Сайт с таким ID не найден в этом аккаунте. Проверьте ID или оставьте поле пустым — создадим новый."),
  HOSTING_SITE_NAME_TAKEN: t("Хостинг не принял имя сайта. Попробуйте ещё раз."),
  HOSTING_RATE_LIMITED: t("Хостинг просит подождать. Повторите через минуту."),
  HOSTING_UNAVAILABLE: t("Хостинг сейчас не отвечает. Попробуйте позже."),
  HOSTING_FAILED: t("Хостинг вернул ошибку. Попробуйте ещё раз позже."),
  HOSTING_NOT_CHOSEN: t("Сначала выберите этот вариант в решении."),
  HOSTING_NOT_CONNECTED: t("Хостинг не подключён."),
  HOSTING_RECONNECT_REQUIRED: t("Ключ хостинга нужно ввести заново."),
  HOSTING_PROVIDER_UNKNOWN: t("Этот хостинг пока не поддерживается."),
  REPO_TOKEN_INVALID: t("Ключ не подошёл: проверьте, что скопировали его целиком и срок не истёк."),
  REPO_ACCESS_DENIED: t("Ключу не хватает прав. Проверьте, что выбран нужный репозиторий и разрешена запись."),
  REPO_NOT_FOUND: t("Репозиторий не найден. Проверьте адрес и что ключ выдан именно для него."),
  REPO_WRITE_NOT_ALLOWED: t("Ключ видит репозиторий, но не может в него записывать. Дайте ключу право записи (Contents: Read and write или роль Developer)."),
  REPO_URL_INVALID: t("Не похоже на адрес репозитория. Скопируйте адрес из браузера, например https://github.com/имя/my-site."),
  REPO_URL_NOT_GITHUB: t("Это не адрес GitHub. Для другого сервиса выберите его вариант в этом решении."),
  REPO_URL_NOT_BITBUCKET: t("Это не адрес Bitbucket. Для другого сервиса выберите его вариант в этом решении."),
  REPO_WORKFLOW_PERMISSION: t("GitHub не разрешил добавить файл автоматической выкладки: ключу нужно право «Workflows: Read and write». Если вы входили через GitHub — выйдите и войдите снова. Или отправьте без автоматической выкладки."),
  REPO_CI_FILE_EXISTS: t("В репозитории уже есть ваш файл сборки (.gitlab-ci.yml или bitbucket-pipelines.yml) — BuildPath не будет его заменять. Добавьте шаг выкладки вручную по примеру в инструкции или отправьте без автоматической выкладки."),
  REPO_SERVER_TOO_OLD: t("Сервер Gitea слишком старый: нужна версия 1.20 или новее (или Forgejo)."),
  CI_NOT_AVAILABLE: t("Автоматическая выкладка работает для принятых сайтов, кроме магазина, и для репозиториев на GitHub, GitLab, Gitea или Bitbucket."),
  REPO_SSH_URL_INVALID: t("Не похоже на адрес git по SSH. Пример: git@git.example.kz:team/site.git или ssh://git@git.example.kz:2222/team/site.git."),
  REPO_SSH_HOST_UNREACHABLE: t("Сервер не ответил по SSH. Проверьте адрес и порт и что сервер доступен из интернета."),
  REPO_SSH_HOST_KEY_MISMATCH: t("Ключ сервера изменился после проверки. Нажмите «Проверить сервер» ещё раз и сравните отпечаток."),
  REPO_SSH_HOST_KEY_CHANGED: t("Ключ сервера не совпадает с подтверждённым. Если сервер меняли — подключите репозиторий заново; если нет — не отправляйте ничего и проверьте сервер."),
  REPO_SSH_HOST_KEY_NOT_CONFIRMED: t("Отметьте ключ сервера, отпечаток которого совпал."),
  REPO_SSH_KEY_REJECTED: t("Сервер не принял ключ BuildPath. Проверьте, что открытый ключ добавлен в этот репозиторий (или пользователю) целиком."),
  REPO_SSH_PUSH_REJECTED: t("Сервер отклонил отправку: в ветке есть изменения, которых нет в BuildPath, или ветка защищена. Отправьте в другую ветку или разберитесь с изменениями на сервере."),
  REPO_BRANCH_INVALID: t("Название ветки может содержать латиницу, цифры, точки, дефисы и /."),
  SSH_KEY_REQUIRED: t("Сначала создайте ключ на шаге выше и добавьте его на сервер."),
  SSH_GIT_NOT_AVAILABLE: t("На этом сервере BuildPath нет git и SSH — подключить сервер по SSH пока нельзя."),
  EXPORT_NOT_BUILT: t("Программа записи для сервера ещё не собрана на этом сервере BuildPath. Напишите в поддержку."),
  REPO_HOST_NOT_ALLOWED: t("Этот сервер недоступен из интернета, подключить его нельзя."),
  REPO_PROVIDER_UNAVAILABLE: t("Сервис не ответил. Попробуйте ещё раз через минуту."),
  REPO_PROVIDER_FAILED: t("Сервис вернул ошибку. Попробуйте ещё раз позже."),
  REPO_CONNECT_NOT_CONFIGURED: t("Подключение репозиториев пока не включено на этом сервере BuildPath. Можно скачать архив."),
  REPO_RECONNECT_REQUIRED: t("Сохранённый ключ больше не читается. Подключите репозиторий заново."),
  CHOICE_FORBIDDEN: t("Решение принимает владелец проекта."),
  CHOICE_REQUIREMENT_NOT_MET: t("Для этого варианта сначала нужно другое решение — смотрите подсказку у варианта."),
  SITE_NOT_ACCEPTED: t("Сначала примите этап «Сборка и проверка»: проверять и выкладывать можно только принятую версию сайта."),
  SITE_URL_REQUIRED: t("Вставьте адрес сайта."),
};
const repoPlaceholder: Record<string, string> = {
  github: t("https://github.com/имя/my-site"), gitlab: t("https://gitlab.com/имя/my-site"), gitea: t("https://codeberg.org/имя/my-site"), bitbucket: t("https://bitbucket.org/команда/my-site"),
};
const sitePlaceholder: Record<string, string> = { github_pages: t("https://имя.github.io/my-site/"), render: t("https://имя.onrender.com"), vercel: t("https://имя.vercel.app") };
const message = (caught: unknown) => (caught instanceof ApiError && errors[caught.message]) || explainError(caught);
const date = (value: string) => new Date(value).toLocaleString(dateLocale(), { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export default function ChoicePage() {
  const router = useRouter();
  const { projectId, cardKey } = useParams<{ projectId: string; cardKey: string }>();
  const [state, setState] = useState<CardState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [picking, setPicking] = useState(false);
  const [repoUrl, setRepoUrl] = useState("");
  const [token, setToken] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState("");
  const [siteUrl, setSiteUrl] = useState("");

  const load = useCallback(async () => {
    try { setState(await api<CardState>(`/projects/${projectId}/choices/${cardKey}`)); } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) { router.replace(`/login?next=${encodeURIComponent(window.location.pathname)}`); return; }
      setError(message(caught));
    }
  }, [projectId, cardKey, router]);
  useEffect(() => { void load(); }, [load]);

  async function run(label: string, action: () => Promise<CardState | void>) {
    setBusy(label); setError(""); setDone("");
    try { const next = await action(); if (next) setState(next); } catch (caught) { setError(message(caught)); } finally { setBusy(""); }
  }

  if (!state) return <Shell projectId={projectId}>{error ? <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p> : <p className={styles.muted}>{t("Загружаем…")}</p>}</Shell>;
  const { card, recommendation, choice, repository } = state;
  const chosen = choice ? card.options.find((option) => option.key === choice.optionKey) ?? null : null;
  const showOptions = !chosen || picking;
  const tokenForm = chosen ? (

                        <form onSubmit={(event) => { event.preventDefault(); void run("connect", async () => { const next = await api<CardState>(`/projects/${projectId}/repository`, { method: "POST", body: JSON.stringify({ provider: chosen.key, repoUrl, token }) }); setToken(""); setDone(t("Готово: BuildPath может записывать в репозиторий. Ничего не отправлено — отправка только по вашей кнопке.")); return next; }); }}>
                          <label className={styles.label} htmlFor="repo-url">{t("Адрес репозитория")}</label>
                          <input id="repo-url" className={styles.input} inputMode="url" required maxLength={500} placeholder={repoPlaceholder[chosen.key] ?? t("https://gitlab.com/имя/my-site")} value={repoUrl} onChange={(event) => setRepoUrl(event.target.value)} />
                          <label className={styles.label} htmlFor="repo-token">{t("Ключ доступа")}</label>
                          <input id="repo-token" className={styles.input} type="password" autoComplete="off" required maxLength={400} value={token} onChange={(event) => setToken(event.target.value)} />
                          <button className={styles.button} style={{ marginTop: 8 }} disabled={Boolean(busy)}>{busy === "connect" ? t("Проверяем…") : t("Проверить и подключить")}</button>
                        </form>
  ) : null;

  return (
    <Shell projectId={projectId}>
      <p className={styles.kicker}>{t("Решение по проекту")}</p>
      <h1 className={styles.h1}>{card.title}</h1>
      <p style={{ marginTop: 0 }}>{card.why}</p>
      {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
      {done && <p className={`${styles.notice} ${styles.success}`} role="status">{done}</p>}

      {showOptions && (
        <>
          <h2 className={styles.h2}>{card.question}</h2>
          {card.options.map((option) => {
            const recommended = option.key === recommendation.optionKey;
            return (
              <section key={option.key} id={option.key} className={styles.card} style={recommended ? { boxShadow: "0 0 0 2px var(--brand)" } : undefined} aria-label={option.title}>
                {recommended && <span className={styles.mapBadge}>{t("Рекомендуем")}</span>}
                <p className={styles.cardTitle} style={{ marginTop: recommended ? 8 : 0 }}>{option.title}</p>
                <p style={{ margin: "0 0 8px" }}>{option.summary}</p>
                {recommended && <p className={styles.small} style={{ margin: "0 0 8px" }}><strong>{t("Почему:")}</strong> {recommendation.reason}</p>}
                <p className={styles.small} style={{ margin: "0 0 4px" }}><strong>{t("Плюсы")}</strong></p>
                <ul className={styles.list} style={{ marginTop: 0 }}>{option.pros.map((item) => <li key={item}>{item}</li>)}</ul>
                <p className={styles.small} style={{ margin: "0 0 4px" }}><strong>{t("Ограничения")}</strong></p>
                <ul className={styles.list} style={{ marginTop: 0 }}>{option.limits.map((item) => <li key={item}>{item}</li>)}</ul>
                <p className={styles.small} style={{ margin: "0 0 4px" }}><strong>{t("Цена:")}</strong> {option.cost}. <strong>{t("Что делать потом:")}</strong> {option.upkeep}. <strong>{t("Если захотите уйти:")}</strong> {option.leaving}.</p>
                {option.requires && state.available?.[option.key] === false && <p className={`${styles.notice} ${styles.info}`}>{option.requires.explanation} <Link href={`/projects/${projectId}/choices/${option.requires.card}`}>{t("Открыть →")}</Link></p>}
                {state.canDecide && <button className={recommended ? styles.button : styles.secondary} disabled={Boolean(busy) || state.available?.[option.key] === false}
                  onClick={() => run(option.key, async () => { const next = await api<CardState>(`/projects/${projectId}/choices/${cardKey}`, { method: "POST", body: JSON.stringify({ optionKey: option.key }) }); setPicking(false); return next; })}>
                  {busy === option.key ? t("Сохраняем…") : choice?.optionKey === option.key ? t("Оставить этот вариант") : t("Выбрать")}
                </button>}
              </section>
            );
          })}
          <p className={styles.small}>{t("Сведения о сервисах проверены")}{" "}{new Date(card.checkedAt).toLocaleDateString(dateLocale(), { dateStyle: "long" })}.</p>
        </>
      )}

      {chosen && !picking && (
        <>
          <section className={styles.card}>
            <p className={styles.kicker}>{t("Ваш выбор")}</p>
            <p className={styles.cardTitle} style={{ marginTop: 0 }}>{chosen.title}</p>
            <p className={styles.small} style={{ margin: 0 }}>{t("Выбрано")}{" "}{date(choice!.chosenAt)}.{chosen.key !== recommendation.optionKey ? t(" Это не рекомендованный вариант — так тоже можно.") : ""}</p>
            {state.canDecide && <button className={styles.ghost} style={{ marginTop: 8 }} onClick={() => setPicking(true)}>{t("Выбрать другой вариант")}</button>}
          </section>

          <h2 className={styles.h2}>{t("Что нужно от вас")}</h2>
          <ol className={styles.stageList}>
            {chosen.steps.map((step, index) => {
              const stepDone = choice!.stepsDone.includes(step.key) || (step.kind === "domain" && state.context?.publication?.domainStatus === "active");
              return (
                <li key={step.key}>
                  <div className={`${styles.mapNode} ${stepDone ? styles.done : styles.active}`}>
                    <strong className={styles.mapTitle}>{stepDone ? "✓ " : `${index + 1}. `}{step.title}</strong>
                    {step.text.map((line) => <span key={line} className={styles.small} style={{ display: "block" }}>{line}</span>)}
                    {step.link && <a href={step.link.url} target="_blank" rel="noreferrer">{step.link.label} →</a>}
                    {step.kind === "download" && <Link href={`/projects/${projectId}#result-title`}>{t("Перейти к файлам →")}</Link>}
                    {step.kind === "publish" && <span className={styles.small}>{state.context?.publication?.status === "live" ? t("Сайт опубликован{0}.", [state.context.publication.upToDate ? "" : t(", но это не последняя принятая версия — обновите публикацию")]) : t("Сайт ещё не опубликован.")} <Link href={`/projects/${projectId}#publish-title`}>{t("Открыть публикацию →")}</Link></span>}
                    {step.kind === "push" && <span className={styles.small}>{state.context?.repository?.pushedAt ? t("Последняя отправка в {0}: {1}.", [state.context.repository.repoPath, date(state.context.repository.pushedAt)]) : t("Ещё не отправляли.")} <Link href={`/projects/${projectId}/choices/code_hosting`}>{t("Открыть «Где хранить код» →")}</Link></span>}
                    {step.kind === "domain" && <DomainConnect projectId={projectId} canDecide={state.canDecide} onChange={() => void load()} />}
                    {step.kind === "package" && state.canDecide && (
                      <button className={styles.secondary} style={{ marginTop: 4 }} disabled={Boolean(busy)} onClick={() => run("package", async () => {
                        const pack = await api<{ folder: string; files: Array<{ name: string; content: string }> }>(`/projects/${projectId}/deployment/package`);
                        const blob = makeZip(pack.files.map((file) => ({ name: `${pack.folder}/${file.name}`, content: file.content })));
                        const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `${pack.folder}.zip`; document.body.appendChild(link); link.click(); link.remove();
                        await api(`/projects/${projectId}/choices/${cardKey}/steps`, { method: "POST", body: JSON.stringify({ stepKey: step.key, done: true }) });
                        return api<CardState>(`/projects/${projectId}/choices/${cardKey}`);
                      })}>{busy === "package" ? t("Готовим…") : t("Скачать пакет (zip)")}</button>
                    )}
                    {step.kind === "network_agent" && <span className={styles.small}>{stepDone ? t("Агент подключён.") : t("Агент ещё не подключался.")} <Link href={`/projects/${projectId}/stages/handoff#network-agent`}>{t("Открыть «Агент в вашей сети» →")}</Link></span>}
                    {step.kind === "ssh_key" && <SshKeyStep projectId={projectId} canDecide={state.canDecide} busy={busy} run={(label, action) => void run(label, async () => { await action(); })} />}
                    {step.kind === "hosting_connect" && <HostingConnect provider={chosen.key} title={chosen.title} hosting={state.context?.hosting ?? null} canDecide={state.canDecide} busy={busy}
                      onConnect={(input) => void run("hosting", () => api<CardState>(`/projects/${projectId}/deployment/hosting`, { method: "POST", body: JSON.stringify({ provider: chosen.key, ...input, confirm: true }) }))}
                      onDisconnect={() => { if (window.confirm(t("Отключить {0}? Ключ будет удалён из BuildPath, сайт в вашем аккаунте останется.", [chosen.title]))) void run("hosting", () => api<CardState>(`/projects/${projectId}/deployment/hosting`, { method: "DELETE" })); }} />}
                    {step.kind === "hosting_deploy" && <HostingDeploy title={chosen.title} hosting={state.context?.hosting ?? null} siteAccepted={Boolean(state.context?.siteAccepted)} canDecide={state.canDecide} busy={busy}
                      onDeploy={() => void run("deploy", () => api<CardState>(`/projects/${projectId}/deployment/hosting/deploy`, { method: "POST", body: JSON.stringify({ confirm: true }) }))} />}
                    {step.kind === "verify" && state.canDecide && (
                      <form onSubmit={(event) => { event.preventDefault(); void run("verify", () => api<CardState>(`/projects/${projectId}/deployment/verify`, { method: "POST", body: JSON.stringify({ url: chosen.key === "buildpath" || (!siteUrl && state.context?.hosting) ? null : siteUrl }) })); }}>
                        {chosen.key !== "buildpath" && <input className={styles.input} inputMode="url" required={!state.context?.hosting} maxLength={500} placeholder={sitePlaceholder[chosen.key] ?? t("https://ваш-домен.kz")} value={siteUrl} onChange={(event) => setSiteUrl(event.target.value)} />}
                        <button className={styles.button} style={{ marginTop: 6 }} disabled={Boolean(busy)}>{busy === "verify" ? t("Проверяем…") : t("Проверить")}</button>
                        {choice?.verification && <p className={`${styles.notice} ${choice.verification.status === "matches" ? styles.success : styles.warn}`} style={{ marginTop: 8 }}>
                          {verificationText[choice.verification.status]}{choice.verification.httpStatus && choice.verification.status === "unreachable" ? t(" (ответ сервера: {0})", [choice.verification.httpStatus]) : ""}
                          <br /><span className={styles.small}>{choice.verification.url ? `${choice.verification.url} · ` : ""}{t("проверено")}{" "}{date(choice.verification.checkedAt)}</span>
                        </p>}
                      </form>
                    )}
                    {(step.kind === "manual" || step.kind === "download") && state.canDecide && (
                      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                        <input type="checkbox" checked={stepDone} disabled={Boolean(busy)} style={{ width: 20, height: 20 }}
                          onChange={(event) => run(step.key, () => api<CardState>(`/projects/${projectId}/choices/${cardKey}/steps`, { method: "POST", body: JSON.stringify({ stepKey: step.key, done: event.target.checked }) }))} />
                        <span className={styles.small}>{t("Готово")}</span>
                      </label>
                    )}
                    {step.kind === "connect" && !repository && state.canDecide && (
                      state.connectAvailable ? (
                        chosen.key === "github" ? (
                          <GithubConnect projectId={projectId} projectName={state.context?.publication?.slug ?? ""} fallback={tokenForm}
                            onConnected={(next) => { setState(next as CardState); setDone(t("Готово: репозиторий подключён. Ничего не отправлено — отправка только по вашей кнопке.")); }} />
                        ) : chosen.key === "ssh" ? (
                          <SshConnectForm projectId={projectId} busy={busy} run={(label, action) => void run(label, async () => { await action(); })}
                            onConnected={(next) => { setState(next as CardState); setDone(t("Готово: BuildPath видит репозиторий. Право записи подтвердится первой отправкой — ничего не отправлено.")); }} />
                        ) : tokenForm
                      ) : <p className={`${styles.notice} ${styles.info}`}>{errors.REPO_CONNECT_NOT_CONFIGURED}</p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>

          {repository && (
            <section className={styles.card} aria-label={t("Репозиторий")}>
              <p className={styles.kicker}>{t("Подключено")}</p>
              <p className={styles.cardTitle} style={{ marginTop: 0, wordBreak: "break-all" }}>{repository.webUrl.startsWith("https://") ? <a href={repository.webUrl} target="_blank" rel="noreferrer">{repository.repoPath}</a> : repository.webUrl}</p>
              <p className={styles.small} style={{ margin: "0 0 8px" }}>
                {repository.provider === "ssh" ? t("Git-сервер по SSH") : repository.isPrivate ? t("Закрытый репозиторий") : t("Открытый репозиторий — код видят все")}{" "}{t("· ветка")}{" "}{repository.defaultBranch} · {repository.connectedVia === "oauth" ? t("через ваш аккаунт GitHub") : repository.provider === "ssh" ? t("ключ развёртывания …{0}", [repository.tokenHint.replace(/^…/, "")]) : t("ключ {0}", [repository.tokenHint])}{" "}{t("· проверено")}{" "}{date(repository.verifiedAt)}
                {repository.lastPushAt && <><br />{t("Последняя отправка:")}{" "}{date(repository.lastPushAt)}{repository.lastCommitUrl && <> · <a href={repository.lastCommitUrl} target="_blank" rel="noreferrer">{t("посмотреть")}</a></>}</>}
                {repository.lastError && <><br />{t("Последняя попытка не удалась:")}{" "}{errors[repository.lastError] ?? repository.lastError}</>}
              </p>
              {state.canDecide && !preview && <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("preview", async () => { setPreview(await api<Preview>(`/projects/${projectId}/repository/push`)); })}>{t("Отправить в репозиторий…")}</button>}
              {preview && (
                <div className={`${styles.notice} ${styles.info}`}>
                  <p style={{ margin: "0 0 6px" }}>{t("В ветку")}{" "}<strong>{preview.branch}</strong>{" "}{t("одним изменением уйдут только принятые результаты:")}</p>
                  <ul className={styles.list} style={{ margin: "0 0 6px" }}>{preview.files.map((file) => <li key={file.path}>{file.path} ({Math.max(1, Math.round(file.bytes / 1024))}{" "}{t("КБ)")}</li>)}</ul>
                  {!preview.siteIncluded && <p style={{ margin: "0 0 6px" }}>{t("Сайт ещё не собран и не принят — уйдёт только описание проекта.")}</p>}
                  {preview.ci?.available && (
                    <div style={{ margin: "0 0 8px" }}>
                      <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                        <input type="checkbox" checked={preview.ci.included} disabled={Boolean(busy)} style={{ width: 20, height: 20, flex: "none" }}
                          onChange={(event) => run("preview", async () => { setPreview(await api<Preview>(`/projects/${projectId}/repository/push${event.target.checked ? "?ci=1" : ""}`)); })} />
                        <span>{t("Выкладывать на мой сервер автоматически")}<br /><span className={styles.small}>{preview.ci.kind === "booking" ? t("Добавим программу записи и файл, который после каждой отправки обновляет её на вашем сервере и перезапускает. Записи на сервере не трогаются.") : t("Добавим файл, который после каждой отправки копирует страницы сайта на ваш сервер. Для специалистов и тех, у кого свой сервер.")}</span></span>
                      </label>
                      {preview.ci.included && <p className={styles.small} style={{ margin: "6px 0 0" }}>{t("Добавьте в настройках репозитория секреты {0}; папку на сервере можно задать секретом {1}. Ключ и адрес сервера остаются только в репозитории — BuildPath их не видит. Подробно — в решении «Где будет работать сайт», вариант «Свой сервер».", [preview.ci.secrets.join(", "), preview.ci.optional.join(", ")])}</p>}
                    </div>
                  )}
                  <p style={{ margin: "0 0 8px" }}>{t("Эти файлы в репозитории будут заменены. Остальные файлы не тронем.")}</p>
                  <div className={styles.row} style={{ gap: 8, flexWrap: "wrap" }}>
                    <button className={styles.button} disabled={Boolean(busy)} onClick={() => run("push", async () => { const next = await api<CardState>(`/projects/${projectId}/repository/push`, { method: "POST", body: JSON.stringify({ confirm: true, ci: Boolean(preview.ci?.included) }) }); setPreview(null); setDone(t("Отправлено в репозиторий.")); return next; })}>{busy === "push" ? t("Отправляем…") : t("Подтверждаю, отправить")}</button>
                    <button className={styles.ghost} onClick={() => setPreview(null)}>{t("Отмена")}</button>
                  </div>
                </div>
              )}
              {state.canDecide && <button className={styles.ghost} style={{ marginTop: 8 }} disabled={Boolean(busy)}
                onClick={() => { if (window.confirm(t("Отключить репозиторий? Сохранённый ключ будет удалён. Сам репозиторий и файлы в нём останутся."))) void run("disconnect", () => api<CardState>(`/projects/${projectId}/repository`, { method: "DELETE" })); }}>{t("Отключить")}</button>}
            </section>
          )}
        </>
      )}
    </Shell>
  );
}

function Shell({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  return (
    <div className={styles.shell}>
      <AppHeader back={{ href: `/projects/${projectId}`, label: t("← Проект") }} title={t("Решение")} />
      <main className={styles.container}>{children}</main>
    </div>
  );
}
