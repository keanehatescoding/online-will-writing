import { getTableColumns } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  assets,
  bequestKindEnum,
  bequests,
  beneficiaries,
  executors,
  assetKindEnum,
  sessions,
  users,
  willStatusEnum,
  willVersions,
  wills,
  witnesses,
} from "../src/db/schema";

type SqlChunk = {
  value?: unknown;
  name?: string;
  queryChunks?: SqlChunk[];
  table?: Record<symbol, unknown>;
};

function sqlText(value: unknown): string {
  const chunks = (value as SqlChunk | undefined)?.queryChunks ?? [];
  return chunks
    .map((chunk) => {
      if (Array.isArray(chunk.value)) return chunk.value.join("");
      if (typeof chunk.value === "string") return chunk.value;
      // Interpolated columns are separate chunks: render them as table.column
      // so the assertion checks the real column reference, not a raw string.
      if (chunk.table && typeof chunk.name === "string") {
        const tableName = chunk.table[Symbol.for("drizzle:Name")];
        return `${String(tableName)}.${chunk.name}`;
      }
      return "";
    })
    .join("");
}

describe("enum definitions", () => {
  it("will_status covers the full lifecycle", () => {
    expect(willStatusEnum.enumValues).toEqual([
      "draft",
      "ready_to_sign",
      "signed",
      "revoked",
    ]);
  });

  it("bequest_kind distinguishes specific, residuary and pecuniary gifts", () => {
    expect(bequestKindEnum.enumValues).toEqual([
      "specific",
      "residuary",
      "pecuniary",
    ]);
  });

  it("asset_kind enumerates the supported Kenyan asset classes", () => {
    expect(assetKindEnum.enumValues).toEqual([
      "land",
      "bank_account",
      "vehicle",
      "shares",
      "sacco",
      "pension",
      "personal_effects",
      "business",
      "digital",
      "other",
    ]);
  });
});

describe("primary keys", () => {
  it.each([
    ["users", users],
    ["wills", wills],
    ["willVersions", willVersions],
    ["beneficiaries", beneficiaries],
    ["assets", assets],
    ["bequests", bequests],
    ["executors", executors],
    ["witnesses", witnesses],
  ] as const)("%s is keyed by a generated uuid id", (_name, table) => {
    const cols = getTableColumns(table);
    expect(cols.id.primary).toBe(true);
    expect(cols.id.hasDefault).toBe(true);
    expect(cols.id.getSQLType()).toBe("uuid");
    expect(sqlText(cols.id.default)).toContain("gen_random_uuid()");
  });

  it("sessions use an opaque text id", () => {
    const cols = getTableColumns(sessions);
    expect(cols.id.primary).toBe(true);
    expect(cols.id.dataType).toBe("string");
  });
});

describe("required columns", () => {
  it("users require email, name and passwordHash", () => {
    const cols = getTableColumns(users);
    expect(cols.email.notNull).toBe(true);
    expect(cols.name.notNull).toBe(true);
    expect(cols.passwordHash.notNull).toBe(true);
    expect(cols.emailVerifiedAt.notNull).toBe(false);
  });

  it("wills belong to a testator and default to draft", () => {
    const cols = getTableColumns(wills);
    expect(cols.testatorId.notNull).toBe(true);
    expect(cols.status.notNull).toBe(true);
    expect(cols.status.default).toBe("draft");
    expect(cols.createdAt.hasDefault).toBe(true);
    expect(cols.updatedAt.hasDefault).toBe(true);
  });

  it("will versions require a body and default to the current timestamp", () => {
    const cols = getTableColumns(willVersions);
    expect(cols.willId.notNull).toBe(true);
    expect(cols.version.notNull).toBe(true);
    expect(cols.bodyMd.notNull).toBe(true);
    expect(cols.createdAt.hasDefault).toBe(true);
  });

  it("bequests require a beneficiary and default sortOrder to 0", () => {
    const cols = getTableColumns(bequests);
    expect(cols.willId.notNull).toBe(true);
    expect(cols.beneficiaryId.notNull).toBe(true);
    expect(cols.assetId.notNull).toBe(false);
    expect(cols.sortOrder.default).toBe(0);
  });

  it("beneficiaries default isMinor to false", () => {
    const cols = getTableColumns(beneficiaries);
    expect(cols.isMinor.notNull).toBe(true);
    expect(cols.isMinor.default).toBe(false);
  });
});

describe("unique constraints encode domain invariants", () => {
  function uniqueIndex(table: Parameters<typeof getTableConfig>[0], name: string) {
    return getTableConfig(table)
      .indexes.find((idx) => idx.config.name === name)?.config;
  }

  it("a testator has at most one will master document", () => {
    const cfg = uniqueIndex(wills, "wills_testator_idx");
    expect(cfg?.unique).toBe(true);
    expect(cfg?.columns.map((c) => (c as { name: string }).name)).toEqual([
      "testator_id",
    ]);
  });

  it("will version numbers are unique per will", () => {
    const cfg = uniqueIndex(willVersions, "will_versions_will_version_idx");
    expect(cfg?.unique).toBe(true);
    expect(cfg?.columns.map((c) => (c as { name: string }).name)).toEqual([
      "will_id",
      "version",
    ]);
  });

  it("email uniqueness is case-insensitive", () => {
    const cfg = uniqueIndex(users, "users_email_lower_idx");
    expect(cfg?.unique).toBe(true);
    expect(cfg?.columns).toHaveLength(1);
    const expr = cfg?.columns[0] as SqlChunk | undefined;
    expect(sqlText(expr).replace(/\s+/g, "")).toBe("lower(users.email)");
    // A hardcoded "users.email" string renders the same but drizzle-kit would
    // emit a different index expression than the checked-in migration.
    expect(
      expr?.queryChunks?.some(
        (chunk) =>
          chunk.name === "email" &&
          chunk.table?.[Symbol.for("drizzle:Name")] === "users",
      ),
    ).toBe(true);
  });
});