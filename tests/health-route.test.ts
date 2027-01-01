import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("@/db", () => ({
  pool: { connect },
}));

// Imported after the hoisted vi.mock so the route uses the fake pool.
import { GET } from "../src/app/api/health/route";

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });
    query.mockResolvedValue({ rows: [{ "?column?": 1 }] });
  });

  it("returns ok when the database answers", async () => {
    const res = await GET();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
  });

  it("clears the probe timeout before returning the client to the pool", async () => {
    await GET();

    expect(query.mock.calls.map((call) => call[0])).toEqual([
      "SET statement_timeout = 5000",
      "select 1",
      "RESET statement_timeout",
    ]);
    expect(release).toHaveBeenCalledWith(false);
  });

  it("discards the client and returns 503 when the probe fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    query.mockRejectedValueOnce(new Error("db down"));

    const res = await GET();

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ ok: false });
    expect(release).toHaveBeenCalledWith(true);
    expect(consoleError).toHaveBeenCalled();
  });

  it("discards the client when clearing the probe timeout fails", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    query
      .mockResolvedValueOnce({ rows: [] }) // SET statement_timeout
      .mockResolvedValueOnce({ rows: [{ "?column?": 1 }] }) // select 1
      .mockRejectedValueOnce(new Error("reset failed")); // RESET

    const res = await GET();

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({ ok: false });
    expect(release).toHaveBeenCalledWith(true);
    expect(consoleError).toHaveBeenCalled();
  });
});
