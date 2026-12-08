import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import styles from "./SpotTaskPanel.module.css";
import TextButton from "../buttons/TextButton";
import { formatTime } from "../../utils/guestLink";

type Props = {
  guestName: string;
  /** Full guest link with the token in the URL fragment. Kept in memory only. */
  link: string;
  expiresAt: string;
};

export default function SpotGuestAccessView({ guestName, link, expiresAt }: Props) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div className={styles.guest}>
      <div className={styles.qr} role="img" aria-label={`QR-код для гостя ${guestName}`}>
        <QRCodeSVG value={link} size={168} level="M" marginSize={2} />
      </div>
      <div className={styles["guest-link"]}>
        <p className={styles.hint}>
          Покажіть QR-код гостю {guestName} або надішліть посилання. Доступ дійсний до{" "}
          {formatTime(expiresAt)}; посилання показується лише в цьому вікні.
        </p>
        <input
          className={styles.link}
          readOnly
          value={link}
          aria-label="Посилання для гостя"
          onFocus={(e) => e.currentTarget.select()}
        />
        <div className={styles.actions}>
          <TextButton textValue="Копіювати посилання" onClick={copy} isSmall isSecondary />
          {copyState === "copied" && <span className={styles.hint}>Скопійовано.</span>}
          {copyState === "failed" && (
            <span className={styles.hint}>Не вдалося скопіювати — виділіть посилання вручну.</span>
          )}
        </div>
      </div>
    </div>
  );
}


