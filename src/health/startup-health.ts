import { RuntimeConfig, validateRuntimeConfig } from "../config";
import { DurableStorage } from "../storage";

export interface StartupHealthCheckResult {
  ok: boolean;
  checks: Array<{
    name: string;
    ok: boolean;
    message?: string;
  }>;
}

export const runStartupHealthChecks = async (
  config: RuntimeConfig,
  storage: DurableStorage,
): Promise<StartupHealthCheckResult> => {
  const checks: StartupHealthCheckResult["checks"] = [];

  try {
    validateRuntimeConfig(config);
    checks.push({ name: "runtime-config", ok: true });
  } catch (error) {
    checks.push({
      name: "runtime-config",
      ok: false,
      message: error instanceof Error ? error.message : "Unknown runtime configuration error.",
    });
  }

  try {
    await storage.assertWritable();
    checks.push({ name: "storage-writable", ok: true });
  } catch (error) {
    checks.push({
      name: "storage-writable",
      ok: false,
      message: error instanceof Error ? error.message : "Storage health check failed.",
    });
  }

  const failingChecks = checks.filter((check) => !check.ok);
  if (failingChecks.length > 0) {
    const reasons = failingChecks
      .map((check) => `${check.name}: ${check.message ?? "failed"}`)
      .join("; ");
    throw new Error(`Startup health checks failed: ${reasons}`);
  }

  return { ok: true, checks };
};
