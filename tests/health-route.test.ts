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

  it("returns the client to the pool on success", async () => {
    await GET();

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
});
