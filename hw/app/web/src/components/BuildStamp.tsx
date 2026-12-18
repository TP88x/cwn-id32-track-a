// build-stamp ท้ายทุกหน้า (FR-14): STUDENT_TAG · AI_MODE · commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ · (gpu) instance id
import { config } from "@/lib/config";

export function buildStampText(now: Date = new Date()): string {
  const parts = [config.studentTag, config.aiMode, (config.gitCommit || "dev").slice(0, 7), now.toISOString()];
  if (config.aiMode === "gpu") parts.push(config.aiInstanceId || "-");
  return parts.join(" · ");
}

export default function BuildStamp() {
  return (
    <footer
      data-testid="build-stamp"
      data-tag={config.studentTag}
      data-ai-mode={config.aiMode}
      style={{ marginTop: 32, padding: "8px 0", borderTop: "1px solid #ddd", color: "#666", fontSize: 12 }}
    >
      {buildStampText()}
    </footer>
  );
}
