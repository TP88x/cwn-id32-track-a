// อ่าน env ทั้งหมดที่เดียว (DESIGN.md 14.1)
function int(v: string | undefined, d: number): number {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? n : d;
}

export const config = {
  studentTag: process.env.STUDENT_TAG ?? "hw-32a-2cab5t",
  aiMode: (process.env.AI_MODE ?? "mock") as "mock" | "gpu",
  aiBaseUrl: process.env.AI_BASE_URL ?? "http://nginx:8080",
  aiApiKey: process.env.AI_API_KEY ?? "",
  aiInstanceId: process.env.AI_INSTANCE_ID ?? "",
  enableTestApi: process.env.ENABLE_TEST_API === "1",
  testKey: process.env.TEST_KEY ?? "hw-test-key",
  mockDelayMs: int(process.env.MOCK_DELAY_MS, 200),
  dispatchConcurrency: int(process.env.DISPATCH_CONCURRENCY, 4),
  databaseUrl:
    process.env.DATABASE_URL ?? "postgres://roadcount:roadcount-local@localhost:5432/roadcount",
  sessionSecret: process.env.SESSION_SECRET ?? "dev-only-session-secret-change-me-0123456789",
  gitCommit: process.env.GIT_COMMIT ?? "dev",
  mockUpstreamHosts: (process.env.MOCK_UPSTREAM_HOSTS ?? "mock-ai-0,mock-ai-1")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  mockUpstreamPort: int(process.env.MOCK_UPSTREAM_PORT, 8000),
} as const;

/** BUG_MODE=1 → เปิดบั๊กจงใจตาม BUGS-SECRET.md (อ่านสดทุกครั้ง) */
export function bugMode(): boolean {
  return process.env.BUG_MODE === "1";
}
