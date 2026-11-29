"use client";

import Link from "next/link";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ApiError, api } from "@/lib/api";
import { explainError } from "@/lib/journey";
import styles from "../../projects/journey.module.css";
import AppHeader from "../../app-header";

type Invite = {
  projectName: string; invitedBy: string; stageKey: string; stageTitle: string; stagePurpose: string; role: "lead" | "consultant"; roleTitle: string; roleExplanation: string;
  can: string[]; cannot: string[]; afterAcceptance: string; aiBudget: number | null; email: string; status: string; expired: boolean; projectId: string | null; termsText: string; timeRules: string[];
  confidentiality: { text: string; hash: string } | null;
};

export default function InvitePage() {
  const router = useRouter();
  const { token } = useParams<{ token: string }>();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Invite>(`/invites/${token}`).then(setInvite).catch((caught) => setError(explainError(caught)));
    api("/me").then(() => setSignedIn(true)).catch(() => setSignedIn(false));
  }, [token]);

  async function accept() {
    setBusy(true); setError("");
    try {
      const result = await api<{ projectId: string; stageKey: string }>(`/invites/${token}/accept`, { method: "POST", body: JSON.stringify(invite?.confidentiality ? { confidentialityHash: invite.confidentiality.hash } : {}) });
      router.replace(`/projects/${result.projectId}/stages/${result.stageKey}`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) setSignedIn(false);
      setError(explainError(caught));
      setBusy(false);
    }
  }

  const loginHref = `/login?next=${encodeURIComponent(`/invite/${token}`)}`;
  const unavailable = invite && (invite.expired || invite.status === "revoked" || invite.status === "completed");

  return (
    <div className={styles.shell}>
      <AppHeader minimal />
      <main className={styles.container}>
        {error && <p className={`${styles.notice} ${styles.error}`} role="alert">{error}</p>}
        {!invite && !error && <p className={styles.muted}>{t("Загружаем приглашение…")}</p>}
        {invite && (
          <>
            <p className={styles.kicker}>{t("Приглашение")}</p>
            <h1 className={styles.h1}>{invite.invitedBy}{" "}{t("приглашает вас в проект «")}{invite.projectName}»</h1>
            <section className={styles.card}>
              <p className={styles.cardTitle}>{t("Этап «")}{invite.stageTitle}» · {invite.roleTitle}</p>
              <p style={{ margin: "0 0 8px" }}>{invite.roleExplanation}</p>
              <p className={styles.small} style={{ margin: 0 }}>{t("Об этапе:")}{" "}{invite.stagePurpose}</p>
            </section>
            <section className={styles.card}>
              <p className={styles.cardTitle}>{t("Что вам будет доступно")}</p>
              <ul className={styles.list}>{invite.can.map((item) => <li key={item}>{item}</li>)}</ul>
              {invite.role === "lead" && <p className={styles.small}>{invite.aiBudget === null ? t("Запросы к ИИ — в пределах дневного лимита проекта. Их оплачивает владелец.") : t("Запросов к ИИ: до {0}. Их оплачивает владелец проекта.", [invite.aiBudget])}</p>}
              <p className={styles.cardTitle} style={{ marginTop: 14 }}>{t("Что будет недоступно")}</p>
              <ul className={styles.list}>{invite.cannot.map((item) => <li key={item}>{item}</li>)}</ul>
              <div className={`${styles.notice} ${styles.info}`} style={{ marginTop: 12 }}>
                <strong>{t("Оплата")}</strong>
                <p style={{ margin: "4px 0 6px" }}>{invite.termsText}</p>
                <strong>{t("Как считается время")}</strong>
                <ul className={styles.list}>{invite.timeRules.map((item) => <li key={item}>{item}</li>)}</ul>
              </div>
              <p className={styles.small} style={{ marginTop: 12 }}>{invite.afterAcceptance}{" "}{t("Результаты этапа принадлежат владельцу проекта.")}</p>
            </section>
            {invite.confidentiality && (
              <section className={styles.card} aria-labelledby="invite-confidentiality">
                <p id="invite-confidentiality" className={styles.cardTitle}>{t("Условия конфиденциальности")}</p>
                <p className={styles.small} style={{ marginTop: 0 }}>{t("Владелец проекта просит принять их до начала работы. Платформа запишет, когда вы приняли этот текст. Если владелец его изменит, этап закроется, пока вы не примете новый.")}</p>
                <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{invite.confidentiality.text}</p>
              </section>
            )}

            {invite.status === "active" && invite.projectId && <Link className={`${styles.button} ${styles.block}`} href={`/projects/${invite.projectId}/stages/${invite.stageKey}`}>{t("Открыть этап")}</Link>}
            {unavailable && <p className={`${styles.notice} ${styles.warn}`}>{invite.expired ? t("Срок приглашения истёк. Попросите владельца проекта прислать новое.") : t("Приглашение больше не действует.")}</p>}
            {invite.status === "invited" && !invite.expired && (
              signedIn === false ? (
                <section className={styles.card}>
                  <p style={{ margin: "0 0 10px" }}>{t("Приглашение отправлено на")}{" "}{invite.email}{t(". Войдите или зарегистрируйтесь с этой почтой, затем вернитесь по этой же ссылке.")}</p>
                  <Link className={`${styles.button} ${styles.block}`} href={loginHref}>{t("Войти или зарегистрироваться")}</Link>
                </section>
              ) : (
                <>
                  <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "0 0 14px" }}>
                    <input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} style={{ width: 22, height: 22, flex: "none" }} />
                    <span>{invite.confidentiality ? t("Я прочитал(а) и принимаю условия конфиденциальности") : t("Я буду хранить материалы проекта в тайне и использовать их только для работы над этим этапом")}</span>
                  </label>
                  <button className={`${styles.button} ${styles.block}`} disabled={!agreed || busy || signedIn === null} onClick={accept}>{busy ? t("Подключаем…") : t("Принять приглашение")}</button>
                </>
              )
            )}
          </>
        )}
      </main>
    </div>
  );
}
