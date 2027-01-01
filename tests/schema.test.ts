import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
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
describe("bequest integrity", () => {
  it("a bequest's beneficiary must belong to the same will", () => {
    const fks = getTableConfig(bequests).foreignKeys.map((fk) => fk.reference());
    const toBeneficiaries = fks.filter((ref) => ref.foreignTable === beneficiaries);
    // A single-column FK on beneficiary_id alone would let a bequest name
    // another testator's beneficiary.
    expect(toBeneficiaries).toHaveLength(1);
    expect(toBeneficiaries[0].columns.map((c) => c.name)).toEqual([
      "beneficiary_id",
      "will_id",
    ]);
    expect(toBeneficiaries[0].foreignColumns.map((c) => c.name)).toEqual([
      "id",
      "will_id",
    ]);
    expect(getTableConfig(bequests).columns.find((c) => c.name === "beneficiary_id")?.notNull).toBe(true);
  });

  it("beneficiaries expose (id, will_id) as a unique key for that FK", () => {
    const uniques = getTableConfig(beneficiaries).uniqueConstraints.map((u) =>
      u.columns.map((c) => c.name),
    );
    expect(uniques).toContainEqual(["id", "will_id"]);
  });

  function checks(table: Parameters<typeof getTableConfig>[0]) {
    return Object.fromEntries(
      getTableConfig(table).checks.map((c) => [c.name, sqlText(c.value)]),
    );
  }

  it("constrains bequest amounts and kind-specific fields", () => {
    const c = checks(bequests);
    expect(c.bequests_share_bps_range).toBe(
      "bequests.share_percentage_bps IS NULL OR bequests.share_percentage_bps BETWEEN 1 AND 10000",
    );
    expect(c.bequests_pecuniary_amount_positive).toBe(
      "bequests.pecuniary_amount_kes IS NULL OR bequests.pecuniary_amount_kes > 0",
    );
    expect(c.bequests_residuary_has_share).toBe(
      "bequests.kind <> 'residuary' OR bequests.share_percentage_bps IS NOT NULL",
    );
    expect(c.bequests_pecuniary_has_amount).toBe(
      "bequests.kind <> 'pecuniary' OR bequests.pecuniary_amount_kes IS NOT NULL",
    );
  });

  it("rejects negative asset values", () => {
    expect(checks(assets).assets_value_kes_nonnegative).toBe(
      "assets.value_kes IS NULL OR assets.value_kes >= 0",
    );
  });
});

// Matches a UNIQUE constraint (ALTER TABLE or inline in CREATE TABLE) or a full
// unique index on exactly these columns, in any order and with any spacing.
function definesUniqueKey(stmt: string, table: string, cols: string): boolean {
  const columnSet = (list: string) =>
    list.split(",").map((c) => c.trim().replaceAll('"', "")).sort().join();
  const index = new RegExp(
    `^CREATE\\s+UNIQUE\\s+INDEX\\b[^(]*?\\sON\\s+(?:"public"\\.)?"${table}"(?:\\s+USING\\s+\\w+)?\\s*\\(([^()]*)\\)\\s*;?$`,
    "i",
  ).exec(stmt);
  if (index) return columnSet(index[1]) === columnSet(cols);
  const onTable = new RegExp(
    `^(?:ALTER|CREATE)\\s+TABLE\\s+(?:"public"\\.)?"${table}"`,
    "i",
  ).test(stmt);
  return (
    onTable &&
    [...stmt.matchAll(/\bUNIQUE\s*\(([^()]*)\)/gi)].some(
      (m) => columnSet(m[1]) === columnSet(cols),
    )
  );
}

describe("migrations", () => {
  const dir = join(__dirname, "..", "drizzle");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

  // drizzle-kit emits ADD FOREIGN KEY before ADD UNIQUE, which Postgres rejects
  // when the FK targets that unique key. Each migration must be reordered by hand.
  it.each(files)("%s creates unique keys before FKs that reference them", (file) => {
    const statements = readFileSync(join(dir, file), "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim());
    statements.forEach((stmt, i) => {
      const fk = /REFERENCES "public"\."(\w+)"\(([^)]*)\)/.exec(stmt);
      if (!fk) return;
      const [, table, cols] = fk;
      const definedAt = statements.findIndex((s) => definesUniqueKey(s, table, cols));
      if (definedAt !== -1) expect(definedAt).toBeLessThan(i);
    });
  });
});
