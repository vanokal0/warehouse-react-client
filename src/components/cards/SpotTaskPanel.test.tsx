import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SpotTaskPanel, { Props } from "./SpotTaskPanel";
import { SpotTaskData } from "../../typing";

const API = "http://test.local/api";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const problem = (status: number, detail: string) => jsonResponse({ status, detail }, status);

const makeTask = (overrides: Partial<SpotTaskData> = {}): SpotTaskData => ({
  taskNumber: "ST-100001",
  type: "PLACEMENT",
  status: "PENDING",
  warehouseNumber: "W1",
  orderNumber: "ORD-1",
  product: "Cola 0.5L",
  quantity: 4,
  orderedQuantity: 10,
  roomNumber: null,
  storagePlaceCode: null,
  targetNodeCode: null,
  sourcePlacementNumber: null,
  lotBookingNumber: "LB1",
  lotNumber: "L1",
  assignedEmployeeId: 7,
  assignedEmployeeName: "John Doe",
  createdAt: "2026-12-04T10:00:00Z",
  startedAt: null,
  completedAt: null,
  placementNumber: null,
  shipmentNumber: null,
  version: 0,
  ...overrides,
});

type Handler = (url: string, init?: RequestInit) => Response;

const stubFetch = (handler: Handler) => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

const posts = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === "POST")
    .map(([url, init]) => ({ url, body: JSON.parse(init!.body as string) }));

const renderPanel = (overrides: Partial<Props> = {}) => {
  const onPlacementCompleted = vi.fn();
  render(
    <SpotTaskPanel
      type="PLACEMENT"
      warehouseNumber="W1"
      employeeId={7}
      orderNumber="ORD-1"
      product="Cola 0.5L"
      remainingQuantity={10}
      onTaskCompleted={onPlacementCompleted}
      pollIntervalMs={20}
      {...overrides}
    />
  );
  return { onPlacementCompleted };
};

const LIST_LINE = `${API}/spot-tasks?warehouseNumber=W1`;
const LIST_ACTIVE = `${API}/spot-tasks?employeeId=7&status=IN_PROGRESS`;
const BOOKINGS = `${API}/lot-bookings/warehouse?warehouseNumber=W1`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("SpotTaskPanel (PLACEMENT)", () => {
  it("creates a PLACEMENT task with the BE-4A contract and starts it for the current employee", async () => {
    let current: SpotTaskData | null = null;
    const fetchMock = stubFetch((url, init) => {
      if (url === LIST_LINE) return jsonResponse(current ? [current] : []);
      if (url === LIST_ACTIVE) return jsonResponse([]);
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      if (url === `${API}/spot-tasks` && init?.method === "POST") {
        current = makeTask();
        return jsonResponse(current, 201);
      }
      if (url === `${API}/spot-tasks/ST-100001/start`) {
        current = makeTask({ status: "IN_PROGRESS", startedAt: "2026-12-04T10:01:00Z" });
        return jsonResponse(current);
      }
      return problem(404, "unexpected");
    });

    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Почати розміщення" }));
    await waitFor(() => expect(screen.getByLabelText("Бронювання")).toHaveValue("LB1"));
    await userEvent.clear(screen.getByLabelText("Кількість"));
    await userEvent.type(screen.getByLabelText("Кількість"), "4");
    await userEvent.click(screen.getByRole("button", { name: "Почати" }));

    expect(await screen.findByText("Виконується")).toBeInTheDocument();
    expect(screen.getByText(/Завершіть розміщення в мобільному застосунку/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати розміщення" })).not.toBeInTheDocument();
    expect(posts(fetchMock)).toEqual([
      {
        url: `${API}/spot-tasks`,
        body: {
          type: "PLACEMENT",
          warehouseNumber: "W1",
          lotBookingNumber: "LB1",
          orderNumber: "ORD-1",
          product: "Cola 0.5L",
          quantity: 4,
          assignedEmployeeId: 7,
        },
      },
      { url: `${API}/spot-tasks/ST-100001/start`, body: { employeeId: 7 } },
    ]);
  });

  it("shows an existing in-progress task and picks up its completion by polling", async () => {
    let listCalls = 0;
    stubFetch((url) => {
      if (url === LIST_LINE) {
        listCalls++;
        return jsonResponse([
          listCalls < 3
            ? makeTask({ status: "IN_PROGRESS" })
            : makeTask({
                status: "COMPLETED",
                roomNumber: "R1",
                storagePlaceCode: "FE1-A01",
                placementNumber: "PL-9",
              }),
          makeTask({ taskNumber: "ST-000001", status: "COMPLETED" }),
        ]);
      }
      return problem(404, "unexpected");
    });

    const { onPlacementCompleted } = renderPanel();
    expect(await screen.findByText("Виконується")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати розміщення" })).not.toBeInTheDocument();

    expect(await screen.findByText(/Розміщено: місце FE1-A01, кімната R1, розміщення PL-9/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Завдання ST-000001")).not.toBeInTheDocument();
    await waitFor(() => expect(onPlacementCompleted).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Почати розміщення" })).toBeInTheDocument();
  });

  it("does not create a task when the employee already has one in progress", async () => {
    const fetchMock = stubFetch((url) => {
      if (url === LIST_LINE) return jsonResponse([]);
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      if (url === LIST_ACTIVE) {
        return jsonResponse([makeTask({ taskNumber: "ST-555555", orderNumber: "ORD-2", status: "IN_PROGRESS" })]);
      }
      return problem(404, "unexpected");
    });

    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Почати розміщення" }));
    await waitFor(() => expect(screen.getByLabelText("Бронювання")).toHaveValue("LB1"));
    await userEvent.click(screen.getByRole("button", { name: "Почати" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ST-555555");
    expect(posts(fetchMock)).toEqual([]);
  });

  it("keeps a created task when start fails and retries start without creating another task", async () => {
    let startCalls = 0;
    let current: SpotTaskData | null = null;
    const fetchMock = stubFetch((url, init) => {
      if (url === LIST_LINE) return jsonResponse(current ? [current] : []);
      if (url === LIST_ACTIVE) return jsonResponse([]);
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      if (url === `${API}/spot-tasks` && init?.method === "POST") {
        current = makeTask();
        return jsonResponse(current, 201);
      }
      if (url === `${API}/spot-tasks/ST-100001/start`) {
        startCalls++;
        if (startCalls === 1) {
          return problem(409, "The resource was changed by someone else. Reload and try again.");
        }
        current = makeTask({ status: "IN_PROGRESS" });
        return jsonResponse(current);
      }
      return problem(404, "unexpected");
    });

    renderPanel();
    await userEvent.click(await screen.findByRole("button", { name: "Почати розміщення" }));
    await waitFor(() => expect(screen.getByLabelText("Бронювання")).toHaveValue("LB1"));
    await userEvent.click(screen.getByRole("button", { name: "Почати" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Завдання ST-100001 створено, але не вдалося його почати: The resource was changed"
    );
    expect(screen.getByText("Очікує початку")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати розміщення" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Почати завдання" }));
    expect(await screen.findByText("Виконується")).toBeInTheDocument();
    expect(posts(fetchMock).filter((p) => p.url === `${API}/spot-tasks`)).toHaveLength(1);
  });

  it("reports missing employee identity instead of calling the API", () => {
    const fetchMock = stubFetch(() => problem(404, "unexpected"));
    renderPanel({ employeeId: null });
    expect(screen.getByRole("alert")).toHaveTextContent("немає ідентифікатора співробітника");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("SpotTaskPanel (SHIPMENT)", () => {
  const placed = makeTask({
    taskNumber: "ST-200001",
    status: "COMPLETED",
    quantity: 3,
    roomNumber: "R1",
    storagePlaceCode: "FE1-A01",
    targetNodeCode: "T1",
    placementNumber: "PL-9",
    version: 2,
  });
  const shipment = (overrides: Partial<SpotTaskData> = {}) =>
    makeTask({
      taskNumber: "ST-300001",
      type: "SHIPMENT",
      quantity: 2,
      roomNumber: "R1",
      storagePlaceCode: "FE1-A01",
      targetNodeCode: "T1",
      sourcePlacementNumber: "PL-9",
      ...overrides,
    });

  it("creates a SHIPMENT from mapped source stock, starts it and shows the mobile completion", async () => {
    let current: SpotTaskData | null = null;
    let polls = 0;
    const fetchMock = stubFetch((url, init) => {
      if (url === LIST_LINE) {
        polls++;
        if (current?.status === "IN_PROGRESS" && polls > 3) {
          current = { ...current, status: "COMPLETED", shipmentNumber: "SH-77", version: 2 };
        }
        return jsonResponse(current ? [placed, current] : [placed]);
      }
      if (url === LIST_ACTIVE) return jsonResponse([]);
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      if (url === `${API}/spot-tasks` && init?.method === "POST") {
        current = shipment();
        return jsonResponse(current, 201);
      }
      if (url === `${API}/spot-tasks/ST-300001/start`) {
        current = shipment({ status: "IN_PROGRESS", version: 1 });
        return jsonResponse(current);
      }
      return problem(404, "unexpected");
    });

    const { onPlacementCompleted: onCompleted } = renderPanel({ type: "SHIPMENT", remainingQuantity: 5 });
    await userEvent.click(await screen.findByRole("button", { name: "Почати відвантаження" }));
    expect(screen.getByLabelText("Джерело")).toHaveValue("PL-9");
    expect(screen.getByRole("option", { name: /PL-9 — місце FE1-A01 \(вузол T1\), доступно 3/ })).toBeInTheDocument();
    expect(screen.getByLabelText("Кількість")).toHaveValue(3);
    await waitFor(() => expect(screen.getByLabelText("Бронювання")).toHaveValue("LB1"));
    await userEvent.clear(screen.getByLabelText("Кількість"));
    await userEvent.type(screen.getByLabelText("Кількість"), "2");
    await userEvent.click(screen.getByRole("button", { name: "Почати" }));

    expect(await screen.findByText("Виконується")).toBeInTheDocument();
    expect(screen.getByText(/Джерело: місце FE1-A01 \(вузол T1\), кімната R1, партія PL-9/)).toBeInTheDocument();
    expect(posts(fetchMock)).toEqual([
      {
        url: `${API}/spot-tasks`,
        body: {
          type: "SHIPMENT",
          warehouseNumber: "W1",
          lotBookingNumber: "LB1",
          orderNumber: "ORD-1",
          product: "Cola 0.5L",
          quantity: 2,
          assignedEmployeeId: 7,
          sourcePlacementNumber: "PL-9",
          roomNumber: "R1",
          storagePlaceCode: "FE1-A01",
        },
      },
      { url: `${API}/spot-tasks/ST-300001/start`, body: { employeeId: 7 } },
    ]);

    expect(await screen.findByText(/Відвантажено: відвантаження SH-77/)).toBeInTheDocument();
    await waitFor(() => expect(onCompleted).toHaveBeenCalledTimes(1));
    expect(screen.queryByLabelText("Завдання ST-200001")).not.toBeInTheDocument();
  });

  it("offers no SpotPointer shipment without stock at a mapped storage place", async () => {
    const fetchMock = stubFetch((url) => {
      if (url === LIST_LINE) {
        return jsonResponse([makeTask({ taskNumber: "ST-200002", status: "IN_PROGRESS" })]);
      }
      return problem(404, "unexpected");
    });

    renderPanel({ type: "SHIPMENT" });
    expect(await screen.findByText(/Немає запасу в зіставленому місці зберігання/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати відвантаження" })).not.toBeInTheDocument();
    expect(posts(fetchMock)).toEqual([]);
  });

  it("shows an existing pending shipment and retries only its start", async () => {
    let current = shipment();
    const fetchMock = stubFetch((url) => {
      if (url === LIST_LINE) return jsonResponse([placed, current]);
      if (url === `${API}/spot-tasks/ST-300001/start`) {
        current = shipment({ status: "IN_PROGRESS", version: 1 });
        return jsonResponse(current);
      }
      return problem(404, "unexpected");
    });

    renderPanel({ type: "SHIPMENT" });
    await userEvent.click(await screen.findByRole("button", { name: "Почати завдання" }));
    expect(await screen.findByText("Виконується")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати відвантаження" })).not.toBeInTheDocument();
    expect(posts(fetchMock)).toEqual([
      { url: `${API}/spot-tasks/ST-300001/start`, body: { employeeId: 7 } },
    ]);
  });
});

describe("SpotTaskPanel (guest delegation)", () => {
  const TOKEN = "tOk3n_-abcdefghijklmnopqrstuvwxyz0123456789A";
  const PHONE_BASE = "http://192.168.0.10:5173";
  const GUEST_ACCESS = `${API}/spot-tasks/ST-100001/guest-access`;
  const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

  const accessResponse = (expiresAt: string, guestName = "Driver Ivan") => ({
    taskNumber: "ST-100001",
    guestName,
    delegatedByEmployeeId: 7,
    accessToken: TOKEN,
    expiresAt,
    guestPath: `/guest/spot-tasks/ST-100001#token=${TOKEN}`,
  });

  const delegated = (expiresAt: string, overrides: Partial<SpotTaskData> = {}) =>
    makeTask({
      assignedEmployeeId: null,
      assignedEmployeeName: null,
      guestName: "Driver Ivan",
      guestDelegatedByEmployeeId: 7,
      guestAccessExpiresAt: expiresAt,
      version: 1,
      ...overrides,
    });

  const chooseGuest = async (name = "Driver Ivan") => {
    await userEvent.click(await screen.findByRole("button", { name: "Почати розміщення" }));
    await waitFor(() => expect(screen.getByLabelText("Бронювання")).toHaveValue("LB1"));
    await userEvent.click(screen.getByRole("radio", { name: "Гість (QR-код)" }));
    await userEvent.type(screen.getByLabelText("Імʼя гостя"), name);
  };

  it("creates an unassigned PENDING task, delegates it and shows the QR until the guest completes it", async () => {
    vi.stubEnv("VITE_GUEST_APP_BASE_URL", PHONE_BASE);
    const logSpies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m)
    );
    const expiresAt = inMinutes(60);
    let current: SpotTaskData | null = null;
    let guestPhase: "none" | "started" | "completed" = "none";
    const fetchMock = stubFetch((url, init) => {
      if (url === LIST_LINE) {
        if (current?.guestName && guestPhase === "started" && current.status === "PENDING") {
          current = { ...current, status: "IN_PROGRESS", version: 2 };
        }
        if (current?.guestName && guestPhase === "completed" && current.status !== "COMPLETED") {
          current = { ...current, status: "COMPLETED", storagePlaceCode: "FE1-A01", roomNumber: "R1", placementNumber: "PL-9", version: 3 };
        }
        return jsonResponse(current ? [current] : []);
      }
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      if (url === `${API}/spot-tasks` && init?.method === "POST") {
        current = makeTask({ assignedEmployeeId: null, assignedEmployeeName: null });
        return jsonResponse(current, 201);
      }
      if (url === GUEST_ACCESS && init?.method === "POST") {
        current = delegated(expiresAt);
        return jsonResponse(accessResponse(expiresAt), 201);
      }
      if (url === `${API}/spot-tasks/ST-100001`) return jsonResponse(current);
      return problem(404, "unexpected");
    });

    const { onPlacementCompleted } = renderPanel();
    await chooseGuest();
    await userEvent.selectOptions(screen.getByLabelText("Дійсний, хв"), "60");
    await userEvent.click(screen.getByRole("button", { name: "Створити QR для гостя" }));

    expect(await screen.findByRole("img", { name: "QR-код для гостя Driver Ivan" })).toBeInTheDocument();
    const link = screen.getByLabelText("Посилання для гостя") as HTMLInputElement;
    expect(link.value).toBe(`${PHONE_BASE}/guest/spot-tasks/ST-100001#token=${TOKEN}`);
    expect(new URL(link.value).search).toBe("");
    expect(screen.getByText(/гість Driver Ivan \(відповідальний: ви\)/)).toBeInTheDocument();
    expect(screen.getByText(/Очікує, поки гість Driver Ivan/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати завдання" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Відкликати доступ" })).toBeInTheDocument();

    expect(posts(fetchMock)).toEqual([
      {
        url: `${API}/spot-tasks`,
        body: {
          type: "PLACEMENT",
          warehouseNumber: "W1",
          lotBookingNumber: "LB1",
          orderNumber: "ORD-1",
          product: "Cola 0.5L",
          quantity: 10,
        },
      },
      { url: GUEST_ACCESS, body: { employeeId: 7, guestName: "Driver Ivan", ttlMinutes: 60 } },
    ]);
    // Guest tasks are never started by the operator and skip the employee's active-task check.
    expect(fetchMock.mock.calls.some(([url]) => url === LIST_ACTIVE)).toBe(false);

    guestPhase = "started";
    expect(await screen.findByText(/Гість Driver Ivan виконує розміщення/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Відкликати доступ" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Перевипустити QR" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "QR-код для гостя Driver Ivan" })).toBeInTheDocument();

    guestPhase = "completed";
    expect(await screen.findByText(/Розміщено: місце FE1-A01, кімната R1, розміщення PL-9 \(гість Driver Ivan\)/)).toBeInTheDocument();
    await waitFor(() => expect(onPlacementCompleted).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("img", { name: /QR-код/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Посилання для гостя")).not.toBeInTheDocument();

    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain(TOKEN);
    logSpies.forEach((spy) =>
      spy.mock.calls.forEach((args) => expect(JSON.stringify(args)).not.toContain(TOKEN))
    );
  });

  it("copies the guest link", async () => {
    vi.stubEnv("VITE_GUEST_APP_BASE_URL", PHONE_BASE);
    const user = userEvent.setup();
    const expiresAt = inMinutes(30);
    let current: SpotTaskData = makeTask({ assignedEmployeeId: null, assignedEmployeeName: null });
    stubFetch((url, init) => {
      if (url === LIST_LINE) return jsonResponse([current]);
      if (url === GUEST_ACCESS && init?.method === "POST") {
        current = delegated(expiresAt);
        return jsonResponse(accessResponse(expiresAt), 201);
      }
      if (url === `${API}/spot-tasks/ST-100001`) return jsonResponse(current);
      return problem(404, "unexpected");
    });

    renderPanel();
    await user.click(await screen.findByRole("button", { name: "Передати гостю" }));
    expect(screen.getByLabelText("Дійсний, хв")).toHaveValue("30");
    await user.type(screen.getByLabelText("Імʼя гостя"), "Driver Ivan");
    await user.click(screen.getByRole("button", { name: "Видати QR" }));
    await user.click(await screen.findByRole("button", { name: "Копіювати посилання" }));
    expect(await screen.findByText("Скопійовано.")).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(
      `${PHONE_BASE}/guest/spot-tasks/ST-100001#token=${TOKEN}`
    );
  });

  it("refuses guest delegation when only a localhost link could be generated", async () => {
    // Independent of a developer's .env.local: no configured URL, jsdom origin is localhost.
    vi.stubEnv("VITE_GUEST_APP_BASE_URL", "");
    const fetchMock = stubFetch((url) => {
      if (url === LIST_LINE) return jsonResponse([]);
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      return problem(404, "unexpected");
    });

    renderPanel();
    await chooseGuest();
    expect(screen.getByText(/недоступна з телефону гостя.*VITE_GUEST_APP_BASE_URL/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Створити QR для гостя" })).toBeDisabled();
    expect(posts(fetchMock)).toEqual([]);
  });

  it("revokes a delegation from another window and delegates the task again", async () => {
    vi.stubEnv("VITE_GUEST_APP_BASE_URL", PHONE_BASE);
    const expiresAt = inMinutes(30);
    let current: SpotTaskData = delegated(expiresAt, { guestName: "Old Guest" });
    const fetchMock = stubFetch((url, init) => {
      if (url === LIST_LINE) return jsonResponse([current]);
      if (url === `${GUEST_ACCESS}?employeeId=7` && init?.method === "DELETE") {
        current = makeTask({ assignedEmployeeId: null, assignedEmployeeName: null, version: 2 });
        return jsonResponse(current);
      }
      if (url === GUEST_ACCESS && init?.method === "POST") {
        current = delegated(expiresAt, { version: 3 });
        return jsonResponse(accessResponse(expiresAt), 201);
      }
      if (url === `${API}/spot-tasks/ST-100001`) return jsonResponse(current);
      return problem(404, "unexpected");
    });

    renderPanel();
    expect(await screen.findByText(/QR-код показується лише у\s+вікні, де його видано/)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /QR-код/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати розміщення" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Відкликати доступ" }));
    expect(await screen.findByRole("button", { name: "Почати завдання" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url, init]) => url === `${GUEST_ACCESS}?employeeId=7` && init?.method === "DELETE")).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Передати гостю" }));
    await userEvent.type(screen.getByLabelText("Імʼя гостя"), "Driver Ivan");
    await userEvent.click(screen.getByRole("button", { name: "Видати QR" }));
    expect(await screen.findByRole("img", { name: "QR-код для гостя Driver Ivan" })).toBeInTheDocument();
  });

  it("flags expired access and reports backend conflicts on re-issue", async () => {
    vi.stubEnv("VITE_GUEST_APP_BASE_URL", PHONE_BASE);
    const current = delegated(inMinutes(-5), { status: "IN_PROGRESS" });
    stubFetch((url, init) => {
      if (url === LIST_LINE) return jsonResponse([current]);
      if (url === GUEST_ACCESS && init?.method === "POST") {
        return problem(409, "Task ST-100001 is in progress by guest Someone; access can only be re-issued to the same guest.");
      }
      return problem(404, "unexpected");
    });

    renderPanel();
    expect(await screen.findByText(/Термін дії гостьового доступу минув/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Відкликати доступ" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Перевипустити QR" }));
    expect(screen.getByLabelText("Імʼя гостя")).toHaveValue("Driver Ivan");
    expect(screen.getByLabelText("Імʼя гостя")).toHaveAttribute("readonly");
    await userEvent.click(screen.getByRole("button", { name: "Видати QR" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не вдалося видати доступ до ST-100001: Task ST-100001 is in progress by guest Someone"
    );
    expect(screen.queryByRole("img", { name: /QR-код/ })).not.toBeInTheDocument();
  });

  it("keeps a created guest task when delegation fails so it can be delegated or started later", async () => {
    vi.stubEnv("VITE_GUEST_APP_BASE_URL", PHONE_BASE);
    let current: SpotTaskData | null = null;
    const fetchMock = stubFetch((url, init) => {
      if (url === LIST_LINE) return jsonResponse(current ? [current] : []);
      if (url === BOOKINGS) return jsonResponse(["LB1"]);
      if (url === `${API}/spot-tasks` && init?.method === "POST") {
        current = makeTask({ assignedEmployeeId: null, assignedEmployeeName: null });
        return jsonResponse(current, 201);
      }
      if (url === GUEST_ACCESS) return problem(404, "Employee 7 not found.");
      return problem(404, "unexpected");
    });

    renderPanel();
    await chooseGuest();
    await userEvent.click(screen.getByRole("button", { name: "Створити QR для гостя" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Завдання ST-100001 створено, але не вдалося передати його гостю: Employee 7 not found."
    );
    expect(screen.getByRole("button", { name: "Передати гостю" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Почати завдання" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Почати розміщення" })).not.toBeInTheDocument();
    expect(posts(fetchMock).filter((p) => p.url === `${API}/spot-tasks`)).toHaveLength(1);
  });
});



