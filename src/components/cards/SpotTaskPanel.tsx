import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./SpotTaskPanel.module.css";
import TextButton from "../buttons/TextButton";
import SpotGuestAccessView from "./SpotGuestAccessView";
import { HttpError } from "../../api/http";
import {
  createSpotTask,
  delegateSpotTaskToGuest,
  fetchSpotTask,
  fetchWarehouseBookingNumbers,
  listSpotTasks,
  revokeSpotTaskGuestAccess,
  startSpotTask,
} from "../../api/spotTasks";
import { SpotGuestAccess, SpotTaskData, SpotTaskStatus, SpotTaskType } from "../../typing";
import { SpotShipmentSource, spotShipmentSources } from "../../utils/spotShipmentSources";
import { buildGuestLink, formatTime, resolveGuestBaseUrl, sameInstant } from "../../utils/guestLink";

export type Props = {
  type: SpotTaskType;
  warehouseNumber: string | null;
  employeeId: number | null;
  orderNumber: string;
  product: string;
  /** Ordered minus already placed / shipped (legacy operations). */
  remainingQuantity: number;
  /** Called once when a task observed open in this session becomes COMPLETED. */
  onTaskCompleted: (task: SpotTaskData) => void;
  pollIntervalMs?: number;
};

type Executor = "EMPLOYEE" | "GUEST";

const STATUS_LABELS: Record<SpotTaskStatus, string> = {
  PENDING: "Очікує початку",
  IN_PROGRESS: "Виконується",
  COMPLETED: "Завершено",
};

const TEXT: Record<SpotTaskType, { region: string; action: string; noun: string; remaining: string }> = {
  PLACEMENT: {
    region: "SpotPointer розміщення",
    action: "Почати розміщення",
    noun: "розміщення",
    remaining: "залишок до розміщення",
  },
  SHIPMENT: {
    region: "SpotPointer відвантаження",
    action: "Почати відвантаження",
    noun: "відвантаження",
    remaining: "залишок до відвантаження",
  },
};

// BE-5 limits: ttlMinutes 1–240 (default 30), guestName ≤ 100 characters.
const TTL_OPTIONS = [15, 30, 60, 120, 240];
const DEFAULT_TTL = 30;
const MAX_GUEST_NAME = 100;

const describeError = (error: unknown) =>
  error instanceof HttpError ? error.message : "Немає зʼєднання з сервером.";

const isOpen = (task: SpotTaskData) => task.status !== "COMPLETED";
const isGuestTask = (task: SpotTaskData) => Boolean(task.guestName);

const sourceLabel = (s: SpotShipmentSource) =>
  `${s.placementNumber} — місце ${s.storagePlaceCode} (вузол ${s.targetNodeCode}), доступно ${s.available} шт.`;

/** A token issued in this window is usable while the task still carries exactly this delegation. */
const isAccessCurrent = (task: SpotTaskData | undefined, access: SpotGuestAccess, now: number) =>
  task != null &&
  isOpen(task) &&
  task.guestName === access.guestName &&
  (task.guestAccessExpiresAt == null || sameInstant(task.guestAccessExpiresAt, access.expiresAt)) &&
  Date.parse(access.expiresAt) > now;

export default function SpotTaskPanel({
  type,
  warehouseNumber,
  employeeId,
  orderNumber,
  product,
  remainingQuantity,
  onTaskCompleted,
  pollIntervalMs = 5000,
}: Props) {
  const text = TEXT[type];
  const [tasks, setTasks] = useState<SpotTaskData[]>([]);
  const [sources, setSources] = useState<SpotShipmentSource[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [bookings, setBookings] = useState<string[] | null>(null);
  const [bookingNumber, setBookingNumber] = useState("");
  const [sourceNumber, setSourceNumber] = useState("");
  const [quantity, setQuantity] = useState("");
  const [executor, setExecutor] = useState<Executor>("EMPLOYEE");
  const [guestName, setGuestName] = useState("");
  const [ttlMinutes, setTtlMinutes] = useState(DEFAULT_TTL);
  /** Task whose delegate / re-issue form is open. */
  const [delegateFor, setDelegateFor] = useState<string | null>(null);
  /** Plaintext guest tokens issued in this window — component memory only, never logged or persisted. */
  const [guestAccess, setGuestAccess] = useState<Record<string, SpotGuestAccess>>({});
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);

  const busyRef = useRef(false);
  const seenOpen = useRef(new Set<string>());
  const notified = useRef(new Set<string>());
  const onCompletedRef = useRef(onTaskCompleted);
  useEffect(() => {
    onCompletedRef.current = onTaskCompleted;
  }, [onTaskCompleted]);

  const guestBase = useMemo(() => resolveGuestBaseUrl(), []);

  const ready = Boolean(warehouseNumber) && employeeId != null;
  const isMine = (task: SpotTaskData) => task.assignedEmployeeId === employeeId;
  const canStartExisting = (task: SpotTaskData) =>
    task.status === "PENDING" && !isGuestTask(task) && (task.assignedEmployeeId == null || isMine(task));
  // BE-5: only unassigned PENDING tasks, or the same guest's IN_PROGRESS task (re-issue).
  const canDelegate = (task: SpotTaskData) =>
    task.assignedEmployeeId == null &&
    (task.status === "PENDING" || (task.status === "IN_PROGRESS" && isGuestTask(task)));
  const canRevoke = (task: SpotTaskData) => isGuestTask(task) && task.status === "PENDING";

  const markCompleted = (task: SpotTaskData) => {
    if (isOpen(task)) {
      seenOpen.current.add(task.taskNumber);
      return false;
    }
    if (seenOpen.current.has(task.taskNumber) && !notified.current.has(task.taskNumber)) {
      notified.current.add(task.taskNumber);
      return true;
    }
    return false;
  };

  // Open tasks of this order line and type + tasks that completed while being watched here.
  const applyLineTasks = useCallback(
    (line: SpotTaskData[]) => {
      const own = line.filter((t) => t.type === type);
      const completedNow = own.filter(markCompleted);
      const visible = own.filter((t) => isOpen(t) || notified.current.has(t.taskNumber));
      // A poll started before a start/create response must not roll the task back.
      setTasks((prev) =>
        visible.map((t) => {
          const known = prev.find((p) => p.taskNumber === t.taskNumber);
          return known && known.version > t.version ? known : t;
        })
      );
      if (type === "SHIPMENT") setSources(spotShipmentSources(line));
      completedNow.forEach((t) => onCompletedRef.current(t));
    },
    [type]
  );

  const upsertTask = (task: SpotTaskData) => {
    const completed = markCompleted(task);
    setTasks((prev) =>
      prev.some((t) => t.taskNumber === task.taskNumber)
        ? prev.map((t) => (t.taskNumber === task.taskNumber ? task : t))
        : [...prev, task]
    );
    if (completed) onCompletedRef.current(task);
  };

  // All task types of the line: SHIPMENT sources come from completed PLACEMENT tasks.
  const refresh = useCallback(async () => {
    const all = await listSpotTasks({ warehouseNumber: warehouseNumber! });
    applyLineTasks(all.filter((t) => t.orderNumber === orderNumber && t.product === product));
  }, [warehouseNumber, orderNumber, product, applyLineTasks]);

  const hasOpenTasks = tasks.some(isOpen);

  // Initial load, then poll while a task is open so mobile / guest completion becomes visible.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const tick = async () => {
      try {
        await refresh();
        if (!cancelled) {
          setPollError(null);
          setLoaded(true);
        }
      } catch (e) {
        if (!cancelled) setPollError(`Не вдалося оновити завдання: ${describeError(e)}`);
      }
      if (!cancelled) setNow(Date.now());
    };
    if (!loaded) void tick();
    const id = hasOpenTasks ? setInterval(tick, pollIntervalMs) : undefined;
    return () => {
      cancelled = true;
      if (id) clearInterval(id);
    };
  }, [ready, loaded, hasOpenTasks, refresh, pollIntervalMs]);

  // Drop tokens as soon as they can no longer be used (completed, revoked, re-issued elsewhere, expired).
  useEffect(() => {
    setGuestAccess((prev) => {
      const kept = Object.entries(prev).filter(([taskNumber, access]) =>
        isAccessCurrent(tasks.find((t) => t.taskNumber === taskNumber), access, now)
      );
      return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
    });
  }, [tasks, now]);

  const availableSources = sources.filter((s) => s.available > 0);
  const selectedSource = availableSources.find((s) => s.placementNumber === sourceNumber);
  const maxQuantity =
    type === "SHIPMENT" && selectedSource
      ? Math.min(remainingQuantity, selectedSource.available)
      : remainingQuantity;

  const openForm = async () => {
    setError(null);
    setDelegateFor(null);
    setExecutor("EMPLOYEE");
    setGuestName("");
    setTtlMinutes(DEFAULT_TTL);
    if (type === "SHIPMENT") {
      const first = availableSources[0];
      setSourceNumber(first?.placementNumber ?? "");
      setQuantity(String(first ? Math.min(remainingQuantity, first.available) : remainingQuantity));
    } else {
      setQuantity(String(remainingQuantity));
    }
    setFormOpen(true);
    if (bookings !== null) return;
    try {
      const numbers = await fetchWarehouseBookingNumbers(warehouseNumber!);
      setBookings(numbers);
      if (numbers.length === 1) setBookingNumber(numbers[0]);
    } catch (e) {
      setError(`Не вдалося завантажити бронювання: ${describeError(e)}`);
    }
  };

  const openDelegateForm = (task: SpotTaskData) => {
    setError(null);
    setFormOpen(false);
    setGuestName(task.guestName ?? "");
    setTtlMinutes(DEFAULT_TTL);
    setDelegateFor(task.taskNumber);
  };

  const selectSource = (placementNumber: string) => {
    setSourceNumber(placementNumber);
    const source = availableSources.find((s) => s.placementNumber === placementNumber);
    if (source) setQuantity(String(Math.min(remainingQuantity, source.available)));
  };

  const withBusy = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /** Validation shared by the create (guest option) and delegate forms; returns an error message. */
  const validateGuest = (): string | null => {
    if (!guestBase.ok) return guestBase.reason;
    const name = guestName.trim();
    if (!name) return "Вкажіть імʼя гостя.";
    if (name.length > MAX_GUEST_NAME) return `Імʼя гостя — не більше ${MAX_GUEST_NAME} символів.`;
    return null;
  };

  // Re-read the task after a failed operation: it may have been started, completed or delegated elsewhere.
  const resync = () => refresh().catch(() => undefined);

  /** Issues (or re-issues) guest access; the token lives only in `guestAccess`. Throws on API errors. */
  const issueGuestAccess = async (taskNumber: string) => {
    const access = await delegateSpotTaskToGuest(taskNumber, {
      employeeId: employeeId!,
      guestName: guestName.trim(),
      ttlMinutes,
    });
    setGuestAccess((prev) => ({ ...prev, [taskNumber]: access }));
    try {
      upsertTask(await fetchSpotTask(taskNumber));
    } catch {
      // Reflect the delegation locally; the next poll brings the persisted state.
      setTasks((prev) =>
        prev.map((t) =>
          t.taskNumber === taskNumber
            ? {
                ...t,
                guestName: access.guestName,
                guestDelegatedByEmployeeId: access.delegatedByEmployeeId,
                guestAccessExpiresAt: access.expiresAt,
              }
            : t
        )
      );
    }
  };

  const startExisting = (taskNumber: string) =>
    withBusy(async () => {
      try {
        upsertTask(await startSpotTask(taskNumber, employeeId!));
      } catch (e) {
        setError(`Не вдалося почати завдання ${taskNumber}: ${describeError(e)}`);
        void resync();
      }
    });

  const delegateExisting = (task: SpotTaskData) =>
    withBusy(async () => {
      const invalid = validateGuest();
      if (invalid) {
        setError(invalid);
        return;
      }
      if (task.status === "IN_PROGRESS" && guestName.trim() !== task.guestName) {
        setError(`Завдання виконує гість ${task.guestName}; QR можна перевипустити лише для нього.`);
        return;
      }
      try {
        await issueGuestAccess(task.taskNumber);
        setDelegateFor(null);
      } catch (e) {
        setError(`Не вдалося видати доступ до ${task.taskNumber}: ${describeError(e)}`);
        void resync();
      }
    });

  const revokeExisting = (task: SpotTaskData) =>
    withBusy(async () => {
      try {
        upsertTask(await revokeSpotTaskGuestAccess(task.taskNumber, employeeId!));
        setGuestAccess((prev) => {
          const next = { ...prev };
          delete next[task.taskNumber];
          return next;
        });
        if (delegateFor === task.taskNumber) setDelegateFor(null);
      } catch (e) {
        setError(`Не вдалося відкликати доступ до ${task.taskNumber}: ${describeError(e)}`);
        void resync();
      }
    });

  const createTask = () =>
    withBusy(async () => {
      const qty = Number(quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        setError("Кількість має бути цілим додатним числом.");
        return;
      }
      if (qty > remainingQuantity) {
        setError(`Кількість перевищує ${text.remaining} (${remainingQuantity} шт.).`);
        return;
      }
      if (type === "SHIPMENT") {
        if (!selectedSource) {
          setError("Оберіть партію-джерело в зіставленому місці зберігання.");
          return;
        }
        if (qty > selectedSource.available) {
          setError(
            `У партії ${selectedSource.placementNumber} доступно лише ${selectedSource.available} шт.`
          );
          return;
        }
      }
      if (!bookingNumber) {
        setError(
          type === "SHIPMENT"
            ? "Оберіть бронювання для відвантаження."
            : "Оберіть бронювання, з якого надійшов товар."
        );
        return;
      }
      const forGuest = executor === "GUEST";
      if (forGuest) {
        const invalid = validateGuest();
        if (invalid) {
          setError(invalid);
          return;
        }
      }

      let created: SpotTaskData;
      try {
        if (!forGuest) {
          // The backend allows one IN_PROGRESS task per employee; check first so no orphan task is created.
          // Guest tasks do not count toward this rule.
          const active = await listSpotTasks({ employeeId: employeeId!, status: "IN_PROGRESS" });
          if (active.length > 0) {
            const t = active[0];
            setError(
              `У вас уже є активне завдання ${t.taskNumber} (${t.orderNumber}, ${t.product}). ` +
                "Завершіть його в мобільному застосунку SpotPointer."
            );
            return;
          }
        }
        const common = {
          warehouseNumber: warehouseNumber!,
          lotBookingNumber: bookingNumber,
          orderNumber,
          product,
          quantity: qty,
          // Guest tasks stay unassigned: BE-5 delegates only tasks without an assigned employee.
          ...(forGuest ? {} : { assignedEmployeeId: employeeId! }),
        };
        created = await createSpotTask(
          type === "SHIPMENT"
            ? {
                type: "SHIPMENT",
                ...common,
                sourcePlacementNumber: selectedSource!.placementNumber,
                roomNumber: selectedSource!.roomNumber,
                storagePlaceCode: selectedSource!.storagePlaceCode,
              }
            : { type: "PLACEMENT", ...common }
        );
      } catch (e) {
        setError(`Не вдалося створити завдання: ${describeError(e)}`);
        return;
      }

      upsertTask(created);
      setFormOpen(false);
      if (forGuest) {
        try {
          await issueGuestAccess(created.taskNumber);
        } catch (e) {
          setError(
            `Завдання ${created.taskNumber} створено, але не вдалося передати його гостю: ${describeError(e)}`
          );
          void resync();
        }
        return;
      }
      try {
        upsertTask(await startSpotTask(created.taskNumber, employeeId!));
      } catch (e) {
        setError(
          `Завдання ${created.taskNumber} створено, але не вдалося його почати: ${describeError(e)}`
        );
      }
    });

  if (!ready) {
    return (
      <div className={styles.panel}>
        <p className={`${styles.message} ${styles.error}`} role="alert">
          SpotPointer недоступний: у сесії немає ідентифікатора співробітника або складу. Увійдіть
          повторно.
        </p>
      </div>
    );
  }

  const hasStartableTask = tasks.some((t) => isOpen(t) && (t.assignedEmployeeId == null || isMine(t)));
  const hasSource = type !== "SHIPMENT" || availableSources.length > 0;
  const canCreate = loaded && remainingQuantity > 0 && !hasStartableTask && hasSource;

  const guestFields = (lockedName: string | null) => (
    <>
      <label className={styles.field}>
        Імʼя гостя
        <input
          value={lockedName ?? guestName}
          onChange={(e) => setGuestName(e.target.value)}
          maxLength={MAX_GUEST_NAME}
          readOnly={lockedName != null}
          placeholder="Напр. водій Іван"
        />
      </label>
      <label className={styles.field}>
        Дійсний, хв
        <select value={ttlMinutes} onChange={(e) => setTtlMinutes(Number(e.target.value))}>
          {TTL_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      {!guestBase.ok && (
        <p className={`${styles.message} ${styles.error} ${styles.wide}`}>{guestBase.reason}</p>
      )}
    </>
  );

  const ownerLine = (task: SpotTaskData) => {
    if (!isGuestTask(task)) return task.assignedEmployeeName ?? "не призначено";
    const by =
      task.guestDelegatedByEmployeeId === employeeId
        ? "ви"
        : `співробітник #${task.guestDelegatedByEmployeeId ?? "—"}`;
    return `гість ${task.guestName} (відповідальний: ${by})`;
  };

  const guestStatus = (task: SpotTaskData) => {
    if (!isGuestTask(task) || !isOpen(task)) return null;
    const expiresAt = task.guestAccessExpiresAt;
    const expired = expiresAt != null && Date.parse(expiresAt) <= now;
    const access = guestAccess[task.taskNumber];
    const current = access != null && isAccessCurrent(task, access, now) ? access : null;
    let link: string | null = null;
    let linkError: string | null = null;
    if (current && guestBase.ok) {
      try {
        link = buildGuestLink(guestBase.baseUrl, current.guestPath, current.accessToken);
      } catch {
        linkError = "Сервер повернув гостьовий шлях у неочікуваному форматі; посилання не показано.";
      }
    }
    return (
      <>
        <p className={styles.hint}>
          {task.status === "PENDING"
            ? `Очікує, поки гість ${task.guestName} відкриє посилання й почне завдання.`
            : `Гість ${task.guestName} виконує ${text.noun}. Статус оновлюється автоматично.`}
        </p>
        {expired ? (
          <p className={`${styles.message} ${styles.warning}`}>
            Термін дії гостьового доступу минув. Перевипустіть QR-код.
          </p>
        ) : (
          !current && (
            <p className={styles.hint}>
              Доступ дійсний{expiresAt ? ` до ${formatTime(expiresAt)}` : ""}. QR-код показується лише у
              вікні, де його видано; щоб показати знову, перевипустіть QR (попередній перестане діяти).
            </p>
          )
        )}
        {current && link && (
          <SpotGuestAccessView guestName={current.guestName} link={link} expiresAt={current.expiresAt} />
        )}
        {linkError && <p className={`${styles.message} ${styles.error}`}>{linkError}</p>}
      </>
    );
  };

  return (
    <section className={styles.panel} aria-label={text.region}>
      <div className={styles.header}>
        <h4>SpotPointer</h4>
        {canCreate && !formOpen && (
          <TextButton textValue={text.action} onClick={openForm} disabled={busy} />
        )}
      </div>

      {!loaded && !pollError && tasks.length === 0 && (
        <p className={styles.muted}>Завантаження завдань…</p>
      )}

      {loaded && type === "SHIPMENT" && !hasSource && remainingQuantity > 0 && !hasStartableTask && (
        <p className={styles.muted}>
          Немає запасу в зіставленому місці зберігання. Відвантаження через SpotPointer можливе лише
          для товару, розміщеного через SpotPointer.
        </p>
      )}

      {formOpen && (
        <div className={styles.form}>
          {type === "SHIPMENT" && (
            <label className={`${styles.field} ${styles.wide}`}>
              Джерело
              <select value={sourceNumber} onChange={(e) => selectSource(e.target.value)}>
                {availableSources.map((s) => (
                  <option key={s.placementNumber} value={s.placementNumber}>
                    {sourceLabel(s)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={styles.field}>
            Бронювання
            <select
              value={bookingNumber}
              onChange={(e) => setBookingNumber(e.target.value)}
              disabled={bookings === null}
            >
              <option value="">{bookings === null ? "Завантаження…" : "Оберіть бронювання"}</option>
              {bookings?.map((number) => (
                <option key={number} value={number}>
                  {number}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            Кількість
            <input
              type="number"
              min={1}
              max={maxQuantity}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          <fieldset className={`${styles.executor} ${styles.wide}`}>
            <legend>Виконавець</legend>
            <label>
              <input
                type="radio"
                name={`executor-${type}-${orderNumber}-${product}`}
                checked={executor === "EMPLOYEE"}
                onChange={() => setExecutor("EMPLOYEE")}
              />
              Співробітник (я)
            </label>
            <label>
              <input
                type="radio"
                name={`executor-${type}-${orderNumber}-${product}`}
                checked={executor === "GUEST"}
                onChange={() => setExecutor("GUEST")}
              />
              Гість (QR-код)
            </label>
          </fieldset>
          {executor === "GUEST" && guestFields(null)}
          <div className={styles.actions}>
            <TextButton
              textValue={
                executor === "GUEST"
                  ? busy
                    ? "Передача…"
                    : "Створити QR для гостя"
                  : busy
                    ? "Запуск…"
                    : "Почати"
              }
              onClick={createTask}
              disabled={busy || (executor === "GUEST" && !guestBase.ok)}
              isSmall
            />
            <TextButton
              textValue="Скасувати"
              onClick={() => setFormOpen(false)}
              disabled={busy}
              isSecondary
              isSmall
            />
          </div>
          {bookings?.length === 0 && (
            <p className={styles.muted}>Для складу {warehouseNumber} немає бронювань.</p>
          )}
        </div>
      )}

      {error && (
        <p className={`${styles.message} ${styles.error}`} role="alert">
          {error}
        </p>
      )}
      {pollError && <p className={`${styles.message} ${styles.error}`}>{pollError}</p>}

      {tasks.length > 0 && (
        <ul className={styles.tasks}>
          {tasks.map((task) => (
            <li key={task.taskNumber} className={styles.task} aria-label={`Завдання ${task.taskNumber}`}>
              <div className={styles["task-header"]}>
                <strong>{task.taskNumber}</strong>
                <span className={`${styles.status} ${styles[task.status.toLowerCase()]}`}>
                  {STATUS_LABELS[task.status]}
                </span>
              </div>
              <div className={styles.muted}>
                {task.quantity} шт. · бронювання {task.lotBookingNumber ?? "—"}
                {task.lotNumber ? ` (лот ${task.lotNumber})` : ""} · {ownerLine(task)}
              </div>
              {task.type === "SHIPMENT" && (
                <p className={styles.hint}>
                  Джерело: місце {task.storagePlaceCode ?? "—"}
                  {task.targetNodeCode ? ` (вузол ${task.targetNodeCode})` : ""}, кімната{" "}
                  {task.roomNumber ?? "—"}, партія {task.sourcePlacementNumber ?? "—"}.
                </p>
              )}
              {task.status === "IN_PROGRESS" && isMine(task) && (
                <p className={styles.hint}>
                  Завершіть {text.noun} в мобільному застосунку SpotPointer. Статус оновлюється
                  автоматично.
                </p>
              )}
              {guestStatus(task)}
              {task.status === "COMPLETED" && task.type === "PLACEMENT" && (
                <p className={styles.hint}>
                  Розміщено: місце {task.storagePlaceCode ?? "—"}, кімната {task.roomNumber ?? "—"}
                  {task.placementNumber ? `, розміщення ${task.placementNumber}` : ""}
                  {task.guestName ? ` (гість ${task.guestName})` : ""}.
                </p>
              )}
              {task.status === "COMPLETED" && task.type === "SHIPMENT" && (
                <p className={styles.hint}>
                  Відвантажено
                  {task.shipmentNumber ? `: відвантаження ${task.shipmentNumber}` : ""}
                  {task.guestName ? ` (гість ${task.guestName})` : ""}.
                </p>
              )}
              {delegateFor === task.taskNumber && canDelegate(task) && (
                <div className={styles.form}>
                  {guestFields(task.status === "IN_PROGRESS" ? task.guestName ?? "" : null)}
                  <div className={styles.actions}>
                    <TextButton
                      textValue={busy ? "Видача…" : "Видати QR"}
                      onClick={() => delegateExisting(task)}
                      disabled={busy || !guestBase.ok}
                      isSmall
                    />
                    <TextButton
                      textValue="Скасувати"
                      onClick={() => setDelegateFor(null)}
                      disabled={busy}
                      isSecondary
                      isSmall
                    />
                  </div>
                </div>
              )}
              {(canStartExisting(task) || canDelegate(task) || canRevoke(task)) &&
                delegateFor !== task.taskNumber && (
                  <div className={styles.actions}>
                    {canStartExisting(task) && (
                      <TextButton
                        textValue="Почати завдання"
                        onClick={() => startExisting(task.taskNumber)}
                        disabled={busy}
                        isSmall
                      />
                    )}
                    {canDelegate(task) && (
                      <TextButton
                        textValue={isGuestTask(task) ? "Перевипустити QR" : "Передати гостю"}
                        onClick={() => openDelegateForm(task)}
                        disabled={busy}
                        isSmall
                        isSecondary
                      />
                    )}
                    {canRevoke(task) && (
                      <TextButton
                        textValue="Відкликати доступ"
                        onClick={() => revokeExisting(task)}
                        disabled={busy}
                        isSmall
                        isSecondary
                      />
                    )}
                  </div>
                )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}






